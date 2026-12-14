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

// 100-Reference Calibrated Modern Minecraft / Vibrant Visuals Sky Palettes (true Linear RGB for WebGPURenderer sRGB output)
// Clear Midday (#003, #006, #064): sRGB #4B76CE zenith -> #A2CBF8 horizon
const ZENITH_DAY: RGBTuple = { r: 0.072, g: 0.185, b: 0.625 };
const HORIZON_DAY: RGBTuple = { r: 0.355, g: 0.585, b: 0.935 };
// Sunset (#011, #014, #094): sRGB slate-teal zenith #3E788C -> glowing apricot-orange horizon #EE7A38
const ZENITH_SUNSET: RGBTuple = { r: 0.052, g: 0.195, b: 0.278 };
const HORIZON_SUNSET: RGBTuple = { r: 0.855, g: 0.195, b: 0.042 };
// Clear Midnight (#097, #099): sRGB deep #02040A zenith -> subtle navy #0B1324 horizon
const ZENITH_NIGHT: RGBTuple = { r: 0.001, g: 0.002, b: 0.006 };
const HORIZON_NIGHT: RGBTuple = { r: 0.005, g: 0.010, b: 0.026 };
// Overcast Rain / Storm (#094): sRGB lavender-slate #4B5066 -> #6E748B
const RAIN_ZENITH: RGBTuple = { r: 0.070, g: 0.082, b: 0.132 };
const RAIN_HORIZON: RGBTuple = { r: 0.162, g: 0.182, b: 0.260 };
// Overcast Snowfall (#095): sRGB silver-slate #687285 -> #8892A6
const SNOW_ZENITH: RGBTuple = { r: 0.140, g: 0.172, b: 0.238 };
const SNOW_HORIZON: RGBTuple = { r: 0.245, g: 0.285, b: 0.375 };
// Arid Dry Rain (#100): sRGB dusty teal #6B9B98 -> misty sand-horizon #B4B09C
const DRY_RAIN_ZENITH: RGBTuple = { r: 0.150, g: 0.335, b: 0.320 };
const DRY_RAIN_HORIZON: RGBTuple = { r: 0.455, g: 0.435, b: 0.335 };
const DRY_RAIN_GLOW: RGBTuple = { r: 0.68, g: 0.44, b: 0.24 };
// Sun Halo Glow (#006, #094): linear warm cream -> fiery sunset gold-apricot
const SUN_GLOW_DAY: RGBTuple = { r: 1.0, g: 0.90, b: 0.64 };
const SUN_GLOW_SUNSET: RGBTuple = { r: 1.0, g: 0.30, b: 0.038 };

/**
 * Computes physically grounded Rayleigh zenith/horizon/fog colors and Mie sun halo
 * intensity for the procedural Sky Dome shader across time of day, weather, snowfall,
 * and arid Dry Rain (#100).
 */
