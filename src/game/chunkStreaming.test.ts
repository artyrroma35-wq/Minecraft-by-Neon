import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeChunkCacheLimit,
  computeHonestFogRange,
  computeWorkerStreamingCaps,
  countCircularChunksInRadius,
  forEachConcentricCircularChunk,
  HONEST_MAX_NEAR_RADIUS,
  isChunkInCircularRadius,
  resolveHonestNearRadius,
} from './chunkStreaming';
import { computeLodRingPlan, countTotalChunksInRange, MAX_RENDER_DISTANCE } from './distantHorizons';
import { GRAPHICS_PRESETS } from './dimensions';
import { CHUNK_SIZE } from './world';

test('resolveHonestNearRadius is 100% pure 1:1 with user renderDistance from 2 to 32 (zero fake LOD chunks)', () => {
  assert.equal(HONEST_MAX_NEAR_RADIUS, MAX_RENDER_DISTANCE);
  assert.equal(GRAPHICS_PRESETS.ultra_lite.renderDistance, 2);
  assert.equal(GRAPHICS_PRESETS.low.renderDistance, 4);
  assert.equal(GRAPHICS_PRESETS.medium.renderDistance, 8);
  assert.equal(GRAPHICS_PRESETS.high.renderDistance, 12);
  assert.equal(GRAPHICS_PRESETS.ultra.renderDistance, 32);

  for (const dist of [2, 4, 8, 12, 16, 20, 24, 32]) {
    // Both GPU and software GL strictly honor the exact selected distance with 0 LOD rings
    const gpuNear = resolveHonestNearRadius({ renderDistance: dist, isSoftwareGl: false, avgFrameMs: 11 });
    const swNear = resolveHonestNearRadius({ renderDistance: dist, isSoftwareGl: true, avgFrameMs: 40 });
    assert.equal(gpuNear, dist, `GPU must render exact ${dist} pure chunks`);
    assert.equal(swNear, dist, `Software GL must render exact ${dist} pure chunks`);
    assert.equal(computeLodRingPlan(dist, gpuNear).length, 0, `Distance ${dist} must produce 0 fake LOD rings`);
  }

  // Clamping out-of-range inputs safely
  assert.equal(resolveHonestNearRadius({ renderDistance: 0 }), 2);
  assert.equal(resolveHonestNearRadius({ renderDistance: 99 }), 32);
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

test('forEachConcentricCircularChunk visits every circular chunk exactly once in outward shell order and supports early exit', () => {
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

  // Early exit at R = 32 visits only inner shells instead of all 3,250 chunks!
  let visited = 0;
  forEachConcentricCircularChunk(32, () => {
    visited++;
    return visited < 32;
  });
  assert.ok(visited < 120, `Early exit at R=32 should stop on inner shells, visited ${visited}`);
});

test('computeChunkCacheLimit scales cleanly up to R = 32 without thrashing active pure chunks', () => {
  for (const nearR of [2, 4, 8, 12, 16, 32]) {
    const limit = computeChunkCacheLimit(nearR);
    const activeCount = countCircularChunksInRadius(nearR);
    assert.ok(
      limit > activeCount,
      `Cache limit (${limit}) must exceed active circular chunks (${activeCount}) at nearR=${nearR}`,
    );
  }
});

test('computeHonestFogRange aligns atmospheric fog cleanly to pure chunk perimeter at every distance (2..32)', () => {
  for (const dist of [2, 4, 8, 12, 16, 32]) {
    const fog = computeHonestFogRange(dist, dist, false);
    assert.ok(fog.far <= dist * CHUNK_SIZE, `Fog far (${fog.far}) must finish inside loaded ${dist}-chunk edge`);
    assert.ok(fog.near < fog.far && fog.near > 0);
  }
});

test('computeWorkerStreamingCaps offloads 100% of background chunks to workers on GPU without blocking main thread', () => {
  const gpuFast = computeWorkerStreamingCaps(false, 11, 5);
  assert.ok(gpuFast.maxDrainPerFrame >= 10);
  assert.ok(gpuFast.maxDispatchPerFrame >= 12);
  assert.equal(gpuFast.maxSyncMainThreadPerFrame, 0, 'Background chunks on GPU with workers must never block main thread');

  const swgl = computeWorkerStreamingCaps(true, 15, 2);
  assert.ok(swgl.maxDrainPerFrame >= 4);
  assert.ok(swgl.maxDispatchPerFrame >= 4);
});
