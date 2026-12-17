import assert from 'node:assert/strict';
import test from 'node:test';
import { BlockId } from './blocks';
import { getGraphicsPresetConfig, GRAPHICS_PRESETS } from './dimensions';
import {
  buildLodRingBuffers,
  computeLodRingPlan,
  countTotalChunksInRange,
  MAX_RENDER_DISTANCE,
} from './distantHorizons';
import { computeChunkBlockLight, sampleLightFromGrid } from './lighting';
import { computeShaderPackParams, cycleShaderMode } from './shaderPack';
import { buildChunkGeometry } from '../engine/mesher';
import { isCompressibleContentType, selectResponseEncoding } from '../middleware/compression';
import { CHUNK_SIZE, VoxelWorld } from './world';

test('ultra_lite graphics preset minimizes DPR, disables shadows/clouds/shaders/atmosphere, and caps particles', () => {
  const cfg = getGraphicsPresetConfig('ultra_lite');
  assert.equal(cfg.quality, 'ultra_lite');
  assert.equal(cfg.label, 'Ultra Lite');
  assert.equal(cfg.shadows, false);
  assert.equal(cfg.cloudCount, 0);
  assert.equal(cfg.foliageSway, false);
  assert.equal(cfg.waterReflections, false);
  assert.equal(cfg.disableShaders, true);
  assert.equal(cfg.disableAtmosphereParticles, true);
  assert.ok(cfg.pixelRatioCap < GRAPHICS_PRESETS.low.pixelRatioCap);
  assert.ok(cfg.particleDensityCap <= 0.3);

  const shaderParams = computeShaderPackParams({
    enabled: true,
    quality: 'ultra_lite',
    dimension: 'overworld',
    daylight: 0.9,
    twilight: 0.1,
    weatherBlend: 0,
    underwater: false,
  });
  assert.equal(shaderParams.bloomStrength, 0);
});

test('Шейдеры Графика V2, Neo 2.0 и Vibrant Visuals обеспечивают 5-уровневую калибровку поверх BSL и ВЫКЛ', () => {
  assert.equal(cycleShaderMode('off'), 'standard');
  assert.equal(cycleShaderMode('standard'), 'vibrant');
  assert.equal(cycleShaderMode('vibrant'), 'neo');
  assert.equal(cycleShaderMode('neo'), 'v2');
  assert.equal(cycleShaderMode('v2'), 'off');

  const baseInput = {
    enabled: true,
    quality: 'high' as const,
    dimension: 'overworld' as const,
    daylight: 0.85,
    twilight: 0.2,
    weatherBlend: 0,
    underwater: false,
  };

  const off = computeShaderPackParams({ ...baseInput, enabled: false, mode: 'off' });
  const bsl = computeShaderPackParams({ ...baseInput, mode: 'standard' });
  const vibrant = computeShaderPackParams({ ...baseInput, mode: 'vibrant' });
  const neo = computeShaderPackParams({ ...baseInput, mode: 'neo' });
  const v2 = computeShaderPackParams({ ...baseInput, mode: 'v2' });

  assert.equal(off.mode, 'off');
  assert.equal(off.vibrantStrength, 0);
  assert.equal(off.neoStrength, 0);
  assert.equal(off.v2Strength, 0);
  assert.equal(off.pomDepth, 0);
  assert.equal(off.waterReflectionStrength, 0);
  assert.equal(off.pixelSpecularStrength, 0);

  assert.equal(v2.mode, 'v2');
  assert.equal(v2.v2Strength, 1);
  assert.ok(v2.pomDepth >= 0.03, 'Graphics V2 should enable 4K Parallax Occlusion Mapping depth');
  assert.ok(v2.godRaysBaseStrength >= neo.godRaysBaseStrength, 'Graphics V2 should boost volumetric sun shafts');

  assert.equal(bsl.mode, 'standard');
  assert.equal(bsl.vibrantStrength, 0);
  assert.equal(bsl.neoStrength, 0);
  assert.equal(bsl.clarityStrength, 0);

  assert.equal(vibrant.mode, 'vibrant');
  assert.equal(vibrant.vibrantStrength, 1);
  assert.equal(vibrant.neoStrength, 0);
  assert.ok(vibrant.vibrance > bsl.vibrance, 'Vibrant Visuals should boost selective vibrance');
  assert.ok(vibrant.contrast > bsl.contrast, 'Vibrant Visuals should elevate contrast');
  assert.ok(vibrant.clarityStrength > 0.15, 'Vibrant Visuals should enable pixel-crisp clarity');
  assert.ok(vibrant.aerialScatter > bsl.aerialScatter * 2, 'Vibrant Visuals should add aerial Mie scattering');
  assert.ok(vibrant.skyBounceStrength > bsl.skyBounceStrength * 2, 'Vibrant Visuals should boost sky-bounce GI');
  assert.ok(vibrant.pixelSpecularStrength > bsl.pixelSpecularStrength * 2, 'Vibrant Visuals should enable pixel-locked specular');
  assert.ok(vibrant.waterReflectionStrength > 0.85, 'Vibrant Visuals should enable mirror-like sky water reflections');
  // Cool sky-blue shadow split-toning + warm golden highlight split-toning
  assert.ok(vibrant.shadowTint[2] > vibrant.shadowTint[0], 'Shadows should lean cool blue');
  assert.ok(vibrant.highlightTint[0] > vibrant.highlightTint[2], 'Highlights should lean warm gold');

  assert.equal(neo.mode, 'neo');
  assert.equal(neo.vibrantStrength, 1);
  assert.equal(neo.neoStrength, 1);
  assert.ok(neo.clarityStrength >= vibrant.clarityStrength);
});