export function computeSkyAtmosphere(
  sunSin: number,
  weatherBlend: number,
  snowMoodBlend: number,
  dryRainBlend = 0,
): SkyAtmospherePalette {
  const daylight = Math.max(0, Math.min(1, (sunSin + 0.18) / 0.58));
  const twilight = Math.exp(-Math.pow((sunSin - 0.04) * 3.4, 2));
  const weather = Math.max(0, Math.min(1, weatherBlend));
  const snow = Math.max(0, Math.min(1, snowMoodBlend));
  const dryRain = Math.max(0, Math.min(1, dryRainBlend));
  const clearFactor = 1 - weather;

  let zenith = lerpRgb(ZENITH_NIGHT, ZENITH_DAY, daylight);
  let horizon = lerpRgb(HORIZON_NIGHT, HORIZON_DAY, daylight);

  // Authentic sunset/dawn teal-to-apricot Rayleigh/Mie atmospheric scatter
  const twilightWeight = twilight * 0.92 * (0.28 + 0.72 * clearFactor);
  zenith = lerpRgb(zenith, ZENITH_SUNSET, twilightWeight * 0.84);
  horizon = lerpRgb(horizon, HORIZON_SUNSET, twilightWeight);

  if (weather > 0.001) {
    let wZenith = lerpRgb(RAIN_ZENITH, SNOW_ZENITH, snow);
    let wHorizon = lerpRgb(RAIN_HORIZON, SNOW_HORIZON, snow);
    if (dryRain > 0.001) {
      wZenith = lerpRgb(wZenith, DRY_RAIN_ZENITH, dryRain);
      wHorizon = lerpRgb(wHorizon, DRY_RAIN_HORIZON, dryRain);
    }
    // Scale overcast brightness gently with daylight so stormy nights stay dark and moody
    const dayScale = 0.14 + daylight * 0.86;
    const scaledWZenith = { r: wZenith.r * dayScale, g: wZenith.g * dayScale, b: wZenith.b * dayScale };
    const scaledWHorizon = { r: wHorizon.r * dayScale, g: wHorizon.g * dayScale, b: wHorizon.b * dayScale };
    const wAmt = Math.min(1, weather * (0.64 + daylight * 0.30));
    zenith = lerpRgb(zenith, scaledWZenith, wAmt);
    horizon = lerpRgb(horizon, scaledWHorizon, wAmt);
  }

  let sunGlow = lerpRgb(SUN_GLOW_DAY, SUN_GLOW_SUNSET, twilight);
  if (dryRain > 0.001 && weather > 0.001) {
    sunGlow = lerpRgb(sunGlow, DRY_RAIN_GLOW, dryRain * weather * 0.75);
  }
  const glowStrength = Math.max(
    0,
    (0.32 + twilight * 0.64) * daylight * (clearFactor + dryRain * weather * 0.35),
  );

  // Aerial perspective fog matches the lower horizon seamlessly with subtle zenith lift
  const fog = lerpRgb(horizon, zenith, 0.14);

  return { zenith, horizon, sunGlow, fog, glowStrength };
}

/**
 * Computes biome-specific Nether underworld atmospheres:
 * - Soul Valley (#027): eerie cyan-teal fog (#1E4B4B) & pale cyan horizon glow
 * - Nether Wastes / Fortress (#025): deep volcanic crimson-ochre haze (#4A090F)
 */
export function computeNetherAtmosphere(biome?: string): SkyAtmospherePalette {
  if (biome === 'Soul Valley') {
    return {
      zenith: { r: 0.045, g: 0.145, b: 0.165 },
      horizon: { r: 0.118, g: 0.295, b: 0.305 },
      sunGlow: { r: 0.42, g: 0.88, b: 0.94 },
      fog: { r: 0.105, g: 0.275, b: 0.285 },
      glowStrength: 0.22,
    };
  }
  return {
    zenith: { r: 0.13, g: 0.028, b: 0.032 },
    horizon: { r: 0.34, g: 0.075, b: 0.055 },
    sunGlow: { r: 0.96, g: 0.34, b: 0.11 },
    fog: { r: 0.27, g: 0.058, b: 0.048 },
    glowStrength: 0.18,
  };
}

/**
 * Physical Beer-Lambert spectral depth transmittance for Minecraft Vibrant Visuals water
 * (#008, #012, #067, #096): red absorbs fastest (0.35/m), green medium (0.14/m), blue slowest (0.08/m).
 * Produces golden-sage shallows, turquoise mid-depths, and deep oceanic indigo.
 */
export function computeBeerLambertTransmittance(depthMeters: number): RGBTuple {
  const d = Math.max(0, depthMeters);
  return {
    r: Math.exp(-d * 0.35),
    g: Math.exp(-d * 0.14),
    b: Math.exp(-d * 0.08),
  };
}

/**
 * Computes Snell's Window refraction factor for underwater upward viewing (#012).
 * Critical angle for water (n1 = 1.333) -> air (n2 = 1.0) is asin(1 / 1.333) ≈ 48.6°,
 * so cos(theta_c) ≈ 0.661. Returns 1 inside the clear sky window, 0 in Total Internal Reflection.
 */
export function computeSnellsWindowFactor(cosTheta: number): number {
  const edge0 = 0.61;
  const edge1 = 0.71;
  const t = Math.max(0, Math.min(1, (cosTheta - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Physical Schlick Fresnel reflectance for dielectric water surface (F0 = 0.02).
 */
export function computeWaterSchlickFresnel(cosTheta: number, f0 = 0.02): number {
  const c = Math.max(0, Math.min(1, cosTheta));
  const inv = 1 - c;
  const inv5 = inv * inv * inv * inv * inv;
  return f0 + (1 - f0) * inv5;
}

