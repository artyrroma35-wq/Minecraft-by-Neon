import type { DimensionId, GraphicsQuality } from './dimensions';
import type { BiomeType } from './world';

export type BiomeAtmosphereKind =
  | 'fireflies'
  | 'nether_ash'
  | 'sun_motes'
  | 'end_spores'
  | 'underwater_motes'
  | 'none';

export interface ShaderPackInput {
  enabled: boolean;
  quality: GraphicsQuality;
  dimension: DimensionId;
  /** 0 (night) .. 1 (full midday sun) */
  daylight: number;
  /** 0 (noon/midnight) .. 1 (peak dawn or sunset horizon) */
  twilight: number;
  /** 0 (clear) .. 1 (full rain/snow) */
  weatherBlend: number;
  underwater: boolean;
}

export interface ShaderPackRuntimeParams {
  enabled: boolean;
  bloomStrength: number;
  bloomThreshold: number;
  bloomRadius: number;
  godRaysBaseStrength: number;
  godRaysDecay: number;
  godRaysDensity: number;
  godRaysWeight: number;
  godRaysColor: [number, number, number];
  causticsIntensity: number;
  underwaterGrade: number;
  emissiveBoost: number;
  sunDiskHdrScale: number;
  exposure: number;
  warmthTint: [number, number, number];
}

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface GodRayAlignmentResult {
  /** 0..1 angular alignment with the sun */
  alignment: number;
  /** 0..1 final volumetric god ray strength after twilight, weather, and dimension gating */
  strength: number;
}

export interface AtmosphereParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  phase: number;
  speed: number;
  size: number;
  /** Variant selector in [0, 1) (e.g., glowing ember vs dark ash in Nether) */
  variant: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
}

