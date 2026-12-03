import type { User } from 'firebase/auth';
import type { SavedWorldData } from '../engine/MinecraftEngine';

export interface CloudWorldSummary {
  id: number;
  name: string;
  seed: string;
  mode: string;
  dimension: string;
  dayCount: number;
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  xpLevel: number;
  updatedAt: string;
}

export interface CloudPlayerStats {
  totalBlocksMined: number;
  totalBlocksPlaced: number;
  totalMobsDefeated: number;
  highestDay: number;
  highestXpLevel: number;
  advancementsUnlocked: number;
}

async function fetchAuthedJson<T>(
  user: User,
  url: string,
  init?: RequestInit,
): Promise<T | null> {
  try {
    const idToken = await user.getIdToken();
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function syncCloudProfile(user: User): Promise<{
  worlds: CloudWorldSummary[];
  stats: CloudPlayerStats | null;
} | null> {
  return fetchAuthedJson(user, '/api/cloud/me', { method: 'GET' });
}

export async function persistCloudWorldSnapshot(
  user: User,
  payload: {
    name: string;
    seed: string;
    mode: 'survival' | 'creative';
    dimension: 'overworld' | 'nether' | 'end';
    dayCount: number;
    blocksMined: number;
    blocksPlaced: number;
    mobsDefeated: number;
    xpLevel: number;
    advancementsUnlocked: number;
    snapshot: SavedWorldData;
  },
): Promise<CloudWorldSummary | null> {
  const res = await fetchAuthedJson<{ world: CloudWorldSummary }>(user, '/api/cloud/worlds', {
    method: 'POST',
    body: JSON.stringify({
      name: payload.name,
      seed: payload.seed,
      mode: payload.mode,
      dimension: payload.dimension,
      dayCount: payload.dayCount,
      blocksMined: payload.blocksMined,
      blocksPlaced: payload.blocksPlaced,
      mobsDefeated: payload.mobsDefeated,
      xpLevel: payload.xpLevel,
      advancementsUnlocked: payload.advancementsUnlocked,
      snapshotJson: JSON.stringify(payload.snapshot),
    }),
  });
  return res?.world ?? null;
}

export async function persistCloudWaypoint(
  user: User,
  waypoint: {
    seed: string;
    dimension: 'overworld' | 'nether' | 'end';
    name: string;
    x: number;
    y: number;
    z: number;
    color?: string;
  },
): Promise<void> {
  await fetchAuthedJson(user, '/api/cloud/waypoints', {
    method: 'POST',
    body: JSON.stringify({
      seed: waypoint.seed,
      dimension: waypoint.dimension,
      name: waypoint.name,
      x: Math.round(waypoint.x),
      y: Math.round(waypoint.y),
      z: Math.round(waypoint.z),
      color: waypoint.color || '#ef4444',
    }),
  });
}
