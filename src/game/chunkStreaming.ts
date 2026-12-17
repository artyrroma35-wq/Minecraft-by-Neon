import { CHUNK_SIZE } from './world';
import { MAX_RENDER_DISTANCE, MIN_RENDER_DISTANCE } from './distantHorizons';

/** Maximum pure honest voxel chunk radius supported by the engine (exact 1:1 with MAX_RENDER_DISTANCE). */
export const HONEST_MAX_NEAR_RADIUS = MAX_RENDER_DISTANCE;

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
 * Resolves the active full-detail voxel chunk radius.
 * Always honors the exact user-selected render distance (2..32):
 * - Selected 2 -> 2 pure honest chunks (0 fake LOD)
 * - Selected 12 -> 12 pure honest chunks (0 fake LOD)
 * - Selected 32 -> 32 pure honest chunks (0 fake LOD)
 */
export function resolveHonestNearRadius(opts: HonestNearRadiusOptions): number {
  return Math.max(
    MIN_RENDER_DISTANCE,
    Math.min(MAX_RENDER_DISTANCE, Math.floor(opts.renderDistance)),
  );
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
 * Iterates integer chunk offsets (dx, dz) inside the circular radius in concentric shells `r = 0..radius`.
 * Allows streamChunks() to stop immediately once an inner shell yields enough work for the current frame,
 * keeping scan+sort overhead O(inner shell) instead of scanning all 4,225 cells every frame at R = 32!
 *
 * `visitor(dx, dz, ring)` returns `true` to continue scanning or `false` to stop after the current shell finishes.
 */
export function forEachConcentricCircularChunk(
  radius: number,
  visitor: (dx: number, dz: number, ring: number) => boolean,
): void {
  const maxR = Math.max(0, Math.floor(radius));
  let shouldContinue = visitor(0, 0, 0);
  if (!shouldContinue) return;

  for (let r = 1; r <= maxR; r++) {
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
 * active pure chunks or their 1-chunk neighbor halo (prevents rebuild thrashing up to R = 32).
 */
export function computeChunkCacheLimit(nearRadius: number): number {
  const r = Math.max(MIN_RENDER_DISTANCE, Math.min(MAX_RENDER_DISTANCE, Math.ceil(nearRadius)));
  return Math.min(4500, Math.max(160, countCircularChunksInRadius(r + 2) + 64));
}

/**
 * Computes smooth atmospheric fog range aligned strictly to the loaded pure chunk perimeter:
 * dissolves the outer ~1.5 chunks cleanly into sky haze at EVERY distance (2..32)
 * so honest chunks never terminate in an abrupt hard cliff.
 */
export function computeHonestFogRange(
  renderDistance: number,
  nearRadius = renderDistance,
  hasLodRings = false,
): HonestFogRange {
  const clampedDist = Math.max(MIN_RENDER_DISTANCE, Math.min(MAX_RENDER_DISTANCE, Math.floor(renderDistance)));
  const clampedNear = Math.max(MIN_RENDER_DISTANCE, Math.min(clampedDist, Math.floor(nearRadius)));

  if (!hasLodRings) {
    const far = Math.max(30, (clampedNear - 0.15) * CHUNK_SIZE);
    const near = Math.max(14, far * 0.65);
    return { near, far };
  }

  const far = Math.max(72, clampedDist * CHUNK_SIZE + 14);
  const honestEdge = Math.max(48, (clampedNear - 1.25) * CHUNK_SIZE);
  const near = Math.min(far * 0.68, Math.max(honestEdge, far * 0.44));
  return { near, far };
}

/**
 * Computes per-frame Web Worker upload/dispatch budgets that keep 60-90+ FPS locked
 * even when streaming 100% pure honest chunks out to 32 chunks.
 * When workers are available, background chunks NEVER block the main thread (`maxSyncMainThreadPerFrame = 0`),
 * reserving main-thread meshing strictly for instant player block break/place edits.
 */
export function computeWorkerStreamingCaps(
  isSoftwareGl: boolean,
  avgFrameMs: number,
  poolSize: number,
): WorkerStreamingCaps {
  if (isSoftwareGl) {
    return {
      maxDrainPerFrame: 6,
      maxDispatchPerFrame: 4,
      maxSyncMainThreadPerFrame: 1,
      syncBudgetMs: 3.5,
    };
  }

  const workers = Math.max(1, Math.floor(poolSize));
  if (avgFrameMs > 26) {
    return {
      maxDrainPerFrame: 8,
      maxDispatchPerFrame: Math.max(6, workers * 2),
      maxSyncMainThreadPerFrame: 0,
      syncBudgetMs: 2.8,
    };
  }

  return {
    maxDrainPerFrame: 12,
    maxDispatchPerFrame: Math.min(16, Math.max(8, workers * 3)),
    maxSyncMainThreadPerFrame: 0,
    syncBudgetMs: 4.5,
  };
}
