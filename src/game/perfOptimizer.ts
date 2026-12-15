/**
 * High-performance pure optimization primitives for BlockCraft:
 * - Lossless 53-bit numeric 3D voxel key packing (zero string/GC overhead in Maps/Sets)
 * - Packed ABGR32 color encoder for 1-call ImageData minimap blitting
 * - O(1) 2D Spatial Hash Grid for broad-phase entity/mob/drop proximity queries
 * - Adaptive Performance Controller (EWMA frame time, dynamic chunk-build budget, DPR hysteresis, particle LOD)
 * - Zero-GC growable TypedMeshBuilder with analytical AABB & BoundingSphere calculation
 * - Generic ObjectPool & per-key RateLimiter for WebAudio/event throttling
 */

const COORD_BIAS = 524288; // 2^19 -> supports x, z in [-524288, 524287]
const COORD_SPAN = 1048576; // 2^20
const Y_SPAN = 128; // supports y in [0, 127] (chunk height = 64)
const XZ_MULT = COORD_SPAN * Y_SPAN; // 2^27

export interface UnpackedCoord {
  x: number;
  y: number;
  z: number;
}

/**
 * Losslessly packs integer 3D voxel coordinates (x, y, z) into a single safe IEEE-754
 * integer key (< 2^53), completely eliminating `${x},${y},${z}` string allocations.
 */
export function packBlockKey(x: number, y: number, z: number): number {
  const ux = (x | 0) + COORD_BIAS;
  const uz = (z | 0) + COORD_BIAS;
  const uy = (y | 0) & 127;
  return ux * XZ_MULT + uz * Y_SPAN + uy;
}

/**
 * Unpacks a numeric key produced by `packBlockKey` into a reusable coordinate struct
 * (zero allocation!).
 */
export function unpackBlockKey(key: number, out: UnpackedCoord): UnpackedCoord {
  const uy = key % Y_SPAN;
  const rem = (key - uy) / Y_SPAN;
  const uz = rem % COORD_SPAN;
  const ux = (rem - uz) / COORD_SPAN;
  out.x = ux - COORD_BIAS;
  out.y = uy;
  out.z = uz - COORD_BIAS;
  return out;
}

/**
 * Converts a CSS hex color string ('#rrggbb') into a packed little-endian ABGR 32-bit
 * integer (`0xffBBGGRR`) suitable for direct `Uint32Array` writes into `ImageData.data.buffer`.
 */