test('Distant Horizons LOD covers 32-chunk (512m) and 512-chunk Ultra-Horizon (8,192m) in <= 12 draw calls with zero NaNs', () => {
  assert.equal(MAX_RENDER_DISTANCE, 512);
  assert.equal(GRAPHICS_PRESETS.ultra.renderDistance, 32);
  assert.equal(countTotalChunksInRange(32), 4225);
  assert.equal(countTotalChunksInRange(512), 1050625);

  // Within near-detail radius -> 0 LOD rings needed
  assert.equal(computeLodRingPlan(4, 4).length, 0);

  // 32-chunk distance with nearDetailRadius=4 -> 3 concentric LOD rings (max 6 draw calls!)
  const plan32 = computeLodRingPlan(32, 4);
  assert.equal(plan32.length, 3);
  assert.equal(plan32[0].innerChunks, 4);
  assert.equal(plan32[0].outerChunks, 10);
  assert.equal(plan32[0].cellBlocks, 4);
  assert.equal(plan32[1].innerChunks, 10);
  assert.equal(plan32[1].outerChunks, 20);
  assert.equal(plan32[1].cellBlocks, 8);
  assert.equal(plan32[2].innerChunks, 20);
  assert.equal(plan32[2].outerChunks, 32);
  assert.equal(plan32[2].cellBlocks, 16);

  const world = new VoxelWorld('DH-512-TEST', 'overworld');
  let drawCalls32 = 0;
  let maxAbsCoord32 = 0;

  for (const spec of plan32) {
    const ring = buildLodRingBuffers(world, 0, 0, spec);
    assert.ok(ring.cellCount > 0, `Ring ${spec.ringIndex} must sample cells`);
    assert.ok(ring.opaque !== null && ring.opaque.vertexCount > 0, `Ring ${spec.ringIndex} must emit opaque geometry`);
    drawCalls32 += (ring.opaque ? 1 : 0) + (ring.water ? 1 : 0);

    const pos = ring.opaque.positions;
    for (let i = 0; i < pos.length; i += 9) {
      assert.ok(Number.isFinite(pos[i]), 'LOD vertex position must be finite');
    }
    maxAbsCoord32 = Math.max(maxAbsCoord32, Math.abs(ring.opaque.minX), Math.abs(ring.opaque.maxX));
  }

  assert.ok(drawCalls32 <= 6, `Expected <= 6 draw calls for 32-chunk LOD, got ${drawCalls32}`);
  assert.ok(maxAbsCoord32 >= 32 * CHUNK_SIZE, '32-chunk LOD ring must reach >= 512 blocks');

  // Full 512-chunk Ultra-Horizon with nearDetailRadius=12 -> 5 concentric rings reaching >= 8,192 blocks!
  const plan512 = computeLodRingPlan(512, 12);
  assert.equal(plan512.length, 5);
  assert.equal(plan512[plan512.length - 1].outerChunks, 512);
  assert.equal(plan512[plan512.length - 1].cellBlocks, 128);

  let drawCalls512 = 0;
  let maxAbsCoord512 = 0;
  for (const spec of plan512) {
    const ring = buildLodRingBuffers(world, 0, 0, spec, { circularInnerMask: true });
    assert.ok(ring.cellCount > 0, `512-chunk ring ${spec.ringIndex} must sample cells`);
    assert.ok(ring.opaque !== null && ring.opaque.vertexCount > 0, `512-chunk ring ${spec.ringIndex} must emit opaque geometry`);
    drawCalls512 += (ring.opaque ? 1 : 0) + (ring.water ? 1 : 0);
    const pos = ring.opaque.positions;
    for (let i = 0; i < pos.length; i += 27) {
      assert.ok(Number.isFinite(pos[i]), '512-chunk LOD vertex must be finite');
    }
    maxAbsCoord512 = Math.max(maxAbsCoord512, Math.abs(ring.opaque.minX), Math.abs(ring.opaque.maxX));
  }

  assert.ok(drawCalls512 <= 10, `Expected <= 10 draw calls for 512-chunk Ultra-Horizon, got ${drawCalls512}`);
  assert.ok(maxAbsCoord512 >= 512 * CHUNK_SIZE, `Outer 512-chunk ring must reach >= 8,192 blocks, got ${maxAbsCoord512}`);
});

