import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { instantiateRustCanaryFromBytes } from './rustCanaryWasm';
import {
  runRustCanaryBenchmarkSuite,
  sampleRustCanaryTerrainGrid,
} from './rustCanaryBenchmark';

test('Rust Ultra Canary v1.1 runs standard and ultra_marathon stress profiles plus 3 scanner modes on mc_canary.wasm', async () => {
  const wasmBytes = readFileSync(resolve(process.cwd(), 'public/wasm/mc_canary.wasm'));
  const kernel = await instantiateRustCanaryFromBytes(wasmBytes);

  assert.equal(kernel.initEngine('ultra-v1-1', true, 32), true);

  const std = runRustCanaryBenchmarkSuite(kernel, 'ultra-v1-1', 0, 0, 'standard');
  assert.equal(std.profile, 'standard');
  assert.equal(std.chunksMeshedCount, 9);
  assert.equal(std.rows.length, 6);
  assert.ok(std.disk512Count > 800_000);
  assert.ok(std.megaVoxelsPerSec > 0);
  assert.ok(std.wasmMemoryMb > 0);

  const ultra = runRustCanaryBenchmarkSuite(kernel, 'ultra-v1-1', 2, -3, 'ultra_marathon');
  assert.equal(ultra.profile, 'ultra_marathon');
  assert.equal(ultra.chunksMeshedCount, 25);
  assert.equal(ultra.mobsSurvived, 512);
  assert.ok(ultra.mesh.rawQuads > std.mesh.rawQuads);

  const terrainGrid = sampleRustCanaryTerrainGrid(kernel, 'ultra-v1-1', 0, 0, 48, 'terrain');
  assert.equal(terrainGrid.mode, 'terrain');
  assert.equal(terrainGrid.values.length, 48 * 48);

  const caveGrid = sampleRustCanaryTerrainGrid(kernel, 'ultra-v1-1', 0, 0, 32, 'caves_3d', 20);
  assert.equal(caveGrid.mode, 'caves_3d');
  assert.equal(caveGrid.ySlice, 20);
  assert.equal(caveGrid.values.length, 32 * 32);

  const heatGrid = sampleRustCanaryTerrainGrid(kernel, 'ultra-v1-1', 0, 0, 25, 'mesh_heat');
  assert.equal(heatGrid.mode, 'mesh_heat');
  assert.ok(heatGrid.max >= heatGrid.min);

  // Verify direct GPU vertex & audio PCM exports are non-empty for the WebGL2 renderer
  kernel.frame(1 / 60, 1280, 720);
  assert.ok((kernel.raw.canary_gpu_vertex_floats() >>> 0) > 1000);
  assert.ok((kernel.raw.canary_gpu_index_count() >>> 0) > 1000);
  assert.ok((kernel.raw.canary_mob_vertex_floats() >>> 0) > 100);
  assert.ok((kernel.raw.canary_audio_pull_stereo(256) >>> 0) >= 512);
});