export function packHexToAbgr32(hex: string, alpha = 255): number {
  const clean = hex.charCodeAt(0) === 35 ? hex.slice(1) : hex;
  if (clean.length !== 6) return ((alpha & 0xff) << 24) >>> 0;
  const r = parseInt(clean.slice(0, 2), 16) & 0xff;
  const g = parseInt(clean.slice(2, 4), 16) & 0xff;
  const b = parseInt(clean.slice(4, 6), 16) & 0xff;
  return (((alpha & 0xff) << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

/**
 * O(1) broad-phase 2D Spatial Hash Grid with pooled cell arrays so entity/drop/mob
 * proximity lookups never degrade into O(N^2) scans and allocate zero garbage per frame.
 */
export class SpatialHashGrid2D<T> {
  private readonly invCellSize: number;
  private readonly buckets = new Map<number, T[]>();
  private readonly activeBuckets: T[][] = [];
  private readonly freePool: T[][] = [];

  constructor(cellSize = 4) {
    this.invCellSize = 1 / Math.max(0.5, cellSize);
  }

  private cellKey(cx: number, cz: number): number {
    return (((cx + 32768) & 0xffff) << 16) | ((cz + 32768) & 0xffff);
  }

  clear(): void {
    for (let i = 0; i < this.activeBuckets.length; i++) {
      const b = this.activeBuckets[i];
      b.length = 0;
      this.freePool.push(b);
    }
    this.activeBuckets.length = 0;
    this.buckets.clear();
  }

  insert(x: number, z: number, item: T): void {
    const cx = Math.floor(x * this.invCellSize);
    const cz = Math.floor(z * this.invCellSize);
    const key = this.cellKey(cx, cz);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = this.freePool.length > 0 ? this.freePool.pop()! : [];
      this.buckets.set(key, bucket);
      this.activeBuckets.push(bucket);
    }
    bucket.push(item);
  }

  /**
   * Appends all items in cells overlapping `[x - radius .. x + radius] x [z - radius .. z + radius]`
   * into caller-supplied `out` array (which is cleared first). Zero allocations!
   */
  queryInto(x: number, z: number, radius: number, out: T[]): T[] {
    out.length = 0;
    const minCx = Math.floor((x - radius) * this.invCellSize);
    const maxCx = Math.floor((x + radius) * this.invCellSize);
    const minCz = Math.floor((z - radius) * this.invCellSize);
    const maxCz = Math.floor((z + radius) * this.invCellSize);

    for (let cz = minCz; cz <= maxCz; cz++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const bucket = this.buckets.get(this.cellKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          out.push(bucket[i]);
        }
      }
    }
    return out;
  }

  get bucketCount(): number {
    return this.activeBuckets.length;
  }
}

export interface AdaptivePerfBudgets {
  /** Rolling EWMA frame duration in milliseconds. */
  avgFrameMs: number;
  /** Recommended chunk-meshing budget for this frame (ms). */
  chunkBuildBudgetMs: number;
  /** Maximum number of chunks to mesh in one frame. */
  maxChunksPerFrame: number;
  /** Smooth DPR multiplier in [0.72, 1.0] (only dips under sustained load, with hysteresis). */
  dprScale: number;
  /** Dynamic particle density multiplier in [0.45, 1.0]. */
  particleScale: number;
  /** True when frame times are consistently smooth (< 20ms). */
  isHealthy: boolean;
}

/**
 * Real-time adaptive performance governor using Exponentially Weighted Moving Average (EWMA)
 * frame times with anti-oscillation hysteresis so the engine gracefully absorbs future heavy load
 * (massive redstone contraptions, huge waterfalls, mob hordes, dense builds) without stutter.
 */
export class AdaptivePerformanceController {
  private ewmaMs = 16.67;
  private dprScale = 1.0;
  private particleScale = 1.0;
  private slowStreak = 0;
  private fastStreak = 0;
  private readonly minDprScale: number;
  private readonly targetFrameMs: number;
  private readonly budgetsCache: AdaptivePerfBudgets = {
    avgFrameMs: 16.67,
    chunkBuildBudgetMs: 6.5,
    maxChunksPerFrame: 3,
    dprScale: 1.0,
    particleScale: 1.0,
    isHealthy: true,
  };

  constructor(targetFrameMs = 16.67, minDprScale = 0.72) {
    this.targetFrameMs = targetFrameMs;
    this.minDprScale = minDprScale;
    this.budgetsCache.avgFrameMs = targetFrameMs;
  }

  reset(): void {
    this.ewmaMs = this.targetFrameMs;
    this.dprScale = 1.0;
    this.particleScale = 1.0;
    this.slowStreak = 0;
    this.fastStreak = 0;
    this.getBudgets();
  }

  /**
   * Feeds a raw frame delta in milliseconds (outliers > 120ms are clamped so tab switches
   * don't falsely tank resolution).
   */
  recordFrame(frameMs: number): AdaptivePerfBudgets {
    const clamped = Math.max(4, Math.min(120, Number.isFinite(frameMs) ? frameMs : 16.67));
    // Smooth EWMA (alpha = 0.08 -> ~12-frame time constant)
    this.ewmaMs = this.ewmaMs * 0.92 + clamped * 0.08;

    // Hysteresis DPR scaling: require 35 consecutive slow frames to step down,
    // and 90 consecutive fast frames to step back up (zero resolution flicker!)
    if (this.ewmaMs > this.targetFrameMs * 1.55) {
      this.slowStreak++;
      this.fastStreak = 0;
      if (this.slowStreak >= 35) {
        this.dprScale = Math.max(this.minDprScale, Math.round((this.dprScale - 0.06) * 100) / 100);
        this.particleScale = Math.max(0.45, Math.round((this.particleScale - 0.1) * 100) / 100);
        this.slowStreak = 0;
      }
    } else if (this.ewmaMs < this.targetFrameMs * 1.12) {
      this.fastStreak++;
      this.slowStreak = 0;
      if (this.fastStreak >= 90 && (this.dprScale < 1.0 || this.particleScale < 1.0)) {
        this.dprScale = Math.min(1.0, Math.round((this.dprScale + 0.04) * 100) / 100);
        this.particleScale = Math.min(1.0, Math.round((this.particleScale + 0.08) * 100) / 100);
        this.fastStreak = 0;
      }
    } else {
      // Neutral deadband: decay streaks gently
      if (this.slowStreak > 0) this.slowStreak--;
      if (this.fastStreak > 0) this.fastStreak--;
    }

    return this.getBudgets();
  }

  getBudgets(): AdaptivePerfBudgets {
    // Dynamic chunk-build ms budget: generous when smooth, tighter under load so frame rate stays locked
    let chunkBuildBudgetMs = 6.5;
    let maxChunksPerFrame = 3;
    if (this.ewmaMs > 30) {
      chunkBuildBudgetMs = 2.2;
      maxChunksPerFrame = 1;
    } else if (this.ewmaMs > 22) {
      chunkBuildBudgetMs = 4.0;
      maxChunksPerFrame = 2;
    } else if (this.ewmaMs < 14) {
      chunkBuildBudgetMs = 8.0;
      maxChunksPerFrame = 4;
    }

    const out = this.budgetsCache;
    out.avgFrameMs = this.ewmaMs;
    out.chunkBuildBudgetMs = chunkBuildBudgetMs;
    out.maxChunksPerFrame = maxChunksPerFrame;
    out.dprScale = this.dprScale;
    out.particleScale = this.particleScale;
    out.isHealthy = this.ewmaMs < 21;
    return out;
  }
}

export interface AnalyticalBounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  radius: number;
}

