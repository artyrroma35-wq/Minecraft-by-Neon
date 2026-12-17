import type { DimensionId } from './dimensions';
import { CHUNK_SIZE, NETHER_LAVA_LEVEL, SEA_LEVEL, type BiomeType } from './world';
import type { WorldPresetId } from './worldPresets';

export const MIN_RENDER_DISTANCE = 2;
/** Maximum 100% pure full-detail honest voxel chunk radius (0 LOD rings). */
export const HONEST_MAX_RENDER_DISTANCE = 32;
/** Maximum v1 Beta Ultra-Horizon radius (512 chunks = 8,192 blocks / ~824K circular chunks). */
export const MAX_RENDER_DISTANCE = 512;

/** Clean non-linear UI slider stops spanning classic honest (2..32) and Ultra-Horizon (48..512). */
export const RENDER_DISTANCE_STOPS = [
  2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512,
] as const;

export interface LodRingSpec {
  /** Ring index (0 = mid detail, 1 = far detail, 2 = epic horizon). */
  ringIndex: number;
  /** Inner exclusion radius in chunks (Chebyshev distance). */
  innerChunks: number;
  /** Outer coverage radius in chunks (Chebyshev distance). */
  outerChunks: number;
  /** Horizontal sampling stride in blocks (4, 8, or 16). */
  cellBlocks: number;
}

export interface LodTerrainSampler {
  readonly dimension: DimensionId;
  readonly worldPreset?: WorldPresetId;
  getBiomeAt(x: number, z: number): BiomeType;
  getSurfaceHeightAt(x: number, z: number, knownBiome?: BiomeType): number;
}

