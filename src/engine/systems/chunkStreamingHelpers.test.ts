import test from 'node:test';
import assert from 'node:assert/strict';
import { planChunkStreamingOrder, resolveChunkStreamingProfile } from './chunkStreamingHelpers';

test('resolveChunkStreamingProfile balances WebGPU desktop and SwiftShader cloud budgets', () => {
  const sw = resolveChunkStreamingProfile({
    renderDistance: 12,
    isSoftwareGl: true,
    isWebGpu: false,
    lowEndDevice: false,
  });
  assert.equal(sw.maxActiveRadius, 4);
  assert.equal(sw.lodEnabled, false);
  assert.ok(sw.maxMeshesPerFrame <= 2);

  const webgpu = resolveChunkStreamingProfile({
    renderDistance: 16,
    isSoftwareGl: false,
    isWebGpu: true,
    lowEndDevice: false,
  });
  assert.equal(webgpu.maxActiveRadius, 16);
  assert.equal(webgpu.lodEnabled, true);
  assert.equal(webgpu.maxMeshesPerFrame, 8);
});

test('planChunkStreamingOrder prioritizes immediate chunks and forward view cone', () => {
  const order = planChunkStreamingOrder(0, 0, 3, 1, 0);
  assert.ok(order.length > 0);
  // Center chunk is first
  assert.equal(order[0].cx, 0);
  assert.equal(order[0].cz, 0);
  // Forward chunk (3, 0) appears before backward chunk (-3, 0)
  const fwdIdx = order.findIndex((e) => e.cx === 3 && e.cz === 0);
  const backIdx = order.findIndex((e) => e.cx === -3 && e.cz === 0);
  assert.ok(fwdIdx >= 0 && backIdx >= 0 && fwdIdx < backIdx);
});
