import type { DimensionId, GraphicsQuality } from './dimensions';
import type { BiomeType } from './world';

export type ShaderMode = 'off' | 'standard' | 'vibrant' | 'neo';

export type BiomeAtmosphereKind =
  | 'fireflies'
  | 'nether_ash'
  | 'sun_motes'
  | 'end_spores'
  | 'underwater_motes'
  | 'none';

export interface ShaderPackInput {
  enabled: boolean;
  /** Optional explicit tier: 'off' | 'standard' (BSL) | 'vibrant' (Шейдеры+ Vibrant Visuals) */
  mode?: ShaderMode;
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
  mode: ShaderMode;
  vibrantStrength: number;
  neoStrength: number;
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
  vibrance: number;
  contrast: number;
  clarityStrength: number;
  aerialScatter: number;
  skyBounceStrength: number;
  pixelSpecularStrength: number;
  waterReflectionStrength: number;
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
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
  ultra_lite: 0,
  low: 0.72,
  medium: 0.88,
  high: 1.0,
  ultra: 1.12,
};

export function cycleShaderMode(current: ShaderMode): ShaderMode {
  if (current === 'off') return 'standard';
  if (current === 'standard') return 'vibrant';
  if (current === 'vibrant') return 'neo';
  return 'off';
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Computes calibrated BSL or Шейдеры+ (Minecraft Bedrock Vibrant Visuals) shader parameters.
 * Pure & deterministic so it can be unit-tested without WebGL.
 */
export function computeShaderPackParams(input: ShaderPackInput): ShaderPackRuntimeParams {
  const effectiveMode: ShaderMode = !input.enabled || input.mode === 'off'
    ? 'off'
    : input.mode ?? 'standard';

  if (effectiveMode === 'off') {
    return {
      enabled: false,
      mode: 'off',
      vibrantStrength: 0,
      neoStrength: 0,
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
      vibrance: 0,
      contrast: 1.0,
      clarityStrength: 0,
      aerialScatter: 0,
      skyBounceStrength: 0,
      pixelSpecularStrength: 0,
      waterReflectionStrength: 0,
      shadowTint: [1, 1, 1],
      highlightTint: [1, 1, 1],
    };
  }

  const isNeo = effectiveMode === 'neo';
  const isVibrant = effectiveMode === 'vibrant' || isNeo;
  const vibrantStrength = isNeo ? 1.0 : effectiveMode === 'vibrant' ? 1.0 : 0.0;
  const neoStrength = isNeo ? 1.0 : 0.0;
  const daylight = clamp01(input.daylight);
  const twilight = clamp01(input.twilight);
  const weather = clamp01(input.weatherBlend);
  const qScale = QUALITY_BLOOM_SCALE[input.quality] ?? 1.0;

  if (input.dimension === 'nether') {
    return {
      enabled: true,
      mode: effectiveMode,
      vibrantStrength,
      neoStrength,
      bloomStrength: (isNeo ? 0.78 : isVibrant ? 0.74 : 0.62) * qScale,
      bloomThreshold: isVibrant ? 0.72 : 0.78,
      bloomRadius: isVibrant ? 0.72 : 0.64,
      godRaysBaseStrength: 0,
      godRaysDecay: 0.93,
      godRaysDensity: 0.8,
      godRaysWeight: 0.25,
      godRaysColor: [1.0, 0.45, 0.16],
      causticsIntensity: 0,
      underwaterGrade: 0,
      emissiveBoost: isVibrant ? 2.45 : 2.15,
      sunDiskHdrScale: 1.0,
      exposure: isVibrant ? 1.08 : 1.06,
      warmthTint: isVibrant ? [1.08, 0.94, 0.87] : [1.05, 0.96, 0.9],
      vibrance: isVibrant ? 0.26 : 0.06,
      contrast: isVibrant ? 1.09 : 1.02,
      clarityStrength: isVibrant ? 0.22 : 0,
      aerialScatter: isVibrant ? 0.52 : 0.12,
      skyBounceStrength: isVibrant ? 0.28 : 0.08,
      pixelSpecularStrength: isVibrant ? 0.82 : 0.22,
      waterReflectionStrength: isVibrant ? 0.75 : 0.25,
      shadowTint: isVibrant ? [1.04, 0.88, 0.94] : [1, 1, 1],
      highlightTint: isVibrant ? [1.14, 0.96, 0.84] : [1, 1, 1],
    };
  }

  if (input.dimension === 'end') {
    return {
      enabled: true,
      mode: effectiveMode,
      vibrantStrength,
      neoStrength,
      bloomStrength: (isNeo ? 0.82 : isVibrant ? 0.78 : 0.66) * qScale,
      bloomThreshold: isVibrant ? 0.70 : 0.76,
      bloomRadius: isVibrant ? 0.74 : 0.68,
      godRaysBaseStrength: 0,
      godRaysDecay: 0.93,
      godRaysDensity: 0.8,
      godRaysWeight: 0.25,
      godRaysColor: [0.76, 0.46, 1.0],
      causticsIntensity: 0,
      underwaterGrade: 0,
      emissiveBoost: isVibrant ? 2.5 : 2.2,
      sunDiskHdrScale: 1.0,
      exposure: isVibrant ? 1.1 : 1.08,
      warmthTint: isVibrant ? [0.98, 0.94, 1.09] : [0.98, 0.96, 1.05],
      vibrance: isVibrant ? 0.28 : 0.06,
      contrast: isVibrant ? 1.09 : 1.02,
      clarityStrength: isVibrant ? 0.22 : 0,
      aerialScatter: isVibrant ? 0.48 : 0.12,
      skyBounceStrength: isVibrant ? 0.34 : 0.08,
      pixelSpecularStrength: isVibrant ? 0.85 : 0.22,
      waterReflectionStrength: isVibrant ? 0.8 : 0.25,
      shadowTint: isVibrant ? [0.94, 0.9, 1.12] : [1, 1, 1],
      highlightTint: isVibrant ? [1.08, 0.96, 1.12] : [1, 1, 1],
    };
  }

  // Overworld calibration: BSL standard vs Шейдеры+ (Minecraft Bedrock Vibrant Visuals)
  const nightFactor = clamp01(1 - daylight * 1.45);
  const clearSky = 1 - weather * 0.82;

  // Selective HDR bloom: threshold 1.48 in bright daylight guarantees ONLY true HDR emitters
  // (lanterns, torches, campfire, glowstone, lava, sun disk) bloom — never sunlit sand, snow, or water!
  const baseBloom = (isVibrant ? lerp(0.28, 0.56, nightFactor) : lerp(0.32, 0.54, nightFactor)) + twilight * (isVibrant ? 0.10 : 0.08);
  const bloomThreshold = isVibrant ? lerp(1.48, 0.96, nightFactor) : lerp(1.36, 0.88, nightFactor);
  const bloomRadius = isVibrant
    ? lerp(0.52, 0.68, Math.max(nightFactor, twilight))
    : lerp(0.50, 0.64, Math.max(nightFactor, twilight));

  // Volumetric God Rays: dramatic amber-gold shafts at dawn/sunset, crisp subtle sunbeams during clear day
  const godRaysBaseStrength = input.underwater
    ? 0
    : (twilight * (isVibrant ? 0.82 : 0.74) + daylight * (1 - twilight) * (isVibrant ? 0.24 : 0.22)) * clearSky;

  // Rich amber-gold shafts at dawn/sunset, luminous warm sunlit shafts at midday
  const godRaysColor: [number, number, number] = isVibrant
    ? [1.0, lerp(0.90, 0.58, twilight), lerp(0.68, 0.22, twilight)]
    : [1.0, lerp(0.92, 0.66, twilight), lerp(0.76, 0.32, twilight)];

  // Animated underwater sunlight caustics: richer vibrant turquoise refraction in Шейдеры+
  const sunWaterLight = Math.max(0.24, daylight * 0.88 + twilight * 0.38) * (1 - weather * 0.42);
  const causticsIntensity = input.underwater
    ? clamp01((isVibrant ? 1.0 : 0.95) * sunWaterLight + (isVibrant ? 0.28 : 0.22))
    : clamp01((isVibrant ? 0.84 : 0.68) * sunWaterLight);

  const underwaterGrade = input.underwater ? 1.0 : 0.0;

  // Vibrant Visuals split-toning: cool sky-blue shadows paired with warm sunlit golden highlights
  const warmthTint: [number, number, number] = input.underwater
    ? isVibrant
      ? [0.78, 1.04, 1.14]
      : [0.84, 1.02, 1.1]
    : [
        1.0 + twilight * (isVibrant ? 0.10 : 0.07) - nightFactor * 0.04,
        1.0 + twilight * (isVibrant ? 0.02 : 0.01) - nightFactor * 0.01,
        1.0 - twilight * (isVibrant ? 0.08 : 0.06) + nightFactor * (isVibrant ? 0.08 : 0.06),
      ];

  const shadowTint: [number, number, number] = isVibrant
    ? input.underwater
      ? [0.76, 0.96, 1.12]
      : [
          lerp(0.90, 0.86, nightFactor) + twilight * 0.08,
          lerp(0.96, 0.93, nightFactor) - twilight * 0.03,
          lerp(1.10, 1.15, nightFactor) - twilight * 0.03,
        ]
    : [1, 1, 1];

  const highlightTint: [number, number, number] = isVibrant
    ? input.underwater
      ? [0.88, 1.08, 1.12]
      : [
          lerp(1.06, 0.96, nightFactor) + twilight * 0.10,
          lerp(1.02, 0.99, nightFactor) - twilight * 0.03,
          lerp(0.93, 1.08, nightFactor) - twilight * 0.10,
        ]
    : [1, 1, 1];

  return {
    enabled: true,
    mode: effectiveMode,
    vibrantStrength,
    neoStrength,
    bloomStrength: baseBloom * (isNeo ? 1.06 : 1.0) * qScale,
    bloomThreshold: isNeo ? Math.max(bloomThreshold, lerp(1.52, 0.94, nightFactor)) : bloomThreshold,
    bloomRadius: isNeo ? bloomRadius + 0.04 : bloomRadius,
    godRaysBaseStrength: isNeo ? Math.min(0.95, godRaysBaseStrength * 1.15) : godRaysBaseStrength,
    godRaysDecay: lerp(0.942, 0.958, twilight),
    godRaysDensity: lerp(0.86, 0.94, twilight),
    godRaysWeight: lerp(isVibrant ? 0.24 : 0.22, isVibrant ? 0.34 : 0.30, twilight),
    godRaysColor,
    causticsIntensity: isNeo ? Math.min(1.0, causticsIntensity * 1.08) : causticsIntensity,
    underwaterGrade,
    emissiveBoost: isNeo
      ? lerp(2.25, 2.75, nightFactor)
      : isVibrant
        ? lerp(2.1, 2.55, nightFactor)
        : lerp(1.9, 2.25, nightFactor),
    sunDiskHdrScale: isNeo ? lerp(2.45, 3.0, twilight) : isVibrant ? lerp(2.35, 2.85, twilight) : lerp(2.25, 2.75, twilight),
    exposure: input.underwater
      ? isVibrant
        ? 1.04
        : 1.02
      : isNeo
        ? lerp(1.04, 1.02, nightFactor)
        : isVibrant
          ? lerp(1.03, 1.01, nightFactor)
          : lerp(1.05, 1.02, nightFactor),
    warmthTint,
    vibrance: isNeo
      ? input.underwater
        ? 0.31
        : lerp(0.39, 0.27, weather)
      : isVibrant
        ? input.underwater
          ? 0.28
          : lerp(0.36, 0.24, weather)
        : 0.06,
    contrast: isNeo ? lerp(1.13, 1.06, weather) : isVibrant ? lerp(1.11, 1.05, weather) : 1.02,
    clarityStrength: isNeo ? 0.28 : isVibrant ? 0.24 : 0,
    aerialScatter: isNeo
      ? lerp(0.54, 0.40, nightFactor) * (1 - weather * 0.28)
      : isVibrant
        ? lerp(0.46, 0.34, nightFactor) * (1 - weather * 0.3)
        : 0.12,
    skyBounceStrength: isNeo ? lerp(0.50, 0.34, nightFactor) : isVibrant ? lerp(0.44, 0.28, nightFactor) : 0.12,
    pixelSpecularStrength: isNeo ? lerp(0.94, 0.58, nightFactor) : isVibrant ? lerp(0.88, 0.52, nightFactor) : 0.22,
    waterReflectionStrength: isNeo ? lerp(0.96, 0.74, weather) : isVibrant ? lerp(0.92, 0.68, weather) : 0.28,
    shadowTint,
    highlightTint,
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