const QUALITY_BLOOM_SCALE: Record<GraphicsQuality, number> = {
  low: 0.72,
  medium: 0.88,
  high: 1.0,
  ultra: 1.12,
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Computes calibrated BSL / Complementary-style shader parameters from world state.
 * Pure & deterministic so it can be unit-tested without WebGL.
 */
export function computeShaderPackParams(input: ShaderPackInput): ShaderPackRuntimeParams {
  if (!input.enabled) {
    return {
      enabled: false,
      bloomStrength: 0,
      bloomThreshold: 1.0,
      bloomRadius: 0,
      godRaysBaseStrength: 0,
      godRaysDecay: 0.94,
      godRaysDensity: 0.85,
      godRaysWeight: 0.25,
      godRaysColor: [1, 0.92, 0.78],
      causticsIntensity: 0,
      underwaterGrade: 0,
      emissiveBoost: 1.15,
      sunDiskHdrScale: 1.0,
      exposure: 1.08,
      warmthTint: [1, 1, 1],
    };
  }

  const daylight = clamp01(input.daylight);
  const twilight = clamp01(input.twilight);
  const weather = clamp01(input.weatherBlend);
  const qScale = QUALITY_BLOOM_SCALE[input.quality] ?? 1.0;

  if (input.dimension === 'nether') {
    return {
      enabled: true,
      bloomStrength: 0.62 * qScale,
      bloomThreshold: 0.78,
      bloomRadius: 0.64,
      godRaysBaseStrength: 0,
      godRaysDecay: 0.93,
      godRaysDensity: 0.8,
      godRaysWeight: 0.25,
      godRaysColor: [1.0, 0.45, 0.16],
      causticsIntensity: 0,
      underwaterGrade: 0,
      emissiveBoost: 2.15,
      sunDiskHdrScale: 1.0,
      exposure: 1.06,
      warmthTint: [1.05, 0.96, 0.9],
    };
  }

  if (input.dimension === 'end') {
    return {
      enabled: true,
      bloomStrength: 0.66 * qScale,
      bloomThreshold: 0.76,
      bloomRadius: 0.68,
      godRaysBaseStrength: 0,
      godRaysDecay: 0.93,
      godRaysDensity: 0.8,
      godRaysWeight: 0.25,
      godRaysColor: [0.76, 0.46, 1.0],
      causticsIntensity: 0,
      underwaterGrade: 0,
      emissiveBoost: 2.2,
      sunDiskHdrScale: 1.0,
      exposure: 1.08,
      warmthTint: [0.98, 0.96, 1.05],
    };
  }

  // Overworld BSL/Complementary calibration
  const nightFactor = clamp01(1 - daylight * 1.45);
  const clearSky = 1 - weather * 0.82;

  // Selective bloom: stronger at dusk/night for cozy glowing lanterns, lava & fireflies
  const baseBloom = lerp(0.46, 0.64, nightFactor) + twilight * 0.1;
  const bloomThreshold = lerp(0.86, 0.76, nightFactor);
  const bloomRadius = lerp(0.56, 0.66, Math.max(nightFactor, twilight));

  // Volumetric God Rays peak dramatically at dawn & sunset, stay gentle during sunny day
  const godRaysBaseStrength = input.underwater
    ? 0
    : (twilight * 0.78 + daylight * (1 - twilight) * 0.28) * clearSky;

  // Golden-amber shafts at dawn/sunset, crisp warm sunlit rays at midday
  const godRaysColor: [number, number, number] = [
    1.0,
    lerp(0.92, 0.68, twilight),
    lerp(0.76, 0.34, twilight),
  ];

  // Animated underwater caustics: shimmer visibly on riverbeds from above, amplified when diving
  const sunWaterLight = Math.max(0.22, daylight * 0.85 + twilight * 0.35) * (1 - weather * 0.45);
  const causticsIntensity = input.underwater
    ? clamp01(0.95 * sunWaterLight + 0.22)
    : clamp01(0.68 * sunWaterLight);

  const underwaterGrade = input.underwater ? 1.0 : 0.0;

  // Warm golden-hour filmic tint at dawn/sunset, crisp cool moonlit clarity at night
  const warmthTint: [number, number, number] = input.underwater
    ? [0.84, 1.02, 1.1]
    : [
        1.0 + twilight * 0.08 - nightFactor * 0.04,
        1.0 + twilight * 0.02 - nightFactor * 0.01,
        1.0 - twilight * 0.06 + nightFactor * 0.06,
      ];

  return {
    enabled: true,
    bloomStrength: baseBloom * qScale,
    bloomThreshold,
    bloomRadius,
    godRaysBaseStrength,
    godRaysDecay: lerp(0.945, 0.962, twilight),
    godRaysDensity: lerp(0.88, 0.96, twilight),
    godRaysWeight: lerp(0.28, 0.4, twilight),
    godRaysColor,
    causticsIntensity,
    underwaterGrade,
    emissiveBoost: lerp(1.9, 2.25, nightFactor),
    sunDiskHdrScale: lerp(2.55, 3.1, twilight),
    exposure: input.underwater ? 1.04 : lerp(1.1, 1.05, nightFactor),
    warmthTint,
  };
}

/**
 * Evaluates camera-to-sun alignment and final screen-space volumetric God Ray strength.
 */
export function computeGodRayAlignment(
  camForward: Vec3Like,
  sunDir: Vec3Like,
  baseStrength: number,
): GodRayAlignmentResult {
  if (baseStrength <= 0.001) {
    return { alignment: 0, strength: 0 };
  }
  const fLen = Math.hypot(camForward.x, camForward.y, camForward.z) || 1;
  const sLen = Math.hypot(sunDir.x, sunDir.y, sunDir.z) || 1;
  const dot =
    (camForward.x * sunDir.x + camForward.y * sunDir.y + camForward.z * sunDir.z) / (fLen * sLen);

  // Smooth ramp starting at ~85 degrees off-axis so rays bloom smoothly as you turn toward the sun
  const raw = clamp01((dot - 0.05) / 0.95);
  const alignment = raw * raw * (3 - 2 * raw); // smoothstep
  return {
    alignment,
    strength: clamp01(baseStrength * (0.2 + 0.8 * alignment) * (dot > 0 ? 1 : 0)),
  };
}

/**
 * Selects the living atmospheric particle layer appropriate for the player's current biome,
 * dimension, time of day, weather, and underwater state.
 */
export function selectBiomeAtmosphere(
  dimension: DimensionId,
  biome: BiomeType,
  daylight: number,
  weatherBlend: number,
  underwater: boolean,
): BiomeAtmosphereKind {
  if (dimension === 'nether') return 'nether_ash';
  if (dimension === 'end') return 'end_spores';
  if (underwater) return 'underwater_motes';
  if (weatherBlend >= 0.65) return 'none';

  // Night & late twilight bring glowing fireflies in verdant/wooded/wetland biomes
  if (daylight < 0.38) {
    if (biome === 'Desert' || biome === 'Snowy Peaks') {
      return 'none';
    }
    return 'fireflies';
  }

  // Sunlit Overworld air carries warm floating golden dust motes
  if (weatherBlend < 0.5) {
    return 'sun_motes';
  }
  return 'none';
}

const BOX_HALF_XZ = 15;
const BOX_HALF_Y = 7.5;

function wrapCoord(val: number, anchor: number, halfSpan: number): number {
  const span = halfSpan * 2;
  let d = val - anchor;
  if (d > halfSpan) d -= Math.ceil((d - halfSpan) / span) * span;
  else if (d < -halfSpan) d += Math.ceil((-halfSpan - d) / span) * span;
  return anchor + d;
}

export function createAtmosphereParticlePool(
  count: number,
  anchorX: number,
  anchorY: number,
  anchorZ: number,
  rng: () => number = Math.random,
): AtmosphereParticle[] {
  const pool: AtmosphereParticle[] = [];
  for (let i = 0; i < count; i++) {
    pool.push({
      x: anchorX + (rng() * 2 - 1) * BOX_HALF_XZ,
      y: anchorY + (rng() * 2 - 1) * BOX_HALF_Y,
      z: anchorZ + (rng() * 2 - 1) * BOX_HALF_XZ,
      vx: (rng() - 0.5) * 0.4,
      vy: (rng() - 0.5) * 0.25,
      vz: (rng() - 0.5) * 0.4,
      phase: rng() * Math.PI * 2,
      speed: 0.65 + rng() * 0.9,
      size: 0.7 + rng() * 0.8,
      variant: rng(),
      r: 1,
      g: 1,
      b: 1,
      alpha: 0,
    });
  }
  return pool;
}

/**
 * Advances living biome atmosphere particles in-place (zero allocations).
 */
export function stepAtmosphereParticles(
  pool: AtmosphereParticle[],
  dt: number,
  anchorX: number,
  anchorY: number,
  anchorZ: number,
  kind: BiomeAtmosphereKind,
  twilight = 0,
): void {
  const stepDt = Math.min(Math.max(dt, 0), 0.1);
  for (let i = 0; i < pool.length; i++) {
    const p = pool[i];
    p.phase += stepDt * p.speed * 2.1;

    if (kind === 'none') {
      p.alpha = Math.max(0, p.alpha - stepDt * 2.5);
      continue;
    }

    if (kind === 'fireflies') {
      // Gentle meandering flight with warm chartreuse-gold pulsing bioluminescence
      p.vx = Math.sin(p.phase * 0.9 + p.variant * 6.28) * 0.55;
      p.vy = Math.sin(p.phase * 1.35 + p.variant * 12.0) * 0.28;
      p.vz = Math.cos(p.phase * 0.8 + p.variant * 9.42) * 0.55;
      p.x += p.vx * stepDt;
      p.y += p.vy * stepDt;
      p.z += p.vz * stepDt;

      // HDR color (> 1.0) triggers silky UnrealBloom halos around each firefly!
      const pulse = 0.22 + 0.78 * Math.pow(0.5 + 0.5 * Math.sin(p.phase * 1.65), 1.6);
      const warmShift = p.variant > 0.45 ? 1 : 0;
      p.r = warmShift ? 1.55 : 1.18;
      p.g = warmShift ? 1.48 : 1.65;
      p.b = warmShift ? 0.38 : 0.42;
      p.alpha = lerp(p.alpha, pulse * 0.95, Math.min(1, stepDt * 6));
    } else if (kind === 'nether_ash') {
      // Rising thermal embers & swirling hot volcanic ash cinders
      const isEmber = p.variant > 0.38;
      p.vx = Math.sin(p.phase * 0.7 + p.variant * 8.0) * 0.65 + 0.25;
      p.vy = isEmber ? 0.95 + p.speed * 0.65 : 0.32 + p.speed * 0.25;
      p.vz = Math.cos(p.phase * 0.65 + p.variant * 5.0) * 0.65;
      p.x += p.vx * stepDt;
      p.y += p.vy * stepDt;
      p.z += p.vz * stepDt;

      if (isEmber) {
        const flicker = 0.65 + 0.35 * Math.sin(p.phase * 3.1);
        p.r = 1.95 * flicker;
        p.g = (0.72 + p.variant * 0.38) * flicker;
        p.b = 0.18 * flicker;
        p.alpha = lerp(p.alpha, 0.92, Math.min(1, stepDt * 6));
      } else {
        p.r = 0.62;
        p.g = 0.48;
        p.b = 0.44;
        p.alpha = lerp(p.alpha, 0.58, Math.min(1, stepDt * 5));
      }
    } else if (kind === 'sun_motes') {
      // Lazy golden dust motes floating through sunbeams (warmer & brighter at dawn/sunset)
      p.vx = Math.sin(p.phase * 0.42 + p.variant * 6.28) * 0.24 + 0.12;
      p.vy = Math.cos(p.phase * 0.55 + p.variant * 4.0) * 0.14 + 0.04;
      p.vz = Math.cos(p.phase * 0.38 + p.variant * 9.0) * 0.24;
      p.x += p.vx * stepDt;
      p.y += p.vy * stepDt;
      p.z += p.vz * stepDt;

      const glint = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(p.phase * 1.1), 2.0);
      p.r = lerp(1.15, 1.48, twilight);
      p.g = lerp(1.06, 1.08, twilight);
      p.b = lerp(0.78, 0.54, twilight);
      p.alpha = lerp(p.alpha, glint * lerp(0.42, 0.68, twilight), Math.min(1, stepDt * 4));
    } else if (kind === 'end_spores') {
      // Ethereal zero-gravity violet & cyan void motes drifting in The End
      p.vx = Math.sin(p.phase * 0.5 + p.variant * 10.0) * 0.35;
      p.vy = Math.sin(p.phase * 0.65 + p.variant * 7.0) * 0.22 + 0.08;
      p.vz = Math.cos(p.phase * 0.48 + p.variant * 6.0) * 0.35;
      p.x += p.vx * stepDt;
      p.y += p.vy * stepDt;
      p.z += p.vz * stepDt;

      const shimmer = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(p.phase * 1.5));
      const isCyan = p.variant > 0.72;
      p.r = isCyan ? 0.52 : 1.35;
      p.g = isCyan ? 1.35 : 0.55;
      p.b = 1.75;
      p.alpha = lerp(p.alpha, shimmer * 0.85, Math.min(1, stepDt * 5));
    } else if (kind === 'underwater_motes') {
      // Sunlit suspended aquatic specks & micro-bubbles rising softly underwater
      p.vx = Math.sin(p.phase * 0.8 + p.variant * 6.0) * 0.2;
      p.vy = 0.25 + p.speed * 0.18;
      p.vz = Math.cos(p.phase * 0.75 + p.variant * 4.0) * 0.2;
      p.x += p.vx * stepDt;
      p.y += p.vy * stepDt;
      p.z += p.vz * stepDt;

      const sparkle = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(p.phase * 1.9));
      p.r = 0.55;
      p.g = 1.15;
      p.b = 1.28;
      p.alpha = lerp(p.alpha, sparkle * 0.68, Math.min(1, stepDt * 5));
    }

    // Wrap cleanly around player anchor so particles always surround the camera.
    // Fireflies hover right above grass & beneath canopies instead of wasting half their band underground!
    const yCenter = kind === 'fireflies' ? anchorY + 1.8 : anchorY + 1.0;
    const yHalf = kind === 'fireflies' ? 3.0 : BOX_HALF_Y;
    const xzHalf = kind === 'fireflies' ? 12.5 : BOX_HALF_XZ;
    p.x = wrapCoord(p.x, anchorX, xzHalf);
    p.y = wrapCoord(p.y, yCenter, yHalf);
    p.z = wrapCoord(p.z, anchorZ, xzHalf);
  }
}
