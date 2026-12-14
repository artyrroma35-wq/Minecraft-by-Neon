/**
 * Pure deterministic graphics, PBR normal-map, voxel shading, skylight/blocklight,
 * sky/Nether atmosphere, and zero-allocation chunk-key math helpers.
 */

export interface RGBTuple {
  r: number;
  g: number;
  b: number;
}

export interface SkyAtmospherePalette {
  zenith: RGBTuple;
  horizon: RGBTuple;
  sunGlow: RGBTuple;
  fog: RGBTuple;
  glowStrength: number;
}

const CHUNK_OFFSET = 32768;

/**
 * Packs signed chunk coordinates [-32768, 32767] into a single collision-free
 * 32-bit unsigned integer key, avoiding string allocations in hot loops.
 */
export function fastChunkKey(cx: number, cz: number): number {
  const ux = (cx + CHUNK_OFFSET) & 0xffff;
  const uz = (cz + CHUNK_OFFSET) & 0xffff;
  return ((ux << 16) | uz) >>> 0;
}

/**
 * Computes a tangent-space normal RGB byte triple [r, g, b] from 4 adjacent
 * grayscale height samples (0..255) using central finite differences (Sobel-like).
 * Flat surfaces yield (128, 128, 255).
 */
export function computeSobelNormal(
  hL: number,
  hR: number,
  hU: number,
  hD: number,
  strength = 2.6,
): [number, number, number] {
  const dx = ((hL - hR) / 255) * strength;
  // Positive green = upward normal in Three.js tangent space (Y flips from canvas down)
  const dy = ((hD - hU) / 255) * strength;
  const dz = 1.0;
  const invLen = 1 / Math.hypot(dx, dy, dz);
  const nx = dx * invLen;
  const ny = dy * invLen;
  const nz = dz * invLen;

  const r = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
  const g = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
  const b = Math.max(128, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
  return [r, g, b];
}

function hash2Int(x: number, z: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const TINT_SCRATCH = new Float32Array(3);

/**
 * Zero-allocation variant of `computeVoxelVertexTint` writing [r, g, b] directly into `out[0..2]`
 * (eliminates tens of thousands of tiny 3-tuple allocations per chunk mesh build).
 */
export function computeVoxelVertexTintInto(
  out: Float32Array,
  faceShade: number,
  ao: number,
  isTop: boolean,
  isBottom: boolean,
  wx: number,
  wz: number,
  isFoliage: boolean,
  isEmissive: boolean,
  skyLight = 15,
  isNether = false,
): void {
  if (isEmissive) {
    out[0] = 1.1;
    out[1] = 1.05;
    out[2] = 0.98;
    return;
  }

  // Sky-light cave attenuation: sunlit surfaces stay vibrant (1.0), deep unlit caves drop to 0.34
  const skyNorm = skyLight <= 0 ? 0 : skyLight >= 15 ? 1 : skyLight * (1 / 15);
  const skyFactor = isNether
    ? 0.62 + skyNorm * 0.24
    : 0.36 + skyNorm * skyNorm * 0.64;

  const base = faceShade * ao * skyFactor;
  const shadowCool = (1 - ao) * 0.085;
  const warmTop = isTop ? 0.028 * ao * skyNorm : 0;
  const coolBottom = isBottom ? 0.04 : 0;

  let r: number;
  let g: number;
  let b: number;
  if (isNether) {
    r = base * (1.14 + warmTop);
    g = base * (0.86 - shadowCool * 0.35);
    b = base * (0.8 - shadowCool * 0.45);
  } else {
    r = base * (1 + warmTop - shadowCool * 0.7 - coolBottom * 0.8);
    g = base * (1 + warmTop * 0.4 - shadowCool * 0.15 - coolBottom * 0.2);
    b = base * (1 - warmTop * 0.7 + shadowCool * 0.95 + coolBottom * 0.65);
  }

  if (isFoliage) {
    const cx = wx >> 2;
    const cz = wz >> 2;
    const patch = (hash2Int(cx, cz) - 0.5) * 0.08;
    const fine = (hash2Int(wx, wz) - 0.5) * 0.03;
    const delta = patch + fine;
    r *= 1 + delta * 0.95;
    g *= 1 + delta * 0.55;
    b *= 1 - delta * 0.65;
  }

  out[0] = r < 0.14 ? 0.14 : r > 1.2 ? 1.2 : r;
  out[1] = g < 0.14 ? 0.14 : g > 1.2 ? 1.2 : g;
  out[2] = b < 0.14 ? 0.14 : b > 1.2 ? 1.2 : b;
}

/**
 * Computes rich warm-sun / cool-shadow directional voxel vertex tinting with
 * sky-light cave darkening (skyLight 0..15) and deterministic organic foliage variation.
 */
export function computeVoxelVertexTint(
  faceShade: number,
  ao: number,
  isTop: boolean,
  isBottom: boolean,
  wx: number,
  wz: number,
  isFoliage: boolean,
  isEmissive: boolean,
  skyLight = 15,
  isNether = false,
): [number, number, number] {
  computeVoxelVertexTintInto(
    TINT_SCRATCH,
    faceShade,
    ao,
    isTop,
    isBottom,
    wx,
    wz,
    isFoliage,
    isEmissive,
    skyLight,
    isNether,
  );
  return [TINT_SCRATCH[0], TINT_SCRATCH[1], TINT_SCRATCH[2]];
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(a: RGBTuple, b: RGBTuple, t: number): RGBTuple {
  const c = Math.max(0, Math.min(1, t));
  return {
    r: lerpNum(a.r, b.r, c),
    g: lerpNum(a.g, b.g, c),
    b: lerpNum(a.b, b.b, c),
  };
}

const ZENITH_DAY: RGBTuple = { r: 0.085, g: 0.255, b: 0.86 };
const HORIZON_DAY: RGBTuple = { r: 0.36, g: 0.585, b: 0.94 };
const ZENITH_SUNSET: RGBTuple = { r: 0.16, g: 0.18, b: 0.44 };
const HORIZON_SUNSET: RGBTuple = { r: 0.92, g: 0.42, b: 0.2 };
const ZENITH_NIGHT: RGBTuple = { r: 0.015, g: 0.035, b: 0.1 };
const HORIZON_NIGHT: RGBTuple = { r: 0.045, g: 0.085, b: 0.19 };
const RAIN_ZENITH: RGBTuple = { r: 0.18, g: 0.24, b: 0.34 };
const RAIN_HORIZON: RGBTuple = { r: 0.32, g: 0.4, b: 0.5 };
const SNOW_ZENITH: RGBTuple = { r: 0.38, g: 0.5, b: 0.66 };
const SNOW_HORIZON: RGBTuple = { r: 0.6, g: 0.72, b: 0.84 };
const SUN_GLOW_DAY: RGBTuple = { r: 1.0, g: 0.96, b: 0.84 };
const SUN_GLOW_SUNSET: RGBTuple = { r: 1.0, g: 0.54, b: 0.22 };

/**
 * Computes atmospheric Rayleigh zenith/horizon/fog colors and Mie sun halo
 * intensity for the procedural Sky Dome shader across time of day and weather.
 */
export function computeSkyAtmosphere(
  sunSin: number,
  weatherBlend: number,
  snowMoodBlend: number,
): SkyAtmospherePalette {
  const daylight = Math.max(0, Math.min(1, (sunSin + 0.18) / 0.58));
  const twilight = Math.exp(-Math.pow(sunSin * 5.0, 2));
  const clearFactor = 1 - Math.max(0, Math.min(1, weatherBlend));

  let zenith = lerpRgb(ZENITH_NIGHT, ZENITH_DAY, daylight);
  let horizon = lerpRgb(HORIZON_NIGHT, HORIZON_DAY, daylight);

  const twilightWeight = twilight * 0.82 * (0.25 + 0.75 * clearFactor);
  zenith = lerpRgb(zenith, ZENITH_SUNSET, twilightWeight * 0.74);
  horizon = lerpRgb(horizon, HORIZON_SUNSET, twilightWeight);

  if (weatherBlend > 0.001) {
    const wZenith = lerpRgb(RAIN_ZENITH, SNOW_ZENITH, snowMoodBlend);
    const wHorizon = lerpRgb(RAIN_HORIZON, SNOW_HORIZON, snowMoodBlend);
    const wAmt = Math.min(1, weatherBlend * (0.42 + daylight * 0.48));
    zenith = lerpRgb(zenith, wZenith, wAmt);
    horizon = lerpRgb(horizon, wHorizon, wAmt);
  }

  const sunGlow = lerpRgb(SUN_GLOW_DAY, SUN_GLOW_SUNSET, twilight);
  const glowStrength = Math.max(0, (0.26 + twilight * 0.52) * daylight * clearFactor);

  // Fog matches lower horizon with slight zenith influence for natural depth fade
  const fog = lerpRgb(horizon, zenith, 0.14);

  return { zenith, horizon, sunGlow, fog, glowStrength };
}

/**
 * Computes the volcanic crimson underworld atmosphere for The Nether dimension.
 */
export function computeNetherAtmosphere(): SkyAtmospherePalette {
  return {
    zenith: { r: 0.14, g: 0.03, b: 0.03 },
    horizon: { r: 0.36, g: 0.09, b: 0.06 },
    sunGlow: { r: 0.95, g: 0.32, b: 0.1 },
    fog: { r: 0.28, g: 0.07, b: 0.05 },
    glowStrength: 0.18,
  };
}
