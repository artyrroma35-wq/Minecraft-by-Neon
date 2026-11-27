import type { BlockId } from './blocks';

export type WorldDimension = 'overworld' | 'nether' | 'end';

export interface RemotePlayerState {
  id: string;
  name: string;
  color: string;
  dimension: WorldDimension;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  heldItem: BlockId | null;
  swinging: boolean;
  gliding: boolean;
  sneaking: boolean;
  updatedAt: number;
}

export interface BlockDelta {
  dimension: WorldDimension;
  x: number;
  y: number;
  z: number;
  id: BlockId;
  by: string;
  ts: number;
}

export interface ChatMessage {
  id: string;
  sender: string;
  text: string;
  kind: 'player' | 'system' | 'command';
  color?: string;
  ts: number;
}

export type ClientToServerMsg =
  | { type: 'join'; roomId: string; name: string; color?: string }
  | {
      type: 'pose';
      dimension: WorldDimension;
      x: number;
      y: number;
      z: number;
      yaw: number;
      pitch: number;
      heldItem: BlockId | null;
      swinging: boolean;
      gliding: boolean;
      sneaking: boolean;
    }
  | { type: 'block'; dimension: WorldDimension; x: number; y: number; z: number; id: BlockId }
  | { type: 'chat'; text: string }
  | { type: 'ping'; ts: number };

export type ServerToClientMsg =
  | {
      type: 'welcome';
      playerId: string;
      roomId: string;
      players: RemotePlayerState[];
      blocks: BlockDelta[];
      chat: ChatMessage[];
    }
  | { type: 'player_join'; player: RemotePlayerState }
  | { type: 'player_leave'; playerId: string; name: string }
  | { type: 'player_pose'; player: RemotePlayerState }
  | { type: 'block_update'; delta: BlockDelta }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'pong'; ts: number };

const PLAYER_COLORS = ['#38bdf8', '#f59e0b', '#a855f7', '#22c55e', '#f43f5e', '#eab308', '#14b8a6'];
const VALID_DIMENSIONS = new Set<WorldDimension>(['overworld', 'nether', 'end']);
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function isValidWorldDimension(raw: unknown): raw is WorldDimension {
  return typeof raw === 'string' && VALID_DIMENSIONS.has(raw as WorldDimension);
}