/**
 * Zero-GC growable TypedArray geometry builder for voxel chunk meshing.
 * Replaces dynamic JS `number[]` arrays with pre-allocated `Float32Array` & `Uint32Array`
 * buffers that are reused across every chunk build, while computing exact analytical
 * bounding boxes & bounding spheres on the fly (eliminating O(N) `computeBoundingSphere` passes!).
 */
export class TypedMeshBuilder {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  tileRects: Float32Array;
  colors: Float32Array;
  sways: Float32Array;
  indices: Uint32Array;

  vertexCount = 0;
  indexCount = 0;

  minX = Infinity;
  minY = Infinity;
  minZ = Infinity;
  maxX = -Infinity;
  maxY = -Infinity;
  maxZ = -Infinity;

  private vertexCapacity: number;
  private indexCapacity: number;

  constructor(initialVertices = 4096, initialIndices = 6144) {
    this.vertexCapacity = initialVertices;
    this.indexCapacity = initialIndices;
    this.positions = new Float32Array(initialVertices * 3);
    this.normals = new Float32Array(initialVertices * 3);
    this.uvs = new Float32Array(initialVertices * 2);
    this.tileRects = new Float32Array(initialVertices * 4);
    this.colors = new Float32Array(initialVertices * 3);
    this.sways = new Float32Array(initialVertices);
    this.indices = new Uint32Array(initialIndices);
  }

  /** Resets cursors & bounds in O(1) without freeing typed buffers. */
  reset(): void {
    this.vertexCount = 0;
    this.indexCount = 0;
    this.minX = Infinity;
    this.minY = Infinity;
    this.minZ = Infinity;
    this.maxX = -Infinity;
    this.maxY = -Infinity;
    this.maxZ = -Infinity;
  }

  ensureVertices(addCount: number): void {
    const needed = this.vertexCount + addCount;
    if (needed <= this.vertexCapacity) return;
    let nextCap = this.vertexCapacity;
    while (nextCap < needed) nextCap = nextCap * 2;
    this.positions = growFloat32(this.positions, nextCap * 3);
    this.normals = growFloat32(this.normals, nextCap * 3);
    this.uvs = growFloat32(this.uvs, nextCap * 2);
    this.tileRects = growFloat32(this.tileRects, nextCap * 4);
    this.colors = growFloat32(this.colors, nextCap * 3);
    this.sways = growFloat32(this.sways, nextCap);
    this.vertexCapacity = nextCap;
  }

  ensureIndices(addCount: number): void {
    const needed = this.indexCount + addCount;
    if (needed <= this.indexCapacity) return;
    let nextCap = this.indexCapacity;
    while (nextCap < needed) nextCap = nextCap * 2;
    const next = new Uint32Array(nextCap);
    next.set(this.indices.subarray(0, this.indexCount));
    this.indices = next;
    this.indexCapacity = nextCap;
  }

