import { BlockId } from './blocks';
import type { ShaderPackRuntimeParams } from './shaderPack';

export type ColorGradeId = 'neo' | 'golden' | 'nordic' | 'retro';

export interface ColorGradeConfig {
  id: ColorGradeId;
  labelRu: string;
  shortRu: string;
  labelEn: string;
  accentColor: string;
  warmthMul: [number, number, number];
  shadowMul: [number, number, number];
  highlightMul: [number, number, number];
  vibranceDelta: number;
  contrastDelta: number;
  exposureDelta: number;
}

export const COLOR_GRADE_PROFILES: Record<ColorGradeId, ColorGradeConfig> = {
  neo: {
    id: 'neo',
    labelRu: 'Neo Cinema',
    shortRu: 'Neo',
    labelEn: 'Neo Cinema',
    accentColor: '#38bdf8',
    warmthMul: [1.02, 1.01, 1.03],
    shadowMul: [0.94, 0.98, 1.07],
    highlightMul: [1.05, 1.02, 0.96],
    vibranceDelta: 0.06,
    contrastDelta: 0.03,
    exposureDelta: 0.02,
  },
  golden: {
    id: 'golden',
    labelRu: 'Золотой час',
    shortRu: 'Золотой',
    labelEn: 'Golden Hour',
    accentColor: '#f59e0b',
    warmthMul: [1.11, 1.01, 0.87],
    shadowMul: [1.04, 0.94, 0.90],
    highlightMul: [1.12, 1.02, 0.86],
    vibranceDelta: 0.09,
    contrastDelta: 0.04,
    exposureDelta: 0.01,
  },
  nordic: {
    id: 'nordic',
    labelRu: 'Нордический холод',
    shortRu: 'Нордик',
    labelEn: 'Nordic Crisp',
    accentColor: '#67e8f9',
    warmthMul: [0.92, 1.01, 1.11],
    shadowMul: [0.87, 0.96, 1.13],
    highlightMul: [0.98, 1.04, 1.08],
    vibranceDelta: 0.02,
    contrastDelta: 0.05,
    exposureDelta: 0.0,
  },
  retro: {
    id: 'retro',
    labelRu: 'Ностальгия Alpha',
    shortRu: 'Alpha',
    labelEn: 'Alpha Retro',
    accentColor: '#4ade80',
    warmthMul: [1.0, 1.07, 0.94],
    shadowMul: [0.96, 1.02, 0.96],
    highlightMul: [1.02, 1.06, 0.94],
    vibranceDelta: 0.14,
    contrastDelta: 0.02,
    exposureDelta: 0.03,
  },
};

export const COLOR_GRADE_ORDER: readonly ColorGradeId[] = ['neo', 'golden', 'nordic', 'retro'];

export function isColorGradeId(raw: unknown): raw is ColorGradeId {
  return raw === 'neo' || raw === 'golden' || raw === 'nordic' || raw === 'retro';
}

export function normalizeColorGrade(raw: unknown): ColorGradeId {
  return isColorGradeId(raw) ? raw : 'neo';
}

export function getColorGradeConfig(id: ColorGradeId): ColorGradeConfig {
  return COLOR_GRADE_PROFILES[id] ?? COLOR_GRADE_PROFILES.neo;
}

export function cycleColorGrade(current: ColorGradeId): ColorGradeId {
  const idx = COLOR_GRADE_ORDER.indexOf(current);
  return COLOR_GRADE_ORDER[(idx + 1) % COLOR_GRADE_ORDER.length];
}

const GRADE_ALIASES: Record<string, ColorGradeId> = {
  neo: 'neo',
  cinema: 'neo',
  default: 'neo',
  нео: 'neo',
  golden: 'golden',
  gold: 'golden',
  sunset: 'golden',
  золотой: 'golden',
  закат: 'golden',
  nordic: 'nordic',
  cold: 'nordic',
  ice: 'nordic',
  нордик: 'nordic',
  холод: 'nordic',
  retro: 'retro',
  alpha: 'retro',
  classic: 'retro',
  альфа: 'retro',
  ретро: 'retro',
};

