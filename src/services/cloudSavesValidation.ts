import { hasDangerousObjectKeys, stripControlChars } from '../utils/safeUrl.ts';

export interface ValidatedSaveWorldPayload {
  name: string;
  seed: string;
  mode: 'survival' | 'creative';
  dimension: 'overworld' | 'nether' | 'end';
  dayCount: number;
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  xpLevel: number;
  snapshotJson: string;
}

export interface ValidatedWaypointPayload {
  seed: string;
  dimension: 'overworld' | 'nether' | 'end';
  name: string;
  x: number;
  y: number;
  z: number;
  color: string;
}

export interface ValidatedStatsPayload {
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  dayCount: number;
  xpLevel: number;
  advancementsUnlocked: number;
}

const VALID_MODES = new Set(['survival', 'creative']);
const VALID_DIMENSIONS = new Set(['overworld', 'nether', 'end']);
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024;

function clampNonNegativeInt(val: unknown, fallback = 0, max = 1_000_000_000): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(max, Math.trunc(num)));
}

function clampCoordInt(val: unknown): number | null {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return null;
  return Math.max(-100_000, Math.min(100_000, Math.trunc(num)));
}

export function parsePositiveIntId(raw: unknown): number | null {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  if (!Number.isSafeInteger(num) || num <= 0) return null;
  return num;
}

export function parseSaveWorldBody(raw: unknown): ValidatedSaveWorldPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const rawSeed = typeof obj.seed === 'string' ? stripControlChars(obj.seed).trim().slice(0, 64) : '';
  if (!rawSeed) return null;

  const rawName = typeof obj.name === 'string' ? stripControlChars(obj.name).trim().slice(0, 80) : '';
  const name = rawName || `Мир ${rawSeed}`;

  const rawMode = typeof obj.mode === 'string' ? obj.mode.trim().toLowerCase() : 'survival';
  const mode: 'survival' | 'creative' = VALID_MODES.has(rawMode)
    ? (rawMode as 'survival' | 'creative')
    : 'survival';

  const rawDim = typeof obj.dimension === 'string' ? obj.dimension.trim().toLowerCase() : 'overworld';
  const dimension: 'overworld' | 'nether' | 'end' = VALID_DIMENSIONS.has(rawDim)
    ? (rawDim as 'overworld' | 'nether' | 'end')
    : 'overworld';

  let snapshotJson: string;
  if (typeof obj.snapshotJson === 'string') {
    snapshotJson = obj.snapshotJson;
  } else if (obj.snapshot && typeof obj.snapshot === 'object' && !Array.isArray(obj.snapshot)) {
    try {
      snapshotJson = JSON.stringify(obj.snapshot);
    } catch {
      return null;
    }
  } else {
    return null;
  }

  if (!snapshotJson || snapshotJson.length > MAX_SNAPSHOT_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(snapshotJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (hasDangerousObjectKeys(parsed)) return null;
  } catch {
    return null;
  }

  return {
    name,
    seed: rawSeed,
    mode,
    dimension,
    dayCount: Math.max(1, clampNonNegativeInt(obj.dayCount, 1, 100_000)),
    blocksMined: clampNonNegativeInt(obj.blocksMined, 0),
    blocksPlaced: clampNonNegativeInt(obj.blocksPlaced, 0),
    mobsDefeated: clampNonNegativeInt(obj.mobsDefeated, 0),
    xpLevel: clampNonNegativeInt(obj.xpLevel, 0, 10_000),
    snapshotJson,
  };
}

export function parseWaypointBody(raw: unknown): ValidatedWaypointPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const seed = typeof obj.seed === 'string' ? stripControlChars(obj.seed).trim().slice(0, 64) : '';
  const name = typeof obj.name === 'string' ? stripControlChars(obj.name).trim().slice(0, 64) : '';
  if (!seed || !name) return null;

  const rawDim = typeof obj.dimension === 'string' ? obj.dimension.trim().toLowerCase() : 'overworld';
  const dimension: 'overworld' | 'nether' | 'end' = VALID_DIMENSIONS.has(rawDim)
    ? (rawDim as 'overworld' | 'nether' | 'end')
    : 'overworld';

  const x = clampCoordInt(obj.x);
  const y = clampCoordInt(obj.y);
  const z = clampCoordInt(obj.z);
  if (x === null || y === null || z === null) return null;

  const rawColor = typeof obj.color === 'string' ? obj.color.trim() : '#ef4444';
  const color = HEX_COLOR_RE.test(rawColor) ? rawColor : '#ef4444';

  return {
    seed,
    dimension,
    name,
    x,
    y,
    z,
    color,
  };
}

export function parseStatsBody(raw: unknown): ValidatedStatsPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  return {
    blocksMined: clampNonNegativeInt(obj.blocksMined, 0),
    blocksPlaced: clampNonNegativeInt(obj.blocksPlaced, 0),
    mobsDefeated: clampNonNegativeInt(obj.mobsDefeated, 0),
    dayCount: Math.max(1, clampNonNegativeInt(obj.dayCount, 1, 100_000)),
    xpLevel: clampNonNegativeInt(obj.xpLevel, 0, 10_000),
    advancementsUnlocked: clampNonNegativeInt(obj.advancementsUnlocked, 0, 1_000),
  };
}