export interface LodGeometryBufferData {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface LodRingBufferData {
  spec: LodRingSpec;
  opaque: LodGeometryBufferData | null;
  water: LodGeometryBufferData | null;
  cellCount: number;
}

/**
 * Pure Distant Horizons LOD ring planner.
 * Keeps full-detail voxel meshing strictly bounded to `nearDetailRadius`,
 * while projecting terrain, biomes, mountains, forests & oceans seamlessly out to
 * 512 chunks (8,192 blocks / ~824K circular chunks) in at most 6 merged super-chunk rings
 * (<= 12 GPU draw calls total with O(1) ~129x129 grid per outer ring!).
 */
export function computeLodRingPlan(
  renderDistanceChunks: number,
  nearDetailRadius: number,
): LodRingSpec[] {
  const clampedDist = Math.max(MIN_RENDER_DISTANCE, Math.min(MAX_RENDER_DISTANCE, Math.floor(renderDistanceChunks)));
  const effectiveNear = Math.max(1, Math.min(clampedDist, Math.floor(nearDetailRadius)));
  if (clampedDist <= effectiveNear) {
    return [];
  }

  const rings: LodRingSpec[] = [];
  const tierBreaks: Array<{ maxOuter: number; cellBlocks: number }> = [
    { maxOuter: 10, cellBlocks: 4 },
    { maxOuter: 20, cellBlocks: 8 },
    { maxOuter: 48, cellBlocks: 16 },
    { maxOuter: 128, cellBlocks: 32 },
    { maxOuter: 256, cellBlocks: 64 },
    { maxOuter: MAX_RENDER_DISTANCE, cellBlocks: 128 },
  ];

  let prevOuter = effectiveNear;
  for (let i = 0; i < tierBreaks.length; i++) {
    if (prevOuter >= clampedDist) break;
    const outer = Math.min(clampedDist, tierBreaks[i].maxOuter);
    if (outer <= prevOuter) continue;
    rings.push({
      ringIndex: rings.length,
      innerChunks: prevOuter,
      outerChunks: outer,
      cellBlocks: tierBreaks[i].cellBlocks,
    });
    prevOuter = outer;
  }

  return rings;
}

/**
 * Computes total chunk footprint covered by a given render distance (square Chebyshev grid).
 */
export function countTotalChunksInRange(renderDistanceChunks: number): number {
  const r = Math.max(0, Math.floor(renderDistanceChunks));
  const side = r * 2 + 1;
  return side * side;
}

// Fast deterministic integer hash for subtle per-cell biome foliage/terrain tonal variation (zero GC)
function cellHash01(ix: number, iz: number): number {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

/**
 * Exact sRGB -> Linear RGB conversion.
 * Three.js reads vertex `color` attributes as linear RGB (unlike SRGBColorSpace textures),
 * so converting biome palette colors here prevents washed-out chalky horizons!
 */
function srgbToLinear(c: number): number {
  const clamped = c < 0 ? 0 : c > 1 ? 1 : c;
  return clamped <= 0.04045 ? clamped / 12.92 : Math.pow((clamped + 0.055) / 1.055, 2.4);
}

function convertRgbToLinear(rgb: RgbScratch): void {
  rgb.r = srgbToLinear(rgb.r);
  rgb.g = srgbToLinear(rgb.g);
  rgb.b = srgbToLinear(rgb.b);
}

interface RgbScratch {
  r: number;
  g: number;
  b: number;
}

const _topRgb: RgbScratch = { r: 0.4, g: 0.7, b: 0.28 };
const _cliffRgb: RgbScratch = { r: 0.45, g: 0.45, b: 0.47 };

/**
 * Resolves calibrated linear-friendly Vibrant Visuals biome top & cliff colors for LOD voxel columns
 * so distant landscapes blend seamlessly with full-detail textured chunks.
 */
function sampleLodSurfaceColors(
  dimension: DimensionId,
  biome: BiomeType,
  surfaceY: number,
  ix: number,
  iz: number,
  outTop: RgbScratch,
  outCliff: RgbScratch,
): void {
  const jitter = (cellHash01(ix, iz) - 0.5) * 0.08;

  if (dimension === 'nether') {
    if (biome === 'Soul Valley') {
      outTop.r = 0.28 + jitter * 0.4;
      outTop.g = 0.22 + jitter * 0.3;
      outTop.b = 0.20 + jitter * 0.3;
    } else if (biome === 'Nether Fortress') {
      outTop.r = 0.24 + jitter * 0.3;
      outTop.g = 0.12 + jitter * 0.2;
      outTop.b = 0.14 + jitter * 0.2;
    } else {
      outTop.r = 0.42 + jitter * 0.5;
      outTop.g = 0.15 + jitter * 0.3;
      outTop.b = 0.14 + jitter * 0.3;
    }
    outCliff.r = outTop.r * 0.76;
    outCliff.g = outTop.g * 0.72;
    outCliff.b = outTop.b * 0.76;
    return;
  }

  if (dimension === 'end') {
    outTop.r = 0.78 + jitter * 0.35;
    outTop.g = 0.76 + jitter * 0.35;
    outTop.b = 0.56 + jitter * 0.3;
    outCliff.r = 0.62;
    outCliff.g = 0.60;
    outCliff.b = 0.44;
    return;
  }

  // Overworld biomes
  if (surfaceY <= SEA_LEVEL) {
    // Sandy lakebeds / shallow beaches
    outTop.r = 0.76 + jitter * 0.3;
    outTop.g = 0.70 + jitter * 0.3;
    outTop.b = 0.48 + jitter * 0.25;
    outCliff.r = 0.54;
    outCliff.g = 0.50;
    outCliff.b = 0.38;
    return;
  }

  if (surfaceY <= SEA_LEVEL + 1 && biome !== 'Swamp' && biome !== 'Snowy Peaks') {
    // Sunlit sandy shoreline
    outTop.r = 0.85 + jitter * 0.25;
    outTop.g = 0.79 + jitter * 0.25;
    outTop.b = 0.55 + jitter * 0.2;
    outCliff.r = 0.66;
    outCliff.g = 0.60;
    outCliff.b = 0.42;
    return;
  }

  if (biome === 'Snowy Peaks') {
    if (surfaceY >= 33) {
      outTop.r = 0.90 + jitter * 0.15;
      outTop.g = 0.94 + jitter * 0.12;
      outTop.b = 0.98;
      outCliff.r = 0.50;
      outCliff.g = 0.53;
      outCliff.b = 0.58;
    } else {
      outTop.r = 0.46 + jitter * 0.4;
      outTop.g = 0.50 + jitter * 0.4;
      outTop.b = 0.53 + jitter * 0.4;
      outCliff.r = 0.42;
      outCliff.g = 0.44;
      outCliff.b = 0.48;
    }
    return;
  }

  if (biome === 'Desert') {
    outTop.r = 0.86 + jitter * 0.3;
    outTop.g = 0.78 + jitter * 0.3;
    outTop.b = 0.50 + jitter * 0.25;
    outCliff.r = 0.72;
    outCliff.g = 0.63;
    outCliff.b = 0.39;
    return;
  }

  if (biome === 'Taiga') {
    const isCanopy = cellHash01(ix + 17, iz - 29) > 0.58;
    outTop.r = (isCanopy ? 0.18 : 0.26) + jitter * 0.35;
    outTop.g = (isCanopy ? 0.39 : 0.48) + jitter * 0.45;
    outTop.b = (isCanopy ? 0.24 : 0.30) + jitter * 0.3;
    outCliff.r = 0.42;
    outCliff.g = 0.34;
    outCliff.b = 0.26;
    return;
  }

  if (biome === 'Swamp') {
    outTop.r = 0.29 + jitter * 0.35;
    outTop.g = 0.45 + jitter * 0.4;
    outTop.b = 0.22 + jitter * 0.25;
    outCliff.r = 0.36;
    outCliff.g = 0.31;
    outCliff.b = 0.23;
    return;
  }

  if (biome === 'Oak Forest' || biome === 'Birch Forest') {
    const isCanopy = cellHash01(ix - 31, iz + 13) > 0.46;
    if (biome === 'Birch Forest') {
      outTop.r = (isCanopy ? 0.32 : 0.36) + jitter * 0.35;
      outTop.g = (isCanopy ? 0.56 : 0.59) + jitter * 0.4;
      outTop.b = (isCanopy ? 0.24 : 0.24) + jitter * 0.22;
    } else {
      outTop.r = (isCanopy ? 0.24 : 0.33) + jitter * 0.35;
      outTop.g = (isCanopy ? 0.48 : 0.56) + jitter * 0.4;
      outTop.b = (isCanopy ? 0.19 : 0.22) + jitter * 0.22;
    }
    outCliff.r = 0.50;
    outCliff.g = 0.39;
    outCliff.b = 0.28;
    return;
  }

  // Plains (natural vanilla Minecraft meadow green matching calibrated grass top)
  outTop.r = 0.35 + jitter * 0.38;
  outTop.g = 0.56 + jitter * 0.42;
  outTop.b = 0.23 + jitter * 0.22;
  outCliff.r = 0.50;
  outCliff.g = 0.39;
  outCliff.b = 0.28;
}

function sampleLinearLodColors(
  dimension: DimensionId,
  biome: BiomeType,
  surfaceY: number,
  ix: number,
  iz: number,
  outTop: RgbScratch,
  outCliff: RgbScratch,
): void {
  sampleLodSurfaceColors(dimension, biome, surfaceY, ix, iz, outTop, outCliff);
  convertRgbToLinear(outTop);
  convertRgbToLinear(outCliff);
}

class LodBufferAccumulator {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  vertexCount = 0;
  indexCount = 0;
  minX = Infinity;
  minY = Infinity;
  minZ = Infinity;
  maxX = -Infinity;
  maxY = -Infinity;
  maxZ = -Infinity;
  private vCap: number;
  private iCap: number;

  constructor(initialVerts: number, initialIndices: number) {
    this.vCap = Math.max(256, initialVerts);
    this.iCap = Math.max(384, initialIndices);
    this.positions = new Float32Array(this.vCap * 3);
    this.normals = new Float32Array(this.vCap * 3);
    this.colors = new Float32Array(this.vCap * 3);
    this.indices = new Uint32Array(this.iCap);
  }

  private ensure(addVerts: number, addIndices: number): void {
    if (this.vertexCount + addVerts > this.vCap) {
      let next = this.vCap;
      while (next < this.vertexCount + addVerts) next *= 2;
      const np = new Float32Array(next * 3);
      np.set(this.positions.subarray(0, this.vertexCount * 3));
      this.positions = np;
      const nn = new Float32Array(next * 3);
      nn.set(this.normals.subarray(0, this.vertexCount * 3));
      this.normals = nn;
      const nc = new Float32Array(next * 3);
      nc.set(this.colors.subarray(0, this.vertexCount * 3));
      this.colors = nc;
      this.vCap = next;
    }
    if (this.indexCount + addIndices > this.iCap) {
      let next = this.iCap;
      while (next < this.indexCount + addIndices) next *= 2;
      const ni = new Uint32Array(next);
      ni.set(this.indices.subarray(0, this.indexCount));
      this.indices = ni;
      this.iCap = next;
    }
  }

  pushQuad(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number,
    nx: number,
    ny: number,
    nz: number,
    r: number,
    g: number,
    b: number,
  ): void {
    this.ensure(4, 6);
    const base = this.vertexCount;
    const p = this.positions;
    const n = this.normals;
    const c = this.colors;

    let o = base * 3;
    p[o] = x0; p[o + 1] = y0; p[o + 2] = z0;
    n[o] = nx; n[o + 1] = ny; n[o + 2] = nz;
    c[o] = r; c[o + 1] = g; c[o + 2] = b;

    o += 3;
    p[o] = x1; p[o + 1] = y1; p[o + 2] = z1;
    n[o] = nx; n[o + 1] = ny; n[o + 2] = nz;
    c[o] = r; c[o + 1] = g; c[o + 2] = b;

    o += 3;
    p[o] = x2; p[o + 1] = y2; p[o + 2] = z2;
    n[o] = nx; n[o + 1] = ny; n[o + 2] = nz;
    c[o] = r; c[o + 1] = g; c[o + 2] = b;

    o += 3;
    p[o] = x3; p[o + 1] = y3; p[o + 2] = z3;
    n[o] = nx; n[o + 1] = ny; n[o + 2] = nz;
    c[o] = r; c[o + 1] = g; c[o + 2] = b;

    // Track exact analytical AABB (no post-scan needed)
    const lxMin = Math.min(x0, x1, x2, x3);
    const lxMax = Math.max(x0, x1, x2, x3);
    const lyMin = Math.min(y0, y1, y2, y3);
    const lyMax = Math.max(y0, y1, y2, y3);
    const lzMin = Math.min(z0, z1, z2, z3);
    const lzMax = Math.max(z0, z1, z2, z3);
    if (lxMin < this.minX) this.minX = lxMin;
    if (lxMax > this.maxX) this.maxX = lxMax;
    if (lyMin < this.minY) this.minY = lyMin;
    if (lyMax > this.maxY) this.maxY = lyMax;
    if (lzMin < this.minZ) this.minZ = lzMin;
    if (lzMax > this.maxZ) this.maxZ = lzMax;

    const ii = this.indexCount;
    const idx = this.indices;
    idx[ii] = base;
    idx[ii + 1] = base + 1;
    idx[ii + 2] = base + 2;
    idx[ii + 3] = base;
    idx[ii + 4] = base + 2;
    idx[ii + 5] = base + 3;

    this.vertexCount = base + 4;
    this.indexCount = ii + 6;
  }

  finalize(): LodGeometryBufferData | null {
    if (this.vertexCount === 0 || this.indexCount === 0) return null;
    return {
      positions: this.positions.subarray(0, this.vertexCount * 3),
      normals: this.normals.subarray(0, this.vertexCount * 3),
      colors: this.colors.subarray(0, this.vertexCount * 3),
      indices: this.indices.subarray(0, this.indexCount),
      vertexCount: this.vertexCount,
      indexCount: this.indexCount,
      minX: this.minX,
      minY: this.minY,
      minZ: this.minZ,
      maxX: this.maxX,
      maxY: this.maxY,
      maxZ: this.maxZ,
    };
  }
}

export interface LodBuildOptions {
  /**
   * When true, matches circular near-chunk loading by using a circular inner exclusion with a
   * subtle depressed overlap skirt on ring 0 (eliminates 1-chunk void seam cracks cleanly)
   * and a circular outer horizon silhouette. Defaults to false for exact square compatibility.
   */
  circularInnerMask?: boolean;
}

/**
 * Generates merged opaque & water/lava stepped voxel buffers for a single Distant Horizons ring.
 * Pure, deterministic, fast (< 3ms per ring), zero Three.js dependency, and directly unit-testable.
 */
export function buildLodRingBuffers(
  world: LodTerrainSampler,
  centerChunkX: number,
  centerChunkZ: number,
  spec: LodRingSpec,
  options?: LodBuildOptions,
): LodRingBufferData {
  const step = spec.cellBlocks;
  const subChunkStep = step <= CHUNK_SIZE;
  const cellsPerChunk = subChunkStep ? Math.max(1, Math.floor(CHUNK_SIZE / step)) : 0;
  const gridChunks = spec.outerChunks * 2 + 1;
  const gridSide = subChunkStep
    ? gridChunks * cellsPerChunk
    : Math.ceil((gridChunks * CHUNK_SIZE) / step) + 1;
  const circularMask = Boolean(options?.circularInnerMask);

  // Exact odd-chunk grid [(centerChunk - outer)..(centerChunk + outer)] for sub-chunk rings,
  // or world-step-snapped grid for multi-chunk Ultra-Horizon super-cells (32/64/128 blocks) so far ridges never swim.
  const rawOriginX = (centerChunkX - spec.outerChunks) * CHUNK_SIZE;
  const rawOriginZ = (centerChunkZ - spec.outerChunks) * CHUNK_SIZE;
  const originX = subChunkStep ? rawOriginX : Math.floor(rawOriginX / step) * step;
  const originZ = subChunkStep ? rawOriginZ : Math.floor(rawOriginZ / step) * step;

  const heights = new Int16Array(gridSide * gridSide);
  const valid = new Uint8Array(gridSide * gridSide);
  const skirtMask = circularMask ? new Uint8Array(gridSide * gridSide) : null;
  const biomes: Array<BiomeType | undefined> = new Array(gridSide * gridSide);

  let cellCount = 0;
  const dim = world.dimension;
  const preset = world.worldPreset ?? 'default';

  // Skyblock floats over pure sky/void — never draw distant ground pillars or oceans!
  if (dim === 'overworld' && preset === 'skyblock') {
    return { spec, opaque: null, water: null, cellCount: 0 };
  }
  const isSuperflat = dim === 'overworld' && preset === 'superflat';

  // Circular inner/outer bounds in chunk units when circularInnerMask is enabled:
  // Inner seam tucks slightly beneath the higher-detail ring (depressed in skirtMask)
  // so fast flight never reveals a dotted seam crack and never Z-fights inner chunks/rings.
  const centerWorldX = (centerChunkX + 0.5) * CHUNK_SIZE;
  const centerWorldZ = (centerChunkZ + 0.5) * CHUNK_SIZE;
  const cellChunks = step / CHUNK_SIZE;
  const innerChunkThreshold =
    spec.ringIndex === 0
      ? Math.max(0.5, spec.innerChunks - 0.85)
      : Math.max(0.5, spec.innerChunks - Math.max(0.15, cellChunks * 0.55));
  const innerDistSq = innerChunkThreshold * CHUNK_SIZE * (innerChunkThreshold * CHUNK_SIZE);
  const skirtOuterChunks =
    spec.ringIndex === 0 ? spec.innerChunks + 0.45 : spec.innerChunks + Math.max(0.35, cellChunks * 0.65);
  const skirtOuterSq = skirtOuterChunks * CHUNK_SIZE * (skirtOuterChunks * CHUNK_SIZE);
  const outerPadChunks = Math.max(0.55, cellChunks * 0.55);
  const outerDistSq = (spec.outerChunks + outerPadChunks) * CHUNK_SIZE * ((spec.outerChunks + outerPadChunks) * CHUNK_SIZE);

  // Pass 1: Sample true terrain heights & biomes only for active cells inside the ring annulus
  for (let gz = 0; gz < gridSide; gz++) {
    const czRel = subChunkStep ? Math.floor(gz / cellsPerChunk) - spec.outerChunks : 0;
    const absCz = czRel < 0 ? -czRel : czRel;
    const rowOff = gz * gridSide;
    const wz = originZ + gz * step;
    const sampleZ = wz + (step >> 1);
    const dzWorld = sampleZ - centerWorldZ;

    for (let gx = 0; gx < gridSide; gx++) {
      const cxRel = subChunkStep ? Math.floor(gx / cellsPerChunk) - spec.outerChunks : 0;
      const absCx = cxRel < 0 ? -cxRel : cxRel;

      const wx = originX + gx * step;
      const sampleX = wx + (step >> 1);

      if (circularMask) {
        const dxWorld = sampleX - centerWorldX;
        const distSq = dxWorld * dxWorld + dzWorld * dzWorld;
        if (distSq <= innerDistSq || distSq > outerDistSq) continue;
        if (skirtMask && distSq < skirtOuterSq) {
          skirtMask[rowOff + gx] = 1;
        }
      } else if (subChunkStep) {
        // Exclude inner square [-innerChunks..+innerChunks] already rendered at higher detail
        if (absCx <= spec.innerChunks && absCz <= spec.innerChunks) continue;
      } else {
        const absDxChunks = Math.abs(sampleX - centerWorldX) / CHUNK_SIZE;
        const absDzChunks = Math.abs(sampleZ - centerWorldZ) / CHUNK_SIZE;
        if (absDxChunks <= spec.innerChunks && absDzChunks <= spec.innerChunks) continue;
        if (absDxChunks > spec.outerChunks + outerPadChunks || absDzChunks > spec.outerChunks + outerPadChunks) {
          continue;
        }
      }

      const idx = rowOff + gx;
      const biome = world.getBiomeAt(sampleX, sampleZ);
      const h = world.getSurfaceHeightAt(sampleX, sampleZ, biome);

      heights[idx] = h;
      biomes[idx] = isSuperflat ? 'Plains' : biome;
      valid[idx] = 1;
      cellCount++;
    }
  }

  // Pass 1.5: Soften isolated jagged ridges so far hills read as clean rolling silhouettes (not harsh Lego stairs)
  if (dim === 'overworld' && !isSuperflat) {
    const passes = circularMask ? 2 : 1;
    const smoothed = new Int16Array(heights);
    for (let pass = 0; pass < passes; pass++) {
      smoothed.set(heights);
      for (let gz = 1; gz < gridSide - 1; gz++) {
        const rowOff = gz * gridSide;
        for (let gx = 1; gx < gridSide - 1; gx++) {
          const idx = rowOff + gx;
          if (valid[idx] === 0) continue;
          let sum = 0;
          let cnt = 0;
          if (valid[idx - 1]) { sum += heights[idx - 1]; cnt++; }
          if (valid[idx + 1]) { sum += heights[idx + 1]; cnt++; }
          if (valid[idx - gridSide]) { sum += heights[idx - gridSide]; cnt++; }
          if (valid[idx + gridSide]) { sum += heights[idx + gridSide]; cnt++; }
          if (cnt >= 2) {
            const avg = sum / cnt;
            const threshold = circularMask ? 1.5 : 3;
            if (Math.abs(heights[idx] - avg) > threshold) {
              smoothed[idx] = Math.round((heights[idx] + avg * 2) / 3);
            }
          }
        }
      }
      heights.set(smoothed);
    }
  }

  const opaqueAcc = new LodBufferAccumulator(cellCount * 8, cellCount * 12);
  const waterAcc = new LodBufferAccumulator(Math.max(256, cellCount * 2), Math.max(384, cellCount * 3));

  const liquidLevel =
    dim === 'nether' ? NETHER_LAVA_LEVEL : dim === 'overworld' && !isSuperflat ? SEA_LEVEL : -999;

  // Pass 2: Emit smooth biome-matched terrain tops, clean gentle side transitions, and reflective water/lava plains
  for (let gz = 0; gz < gridSide; gz++) {
    const rowOff = gz * gridSide;
    const z0 = originZ + gz * step;
    const z1 = z0 + step;
    const worldCellZ = Math.floor(z0 / step);

    for (let gx = 0; gx < gridSide; gx++) {
      const idx = rowOff + gx;
      if (valid[idx] === 0) continue;

      const h = heights[idx];
      if (dim === 'end' && h <= 0) continue; // Void around The End island

      const x0 = originX + gx * step;
      const x1 = x0 + step;
      const worldCellX = Math.floor(x0 / step);
      // Slight vertical tuck only under the inner overlap skirt so real 1x1 chunks always win cleanly
      const skirtBias = skirtMask && skirtMask[idx] === 1 ? -0.22 : 0;
      const topY = h + 1 + skirtBias;

      const colorHeight = isSuperflat ? SEA_LEVEL + 4 : h;
      sampleLinearLodColors(dim, biomes[idx]!, colorHeight, worldCellX, worldCellZ, _topRgb, _cliffRgb);

      // Top face (+Y) — counter-clockwise winding seen from above
      opaqueAcc.pushQuad(
        x0, topY, z1,
        x1, topY, z1,
        x1, topY, z0,
        x0, topY, z0,
        0, 1, 0,
        _topRgb.r, _topRgb.g, _topRgb.b,
      );

      // Emit vertical transition walls: gentle 1-2 block slopes stay biome-top colored (no dark brown stripes!),
      // while genuine sheer cliffs (>= 3 blocks) transition cleanly to lifted cliff rock tones.
      const fallbackSkirtY = isSuperflat
        ? h
        : liquidLevel > -500
          ? Math.min(h - 2, liquidLevel)
          : h - 2;

      // (+X face)
      const hPosX = gx + 1 < gridSide && valid[idx + 1] ? heights[idx + 1] : fallbackSkirtY;
      if (h > hPosX) {
        const yBot = hPosX + 1 + skirtBias;
        const gentle = h - hPosX <= 2;
        const baseWall = gentle ? _topRgb : _cliffRgb;
        const shade = gentle ? 0.92 : 0.88;
        opaqueAcc.pushQuad(
          x1, yBot, z1,
          x1, yBot, z0,
          x1, topY, z0,
          x1, topY, z1,
          1, 0, 0,
          baseWall.r * shade, baseWall.g * shade, baseWall.b * shade,
        );
      }

      // (-X face)
      const hNegX = gx > 0 && valid[idx - 1] ? heights[idx - 1] : fallbackSkirtY;
      if (h > hNegX) {
        const yBot = hNegX + 1 + skirtBias;
        const gentle = h - hNegX <= 2;
        const baseWall = gentle ? _topRgb : _cliffRgb;
        const shade = gentle ? 0.89 : 0.84;
        opaqueAcc.pushQuad(
          x0, yBot, z0,
          x0, yBot, z1,
          x0, topY, z1,
          x0, topY, z0,
          -1, 0, 0,
          baseWall.r * shade, baseWall.g * shade, baseWall.b * shade,
        );
      }

      // (+Z face)
      const hPosZ = gz + 1 < gridSide && valid[idx + gridSide] ? heights[idx + gridSide] : fallbackSkirtY;
      if (h > hPosZ) {
        const yBot = hPosZ + 1 + skirtBias;
        const gentle = h - hPosZ <= 2;
        const baseWall = gentle ? _topRgb : _cliffRgb;
        const shade = gentle ? 0.95 : 0.92;
        opaqueAcc.pushQuad(
          x0, yBot, z1,
          x1, yBot, z1,
          x1, topY, z1,
          x0, topY, z1,
          0, 0, 1,
          baseWall.r * shade, baseWall.g * shade, baseWall.b * shade,
        );
      }

      // (-Z face)
      const hNegZ = gz > 0 && valid[idx - gridSide] ? heights[idx - gridSide] : fallbackSkirtY;
      if (h > hNegZ) {
        const yBot = hNegZ + 1 + skirtBias;
        const gentle = h - hNegZ <= 2;
        const baseWall = gentle ? _topRgb : _cliffRgb;
        const shade = gentle ? 0.91 : 0.87;
        opaqueAcc.pushQuad(
          x1, yBot, z0,
          x0, yBot, z0,
          x0, topY, z0,
          x1, topY, z0,
          0, 0, -1,
          baseWall.r * shade, baseWall.g * shade, baseWall.b * shade,
        );
      }

      // Water (Overworld) or Lava Sea (Nether) surface quad (linear RGB)
      if (h < liquidLevel) {
        const wy = liquidLevel + 0.86;
        if (dim === 'nether') {
          waterAcc.pushQuad(
            x0, wy, z1,
            x1, wy, z1,
            x1, wy, z0,
            x0, wy, z0,
            0, 1, 0,
            srgbToLinear(0.96), srgbToLinear(0.38), srgbToLinear(0.08),
          );
        } else {
          // Depth-tinted crystal turquoise water (linear RGB matching near water shader!)
          const depth = Math.min(1, (liquidLevel - h) / 10);
          const wr = srgbToLinear(0.14 * (1 - depth * 0.35));
          const wg = srgbToLinear(0.52 * (1 - depth * 0.26));
          const wb = srgbToLinear(0.76 * (1 - depth * 0.14));
          waterAcc.pushQuad(
            x0, wy, z1,
            x1, wy, z1,
            x1, wy, z0,
            x0, wy, z0,
            0, 1, 0,
            wr, wg, wb,
          );
        }
      }
    }
  }

  return {
    spec,
    opaque: opaqueAcc.finalize(),
    water: waterAcc.finalize(),
    cellCount,
  };
}
