import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  MultiplayerRoomState,
  sanitizeRoomId,
  type ClientToServerMsg,
  type ServerToClientMsg,
} from './src/game/multiplayerProtocol.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ClientSession {
  ws: WebSocket;
  playerId: string;
  roomId: string | null;
  name: string;
}

const roomState = new MultiplayerRoomState();
const sessions = new Map<WebSocket, ClientSession>();
const roomSockets = new Map<string, Set<WebSocket>>();
let playerSeq = 1;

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

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: roomState.listRooms().length });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ rooms: roomState.listRooms() });
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const session: ClientSession = {
      ws,
      playerId: `p_${playerSeq++}_${Math.random().toString(36).slice(2, 6)}`,
      roomId: null,
      name: 'Игрок',
    };
    sessions.set(ws, session);

    ws.on('message', (rawBuf) => {
      let msg: ClientToServerMsg;
      try {
        msg = JSON.parse(String(rawBuf)) as ClientToServerMsg;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        sendMsg(ws, { type: 'pong', ts: msg.ts });
        return;
      }

      if (msg.type === 'join') {
        const nextRoomId = sanitizeRoomId(msg.roomId);
        if (session.roomId && session.roomId !== nextRoomId) {
          detachSession(session);
        }
        const { room, player, alreadyJoined } = roomState.joinPlayer(
          nextRoomId,
          session.playerId,
          msg.name,
          msg.color,
        );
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
        const chatMsg = roomState.addChatMessage(session.roomId, session.name, msg.text, 'player');
        if (chatMsg) {
          broadcastRoom(session.roomId, { type: 'chat', message: chatMsg });
        }
      }
    });

    ws.on('close', () => {
      detachSession(session);
      sessions.delete(ws);
    });

    ws.on('error', () => {
      detachSession(session);
      sessions.delete(ws);
    });
  });

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Minecraft server running on http://0.0.0.0:${PORT} (WebSocket /ws)`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Minecraft server:', err);
  process.exit(1);
});
