import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  sanitizePlayerName,
  sanitizeRoomCode,
  type ClientPacket,
  type RemotePlayerState,
  type ServerPacket,
} from './src/core/protocol.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const SERVER_VERSION = '5.0.0';

interface ConnectedPeer {
  id: string;
  ws: WebSocket;
  roomId: string;
  name: string;
  heroClass: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  msgCountWindow: number;
  windowResetAt: number;
}

export interface VNeonServerHandle {
  app: express.Express;
  httpServer: http.Server;
  wss: WebSocketServer;
  close: () => Promise<void>;
}

function sendJson(ws: WebSocket, pkt: ServerPacket): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(pkt));
  }
}

export async function createVNeonServer(options?: {
  withFrontend?: boolean;
}): Promise<VNeonServerHandle> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const rooms = new Map<string, Map<string, ConnectedPeer>>();

  const getRoomStats = () => {
    let totalPlayers = 0;
    const list: { roomId: string; players: number }[] = [];
    for (const [roomId, members] of rooms.entries()) {
      totalPlayers += members.size;
      list.push({ roomId, players: members.size });
    }
    return { totalPlayers, list };
  };

  app.get('/api/health', (_req, res) => {
    const stats = getRoomStats();
    res.json({
      status: 'ok',
      version: SERVER_VERSION,
      engine: 'Minecraft by Neon — vNeon 5.0 Remake',
      rooms: stats.list.length,
      players: stats.totalPlayers,
    });
  });

  app.get('/api/rooms', (_req, res) => {
    const stats = getRoomStats();
    res.json({
      version: SERVER_VERSION,
      rooms: stats.list,
      totalPlayers: stats.totalPlayers,
    });
  });

  if (options?.withFrontend) {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(__dirname, 'dist');
      app.use(express.static(distDir, { maxAge: '1h' }));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  const broadcastRoom = (roomId: string, pkt: ServerPacket, excludeId?: string) => {
    const members = rooms.get(roomId);
    if (!members) return;
    for (const peer of members.values()) {
      if (peer.id !== excludeId) sendJson(peer.ws, pkt);
    }
  };

  wss.on('connection', (ws) => {
    let peer: ConnectedPeer | null = null;

    ws.on('message', (raw) => {
      const now = Date.now();
      if (peer) {
        if (now > peer.windowResetAt) {
          peer.msgCountWindow = 0;
          peer.windowResetAt = now + 1000;
        }
        peer.msgCountWindow++;
        if (peer.msgCountWindow > 60) return;
      }

      let pkt: ClientPacket;
      try {
        pkt = JSON.parse(String(raw)) as ClientPacket;
      } catch {
        sendJson(ws, { type: 'error', message: 'Invalid JSON packet' });
        return;
      }

      if (pkt.type === 'join') {
        const roomId = sanitizeRoomCode(pkt.roomId);
        const name = sanitizePlayerName(pkt.name);
        const heroClass = typeof pkt.heroClass === 'string' ? pkt.heroClass.slice(0, 20) : 'vanguard';
        const id = crypto.randomBytes(6).toString('hex');

        let members = rooms.get(roomId);
        if (!members) {
          members = new Map();
          rooms.set(roomId, members);
        }

        const existingPlayers: RemotePlayerState[] = [...members.values()].map((m) => ({
          id: m.id,
          name: m.name,
          x: m.x,
          y: m.y,
          z: m.z,
          yaw: m.yaw,
          heroClass: m.heroClass,
        }));

        peer = {
          id,
          ws,
          roomId,
          name,
          heroClass,
          x: 0.5,
          y: 22,
          z: 2.2,
          yaw: 0,
          msgCountWindow: 0,
          windowResetAt: now + 1000,
        };
        members.set(id, peer);

        sendJson(ws, { type: 'welcome', playerId: id, roomId, players: existingPlayers });
        broadcastRoom(
          roomId,
          {
            type: 'player_join',
            player: {
              id: peer.id,
              name: peer.name,
              x: peer.x,
              y: peer.y,
              z: peer.z,
              yaw: peer.yaw,
              heroClass: peer.heroClass,
            },
          },
          id,
        );
        return;
      }

      if (!peer) return;

      if (pkt.type === 'move') {
        if (
          Number.isFinite(pkt.x) &&
          Number.isFinite(pkt.y) &&
          Number.isFinite(pkt.z) &&
          Number.isFinite(pkt.yaw)
        ) {
          peer.x = pkt.x;
          peer.y = pkt.y;
          peer.z = pkt.z;
          peer.yaw = pkt.yaw;
          broadcastRoom(
            peer.roomId,
            { type: 'player_move', playerId: peer.id, x: peer.x, y: peer.y, z: peer.z, yaw: peer.yaw },
            peer.id,
          );
        }
      } else if (pkt.type === 'block') {
        if (
          Number.isInteger(pkt.x) &&
          Number.isInteger(pkt.y) &&
          Number.isInteger(pkt.z) &&
          Number.isInteger(pkt.id) &&
          pkt.id >= 0 &&
          pkt.id <= 255
        ) {
          broadcastRoom(
            peer.roomId,
            { type: 'block_sync', x: pkt.x, y: pkt.y, z: pkt.z, id: pkt.id, by: peer.name },
            peer.id,
          );
        }
      } else if (pkt.type === 'chat') {
        const text = String(pkt.text ?? '').trim().slice(0, 180);
        if (text) {
          broadcastRoom(peer.roomId, { type: 'chat_msg', sender: peer.name, text }, peer.id);
        }
      }
    });

    ws.on('close', () => {
      if (!peer) return;
      const members = rooms.get(peer.roomId);
      if (members) {
        members.delete(peer.id);
        if (members.size === 0) {
          rooms.delete(peer.roomId);
        } else {
          broadcastRoom(peer.roomId, { type: 'player_leave', playerId: peer.id, name: peer.name });
        }
      }
      peer = null;
    });
  });

  const close = () =>
    new Promise<void>((resolve) => {
      wss.close(() => {
        httpServer.close(() => resolve());
      });
    });

  return { app, httpServer, wss, close };
}

// Start server only when executed directly as main entry point
const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const PORT = Number(process.env.PORT) || 3000;
  createVNeonServer({ withFrontend: true }).then(({ httpServer }) => {
    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`[vNeon 5.0] Server listening on http://localhost:${PORT}`);
    });
  });
}
