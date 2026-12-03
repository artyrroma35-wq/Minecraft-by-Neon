export interface RemotePlayerState {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  heroClass: string;
}

export type ClientPacket =
  | { type: 'join'; roomId: string; name: string; heroClass: string }
  | { type: 'move'; x: number; y: number; z: number; yaw: number }
  | { type: 'block'; x: number; y: number; z: number; id: number }
  | { type: 'chat'; text: string };

export type ServerPacket =
  | { type: 'welcome'; playerId: string; roomId: string; players: RemotePlayerState[] }
  | { type: 'player_join'; player: RemotePlayerState }
  | { type: 'player_leave'; playerId: string; name: string }
  | { type: 'player_move'; playerId: string; x: number; y: number; z: number; yaw: number }
  | { type: 'block_sync'; x: number; y: number; z: number; id: number; by: string }
  | { type: 'chat_msg'; sender: string; text: string; system?: boolean }
  | { type: 'error'; message: string };

export function sanitizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
  return cleaned || 'VNEON-1';
}

export function sanitizePlayerName(raw: string): string {
  const cleaned = raw.trim().replace(/[^\p{L}\p{N}_\- ]/gu, '').slice(0, 18);
  return cleaned || 'Игрок';
}