export function parseColorGradeToken(raw: string | undefined): ColorGradeId | null {
  if (!raw) return null;
  return GRADE_ALIASES[raw.trim().toLowerCase()] ?? null;
}

/**
 * Applies a live Neo Color Grading profile on top of computed ShaderPackRuntimeParams
 * while keeping exposure & vibrance inside safe non-clipping bounds.
 */
export function applyColorGradeToShaderParams(
  base: ShaderPackRuntimeParams,
  grade: ColorGradeId,
): ShaderPackRuntimeParams {
  if (!base.enabled || grade === 'neo') {
    if (!base.enabled) return base;
  }
  const cfg = getColorGradeConfig(grade);
  return {
    ...base,
    warmthTint: [
      base.warmthTint[0] * cfg.warmthMul[0],
      base.warmthTint[1] * cfg.warmthMul[1],
      base.warmthTint[2] * cfg.warmthMul[2],
    ],
    shadowTint: [
      base.shadowTint[0] * cfg.shadowMul[0],
      base.shadowTint[1] * cfg.shadowMul[1],
      base.shadowTint[2] * cfg.shadowMul[2],
    ],
    highlightTint: [
      base.highlightTint[0] * cfg.highlightMul[0],
      base.highlightTint[1] * cfg.highlightMul[1],
      base.highlightTint[2] * cfg.highlightMul[2],
    ],
    vibrance: Math.max(0, Math.min(0.55, base.vibrance + cfg.vibranceDelta)),
    contrast: Math.max(0.95, Math.min(1.22, base.contrast + cfg.contrastDelta)),
    exposure: Math.max(0.88, Math.min(1.22, base.exposure + cfg.exposureDelta)),
  };
}

export interface HandheldLightSpec {
  active: boolean;
  colorHex: number;
  intensity: number;
  distance: number;
  labelRu: string;
}

const LIGHT_TABLE: Partial<Record<BlockId, { colorHex: number; intensity: number; distance: number; flicker: number; labelRu: string }>> = {
  [BlockId.Torch]: { colorHex: 0xffb347, intensity: 2.35, distance: 15, flicker: 0.14, labelRu: 'Факел' },
  [BlockId.Lantern]: { colorHex: 0xffc864, intensity: 2.65, distance: 17, flicker: 0.05, labelRu: 'Фонарь' },
  [BlockId.Campfire]: { colorHex: 0xff8c38, intensity: 2.5, distance: 16, flicker: 0.18, labelRu: 'Костёр' },
  [BlockId.Glowstone]: { colorHex: 0xffe28a, intensity: 2.9, distance: 18, flicker: 0.03, labelRu: 'Светокамень' },
  [BlockId.LavaBucket]: { colorHex: 0xff5a1f, intensity: 2.75, distance: 16, flicker: 0.12, labelRu: 'Ведро лавы' },
  [BlockId.Beacon]: { colorHex: 0x74f2ff, intensity: 3.1, distance: 20, flicker: 0.04, labelRu: 'Маяк' },
  [BlockId.SeaLantern]: { colorHex: 0x8ef5f0, intensity: 2.7, distance: 18, flicker: 0.04, labelRu: 'Морской фонарь' },
  [BlockId.Conduit]: { colorHex: 0x38e2ff, intensity: 2.9, distance: 19, flicker: 0.06, labelRu: 'Морской проводник' },
  [BlockId.RedstoneTorch]: { colorHex: 0xff3b3b, intensity: 1.55, distance: 11, flicker: 0.08, labelRu: 'Редстоун-факел' },
  [BlockId.RedstoneLampOn]: { colorHex: 0xffd078, intensity: 2.6, distance: 17, flicker: 0.02, labelRu: 'Лампа редстоуна' },
  [BlockId.AmethystCluster]: { colorHex: 0xc084fc, intensity: 1.85, distance: 13, flicker: 0.06, labelRu: 'Аметист' },
  [BlockId.BlazeRod]: { colorHex: 0xffb02e, intensity: 2.1, distance: 14, flicker: 0.1, labelRu: 'Огненный стержень' },
  [BlockId.GlowVines]: { colorHex: 0xffd166, intensity: 2.2, distance: 15, flicker: 0.07, labelRu: 'Светящиеся лианы' },
};