test('compression selects Brotli over Gzip, respects q=0, and skips incompressible types', () => {
  assert.equal(isCompressibleContentType('application/javascript; charset=utf-8'), true);
  assert.equal(isCompressibleContentType('text/html; charset=utf-8'), true);
  assert.equal(isCompressibleContentType('application/json'), true);
  assert.equal(isCompressibleContentType('image/png'), false);
  assert.equal(isCompressibleContentType('application/octet-stream'), false);

  assert.equal(selectResponseEncoding('gzip, deflate, br', 'application/javascript'), 'br');
  assert.equal(selectResponseEncoding('gzip, deflate', 'text/css'), 'gzip');
  assert.equal(selectResponseEncoding('br;q=0, gzip;q=0.8', 'application/json'), 'gzip');
  assert.equal(selectResponseEncoding('br;q=0, gzip;q=0', 'application/json'), 'identity');
  assert.equal(selectResponseEncoding('br, gzip', 'image/webp'), 'identity');
  assert.equal(selectResponseEncoding(undefined, 'text/html'), 'identity');
});

test('emissive Y-band tracking skips dark chunks and propagates torch light accurately', () => {
  const world = new VoxelWorld('OPT-LIGHT-TEST', 'overworld');
  const chunk = world.getChunk(0, 0);

  // Clear chunk completely so no lava/emissives exist
  chunk.blocks.fill(BlockId.Air);
  chunk.minEmissiveY = 64;
  chunk.maxEmissiveY = -1;
  chunk.nonEmptySliceLo = 0;
  chunk.nonEmptySliceHi = 0;

  // Build flat stone floor at y=10
  for (let z = 0; z < CHUNK_SIZE; z++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      world.setBlock(x, 10, z, BlockId.Stone);
    }
  }

  // No emitters yet -> minEmissiveY > maxEmissiveY and all block light is 0
  assert.ok(chunk.minEmissiveY > chunk.maxEmissiveY);
  const darkGrid = computeChunkBlockLight(world, 0, 0);
  assert.equal(sampleLightFromGrid(darkGrid, 8, 11, 8), 0);
  assert.equal(sampleLightFromGrid(darkGrid, 9, 11, 8), 0);

  // Place a torch at (8, 11, 8) -> emissive Y-band updates & BFS propagates light
  world.setBlock(8, 11, 8, BlockId.Torch);
  assert.equal(chunk.minEmissiveY <= 11 && chunk.maxEmissiveY >= 11, true);

  const litGrid = computeChunkBlockLight(world, 0, 0);
  assert.equal(sampleLightFromGrid(litGrid, 8, 11, 8), 14);
  assert.equal(sampleLightFromGrid(litGrid, 9, 11, 8), 13);
  assert.equal(sampleLightFromGrid(litGrid, 10, 11, 8), 12);
});

test('greedy meshing drastically reduces quads on flat grass plains and flat water lakes', () => {
  const world = new VoxelWorld('OPT-MESH-TEST', 'overworld');
  // Pre-load 3x3 chunk neighborhood and clear to Air for deterministic geometry measurement
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const c = world.getChunk(dx, dz);
      c.blocks.fill(BlockId.Air);
      c.nonEmptySliceLo = 0;
      c.nonEmptySliceHi = 0;
      c.minEmissiveY = 64;
      c.maxEmissiveY = -1;
    }
  }

  // Create a flat 16x16 Grass plain at y=12
  for (let z = 0; z < CHUNK_SIZE; z++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      world.setBlock(x, 12, z, BlockId.Grass);
    }
  }
  const grassMesh = buildChunkGeometry(world, 0, 0);
  assert.ok(grassMesh.opaque !== null, 'opaque geometry should be generated');
  // Without grass-top greedy meshing, 16x16 top faces alone emit 256 quads (+ bottom + sides = ~290 quads).
  // With 4x4 patch greedy meshing, 16x16 top faces collapse into 16 quads (~49 quads total including underside & sides)!
  const grassQuadCount = (grassMesh.opaque!.index?.count ?? 0) / 6;
  assert.ok(
    grassQuadCount <= 60,
    `Expected greedy grass chunk to emit <= 60 quads total (vs 280+ unmerged), got ${grassQuadCount}`,
  );
  grassMesh.opaque!.dispose();

  // Replace with a flat 16x16 Water lake at y=12 (with solid stone floor below at y=11)
  for (let z = 0; z < CHUNK_SIZE; z++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      world.setBlock(x, 11, z, BlockId.Stone);
      world.setBlock(x, 12, z, BlockId.Water);
    }
  }
  const waterMesh = buildChunkGeometry(world, 0, 0);
  assert.ok(waterMesh.water !== null, 'water geometry should be generated');
  // Without greedy water surface meshing, 16x16 top water faces alone emit 256 quads + 64 side quads = 320 quads.
  // With 4x4 greedy water surface meshing, top faces merge into 16 quads + 64 side quads = 80 quads!
  const waterQuadCount = (waterMesh.water!.index?.count ?? 0) / 6;
  assert.ok(
    waterQuadCount <= 90,
    `Expected greedy water chunk to emit <= 90 quads total (vs 320 unmerged), got ${waterQuadCount}`,
  );
  waterMesh.opaque?.dispose();
  waterMesh.water!.dispose();
});
