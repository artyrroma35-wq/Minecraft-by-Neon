import type { DimensionId, GraphicsQuality } from './dimensions';
import type { BiomeType } from './world';

export type ShaderMode = 'off' | 'standard' | 'vibrant' | 'neo' | 'v2';

export type BiomeAtmosphereKind =
  | 'fireflies'
  | 'nether_ash'
  | 'soul_ash'
  | 'sun_motes'
  | 'end_spores'
  | 'underwater_motes'
  | 'none';

export interface ShaderPackInput {
  enabled: boolean;
  /** Optional explicit tier: 'off' | 'standard' (BSL) | 'vibrant' | 'neo' | 'v2' (Графика V2) */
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
  v2Strength: number;
  pomDepth: number;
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
  ultra: 1.16,
};

export function cycleShaderMode(current: ShaderMode): ShaderMode {
  if (current === 'off') return 'standard';
  if (current === 'standard') return 'vibrant';
  if (current === 'vibrant') return 'neo';
  if (current === 'neo') return 'v2';
  return 'off';
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Computes calibrated BSL, Vibrant Visuals, Neo 2.0, or Graphics V2 Ultra PBR/POM shader parameters.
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
      v2Strength: 0,
      pomDepth: 0,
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

  const isV2 = effectiveMode === 'v2';
  const isNeo = effectiveMode === 'neo' || isV2;
  const isVibrant = effectiveMode === 'vibrant' || isNeo;
  const vibrantStrength = isVibrant ? 1.0 : 0.0;
  const neoStrength = isNeo ? 1.0 : 0.0;
  const v2Strength = isV2 ? 1.0 : 0.0;
  const pomDepth = isV2
    ? input.quality === 'ultra_lite'
      ? 0
      : input.quality === 'low'
        ? 0.018
        : 0.036
    : isNeo
      ? 0.014
      : 0;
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
      v2Strength,
      pomDepth,
      bloomStrength: (isV2 ? 0.86 : isNeo ? 0.78 : isVibrant ? 0.74 : 0.62) * qScale,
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
      v2Strength,
      pomDepth,
      bloomStrength: (isV2 ? 0.90 : isNeo ? 0.82 : isVibrant ? 0.78 : 0.66) * qScale,
      bloomThreshold: isVibrant ? 0.70 : 0.76,
      bloomRadius: isV2 ? 0.78 : isVibrant ? 0.74 : 0.68,
      godRaysBaseStrength: 0,
      godRaysDecay: 0.93,
      godRaysDensity: 0.8,
      godRaysWeight: 0.25,
      godRaysColor: [0.76, 0.46, 1.0],
      causticsIntensity: 0,
      underwaterGrade: 0,
      emissiveBoost: isV2 ? 2.75 : isVibrant ? 2.5 : 2.2,
      sunDiskHdrScale: 1.0,
      exposure: isVibrant ? 1.1 : 1.08,
      warmthTint: isVibrant ? [0.98, 0.94, 1.09] : [0.98, 0.96, 1.05],
      vibrance: isV2 ? 0.34 : isVibrant ? 0.28 : 0.06,
      contrast: isV2 ? 1.12 : isVibrant ? 1.09 : 1.02,
      clarityStrength: isV2 ? 0.30 : isVibrant ? 0.22 : 0,
      aerialScatter: isV2 ? 0.58 : isVibrant ? 0.48 : 0.12,
      skyBounceStrength: isV2 ? 0.42 : isVibrant ? 0.34 : 0.08,
      pixelSpecularStrength: isV2 ? 0.95 : isVibrant ? 0.85 : 0.22,
      waterReflectionStrength: isV2 ? 0.88 : isVibrant ? 0.8 : 0.25,
      shadowTint: isVibrant ? [0.94, 0.9, 1.12] : [1, 1, 1],
      highlightTint: isVibrant ? [1.08, 0.96, 1.12] : [1, 1, 1],
    };
  }

  // Overworld calibration: BSL standard vs Vibrant Visuals vs Neo 2.0 vs Graphics V2 Ultra PBR
  const nightFactor = clamp01(1 - daylight * 1.45);
  const clearSky = 1 - weather * 0.82;

  // Selective HDR bloom: restrained in daylight so sunlit blocks stay crisp and realistic
  const baseBloom = (isV2 ? lerp(0.22, 0.54, nightFactor) : isVibrant ? lerp(0.18, 0.48, nightFactor) : lerp(0.20, 0.46, nightFactor)) + twilight * (isV2 ? 0.12 : isVibrant ? 0.08 : 0.06);
  const bloomThreshold = isV2 ? lerp(1.52, 0.92, nightFactor) : isVibrant ? lerp(1.56, 0.98, nightFactor) : lerp(1.44, 0.92, nightFactor);
  const bloomRadius = isV2
    ? lerp(0.58, 0.76, Math.max(nightFactor, twilight))
    : isVibrant
      ? lerp(0.52, 0.68, Math.max(nightFactor, twilight))
      : lerp(0.50, 0.64, Math.max(nightFactor, twilight));

  // Volumetric God Rays: dramatic amber-gold shafts at dawn/sunset, crisp luminous sunbeams during clear day
  const godRaysBaseStrength = input.underwater
    ? 0
    : (twilight * (isV2 ? 0.94 : isVibrant ? 0.82 : 0.74) + daylight * (1 - twilight) * (isV2 ? 0.34 : isVibrant ? 0.24 : 0.22)) * clearSky;

  const godRaysColor: [number, number, number] = isV2
    ? [1.0, lerp(0.89, 0.54, twilight), lerp(0.62, 0.18, twilight)]
    : isVibrant
      ? [1.0, lerp(0.90, 0.58, twilight), lerp(0.68, 0.22, twilight)]
      : [1.0, lerp(0.92, 0.66, twilight), lerp(0.76, 0.32, twilight)];

  // Animated underwater sunlight caustics
  const sunWaterLight = Math.max(0.24, daylight * 0.88 + twilight * 0.38) * (1 - weather * 0.42);
  const causticsIntensity = input.underwater
    ? clamp01((isV2 ? 1.0 : isVibrant ? 1.0 : 0.95) * sunWaterLight + (isV2 ? 0.34 : isVibrant ? 0.28 : 0.22))
    : clamp01((isV2 ? 0.96 : isVibrant ? 0.84 : 0.68) * sunWaterLight);

  const underwaterGrade = input.underwater ? 1.0 : 0.0;

  // Cinematic split-toning: cool sky-blue shadows paired with warm golden sunlit highlights
  const warmthTint: [number, number, number] = input.underwater
    ? isVibrant
      ? [0.76, 1.05, 1.16]
      : [0.84, 1.02, 1.1]
    : [
        1.0 + twilight * (isV2 ? 0.12 : isVibrant ? 0.10 : 0.07) - nightFactor * 0.04,
        1.0 + twilight * (isV2 ? 0.025 : isVibrant ? 0.02 : 0.01) - nightFactor * 0.01,
        1.0 - twilight * (isV2 ? 0.095 : isVibrant ? 0.08 : 0.06) + nightFactor * (isV2 ? 0.10 : isVibrant ? 0.08 : 0.06),
      ];

  const shadowTint: [number, number, number] = isVibrant
    ? input.underwater
      ? [0.74, 0.96, 1.14]
      : [
          lerp(isV2 ? 0.88 : 0.90, 0.84, nightFactor) + twilight * 0.08,
          lerp(isV2 ? 0.95 : 0.96, 0.92, nightFactor) - twilight * 0.03,
          lerp(isV2 ? 1.14 : 1.10, 1.18, nightFactor) - twilight * 0.03,
        ]
    : [1, 1, 1];

  const highlightTint: [number, number, number] = isVibrant
    ? input.underwater
      ? [0.88, 1.08, 1.14]
      : [
          lerp(isV2 ? 1.09 : 1.06, 0.96, nightFactor) + twilight * 0.12,
          lerp(isV2 ? 1.03 : 1.02, 0.99, nightFactor) - twilight * 0.03,
          lerp(isV2 ? 0.91 : 0.93, 1.08, nightFactor) - twilight * 0.12,
        ]
    : [1, 1, 1];

  return {
    enabled: true,
    mode: effectiveMode,
    vibrantStrength,
    neoStrength,
    v2Strength,
    pomDepth,
    bloomStrength: baseBloom * (isV2 ? 1.14 : isNeo ? 1.06 : 1.0) * qScale,
    bloomThreshold: isV2 ? bloomThreshold : isNeo ? Math.max(bloomThreshold, lerp(1.52, 0.94, nightFactor)) : bloomThreshold,
    bloomRadius: isV2 ? bloomRadius : isNeo ? bloomRadius + 0.04 : bloomRadius,
    godRaysBaseStrength: isV2 ? Math.min(1.0, godRaysBaseStrength * 1.24) : isNeo ? Math.min(0.95, godRaysBaseStrength * 1.15) : godRaysBaseStrength,
    godRaysDecay: lerp(0.944, 0.962, twilight),
    godRaysDensity: lerp(0.88, 0.95, twilight),
    godRaysWeight: lerp(isV2 ? 0.28 : isVibrant ? 0.24 : 0.22, isV2 ? 0.38 : isVibrant ? 0.34 : 0.30, twilight),
    godRaysColor,
    causticsIntensity: isV2 ? Math.min(1.0, causticsIntensity * 1.14) : isNeo ? Math.min(1.0, causticsIntensity * 1.08) : causticsIntensity,
    underwaterGrade,
    emissiveBoost: isV2
      ? lerp(2.45, 3.0, nightFactor)
      : isNeo
        ? lerp(2.25, 2.75, nightFactor)
        : isVibrant
          ? lerp(2.1, 2.55, nightFactor)
          : lerp(1.9, 2.25, nightFactor),
    sunDiskHdrScale: isV2 ? lerp(2.7, 3.3, twilight) : isNeo ? lerp(2.45, 3.0, twilight) : isVibrant ? lerp(2.35, 2.85, twilight) : lerp(2.25, 2.75, twilight),
    exposure: input.underwater
      ? isVibrant
        ? 1.0
        : 0.98
      : isV2
        ? lerp(0.99, 0.97, nightFactor)
        : isNeo
          ? lerp(0.98, 0.96, nightFactor)
          : isVibrant
            ? lerp(0.98, 0.96, nightFactor)
            : lerp(1.0, 0.98, nightFactor),
    warmthTint,
    vibrance: isV2
      ? input.underwater
        ? 0.18
        : lerp(0.14, 0.08, weather)
      : isNeo
        ? input.underwater
          ? 0.16
          : lerp(0.12, 0.06, weather)
        : isVibrant
          ? input.underwater
            ? 0.14
            : lerp(0.10, 0.05, weather)
          : 0.04,
    contrast: isV2 ? lerp(1.06, 1.03, weather) : isNeo ? lerp(1.05, 1.02, weather) : isVibrant ? lerp(1.04, 1.02, weather) : 1.01,
    clarityStrength: isV2 ? 0.24 : isNeo ? 0.20 : isVibrant ? 0.16 : 0,
    aerialScatter: isV2
      ? lerp(0.68, 0.46, nightFactor) * (1 - weather * 0.24)
      : isNeo
        ? lerp(0.54, 0.40, nightFactor) * (1 - weather * 0.28)
        : isVibrant
          ? lerp(0.46, 0.34, nightFactor) * (1 - weather * 0.3)
          : 0.12,
    skyBounceStrength: isV2 ? lerp(0.62, 0.40, nightFactor) : isNeo ? lerp(0.50, 0.34, nightFactor) : isVibrant ? lerp(0.44, 0.28, nightFactor) : 0.12,
    pixelSpecularStrength: isV2 ? lerp(1.05, 0.64, nightFactor) : isNeo ? lerp(0.94, 0.58, nightFactor) : isVibrant ? lerp(0.88, 0.52, nightFactor) : 0.22,
    waterReflectionStrength: isV2 ? lerp(0.98, 0.78, weather) : isNeo ? lerp(0.96, 0.74, weather) : isVibrant ? lerp(0.92, 0.68, weather) : 0.28,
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
  if (dimension === 'nether') {
    return biome === 'Soul Valley' ? 'soul_ash' : 'nether_ash';
  }
  if (dimension === 'end') return 'end_spores';
  if (underwater) return 'underwater_motes';
  if (weatherBlend >= 0.65) return 'none';

  // Night & late twilight bring subtle fireflies in verdant/wooded/wetland biomes
  if (daylight < 0.34) {
    if (biome === 'Desert' || biome === 'Snowy Peaks') {
      return 'none';
    }
    return 'fireflies';
  }

  // Keep clear Overworld daylight crisp and clean without artificial floating bokeh dots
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

      // Soft pulsing warm cream-chartreuse fireflies (#031: #FFFDE6 / #E6FA8A)
      const pulse = 0.16 + 0.84 * Math.pow(0.5 + 0.5 * Math.sin(p.phase * 1.55), 1.8);
      const warmShift = p.variant > 0.48 ? 1 : 0;
      p.r = warmShift ? 1.42 : 1.18;
      p.g = warmShift ? 1.38 : 1.44;
      p.b = warmShift ? 0.82 : 0.62;
      p.alpha = lerp(p.alpha, pulse * 0.9, Math.min(1, stepDt * 6));
    } else if (kind === 'soul_ash') {
      // Soul Sand Valley drifting cyan-white soul ash (#027: #BCEEF2)
      p.vx = Math.sin(p.phase * 0.55 + p.variant * 8.0) * 0.42 + 0.18;
      p.vy = -0.18 + Math.sin(p.phase * 0.85) * 0.14;
      p.vz = Math.cos(p.phase * 0.52 + p.variant * 5.5) * 0.42;
      p.x += p.vx * stepDt;
      p.y += p.vy * stepDt;
      p.z += p.vz * stepDt;

      const shimmer = 0.65 + 0.35 * Math.sin(p.phase * 1.9);
      const isCyan = p.variant > 0.42;
      p.r = (isCyan ? 0.74 : 0.82) * shimmer;
      p.g = (isCyan ? 1.24 : 0.96) * shimmer;
      p.b = (isCyan ? 1.32 : 1.02) * shimmer;
      p.alpha = lerp(p.alpha, 0.74, Math.min(1, stepDt * 5));
    } else if (kind === 'nether_ash') {
      // Rising thermal embers & swirling hot volcanic ash cinders (#025)
      const isEmber = p.variant > 0.38;
      p.vx = Math.sin(p.phase * 0.7 + p.variant * 8.0) * 0.65 + 0.25;
      p.vy = isEmber ? 0.95 + p.speed * 0.65 : 0.32 + p.speed * 0.25;
      p.vz = Math.cos(p.phase * 0.65 + p.variant * 5.0) * 0.65;
      p.x += p.vx * stepDt;
      p.y += p.vy * stepDt;
      p.z += p.vz * stepDt;

      if (isEmber) {
        const flicker = 0.65 + 0.35 * Math.sin(p.phase * 3.1);
        p.r = 1.85 * flicker;
        p.g = (0.68 + p.variant * 0.34) * flicker;
        p.b = 0.16 * flicker;
        p.alpha = lerp(p.alpha, 0.9, Math.min(1, stepDt * 6));
      } else {
        p.r = 0.58;
        p.g = 0.46;
        p.b = 0.42;
        p.alpha = lerp(p.alpha, 0.54, Math.min(1, stepDt * 5));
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

export type ShaderFallbackReason = 'software_gl' | 'compile_error' | 'zero_draw_calls';

export interface ShaderFallbackEvaluation {
  shouldFallback: boolean;
  reason: ShaderFallbackReason | null;
}

/**
 * Selects a safe default shader mode on boot:
 * - Software WebGL2 (SwiftShader/llvmpipe) starts in 'off' (lightweight base materials)
 *   so heavy 2-step POM / multi-sampler TSL shaders never stall or produce a blank sky screen.
 * - Hardware GPUs start in 'v2' (Реализм POM).
 */
export function resolveInitialShaderMode(isSoftwareGl: boolean): ShaderMode {
  return isSoftwareGl ? 'off' : 'v2';
}

/**
 * Pure watchdog that triggers an automatic fallback to the lightweight base shader/materials
 * whenever heavy PBR/POM shaders fail to compile/render or produce repeated 0-draw-call frames
 * despite loaded chunk meshes.
 */
export function evaluateShaderFallback(params: {
  currentMode: ShaderMode;
  usingBaseMaterials: boolean;
  isSoftwareGl: boolean;
  renderError: boolean;
  consecutiveZeroDrawFrames: number;
  loadedChunkMeshes: number;
}): ShaderFallbackEvaluation {
  if (params.currentMode === 'off' && params.usingBaseMaterials) {
    return { shouldFallback: false, reason: null };
  }
  if (params.renderError) {
    return { shouldFallback: true, reason: 'compile_error' };
  }
  if (params.loadedChunkMeshes > 0 && params.consecutiveZeroDrawFrames >= 2) {
    return { shouldFallback: true, reason: 'zero_draw_calls' };
  }
  if (params.isSoftwareGl && params.currentMode === 'v2' && !params.usingBaseMaterials) {
    return { shouldFallback: true, reason: 'software_gl' };
  }
  return { shouldFallback: false, reason: null };
}

export function formatShaderFallbackToast(reason: ShaderFallbackReason): string {
  if (reason === 'software_gl') {
    return 'Программный WebGL2 (SwiftShader): включён базовый рендер для стабильного 3D';
  }
  if (reason === 'zero_draw_calls') {
    return 'Обнаружен пустой кадр (0 Draw Calls): авто-откат шейдера на базовый рендер';
  }
  return 'Ошибка компиляции шейдера: авто-откат на базовый рендер';
}

export function formatStartupToast(params: {
  pbrTier: string;
  pbrResolution: string;
  isSoftwareGl: boolean;
  shaderMode: ShaderMode;
}): string {
  const tier = params.pbrTier.trim() || '512';
  const res = params.pbrResolution.trim();
  const suffix = res ? ` (${res})` : '';
  if (params.isSoftwareGl && params.shaderMode === 'off') {
    return `Мир загружен · ${tier} PBR${suffix} · Базовый шейдер (SW)`;
  }
  const shaderLabel =
    params.shaderMode === 'off'
      ? 'Базовый шейдер'
      : params.shaderMode === 'v2'
        ? `Реализм (${tier} POM)`
        : params.shaderMode === 'neo'
          ? 'Нео 2.0'
          : params.shaderMode === 'vibrant'
            ? 'Яркий'
            : 'Стандарт (BSL)';
  return `Мир загружен · ${tier} PBR${suffix} · ${shaderLabel}`;
}