/**
 * Evaluates OptiFine-style Dynamic Handheld Illumination from either main-hand or offhand (F),
 * selecting the strongest active light source with subtle organic flame flicker.
 */
export function computeHandheldLightSpec(
  mainHandId: BlockId | null | undefined,
  offHandId: BlockId | null | undefined,
  timeSec: number,
): HandheldLightSpec {
  const mainEntry = mainHandId !== null && mainHandId !== undefined ? LIGHT_TABLE[mainHandId] : undefined;
  const offEntry = offHandId !== null && offHandId !== undefined ? LIGHT_TABLE[offHandId] : undefined;
  const chosen =
    mainEntry && offEntry
      ? mainEntry.intensity >= offEntry.intensity
        ? mainEntry
        : offEntry
      : mainEntry ?? offEntry;

  if (!chosen) {
    return { active: false, colorHex: 0xffb454, intensity: 0, distance: 15, labelRu: '' };
  }

  const wave =
    Math.sin(timeSec * 8.4) * 0.55 + Math.sin(timeSec * 17.3 + 1.4) * 0.3 + Math.cos(timeSec * 29.1) * 0.15;
  const intensity = Math.max(0.4, chosen.intensity * (1 + wave * chosen.flicker));
  return {
    active: true,
    colorHex: chosen.colorHex,
    intensity,
    distance: chosen.distance,
    labelRu: chosen.labelRu,
  };
}

export interface ShootingStar {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  tailLength: number;
}

export function createShootingStarPool(count: number): ShootingStar[] {
  const pool: ShootingStar[] = [];
  for (let i = 0; i < count; i++) {
    pool.push({
      active: false,
      x: 0,
      y: 260,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 0,
      maxAge: 1,
      tailLength: 26,
    });
  }
  return pool;
}

/**
 * Advances pooled night-sky shooting stars in-place (zero allocations).
 */
export function stepShootingStars(
  pool: ShootingStar[],
  dt: number,
  nightFactor: number,
  rng: () => number = Math.random,
): void {
  const stepDt = Math.min(Math.max(dt, 0), 0.1);
  for (let i = 0; i < pool.length; i++) {
    const s = pool[i];
    if (s.active) {
      s.age += stepDt;
      s.x += s.vx * stepDt;
      s.y += s.vy * stepDt;
      s.z += s.vz * stepDt;
      if (s.age >= s.maxAge || nightFactor < 0.15) {
        s.active = false;
      }
      continue;
    }

    // Spawn gently on clear starry nights (~0.45 meteors/sec across the pool)
    if (nightFactor > 0.35 && rng() < stepDt * 0.18 * nightFactor) {
      const azimuth = rng() * Math.PI * 2;
      const radius = 380 + rng() * 90;
      const startY = 175 + rng() * 140;
      const speed = 155 + rng() * 90;
      const travelAngle = azimuth + Math.PI * (0.45 + rng() * 0.4);
      s.active = true;
      s.x = Math.cos(azimuth) * radius;
      s.y = startY;
      s.z = Math.sin(azimuth) * radius;
      s.vx = Math.cos(travelAngle) * speed;
      s.vy = -(28 + rng() * 34);
      s.vz = Math.sin(travelAngle) * speed;
      s.age = 0;
      s.maxAge = 0.75 + rng() * 0.65;
      s.tailLength = 24 + rng() * 18;
    }
  }
}
