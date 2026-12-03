import { BlockId } from './blocks';

export type WorldPresetId = 'default' | 'amplified' | 'superflat' | 'skyblock' | 'neo_archipelago';

export interface WorldPresetConfig {
  id: WorldPresetId;
  labelRu: string;
  shortRu: string;
  labelEn: string;
  descriptionRu: string;
  accentColor: string;
  /** Safe default player spawn Y for this preset. */
  defaultSpawnY: number;
}

export const WORLD_PRESETS: Record<WorldPresetId, WorldPresetConfig> = {
  default: {
    id: 'default',
    labelRu: 'Обычный мир',
    shortRu: 'Обычный',
    labelEn: 'Default',
    descriptionRu: 'Классические биомы, горы, океаны, пещеры и деревни',
    accentColor: '#4ade80',
    defaultSpawnY: 28,
  },
  amplified: {
    id: 'amplified',
    labelRu: 'Усиленный рельеф',
    shortRu: 'Усиленный',
    labelEn: 'Amplified',
    descriptionRu: 'Гигантские скалы, глубокие каньоны и заснеженные вершины',
    accentColor: '#38bdf8',
    defaultSpawnY: 42,
  },
  superflat: {
    id: 'superflat',
    labelRu: 'Суперплоский',
    shortRu: 'Плоский',
    labelEn: 'Superflat',
    descriptionRu: 'Идеально ровная равнина для строительства и редстоуна',
    accentColor: '#facc15',
    defaultSpawnY: 8,
  },
  skyblock: {
    id: 'skyblock',
    labelRu: 'Скайблок (Небо)',
    shortRu: 'Скайблок',
    labelEn: 'Skyblock',
    descriptionRu: 'Парящие острова над бездной — строй мосты между биомами',
    accentColor: '#c084fc',
    defaultSpawnY: 28,
  },
  neo_archipelago: {
    id: 'neo_archipelago',
    labelRu: 'Нео-Архипелаг',
    shortRu: 'Архипелаг',
    labelEn: 'Neo Archipelago',
    descriptionRu: 'Тропические острова, бирюзовые лагуны и живописные утёсы',
    accentColor: '#2dd4bf',
    defaultSpawnY: 22,
  },
};

export const WORLD_PRESET_ORDER: readonly WorldPresetId[] = [
  'default',
  'amplified',
  'superflat',
  'skyblock',
  'neo_archipelago',
];

export const SUPERFLAT_SURFACE_Y = 6;
export const SKYBLOCK_SPAWN_ISLAND_Y = 26;

export function isWorldPresetId(raw: unknown): raw is WorldPresetId {
  return (
    raw === 'default' ||
    raw === 'amplified' ||
    raw === 'superflat' ||
    raw === 'skyblock' ||
    raw === 'neo_archipelago'
  );
}

export function normalizeWorldPreset(raw: unknown): WorldPresetId {
  return isWorldPresetId(raw) ? raw : 'default';
}

export function getWorldPresetConfig(id: WorldPresetId): WorldPresetConfig {
  return WORLD_PRESETS[id] ?? WORLD_PRESETS.default;
}

export function cycleWorldPreset(current: WorldPresetId): WorldPresetId {
  const idx = WORLD_PRESET_ORDER.indexOf(current);
  return WORLD_PRESET_ORDER[(idx + 1) % WORLD_PRESET_ORDER.length];
}

const PRESET_ALIASES: Record<string, WorldPresetId> = {
  default: 'default',
  normal: 'default',
  classic: 'default',
  обычный: 'default',
  amplified: 'amplified',
  mountains: 'amplified',
  усиленный: 'amplified',
  горы: 'amplified',
  superflat: 'superflat',
  flat: 'superflat',
  плоский: 'superflat',
  суперплоский: 'superflat',
  skyblock: 'skyblock',
  sky: 'skyblock',
  islands: 'skyblock',
  скайблок: 'skyblock',
  небо: 'skyblock',
  neo_archipelago: 'neo_archipelago',
  archipelago: 'neo_archipelago',
  neo: 'neo_archipelago',
  архипелаг: 'neo_archipelago',
  нео: 'neo_archipelago',
};

export function parseWorldPresetToken(raw: string | undefined): WorldPresetId | null {
  if (!raw) return null;
  return PRESET_ALIASES[raw.trim().toLowerCase()] ?? null;
}

/**
 * Computes block ID at height Y for Superflat preset (y=0 Bedrock, y=1..2 Stone, y=3..5 Dirt, y=6 Grass).
 */
export function getSuperflatBlockAtY(y: number): BlockId {
  if (y < 0 || y > SUPERFLAT_SURFACE_Y) return BlockId.Air;
  if (y === 0) return BlockId.Bedrock;
  if (y <= 2) return BlockId.Stone;
  if (y <= 5) return BlockId.Dirt;
  return BlockId.Grass;
}

/**
 * Amplifies base Overworld terrain relief dramatically around sea level while respecting CHUNK_HEIGHT = 64.
 */
export function applyAmplifiedRelief(baseHeight: number, seaLevel: number, chunkHeight: number): number {
  const delta = baseHeight - seaLevel;
  const boosted = seaLevel + delta * 1.65 + (delta > 3 ? 6 : 0);
  return Math.max(5, Math.min(chunkHeight - 5, Math.round(boosted)));
}