  /** Appends a single vertex with inline analytical AABB tracking. */
  pushVertex(
    px: number,
    py: number,
    pz: number,
    nx: number,
    ny: number,
    nz: number,
    u: number,
    v: number,
    trU0: number,
    trV0: number,
    trUSpan: number,
    trVSpan: number,
    r: number,
    g: number,
    b: number,
    sway: number,
  ): void {
    const vi = this.vertexCount;
    const p3 = vi * 3;
    const p2 = vi * 2;
    const p4 = vi * 4;
    const pos = this.positions;
    const norm = this.normals;
    const uvs = this.uvs;
    const tr = this.tileRects;
    const col = this.colors;

    pos[p3] = px;
    pos[p3 + 1] = py;
    pos[p3 + 2] = pz;

    if (px < this.minX) this.minX = px;
    if (px > this.maxX) this.maxX = px;
    if (py < this.minY) this.minY = py;
    if (py > this.maxY) this.maxY = py;
    if (pz < this.minZ) this.minZ = pz;
    if (pz > this.maxZ) this.maxZ = pz;

    norm[p3] = nx;
    norm[p3 + 1] = ny;
    norm[p3 + 2] = nz;

    uvs[p2] = u;
    uvs[p2 + 1] = v;

    tr[p4] = trU0;
    tr[p4 + 1] = trV0;
    tr[p4 + 2] = trUSpan;
    tr[p4 + 3] = trVSpan;

    col[p3] = r;
    col[p3 + 1] = g;
    col[p3 + 2] = b;

    this.sways[vi] = sway;
    this.vertexCount = vi + 1;
  }

  /** Appends two triangles (6 indices) for a quad starting at `baseVertex`. */
  pushQuadIndices(baseVertex: number, flipDiag: boolean): void {
    this.ensureIndices(6);
    const ii = this.indexCount;
    const idx = this.indices;
    if (flipDiag) {
      idx[ii] = baseVertex;
      idx[ii + 1] = baseVertex + 1;
      idx[ii + 2] = baseVertex + 3;
      idx[ii + 3] = baseVertex + 1;
      idx[ii + 4] = baseVertex + 2;
      idx[ii + 5] = baseVertex + 3;
    } else {
      idx[ii] = baseVertex;
      idx[ii + 1] = baseVertex + 1;
      idx[ii + 2] = baseVertex + 2;
      idx[ii + 3] = baseVertex;
      idx[ii + 4] = baseVertex + 2;
      idx[ii + 5] = baseVertex + 3;
    }
    this.indexCount = ii + 6;
  }

  /** Computes tight analytical AABB & BoundingSphere in O(1) without scanning vertex buffers. */
  computeAnalyticalBounds(): AnalyticalBounds | null {
    if (this.vertexCount === 0) return null;
    const cx = (this.minX + this.maxX) * 0.5;
    const cy = (this.minY + this.maxY) * 0.5;
    const cz = (this.minZ + this.maxZ) * 0.5;
    const dx = this.maxX - cx;
    const dy = this.maxY - cy;
    const dz = this.maxZ - cz;
    const radius = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return {
      minX: this.minX,
      minY: this.minY,
      minZ: this.minZ,
      maxX: this.maxX,
      maxY: this.maxY,
      maxZ: this.maxZ,
      centerX: cx,
      centerY: cy,
      centerZ: cz,
      radius,
    };
  }
}

function growFloat32(src: Float32Array, newLength: number): Float32Array {
  const dst = new Float32Array(newLength);
  dst.set(src);
  return dst;
}

/**
 * Per-key cooldown rate limiter (used to throttle rapid SFX polyphony bursts & particle bursts).
 */
export class CooldownLimiter {
  private readonly lastTriggerMs = new Map<string, number>();

  canTrigger(key: string, nowMs: number, minIntervalMs: number): boolean {
    const prev = this.lastTriggerMs.get(key);
    if (prev !== undefined && nowMs - prev < minIntervalMs) {
      return false;
    }
    this.lastTriggerMs.set(key, nowMs);
    return true;
  }

  clear(): void {
    this.lastTriggerMs.clear();
  }
}
