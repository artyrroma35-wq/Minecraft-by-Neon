import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeChunkCacheLimit,
  computeHonestFogRange,
  computePureChunkMeshBudget,
  computeWorkerStreamingCaps,
  countCircularChunksInRadius,
  forEachConcentricCircularChunk,
  HONEST_MAX_NEAR_RADIUS,
  isChunkInCircularRadius,
  isUltraHorizonDistance,
  resolveHonestNearRadius,
} from './chunkStreaming';
import {
  computeLodRingPlan,
  countTotalChunksInRange,
  MAX_RENDER_DISTANCE,
} from './distantHorizons';
import { GRAPHICS_PRESETS } from './dimensions';
import { CHUNK_SIZE } from './world';

test('resolveHonestNearRadius is 100% pure 1:1 Rust voxel chunks across 2..512 with zero fake LOD', () => {
  assert.equal(HONEST_MAX_NEAR_RADIUS, MAX_RENDER_DISTANCE);
  assert.equal(MAX_RENDER_DISTANCE, 512);
  assert.equal(GRAPHICS_PRESETS.ultra_lite.renderDistance, 2);
  assert.equal(GRAPHICS_PRESETS.low.renderDistance, 4);
  assert.equal(GRAPHICS_PRESETS.medium.renderDistance, 8);
  assert.equal(GRAPHICS_PRESETS.high.renderDistance, 12);
  assert.equal(GRAPHICS_PRESETS.ultra.renderDistance, 32);

  for (const dist of [2, 4, 8, 12, 16, 24, 32, 64, 128, 256, 512]) {
    const gpuNear = resolveHonestNearRadius({ renderDistance: dist, isSoftwareGl: false, avgFrameMs: 11 });
    const swNear = resolveHonestNearRadius({ renderDistance: dist, isSoftwareGl: true, avgFrameMs: 40 });
    assert.equal(gpuNear, dist, `GPU must target exact ${dist} pure voxel chunks`);
    assert.equal(swNear, dist, `Software GL must target exact ${dist} pure voxel chunks`);
    assert.equal(isUltraHorizonDistance(dist), false, `Fake LOD must stay disabled at ${dist} chunks`);
    assert.equal(computeLodRingPlan(dist, gpuNear).length, 0, `Distance ${dist} must produce 0 fake LOD rings`);
  }

  // Clamping out-of-range inputs safely
  assert.equal(resolveHonestNearRadius({ renderDistance: 0 }), 2);
  assert.equal(resolveHonestNearRadius({ renderDistance: 999 }), 512);
  assert.ok(computePureChunkMeshBudget(false) >= 2048);
  assert.ok(computePureChunkMeshBudget(true) >= 64);
});

test('circular chunk loading trims >= 20% wasted square corners across radii 8..32 while keeping full cardinal distance', () => {
  for (const r of [8, 12, 16, 32]) {
    assert.equal(isChunkInCircularRadius(r, 0, r), true);
    assert.equal(isChunkInCircularRadius(-r, 0, r), true);
    assert.equal(isChunkInCircularRadius(0, r, r), true);
    assert.equal(isChunkInCircularRadius(0, -r, r), true);
    assert.equal(isChunkInCircularRadius(r, r, r), false);

    const squareCount = countTotalChunksInRange(r);
    const circularCount = countCircularChunksInRadius(r);
    const savingsRatio = 1 - circularCount / squareCount;
    assert.ok(
      savingsRatio >= 0.2,
      `Expected >= 20% corner savings at radius ${r}, got ${(savingsRatio * 100).toFixed(1)}% (${circularCount} vs ${squareCount})`,
    );
  }
});

test('forEachConcentricCircularChunk visits every circular chunk in outward shell order and supports incremental startRing resume', () => {
  const seen = new Set<string>();
  let lastRing = -1;
  forEachConcentricCircularChunk(8, (dx, dz, ring) => {
    assert.ok(ring >= lastRing, 'Shell rings must be visited monotonically outward');
    lastRing = ring;
    assert.equal(isChunkInCircularRadius(dx, dz, 8), true);
    const key = `${dx},${dz}`;
    assert.equal(seen.has(key), false, `Duplicate chunk offset ${key}`);
    seen.add(key);
    return true;
  });
  assert.equal(seen.size, countCircularChunksInRadius(8));

  // Incremental resume at R = 512 visits only shells starting from startRing without scanning inner 800K cells!
  let visited = 0;
  let minSeenRing = Infinity;
  forEachConcentricCircularChunk(
    512,
    (_dx, _dz, ring) => {
      if (ring < minSeenRing) minSeenRing = ring;
      visited++;
      return visited < 32;
    },
    10,
  );
  assert.equal(minSeenRing, 10);
  assert.ok(visited < 120, `Incremental scan at R=512 should stay O(shell), visited ${visited}`);
});

test('computeChunkCacheLimit scales cleanly up to R = 32 and stays memory-bounded at R = 512', () => {
  for (const nearR of [2, 4, 8, 12, 16, 32]) {
    const limit = computeChunkCacheLimit(nearR);
    const activeCount = countCircularChunksInRadius(nearR);
    assert.ok(
      limit > activeCount,
      `Cache limit (${limit}) must exceed active circular chunks (${activeCount}) at nearR=${nearR}`,
    );
  }
  assert.ok(computeChunkCacheLimit(512) <= 4800);
});

test('computeHonestFogRange aligns atmospheric fog cleanly to pure chunk perimeter at every distance (2..512)', () => {
  for (const dist of [2, 4, 8, 12, 16, 32, 128, 512]) {
    const fog = computeHonestFogRange(dist, dist, false);
    assert.ok(fog.far <= dist * CHUNK_SIZE, `Fog far (${fog.far}) must finish inside loaded ${dist}-chunk edge`);
    assert.ok(fog.near < fog.far && fog.near > 0);
  }
});

test('computeWorkerStreamingCaps offloads 100% of background chunks to Rust WASM workers without blocking main thread', () => {
  const gpuFast = computeWorkerStreamingCaps(false, 11, 5);
  assert.ok(gpuFast.maxDrainPerFrame >= 32);
  assert.ok(gpuFast.maxDispatchPerFrame >= 32);
  assert.equal(gpuFast.maxSyncMainThreadPerFrame, 0, 'Background chunks on GPU with workers must never block main thread');

  const swgl = computeWorkerStreamingCaps(true, 15, 2);
  assert.ok(swgl.maxDrainPerFrame >= 12);
  assert.ok(swgl.maxDispatchPerFrame >= 12);
  assert.equal(swgl.maxSyncMainThreadPerFrame, 0);
});