/**
 * Sculpts dramatic tropical emerald & volcanic islands separated by deep crystal turquoise lagoons,
 * guaranteeing a welcoming lush starter island around world origin (0, 0).
 */
export function computeNeoArchipelagoHeight(
  wx: number,
  wz: number,
  islandNoise: number,
  ridgeNoise: number,
  seaLevel: number,
  chunkHeight: number,
): number {
  const distOrigin = Math.hypot(wx, wz);
  // Lush curved starter island around (0, 0) radius ~18 blocks
  const originBoost = Math.max(0, 1 - distOrigin / 22);
  const combined = islandNoise * 1.15 + ridgeNoise * 0.45 + originBoost * 0.82;

  if (combined < 0.06) {
    // Deep turquoise lagoon seabed
    const depth = Math.min(7, Math.max(2, Math.round((0.06 - combined) * 14)));
    return Math.max(4, seaLevel - depth);
  }
  // Dramatic coastal beaches rising into stepped tropical cliffs & volcanic peaks
  const elevation = Math.pow(combined - 0.06, 1.15) * 24 + (ridgeNoise > 0.35 ? (ridgeNoise - 0.35) * 18 : 0);
  return Math.max(seaLevel + 1, Math.min(chunkHeight - 6, Math.round(seaLevel + 1 + elevation)));
}

export interface SkyblockIslandSpec {
  cx: number;
  cz: number;
  topY: number;
  radius: number;
  depth: number;
  topBlock: BlockId;
  subBlock: BlockId;
  coreBlock: BlockId;
  hasTree: boolean;
}

export const SKYBLOCK_STARTER_ISLAND: SkyblockIslandSpec = {
  cx: 0,
  cz: 0,
  topY: SKYBLOCK_SPAWN_ISLAND_Y,
  radius: 5,
  depth: 5,
  topBlock: BlockId.Grass,
  subBlock: BlockId.Dirt,
  coreBlock: BlockId.Stone,
  hasTree: true,
};

const SATELLITE_STYLES: ReadonlyArray<Pick<SkyblockIslandSpec, 'topBlock' | 'subBlock' | 'coreBlock' | 'hasTree'>> = [
  { topBlock: BlockId.Grass, subBlock: BlockId.Dirt, coreBlock: BlockId.IronOre, hasTree: true },
  { topBlock: BlockId.Sand, subBlock: BlockId.Sandstone, coreBlock: BlockId.GoldOre, hasTree: false },
  { topBlock: BlockId.Snow, subBlock: BlockId.Stone, coreBlock: BlockId.DiamondOre, hasTree: true },
  { topBlock: BlockId.Netherrack, subBlock: BlockId.SoulSand, coreBlock: BlockId.Glowstone, hasTree: false },
];

/**
 * Deterministically computes a floating Skyblock island for a 24×24 macro-cell,
 * guaranteeing the iconic starter island at (0, 0) plus discoverable satellite islands in the sky.
 */
export function getSkyblockIslandForColumn(wx: number, wz: number): SkyblockIslandSpec | null {
  // Starter spawn island centered at (0, 0)
  const d0 = Math.hypot(wx, wz);
  if (d0 <= SKYBLOCK_STARTER_ISLAND.radius + 0.35) {
    return SKYBLOCK_STARTER_ISLAND;
  }

  // Deterministic satellite islands on a 28-block grid
  const cellSize = 28;
  const gx = Math.round(wx / cellSize);
  const gz = Math.round(wz / cellSize);
  if (gx === 0 && gz === 0) return null;

  // Simple deterministic integer hash for cell
  const h = Math.imul(gx * 374761393 + gz * 668265263, 1274126177) >>> 0;
  // ~55% of macro-cells spawn a floating island
  if ((h & 0xff) > 140) return null;

  const offsetX = ((h >>> 8) % 9) - 4;
  const offsetZ = ((h >>> 12) % 9) - 4;
  const cx = gx * cellSize + offsetX;
  const cz = gz * cellSize + offsetZ;
  const radius = 3 + ((h >>> 16) % 3); // 3..5
  const dist = Math.hypot(wx - cx, wz - cz);
  if (dist > radius + 0.35) return null;

  const topY = 22 + ((h >>> 20) % 16); // 22..37
  const depth = 3 + ((h >>> 24) % 3); // 3..5
  const style = SATELLITE_STYLES[(h >>> 26) % SATELLITE_STYLES.length];
  return {
    cx,
    cz,
    topY,
    radius,
    depth,
    ...style,
  };
}

/**
 * Computes the tapered cone bottom Y for a Skyblock floating island column (wx, wz).
 * Returns null if the column is outside the island's horizontal footprint.
 */
export function computeSkyblockColumnBounds(
  island: SkyblockIslandSpec,
  wx: number,
  wz: number,
): { bottomY: number; topY: number } | null {
  const dist = Math.hypot(wx - island.cx, wz - island.cz);
  if (dist > island.radius + 0.25) return null;
  const norm = Math.min(1, dist / Math.max(1, island.radius + 0.25));
  const thickness = Math.max(1, Math.round(island.depth * (1 - norm * norm * 0.85)));
  return {
    bottomY: Math.max(2, island.topY - thickness + 1),
    topY: island.topY,
  };
}
