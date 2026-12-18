import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  MultiplayerRoomState,
  isValidWorldDimension,
  sanitizeRoomId,
  type ClientToServerMsg,
  type ServerToClientMsg,
} from './src/game/multiplayerProtocol.ts';
import type { AuthRequest } from './src/middleware/auth.ts';
import {
  createRateLimiter,
  isAllowedRequestOrigin,
  securityHeadersMiddleware,
} from './src/middleware/security.ts';
import { compressionMiddleware } from './src/middleware/compression.ts';
import {
  parsePositiveIntId,
  parseSaveWorldBody,
  parseStatsBody,
  parseWaypointBody,
} from './src/services/cloudSavesValidation.ts';
import { parseDecisionEvaluateBody } from './src/services/geminiDecisions.ts';

// Lazy-load heavy server SDKs (firebase-admin, drizzle-orm/pg, @google/genai) on first API hit
// so Express binds port 3000 in <200ms instead of blocking container startup healthchecks.
let authModPromise: Promise<typeof import('./src/middleware/auth.ts')> | null = null;
let usersDbModPromise: Promise<typeof import('./src/db/users.ts')> | null = null;
let worldsDbModPromise: Promise<typeof import('./src/db/worlds.ts')> | null = null;
let decisionsModPromise: Promise<typeof import('./src/server/decisionsService.ts')> | null = null;

function getAuthMod() {
  return (authModPromise ??= import('./src/middleware/auth.ts'));
}
function getUsersDbMod() {
  return (usersDbModPromise ??= import('./src/db/users.ts'));
}
function getWorldsDbMod() {
  return (worldsDbModPromise ??= import('./src/db/worlds.ts'));
}
function getDecisionsMod() {
  return (decisionsModPromise ??= import('./src/server/decisionsService.ts'));
}