export function sanitizeRoomId(raw: string): string {
  const clean = String(raw ?? '')
    .replace(CONTROL_CHARS_RE, '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 16);
  return clean || 'MAIN';
}

export function sanitizePlayerName(raw: string): string {
  const clean = String(raw ?? '')
    .replace(CONTROL_CHARS_RE, '')
    .trim()
    .replace(/[<>]/g, '')
    .slice(0, 18);
  return clean || 'Игрок';
}

export interface RoomData {
  id: string;
  players: Map<string, RemotePlayerState>;
  blocks: Map<string, BlockDelta>;
  chat: ChatMessage[];
  createdAt: number;
}

/**
 * Server-authoritative multiplayer room manager shared between server.ts and unit tests.
 */
export class MultiplayerRoomState {
  private readonly rooms = new Map<string, RoomData>();
  private readonly maxRooms: number;
  private readonly maxPlayersPerRoom: number;
  private readonly maxBlocksPerRoom = 4000;
  private readonly maxChatPerRoom = 60;
  private msgSeq = 1;

  constructor(options: { maxRooms?: number; maxPlayersPerRoom?: number } = {}) {
    this.maxRooms = Math.max(1, options.maxRooms ?? 200);
    this.maxPlayersPerRoom = Math.max(1, options.maxPlayersPerRoom ?? 32);
  }

  private evictIdleRoomIfNeeded(): boolean {
    if (this.rooms.size < this.maxRooms) return true;
    for (const [id, room] of this.rooms.entries()) {
      if (room.players.size === 0) {
        this.rooms.delete(id);
        return true;
      }
    }
    return false;
  }

  getOrCreateRoom(rawRoomId: string): RoomData {
    const id = sanitizeRoomId(rawRoomId);
    let room = this.rooms.get(id);
    if (!room) {
      if (!this.evictIdleRoomIfNeeded()) {
        throw new Error('Server room capacity reached');
      }
      room = {
        id,
        players: new Map(),
        blocks: new Map(),
        chat: [],
        createdAt: Date.now(),
      };
      this.rooms.set(id, room);
    }
    return room;
  }

  canJoinRoom(rawRoomId: string, playerId: string): boolean {
    const id = sanitizeRoomId(rawRoomId);
    const existing = this.rooms.get(id);
    if (existing) {
      return existing.players.has(playerId) || existing.players.size < this.maxPlayersPerRoom;
    }
    if (this.rooms.size < this.maxRooms) return true;
    for (const room of this.rooms.values()) {
      if (room.players.size === 0) return true;
    }
    return false;
  }

  listRooms(): Array<{ id: string; playerCount: number; blockChanges: number }> {
    const out: Array<{ id: string; playerCount: number; blockChanges: number }> = [];
    for (const room of this.rooms.values()) {
      if (room.players.size > 0 || room.blocks.size > 0) {
        out.push({
          id: room.id,
          playerCount: room.players.size,
          blockChanges: room.blocks.size,
        });
      }
    }
    return out;
  }

  getSummary(): { activeRooms: number; totalPlayers: number } {
    let activeRooms = 0;
    let totalPlayers = 0;
    for (const room of this.rooms.values()) {
      if (room.players.size > 0) {
        activeRooms += 1;
        totalPlayers += room.players.size;
      }
    }
    return { activeRooms, totalPlayers };
  }

  joinPlayer(
    rawRoomId: string,
    playerId: string,
    rawName: string,
    preferredColor?: string,
  ): { room: RoomData; player: RemotePlayerState; alreadyJoined: boolean } {
    const room = this.getOrCreateRoom(rawRoomId);
    const existing = room.players.get(playerId);
    const name = sanitizePlayerName(rawName);
    if (existing) {
      existing.name = name;
      existing.updatedAt = Date.now();
      return { room, player: existing, alreadyJoined: true };
    }
    if (room.players.size >= this.maxPlayersPerRoom) {
      throw new Error('Room player capacity reached');
    }
    const color =
      preferredColor && /^#[0-9a-fA-F]{6}$/.test(preferredColor)
        ? preferredColor
        : PLAYER_COLORS[room.players.size % PLAYER_COLORS.length];
    const player: RemotePlayerState = {
      id: playerId,
      name,
      color,
      dimension: 'overworld',
      x: 0,
      y: 26,
      z: 0,
      yaw: 0,
      pitch: 0,
      heldItem: null,
      swinging: false,
      gliding: false,
      sneaking: false,
      updatedAt: Date.now(),
    };
    room.players.set(playerId, player);
    return { room, player, alreadyJoined: false };
  }

  removePlayer(rawRoomId: string, playerId: string): RemotePlayerState | null {
    const id = sanitizeRoomId(rawRoomId);
    const room = this.rooms.get(id);
    if (!room) return null;
    const player = room.players.get(playerId) ?? null;
    room.players.delete(playerId);
    return player;
  }

  updatePlayerPose(
    rawRoomId: string,
    playerId: string,
    pose: Omit<RemotePlayerState, 'id' | 'name' | 'color' | 'updatedAt'>,
  ): RemotePlayerState | null {
    const room = this.rooms.get(sanitizeRoomId(rawRoomId));
    if (!room) return null;
    const player = room.players.get(playerId);
    if (!player) return null;
    if (isValidWorldDimension(pose.dimension)) {
      player.dimension = pose.dimension;
    }
    player.x = clampFinite(pose.x, -100_000, 100_000, player.x);
    player.y = clampFinite(pose.y, -64, 512, player.y);
    player.z = clampFinite(pose.z, -100_000, 100_000, player.z);
    player.yaw = clampFinite(pose.yaw, -1000, 1000, player.yaw);
    player.pitch = clampFinite(pose.pitch, -4, 4, player.pitch);
    if (pose.heldItem === null) {
      player.heldItem = null;
    } else if (
      typeof pose.heldItem === 'number' &&
      Number.isInteger(pose.heldItem) &&
      pose.heldItem >= 0 &&
      pose.heldItem <= 255
    ) {
      player.heldItem = pose.heldItem;
    }
    player.swinging = Boolean(pose.swinging);
    player.gliding = Boolean(pose.gliding);
    player.sneaking = Boolean(pose.sneaking);
    player.updatedAt = Date.now();
    return player;
  }

  applyBlockDelta(
    rawRoomId: string,
    playerId: string,
    dimension: WorldDimension,
    x: number,
    y: number,
    z: number,
    blockId: BlockId,
  ): BlockDelta | null {
    const room = this.rooms.get(sanitizeRoomId(rawRoomId));
    if (!room) return null;
    if (!isValidWorldDimension(dimension)) return null;
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      typeof z !== 'number' ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z)
    ) {
      return null;
    }
    if (typeof blockId !== 'number' || !Number.isInteger(blockId) || blockId < 0 || blockId > 255) {
      return null;
    }
    const bx = Math.floor(x);
    const by = Math.floor(y);
    const bz = Math.floor(z);
    if (Math.abs(bx) > 100_000 || Math.abs(bz) > 100_000) return null;
    if (by < 1 || by > 62) return null;
    const key = `${dimension}:${bx},${by},${bz}`;
    const delta: BlockDelta = {
      dimension,
      x: bx,
      y: by,
      z: bz,
      id: blockId,
      by: playerId,
      ts: Date.now(),
    };
    room.blocks.set(key, delta);
    if (room.blocks.size > this.maxBlocksPerRoom) {
      const oldestKey = room.blocks.keys().next().value;
      if (oldestKey) room.blocks.delete(oldestKey);
    }
    return delta;
  }

  addChatMessage(
    rawRoomId: string,
    sender: string,
    text: string,
    kind: 'player' | 'system' | 'command' = 'player',
  ): ChatMessage | null {
    const cleanText = String(text ?? '').replace(CONTROL_CHARS_RE, '').trim().slice(0, 220);
    if (!cleanText) return null;
    const room = this.rooms.get(sanitizeRoomId(rawRoomId)) ?? this.getOrCreateRoom(rawRoomId);
    const msg: ChatMessage = {
      id: `m_${this.msgSeq++}`,
      sender: sanitizePlayerName(sender),
      text: cleanText,
      kind,
      ts: Date.now(),
    };
    room.chat.push(msg);
    if (room.chat.length > this.maxChatPerRoom) {
      room.chat.shift();
    }
    return msg;
  }

  getRoomSnapshot(rawRoomId: string): {
    players: RemotePlayerState[];
    blocks: BlockDelta[];
    chat: ChatMessage[];
  } {
    const room = this.getOrCreateRoom(rawRoomId);
    return {
      players: Array.from(room.players.values()),
      blocks: Array.from(room.blocks.values()),
      chat: [...room.chat],
    };
  }
}
