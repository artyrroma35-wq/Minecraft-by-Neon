import { CHUNK_SIZE } from './world';
import {
  MAX_RENDER_DISTANCE,
  MIN_RENDER_DISTANCE,
} from './distantHorizons';

/** Maximum 100% pure honest full-detail Rust WASM voxel chunk radius (0 fake LOD rings). */
export const HONEST_MAX_NEAR_RADIUS = MAX_RENDER_DISTANCE;

/** Safe active GPU/SW pure voxel mesh pool ceiling to prevent browser OOM at extreme radii (up to 512 chunks). */
export const MAX_PURE_GPU_CHUNK_MESHES = 4096;
export const MAX_PURE_SW_CHUNK_MESHES = 160;

/** Circular disk padding so cardinal chunks at exact distance `radius` stay cleanly included. */
export const CIRCULAR_CHUNK_EPSILON = 0.35;

export interface HonestNearRadiusOptions {
  renderDistance: number;
  isSoftwareGl?: boolean;
  avgFrameMs?: number;
  prevNearRadius?: number;
}

export interface HonestFogRange {
  near: number;
  far: number;
}

export interface WorkerStreamingCaps {
  maxDrainPerFrame: number;
  maxDispatchPerFrame: number;
  maxSyncMainThreadPerFrame: number;
  syncBudgetMs: number;
}

/**
 * Resolves the active full-detail Rust WASM voxel chunk radius:
 * 100% pure honest 1:1 voxel chunks across the entire `2..=512` range (ZERO fake heightmap LOD).
 */
export function resolveHonestNearRadius(opts: HonestNearRadiusOptions): number {
  return Math.max(
    MIN_RENDER_DISTANCE,
    Math.min(MAX_RENDER_DISTANCE, Math.floor(opts.renderDistance)),
  );
}

/**
 * Fake heightmap LOD is permanently disabled — every chunk up to 512 is a pure Rust WASM voxel chunk.
 */
export function isUltraHorizonDistance(_renderDistance: number): boolean {
  return false;
}

/**
 * Maximum concurrent pure voxel chunk meshes kept in VRAM/RAM before evicting far behind-camera chunks.
 */
export function computePureChunkMeshBudget(isSoftwareGl: boolean): number {
  return isSoftwareGl ? MAX_PURE_SW_CHUNK_MESHES : MAX_PURE_GPU_CHUNK_MESHES;
}

/**
 * Circular Euclidean chunk membership test.
 * Trims ~25% wasted square corners (1.41x farther than cardinal edges) with zero visible loss
 * because corners sit beyond the radial fog horizon.
 */
export function isChunkInCircularRadius(dx: number, dz: number, radius: number): boolean {
  const r = Math.max(0, radius) + CIRCULAR_CHUNK_EPSILON;
  return dx * dx + dz * dz <= r * r;
}

/**
 * Counts how many integer chunk coordinates fall inside the circular loading disk of `radius`.
 */
export function countCircularChunksInRadius(radius: number): number {
  const rInt = Math.max(0, Math.ceil(radius));
  let count = 0;
  for (let dz = -rInt; dz <= rInt; dz++) {
    for (let dx = -rInt; dx <= rInt; dx++) {
      if (isChunkInCircularRadius(dx, dz, radius)) count++;
    }
  }
  return count;
}

/**
 * Iterates integer chunk offsets (dx, dz) inside the circular radius in concentric shells `r = startRing..radius`.
 * Supports incremental shell resumption (`startRing`) and early exit so scanning stays O(active shell)
 * even when renderDistance is set all the way to 512 pure chunks!
 *
 * `visitor(dx, dz, ring)` returns `true` to continue scanning or `false` to stop after the current shell finishes.
 */
export function forEachConcentricCircularChunk(
  radius: number,
  visitor: (dx: number, dz: number, ring: number) => boolean,
  startRing = 0,
): void {
  const maxR = Math.max(0, Math.floor(radius));
  const firstR = Math.max(0, Math.min(maxR, Math.floor(startRing)));
  if (firstR === 0) {
    if (!visitor(0, 0, 0)) return;
  }

  for (let r = Math.max(1, firstR); r <= maxR; r++) {
    let keepGoingAfterRing = true;
    // Top & bottom edges of Chebyshev ring `r`
    for (let dx = -r; dx <= r; dx++) {
      if (isChunkInCircularRadius(dx, -r, maxR)) {
        if (!visitor(dx, -r, r)) keepGoingAfterRing = false;
      }
      if (isChunkInCircularRadius(dx, r, maxR)) {
        if (!visitor(dx, r, r)) keepGoingAfterRing = false;
      }
    }
    // Left & right interior edges of Chebyshev ring `r`
    for (let dz = -r + 1; dz <= r - 1; dz++) {
      if (isChunkInCircularRadius(-r, dz, maxR)) {
        if (!visitor(-r, dz, r)) keepGoingAfterRing = false;
      }
      if (isChunkInCircularRadius(r, dz, maxR)) {
        if (!visitor(r, dz, r)) keepGoingAfterRing = false;
      }
    }
    if (!keepGoingAfterRing) return;
  }
}

/**
 * Computes the world chunk cache ceiling required so `world.pruneDistantChunks` never evicts
 * active pure chunks or their 1-chunk neighbor halo while staying bounded in browser memory.
 */
export function computeChunkCacheLimit(nearRadius: number): number {
  const r = Math.max(MIN_RENDER_DISTANCE, Math.min(36, Math.ceil(nearRadius)));
  return Math.min(4800, Math.max(160, countCircularChunksInRadius(r + 2) + 64));
}

/**
 * Computes smooth atmospheric fog range aligned strictly to the pure Rust voxel chunk perimeter (2..512 chunks).
 */
export function computeHonestFogRange(
  renderDistance: number,
  nearRadius = renderDistance,
  _hasLodRings = false,
): HonestFogRange {
  const clampedDist = Math.max(MIN_RENDER_DISTANCE, Math.min(MAX_RENDER_DISTANCE, Math.floor(renderDistance)));
  const clampedNear = Math.max(MIN_RENDER_DISTANCE, Math.min(clampedDist, Math.floor(nearRadius)));
  const far = Math.max(30, (clampedNear - 0.15) * CHUNK_SIZE);
  const near = Math.max(14, far * 0.65);
  return { near, far };
}

/**
 * Computes per-frame parallel Rust WASM Web Worker upload/dispatch budgets so pure voxel chunks
 * stream across all CPU cores without blocking the main thread.
 */
export function computeWorkerStreamingCaps(
  isSoftwareGl: boolean,
  avgFrameMs: number,
  poolSize: number,
): WorkerStreamingCaps {
  const workers = Math.max(1, Math.floor(poolSize));
  if (isSoftwareGl) {
    return {
      maxDrainPerFrame: 32,
      maxDispatchPerFrame: Math.min(32, Math.max(12, workers * 4)),
      maxSyncMainThreadPerFrame: 0,
      syncBudgetMs: 3.5,
    };
  }

  if (avgFrameMs > 26) {
    return {
      maxDrainPerFrame: 24,
      maxDispatchPerFrame: Math.min(64, Math.max(20, workers * 6)),
      maxSyncMainThreadPerFrame: 0,
      syncBudgetMs: 3.5,
    };
  }

  return {
    maxDrainPerFrame: 48,
    maxDispatchPerFrame: Math.min(96, Math.max(32, workers * 10)),
    maxSyncMainThreadPerFrame: 0,
    syncBudgetMs: 5.5,
  };
}