const requireAuthLazy: express.RequestHandler = (req, res, next) => {
  void getAuthMod()
    .then(({ requireAuth }) => requireAuth(req as AuthRequest, res, next))
    .catch(next);
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WS_MAX_PAYLOAD_BYTES = 16 * 1024;
const WS_MAX_CONNECTIONS_PER_IP = 12;
const WS_MAX_MSGS_PER_SECOND = 40;
const WS_HEARTBEAT_INTERVAL_MS = 30_000;
const SERVER_START_MS = Date.now();

interface ClientSession {
  ws: WebSocket;
  ip: string;
  playerId: string;
  roomId: string | null;
  name: string;
  msgWindowStart: number;
  msgWindowCount: number;
  isAlive: boolean;
}

const roomState = new MultiplayerRoomState({ maxRooms: 200, maxPlayersPerRoom: 32 });
const sessions = new Map<WebSocket, ClientSession>();
const roomSockets = new Map<string, Set<WebSocket>>();
const wsConnectionsByIp = new Map<string, number>();

function sendMsg(ws: WebSocket, msg: ServerToClientMsg): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(roomId: string, msg: ServerToClientMsg, exclude?: WebSocket): void {
  const set = roomSockets.get(roomId);
  if (!set) return;
  const payload = JSON.stringify(msg);
  for (const sock of set) {
    if (sock !== exclude && sock.readyState === WebSocket.OPEN) {
      sock.send(payload);
    }
  }
}

function detachSession(session: ClientSession): void {
  if (!session.roomId) return;
  const oldRoom = session.roomId;
  session.roomId = null;
  const set = roomSockets.get(oldRoom);
  if (set) {
    set.delete(session.ws);
    if (set.size === 0) roomSockets.delete(oldRoom);
  }
  const removed = roomState.removePlayer(oldRoom, session.playerId);
  if (removed) {
    broadcastRoom(oldRoom, {
      type: 'player_leave',
      playerId: removed.id,
      name: removed.name,
    });
    const sysMsg = roomState.addChatMessage(oldRoom, 'Сервер', `${removed.name} покинул мир`, 'system');
    if (sysMsg) {
      broadcastRoom(oldRoom, { type: 'chat', message: sysMsg });
    }
  }
}

function cleanupSocketConnection(ws: WebSocket, session: ClientSession): void {
  if (!sessions.has(ws)) return;
  detachSession(session);
  sessions.delete(ws);
  const current = wsConnectionsByIp.get(session.ip) ?? 0;
  if (current <= 1) {
    wsConnectionsByIp.delete(session.ip);
  } else {
    wsConnectionsByIp.set(session.ip, current - 1);
  }
}

export interface CreateServerOptions {
  mountFrontend?: boolean;
}

export async function createMinecraftServer(options: CreateServerOptions = {}) {
  const mountFrontend = options.mountFrontend ?? true;
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(securityHeadersMiddleware);
  app.use(compressionMiddleware);

  // Strict 64 KB default JSON limit; 1 MB for Decisions multimodal snapshot; 5 MB ONLY on POST /api/cloud/worlds
  const smallJsonParser = express.json({ limit: '64kb' });
  const decisionsJsonParser = express.json({ limit: '1mb' });
  const worldSaveJsonParser = express.json({ limit: '5mb' });

  const generalApiLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 90,
    keyPrefix: 'general',
  });
  const mapsConfigLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'maps-config',
  });
  const mapsEnvironmentLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'maps-env',
  });
  const cloudApiLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 60,
    keyPrefix: 'cloud',
  });
  const decisionsApiLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 45,
    keyPrefix: 'decisions',
  });

  app.get('/api/health', generalApiLimiter.middleware, (_req, res) => {
    const summary = roomState.getSummary();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      rooms: summary.activeRooms,
      activePlayers: summary.totalPlayers,
      uptimeSec: Math.floor((Date.now() - SERVER_START_MS) / 1000),
    });
  });

  // Expose only aggregate room/player counts without revealing private room codes
  app.get('/api/rooms', generalApiLimiter.middleware, (_req, res) => {
    const summary = roomState.getSummary();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      activeRooms: summary.activeRooms,
      totalPlayers: summary.totalPlayers,
    });
  });

  app.get('/api/maps-config', mapsConfigLimiter.middleware, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isAllowedRequestOrigin(req)) {
      return res.status(403).json({ error: 'Forbidden origin' });
    }
    const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
    res.json({ apiKey });
  });

  // Server-side Gemini Decisions API (`gemini-decision-2`, calibrated noul/choice/score, 0 output tokens)
  app.post(
    '/api/decisions/evaluate',
    decisionsApiLimiter.middleware,
    decisionsJsonParser,
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!isAllowedRequestOrigin(req)) {
        return res.status(403).json({ error: 'Forbidden origin' });
      }
      const parsed = parseDecisionEvaluateBody(req.body);
      if (!parsed.ok) {
        return res.status(400).json({ error: parsed.error });
      }
      try {
        const { executeGeminiDecision } = await getDecisionsMod();
        const decision = await executeGeminiDecision(parsed.value);
        return res.json(decision);
      } catch (err: unknown) {
        const { DecisionsApiError } = await getDecisionsMod();
        if (err instanceof DecisionsApiError) {
          return res.status(err.statusCode).json({
            error: err.message,
            code: err.code,
          });
        }
        console.error('Error in POST /api/decisions/evaluate:', err instanceof Error ? err.message : 'unknown');
        return res.status(500).json({ error: 'Failed to evaluate Gemini Decision request' });
      }
    },
  );

  app.get('/api/maps/environment', mapsEnvironmentLimiter.middleware, async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return res.status(400).json({ error: 'Invalid lat/lng coordinates' });
    }

    const now = new Date();
    const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
    const solarHour = (((utcHours + lng / 15) % 24) + 24) % 24;
    const fallbackHour = Math.floor(solarHour);
    const fallbackMin = Math.floor((solarHour - fallbackHour) * 60);
    const fallbackTimeLabel = `${String(fallbackHour).padStart(2, '0')}:${String(fallbackMin).padStart(2, '0')}`;

    const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
    if (!apiKey) {
      return res.json({
        source: 'solar-fallback',
        temperatureC: null,
        conditionType: 'CLEAR',
        conditionText: null,
        isDaytime: solarHour >= 6 && solarHour < 19,
        localHour: solarHour,
        localTimeLabel: fallbackTimeLabel,
        timeZoneId: null,
      });
    }

    try {
      const url = new URL('https://weather.googleapis.com/v1/currentConditions:lookup');
      url.searchParams.set('key', apiKey);
      url.searchParams.set('location.latitude', lat.toFixed(5));
      url.searchParams.set('location.longitude', lng.toFixed(5));
      url.searchParams.set('unitsSystem', 'METRIC');
      url.searchParams.set('languageCode', 'ru');

      const weatherRes = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
        signal: AbortSignal.timeout(4500),
      });

      if (weatherRes.status === 429) {
        return res.status(429).json({ quotaExceeded: true, error: 'RESOURCE_EXHAUSTED' });
      }

      if (!weatherRes.ok) {
        return res.json({
          source: 'solar-fallback',
          temperatureC: null,
          conditionType: 'CLEAR',
          conditionText: null,
          isDaytime: solarHour >= 6 && solarHour < 19,
          localHour: solarHour,
          localTimeLabel: fallbackTimeLabel,
          timeZoneId: null,
        });
      }

      const data = (await weatherRes.json()) as {
        timeZone?: { id?: string };
        isDaytime?: boolean;
        weatherCondition?: { type?: string; description?: { text?: string } };
        temperature?: { degrees?: number };
      };

      const timeZoneId = data.timeZone?.id ?? null;
      let localHour = solarHour;
      let localTimeLabel = fallbackTimeLabel;
      if (timeZoneId) {
        try {
          const parts = new Intl.DateTimeFormat('en-GB', {
            timeZone: timeZoneId,
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }).formatToParts(now);
          const h = Number(parts.find((p) => p.type === 'hour')?.value);
          const m = Number(parts.find((p) => p.type === 'minute')?.value);
          if (Number.isFinite(h) && Number.isFinite(m)) {
            localHour = (h % 24) + m / 60;
            localTimeLabel = `${String(h % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
          }
        } catch {
          // Keep solar fallback time
        }
      }

      return res.json({
        source: 'google-weather',
        temperatureC:
          typeof data.temperature?.degrees === 'number' ? Math.round(data.temperature.degrees) : null,
        conditionType: data.weatherCondition?.type ?? 'CLEAR',
        conditionText: data.weatherCondition?.description?.text ?? null,
        isDaytime: typeof data.isDaytime === 'boolean' ? data.isDaytime : localHour >= 6 && localHour < 19,
        localHour,
        localTimeLabel,
        timeZoneId,
      });
    } catch {
      return res.json({
        source: 'solar-fallback',
        temperatureC: null,
        conditionType: 'CLEAR',
        conditionText: null,
        isDaytime: solarHour >= 6 && solarHour < 19,
        localHour: solarHour,
        localTimeLabel: fallbackTimeLabel,
        timeZoneId: null,
      });
    }
  });

  async function resolveSqlUser(req: AuthRequest) {
    const uid = req.user?.uid;
    if (!uid) {
      throw new Error('Unauthorized');
    }
    const email = req.user?.email || `${uid}@firebase.local`;
    const displayName = typeof req.user?.name === 'string' ? req.user.name : null;
    const { getOrCreateUser } = await getUsersDbMod();
    return getOrCreateUser(uid, email, displayName);
  }

  app.use('/api/cloud', cloudApiLimiter.middleware, (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/cloud/me', requireAuthLazy, async (req: AuthRequest, res) => {
    try {
      const [user, { listUserSavedWorlds, getUserPlayerStats }] = await Promise.all([
        resolveSqlUser(req),
        getWorldsDbMod(),
      ]);
      const [worlds, stats] = await Promise.all([
        listUserSavedWorlds(user.id),
        getUserPlayerStats(user.id),
      ]);
      res.json({
        user: {
          id: user.id,
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
        },
        worlds,
        stats,
      });
    } catch (error: unknown) {
      console.error('Error in GET /api/cloud/me:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Failed to load profile' });
    }
  });

  app.get('/api/cloud/worlds', requireAuthLazy, async (req: AuthRequest, res) => {
    try {
      const [user, { listUserSavedWorlds }] = await Promise.all([
        resolveSqlUser(req),
        getWorldsDbMod(),
      ]);
      const worlds = await listUserSavedWorlds(user.id);
      res.json({ worlds });
    } catch (error: unknown) {
      console.error('Error in GET /api/cloud/worlds:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Failed to fetch saved worlds' });
    }
  });

  app.get('/api/cloud/worlds/:id', requireAuthLazy, async (req: AuthRequest, res) => {
    const worldId = parsePositiveIntId(req.params.id);
    if (!worldId) {
      return res.status(400).json({ error: 'Invalid world ID' });
    }
    try {
      const [user, { getUserSavedWorldById }] = await Promise.all([
        resolveSqlUser(req),
        getWorldsDbMod(),
      ]);
      const world = await getUserSavedWorldById(user.id, worldId);
      if (!world) {
        return res.status(404).json({ error: 'Saved world not found' });
      }
      res.json({ world });
    } catch (error: unknown) {
      console.error('Error in GET /api/cloud/worlds/:id:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Failed to load saved world' });
    }
  });

  app.post('/api/cloud/worlds', requireAuthLazy, worldSaveJsonParser, async (req: AuthRequest, res) => {
    const parsed = parseSaveWorldBody(req.body);
    if (!parsed) {
      return res.status(400).json({ error: 'Invalid world save payload' });
    }
    try {
      const [user, { saveUserWorld, upsertUserPlayerStats }] = await Promise.all([
        resolveSqlUser(req),
        getWorldsDbMod(),
      ]);
      const world = await saveUserWorld(user.id, parsed);
      const statsInput = parseStatsBody({
        blocksMined: parsed.blocksMined,
        blocksPlaced: parsed.blocksPlaced,
        mobsDefeated: parsed.mobsDefeated,
        dayCount: parsed.dayCount,
        xpLevel: parsed.xpLevel,
        advancementsUnlocked: req.body?.advancementsUnlocked ?? 0,
      });
      if (statsInput) {
        await upsertUserPlayerStats(user.id, statsInput);
      }
      res.status(201).json({ world });
    } catch (error: unknown) {
      const { QuotaExceededError } = await getWorldsDbMod();
      if (error instanceof QuotaExceededError) {
        return res.status(409).json({ error: error.message });
      }
      console.error('Error in POST /api/cloud/worlds:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Failed to save world' });
    }
  });

  app.delete('/api/cloud/worlds/:id', requireAuthLazy, async (req: AuthRequest, res) => {
    const worldId = parsePositiveIntId(req.params.id);
    if (!worldId) {
      return res.status(400).json({ error: 'Invalid world ID' });
    }
    try {
      const [user, { deleteUserSavedWorld }] = await Promise.all([
        resolveSqlUser(req),
        getWorldsDbMod(),
      ]);
      const deleted = await deleteUserSavedWorld(user.id, worldId);
      if (!deleted) {
        return res.status(404).json({ error: 'Saved world not found' });
      }
      res.json({ ok: true });
    } catch (error: unknown) {
      console.error('Error in DELETE /api/cloud/worlds/:id:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Failed to delete saved world' });
    }
  });

  app.get('/api/cloud/waypoints', requireAuthLazy, async (req: AuthRequest, res) => {
    try {
      const [user, { listUserWaypoints }] = await Promise.all([
        resolveSqlUser(req),
        getWorldsDbMod(),
      ]);
      const seed = typeof req.query.seed === 'string' && req.query.seed.trim()
        ? req.query.seed.trim().slice(0, 64)
        : undefined;
      const waypoints = await listUserWaypoints(user.id, seed);
      res.json({ waypoints });
    } catch (error: unknown) {
      console.error('Error in GET /api/cloud/waypoints:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Failed to fetch waypoints' });
    }
  });

  app.post('/api/cloud/waypoints', requireAuthLazy, smallJsonParser, async (req: AuthRequest, res) => {
    const parsed = parseWaypointBody(req.body);
    if (!parsed) {
      return res.status(400).json({ error: 'Invalid waypoint payload' });
    }
    try {
      const [user, { createUserWaypoint }] = await Promise.all([
        resolveSqlUser(req),
        getWorldsDbMod(),
      ]);
      const waypoint = await createUserWaypoint(user.id, parsed);
      res.status(201).json({ waypoint });
    } catch (error: unknown) {
      const { QuotaExceededError } = await getWorldsDbMod();
      if (error instanceof QuotaExceededError) {
        return res.status(409).json({ error: error.message });
      }
      console.error('Error in POST /api/cloud/waypoints:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Failed to save waypoint' });
    }
  });

  app.delete('/api/cloud/waypoints/:id', requireAuthLazy, async (req: AuthRequest, res) => {
    const waypointId = parsePositiveIntId(req.params.id);
    if (!waypointId) {
      return res.status(400).json({ error: 'Invalid waypoint ID' });
    }
    try {
      const [user, { deleteUserWaypoint }] = await Promise.all([
        resolveSqlUser(req),
        getWorldsDbMod(),
      ]);
      const deleted = await deleteUserWaypoint(user.id, waypointId);
      if (!deleted) {
        return res.status(404).json({ error: 'Waypoint not found' });
      }
      res.json({ ok: true });
    } catch (error: unknown) {
      console.error('Error in DELETE /api/cloud/waypoints/:id:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Failed to delete waypoint' });
    }
  });

  app.post('/api/cloud/stats', requireAuthLazy, smallJsonParser, async (req: AuthRequest, res) => {
    const parsed = parseStatsBody(req.body);
    if (!parsed) {
      return res.status(400).json({ error: 'Invalid stats payload' });
    }
    try {
      const [user, { upsertUserPlayerStats }] = await Promise.all([
        resolveSqlUser(req),
        getWorldsDbMod(),
      ]);
      const stats = await upsertUserPlayerStats(user.id, parsed);
      res.json({ stats });
    } catch (error: unknown) {
      console.error('Error in POST /api/cloud/stats:', error instanceof Error ? error.message : 'unknown');
      res.status(500).json({ error: 'Failed to update player stats' });
    }
  });

  // Return safe JSON error for oversized or malformed JSON bodies on /api/*
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api/') && err && typeof err === 'object') {
      const status =
        'status' in err && typeof (err as { status?: unknown }).status === 'number'
          ? (err as { status: number }).status
          : 400;
      if (status === 413) {
        return res.status(413).json({ error: 'Payload too large' });
      }
      if (status >= 400 && status < 500) {
        return res.status(status).json({ error: 'Malformed request body' });
      }
      return res.status(500).json({ error: 'Internal server error' });
    }
    next(err);
  });

  const isProd = process.env.NODE_ENV === 'production';
  let viteServer: { middlewares: express.RequestHandler; close: () => Promise<void> } | null = null;
  let viteReadyPromise: Promise<{ middlewares: express.RequestHandler; close: () => Promise<void> }> | null = null;

  if (mountFrontend) {
    if (!isProd) {
      const hmrEnabled = process.env.DISABLE_HMR !== 'true';
      viteReadyPromise = import('vite').then(({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: hmrEnabled,
            ws: hmrEnabled ? undefined : false,
          },
          appType: 'spa',
        }),
      );
      viteReadyPromise
        .then((vite) => {
          viteServer = vite;
        })
        .catch((err) => {
          console.error('Failed to initialize Vite dev middleware:', err);
        });

      app.use((req, res, next) => {
        if (viteServer) {
          viteServer.middlewares(req, res, next);
          return;
        }
        if (!viteReadyPromise) {
          next();
          return;
        }
        viteReadyPromise
          .then((vite) => {
            viteServer = vite;
            vite.middlewares(req, res, next);
          })
          .catch(next);
      });
    } else {
      const distDir = path.resolve(__dirname, 'dist');
      app.use(
        '/assets',
        express.static(path.join(distDir, 'assets'), {
          maxAge: '1y',
          immutable: true,
          etag: true,
        }),
      );
      app.use(
        express.static(distDir, {
          maxAge: '1h',
          etag: true,
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        }),
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: WS_MAX_PAYLOAD_BYTES,
    verifyClient: (info, callback) => {
      if (!isAllowedRequestOrigin(info.req)) {
        callback(false, 403, 'Forbidden origin');
        return;
      }
      const forwarded = typeof info.req.headers['x-forwarded-for'] === 'string'
        ? info.req.headers['x-forwarded-for'].split(',')[0].trim()
        : '';
      const ip = (forwarded || info.req.socket?.remoteAddress || 'unknown').slice(0, 64);
      const count = wsConnectionsByIp.get(ip) ?? 0;
      if (count >= WS_MAX_CONNECTIONS_PER_IP) {
        callback(false, 429, 'Too many connections');
        return;
      }
      callback(true);
    },
  });

  wss.on('connection', (ws, req) => {
    const forwarded = typeof req.headers['x-forwarded-for'] === 'string'
      ? req.headers['x-forwarded-for'].split(',')[0].trim()
      : '';
    const ip = (forwarded || req.socket?.remoteAddress || 'unknown').slice(0, 64);
    wsConnectionsByIp.set(ip, (wsConnectionsByIp.get(ip) ?? 0) + 1);

    const session: ClientSession = {
      ws,
      ip,
      playerId: `p_${crypto.randomBytes(8).toString('hex')}`,
      roomId: null,
      name: 'Игрок',
      msgWindowStart: Date.now(),
      msgWindowCount: 0,
      isAlive: true,
    };
    sessions.set(ws, session);

    ws.on('pong', () => {
      session.isAlive = true;
    });

    ws.on('message', (rawBuf) => {
      const now = Date.now();
      if (now - session.msgWindowStart >= 1000) {
        session.msgWindowStart = now;
        session.msgWindowCount = 1;
      } else {
        session.msgWindowCount += 1;
        if (session.msgWindowCount > WS_MAX_MSGS_PER_SECOND) {
          ws.close(1008, 'Rate limit exceeded');
          return;
        }
      }

      let msg: ClientToServerMsg;
      try {
        msg = JSON.parse(String(rawBuf)) as ClientToServerMsg;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        const ts = typeof msg.ts === 'number' && Number.isFinite(msg.ts) ? msg.ts : now;
        sendMsg(ws, { type: 'pong', ts });
        return;
      }

      if (msg.type === 'join') {
        if (typeof msg.roomId !== 'string' || typeof msg.name !== 'string') return;
        const nextRoomId = sanitizeRoomId(msg.roomId);
        if (!roomState.canJoinRoom(nextRoomId, session.playerId)) {
          ws.close(1013, 'Room or server capacity reached');
          return;
        }
        if (session.roomId && session.roomId !== nextRoomId) {
          detachSession(session);
        }
        let joined: ReturnType<MultiplayerRoomState['joinPlayer']>;
        try {
          joined = roomState.joinPlayer(
            nextRoomId,
            session.playerId,
            msg.name,
            typeof msg.color === 'string' ? msg.color : undefined,
          );
        } catch {
          ws.close(1013, 'Room or server capacity reached');
          return;
        }
        const { room, player, alreadyJoined } = joined;
        session.roomId = room.id;
        session.name = player.name;
        let sockSet = roomSockets.get(room.id);
        if (!sockSet) {
          sockSet = new Set();
          roomSockets.set(room.id, sockSet);
        }
        sockSet.add(ws);

        const snap = roomState.getRoomSnapshot(room.id);
        sendMsg(ws, {
          type: 'welcome',
          playerId: session.playerId,
          roomId: room.id,
          players: snap.players,
          blocks: snap.blocks,
          chat: snap.chat,
        });

        if (!alreadyJoined) {
          broadcastRoom(room.id, { type: 'player_join', player }, ws);
          const joinChat = roomState.addChatMessage(
            room.id,
            'Сервер',
            `${player.name} присоединился к миру (${room.id})`,
            'system',
          );
          if (joinChat) {
            broadcastRoom(room.id, { type: 'chat', message: joinChat });
          }
        }
        return;
      }

      if (!session.roomId) return;

      if (msg.type === 'pose') {
        if (!isValidWorldDimension(msg.dimension)) return;
        const updated = roomState.updatePlayerPose(session.roomId, session.playerId, {
          dimension: msg.dimension,
          x: msg.x,
          y: msg.y,
          z: msg.z,
          yaw: msg.yaw,
          pitch: msg.pitch,
          heldItem: msg.heldItem,
          swinging: msg.swinging,
          gliding: msg.gliding,
          sneaking: msg.sneaking,
        });
        if (updated) {
          broadcastRoom(session.roomId, { type: 'player_pose', player: updated }, ws);
        }
        return;
      }

      if (msg.type === 'block') {
        if (!isValidWorldDimension(msg.dimension)) return;
        const delta = roomState.applyBlockDelta(
          session.roomId,
          session.playerId,
          msg.dimension,
          msg.x,
          msg.y,
          msg.z,
          msg.id,
        );
        if (delta) {
          broadcastRoom(session.roomId, { type: 'block_update', delta }, ws);
        }
        return;
      }

      if (msg.type === 'chat') {
        if (typeof msg.text !== 'string') return;
        const chatMsg = roomState.addChatMessage(session.roomId, session.name, msg.text, 'player');
        if (chatMsg) {
          broadcastRoom(session.roomId, { type: 'chat', message: chatMsg });
        }
      }
    });

    ws.on('close', () => {
      cleanupSocketConnection(ws, session);
    });

    ws.on('error', () => {
      cleanupSocketConnection(ws, session);
    });
  });

  const heartbeatTimer = setInterval(() => {
    for (const [ws, session] of sessions.entries()) {
      if (!session.isAlive) {
        cleanupSocketConnection(ws, session);
        ws.terminate();
        continue;
      }
      session.isAlive = false;
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }
  }, WS_HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.unref();

  const close = async (): Promise<void> => {
    clearInterval(heartbeatTimer);
    if (viteServer) {
      try {
        await viteServer.close();
      } catch {
        // Ignore shutdown error
      }
      viteServer = null;
    } else if (viteReadyPromise) {
      try {
        const vite = await Promise.race([
          viteReadyPromise,
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
        if (vite) await vite.close();
      } catch {
        // Ignore shutdown error
      }
    }
    for (const ws of wss.clients) {
      try {
        ws.close(1001, 'Server shutting down');
      } catch {
        ws.terminate();
      }
    }
    await new Promise<void>((resolve) => {
      wss.close(() => {
        if (server.listening) {
          server.close(() => resolve());
        } else {
          resolve();
        }
      });
    });
  };

  return { app, server, wss, close };
}

function parseServerCliOptions(argv: string[]): { port: number; host: string } {
  let cliPort: number | null = null;
  let cliHost: string | null = null;
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === '--port' || arg === '-p') && argv[i + 1]) {
      const parsed = Number(argv[++i]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) cliPort = parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) cliPort = parsed;
    } else if (arg === '--host' && argv[i + 1]) {
      cliHost = argv[++i];
    } else if (arg.startsWith('--host=')) {
      cliHost = arg.slice('--host='.length);
    }
  }
  const envPort = Number(process.env.PORT);
  const port = cliPort ?? (Number.isInteger(envPort) && envPort > 0 ? envPort : 3000);
  const host = cliHost || '0.0.0.0';
  return { port, host };
}

async function startServer(): Promise<void> {
  const { server, close } = await createMinecraftServer({ mountFrontend: true });

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down Minecraft server gracefully...`);
    const forceExit = setTimeout(() => process.exit(1), 5000);
    forceExit.unref();
    close().then(() => process.exit(0)).catch(() => process.exit(1));
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  const { port, host } = parseServerCliOptions(process.argv);
  server.listen(port, host, () => {
    console.log(`Minecraft server running on http://${host}:${port} (WebSocket /ws)`);
  });
}

const isMainEntry = Boolean(process.argv[1] && path.resolve(process.argv[1]) === __filename);
if (isMainEntry) {
  startServer().catch((err) => {
    console.error('Failed to start Minecraft server:', err);
    process.exit(1);
  });
}
