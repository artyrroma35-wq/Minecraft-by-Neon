import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';

import { BlockId } from '../game/blocks';
import {
  buildChunkMeshBuffersFromSnapshot,
  buildChunkMeshBuffersFromWorld,
  extractChunkMeshSnapshot,
} from '../game/chunkMesherCore';
import { createInitialPlayerState, stepPlayerPhysics } from '../game/physics';
import { raycastVoxel } from '../game/raycast';
import { VoxelWorld } from '../game/world';
import { runRustCanaryBenchmarkSuite, sampleRustCanaryTerrainGrid } from './rustCanaryBenchmark';
import { hashSeedStringToU32, instantiateRustCanaryFromBytes } from './rustCanaryWasm';
import {
  clearRustLiveWorld,
  getRustLiveLogicStats,
  setRustLiveLogicTestKernel,
  stepMobsBatchInRust,
  syncBlockEditToRustLive,
  syncChunkToRustLive,
} from './rustLiveLogic';

const WASM_PATH = resolve(process.cwd(), 'public/wasm/mc_canary.wasm');

test('compiled Rust Canary WASM kernel boots and runs all core subsystems', async () => {
  const wasmBytes = await readFile(WASM_PATH);
  assert.ok(wasmBytes.byteLength > 100_000, 'mc_canary.wasm should be a real compiled binary');

  const kernel = await instantiateRustCanaryFromBytes(wasmBytes);
  assert.equal(kernel.ready, true);
  assert.equal(kernel.version(), 10_500);

  // Verify direct GPU terrain, mob, HUD, and stereo audio linear memory output
  assert.ok(kernel.raw.canary_gpu_vertex_floats() > 10_000, 'Rust WASM should emit GPU terrain vertices');
  assert.ok(kernel.raw.canary_gpu_index_count() > 3_000, 'Rust WASM should emit GPU terrain indices');
  assert.ok(kernel.raw.canary_mob_vertex_floats() > 1_000, 'Rust WASM should emit 3D SoA mob vertices');
  kernel.setScreen(1);
  kernel.frame(1 / 60, 1440, 900);
  assert.ok(kernel.raw.canary_hud_quad_count() >= 20, 'Rust WASM should emit 2D HUD quads from mc_ui');
  assert.equal(kernel.raw.canary_audio_pull_stereo(512), 1024);

  // Live Rust MinecraftEngine simulation
  assert.equal(kernel.initEngine('canary-seed-1337', false, 16), true);
  kernel.setLook(0.25, -0.1);
  kernel.setMove(1.0, 0.0, true, true);
  let lastTick = 0;
  for (let i = 0; i < 30; i += 1) {
    lastTick = kernel.step(1 / 60);
  }
  assert.equal(lastTick, 30);
  assert.equal(kernel.ticks(), 30);
  assert.ok(kernel.playerHealth() > 0);
  assert.ok(kernel.playerHunger() > 0);
  const pos = kernel.playerPosition();
  assert.ok(Number.isFinite(pos.x) && Number.isFinite(pos.y) && Number.isFinite(pos.z));
  assert.ok(kernel.renderedChunks() > 0, 'Rust engine should stream chunks during stepping');

  // u64 Binary Greedy Mesher over full -64..319 paletted chunk
  const mesh = kernel.binaryGreedyMeshChunk(1337, 0, 0);
  assert.ok(mesh.rawQuads > 5_000, `expected >5k raw quads, got ${mesh.rawQuads}`);
  assert.ok(mesh.mergedQuads > 0 && mesh.mergedQuads < mesh.rawQuads);
  assert.ok(mesh.reductionRatio > 1.5, `expected greedy compression >1.5x, got ${mesh.reductionRatio}`);
  assert.equal(mesh.vertices, mesh.mergedQuads * 4);

  // 512-chunk concentric circular streaming disk
  assert.equal(kernel.concentricDiskCount(512), 824_721);

  // 32-bit float 655.35 kHz 7.1 Surround DSP audio + 192 kHz True-Stereo Cave IR
  const rms = kernel.audioRender71(512);
  assert.ok(Number.isFinite(rms) && rms > 0.0005, `expected audible DSP RMS, got ${rms}`);
  assert.ok(kernel.audioIr192kLen() > 400_000);

  // SoA Mob AI stepping
  assert.equal(kernel.mobSoaStep(48, 12), 48);

  // Deterministic 2D/3D Rust noise
  const n1 = kernel.noiseFbm2d('world-42', 12.5, -34.25, 4);
  const n2 = kernel.noiseFbm2d('world-42', 12.5, -34.25, 4);
  assert.equal(n1, n2);
  assert.ok(Number.isFinite(kernel.noise3d(42, 1.5, 2.5, 3.5)));

  // Deterministic seed hashing
  assert.equal(hashSeedStringToU32('alpha'), hashSeedStringToU32('alpha'));
  assert.notEqual(hashSeedStringToU32('alpha'), hashSeedStringToU32('beta'));

  // Preview benchmark suite & terrain heightmap sampler
  const report = runRustCanaryBenchmarkSuite(kernel, 'preview-seed', 2, -1);
  assert.equal(report.rows.length, 6);
  assert.equal(report.disk512Count, 824_721);
  assert.equal(report.mobsSurvived, 128);
  assert.equal(report.engineTicks, 60);
  assert.ok(report.totalMs >= 0);

  const grid = sampleRustCanaryTerrainGrid(kernel, 'preview-seed', 2, -1, 16);
  assert.equal(grid.size, 16);
  assert.equal(grid.values.length, 256);
  assert.ok(grid.max > grid.min);
});

test('Rust Canary WASM stress marathon: 9 chunks greedy mesh, 256 mobs, 16k 7.1 audio, 200 ticks', async () => {
  const wasmBytes = await readFile(WASM_PATH);
  const kernel = await instantiateRustCanaryFromBytes(wasmBytes);

  assert.equal(kernel.initEngine('wasm-mega-stress', false, 24), true);
  kernel.setMove(1.0, 0.2, true, true);
  for (let i = 0; i < 200; i += 1) {
    kernel.setLook(Math.sin(i * 0.05) * 0.5, -0.05);
    kernel.step(1 / 60);
  }
  assert.equal(kernel.ticks(), 200);
  assert.ok(kernel.renderedChunks() > 100);

  let totalRaw = 0;
  let totalMerged = 0;
  for (let cx = -1; cx <= 1; cx += 1) {
    for (let cz = -1; cz <= 1; cz += 1) {
      const m = kernel.binaryGreedyMeshChunk(2026, cx, cz);
      totalRaw += m.rawQuads;
      totalMerged += m.mergedQuads;
    }
  }
  assert.ok(totalRaw > 80_000, `expected >80k raw quads across 9 chunks, got ${totalRaw}`);
  assert.ok(totalRaw / totalMerged > 2.0, 'expected >2x greedy compression across 9 chunks');

  assert.equal(kernel.mobSoaStep(256, 60), 256);
  const rms16k = kernel.audioRender71(16_384);
  assert.ok(Number.isFinite(rms16k) && rms16k > 0.0001);
  assert.equal(kernel.concentricDiskCount(512), 824_721);
});

test('Hybrid Rust Live Logic executes player physics, 3D DDA raycast, and batched mob AI via mc_canary.wasm', async () => {
  const wasmBytes = await readFile(WASM_PATH);
  const kernel = await instantiateRustCanaryFromBytes(wasmBytes);
  setRustLiveLogicTestKernel(kernel);

  try {
    clearRustLiveWorld();
    const chunk = new Uint8Array(16 * 64 * 16);
    for (let lz = 0; lz < 16; lz += 1) {
      for (let lx = 0; lx < 16; lx += 1) {
        chunk[(20 << 8) | (lz << 4) | lx] = BlockId.Stone;
      }
    }
    assert.equal(syncChunkToRustLive(0, 0, chunk), true);
    assert.equal(syncBlockEditToRustLive(8, 22, 8, BlockId.OakPlanks), true);

    // Dummy TS getBlock always returns Air — proves Rust WASM owns physics & raycast!
    const dummyGetBlock = () => BlockId.Air;

    // 1. Player drops onto Rust floor y=21 and jumps
    const player = createInitialPlayerState(4.5, 22.0, 4.5, 0);
    for (let i = 0; i < 45; i += 1) {
      stepPlayerPhysics(
        player,
        { forward: 0, strafe: 0, jumpHeld: false, jumpJustPressed: false, sprint: false, sneak: false, creative: false },
        1 / 60,
        dummyGetBlock,
      );
    }
    assert.equal(player.onGround, true);
    assert.ok(Math.abs(player.y - 21.0) < 0.02, `expected player on Rust floor y=21, got ${player.y}`);

    // 2. 3D DDA voxel raycast hits OakPlanks at (8, 22, 8) purely from Rust store
    const hit = raycastVoxel(8.5, 22.5, 4.5, 0, 0, 1, 6.0, dummyGetBlock, false);
    assert.ok(hit !== null, 'Rust DDA raycast should hit synced OakPlanks');
    assert.equal(hit.x, 8);
    assert.equal(hit.y, 22);
    assert.equal(hit.z, 8);
    assert.equal(hit.nz, -1);
    assert.equal(hit.blockId, BlockId.OakPlanks);

    // 3. Batched mob solver separates close mobs and snaps them onto Rust floor y=21
    const mobs = [
      {
        x: 6.0, y: 22.0, z: 6.0, vx: 0, vy: 0, vz: 0,
        targetVx: 0, targetVz: 0, flags: 0, maxSafeDrop: 3,
        idleTime: 0, wanderYaw: 0, panicYaw: 0, strafeSign: 1,
      },
      {
        x: 6.3, y: 22.0, z: 6.0, vx: 0, vy: 0, vz: 0,
        targetVx: 0, targetVz: 0, flags: 0, maxSafeDrop: 3,
        idleTime: 0, wanderYaw: 0, panicYaw: 0, strafeSign: -1,
      },
    ];
    for (let i = 0; i < 40; i += 1) {
      assert.equal(stepMobsBatchInRust(mobs, 1 / 60, 21.0), true);
    }
    assert.ok(Math.abs(mobs[1].x - mobs[0].x) > 0.45, 'Rust mob batch should separate overlapping mobs');
    assert.ok(Math.abs(mobs[0].y - 21.0) < 0.05, 'Rust mob batch should settle mob on floor y=21');

    const stats = getRustLiveLogicStats();
    assert.equal(stats.active, true);
    assert.equal(stats.chunksSynced, 1);
    assert.ok(stats.physicsSteps >= 45);
    assert.ok(stats.raycastCalls >= 1);
    assert.ok(stats.mobBatchSteps >= 40);
    assert.ok(stats.mobEntitiesStepped >= 80);
    assert.ok(stats.blockEditsSynced >= 1);
  } finally {
    setRustLiveLogicTestKernel(null);
  }
});

test('Rust WASM chunk lighting & 4K PBR geometry mesher matches TS mesher parity across Overworld & Nether', async () => {
  const wasmBytes = await readFile(WASM_PATH);
  const kernel = await instantiateRustCanaryFromBytes(wasmBytes);

  // Build Overworld + Nether worlds with full 3x3 chunk neighborhoods + torches + glass + water + tall grass
  const overworld = new VoxelWorld('RUST-MESH-PARITY-99', 'overworld');
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      overworld.getChunk(dx, dz);
    }
  }
  const sy = overworld.getSurfaceHeightAt(6, 6);
  overworld.setBlock(6, sy + 1, 6, BlockId.Torch);
  overworld.setBlock(8, sy + 1, 6, BlockId.Glass);
  overworld.setBlock(10, sy + 1, 6, BlockId.TallGrass);
  overworld.setBlock(12, sy + 1, 6, BlockId.Water);
  overworld.setBlock(13, sy + 1, 6, BlockId.Water);

  const nether = new VoxelWorld('RUST-MESH-NETHER-99', 'nether');
  for (let dz = -1; dz <= 1; dz += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      nether.getChunk(dx, dz);
    }
  }

  // Reference TS build (no Rust kernel attached)
  setRustLiveLogicTestKernel(null);
  const tsOverworld = buildChunkMeshBuffersFromWorld(overworld, 0, 0);
  const tsNether = buildChunkMeshBuffersFromWorld(nether, 0, 0);

  // Rust WASM build (kernel attached)
  setRustLiveLogicTestKernel(kernel);
  try {
    const rustOverworld = buildChunkMeshBuffersFromWorld(overworld, 0, 0);
    const rustOverworldSnap = buildChunkMeshBuffersFromSnapshot(extractChunkMeshSnapshot(overworld, 0, 0));
    const rustNether = buildChunkMeshBuffersFromWorld(nether, 0, 0);

    for (const layer of ['opaque', 'cutout', 'water'] as const) {
      const tsBuf = tsOverworld[layer];
      const ruBuf = rustOverworld[layer];
      const ruSnapBuf = rustOverworldSnap[layer];
      assert.equal(Boolean(ruBuf), Boolean(tsBuf), `Overworld ${layer} presence must match`);
      assert.equal(Boolean(ruSnapBuf), Boolean(tsBuf), `Overworld snapshot ${layer} presence must match`);
      if (tsBuf && ruBuf && ruSnapBuf) {
        assert.equal(ruBuf.positions.length, tsBuf.positions.length, `Overworld ${layer} vertex count must match`);
        assert.equal(ruBuf.indices.length, tsBuf.indices.length, `Overworld ${layer} index count must match`);
        assert.deepEqual(Array.from(ruBuf.positions), Array.from(ruSnapBuf.positions), `${layer} world vs snapshot must match`);

        // Verify exact analytical bounds parity across all layers
        assert.ok(ruBuf.bounds && tsBuf.bounds);
        assert.ok(Math.abs(ruBuf.bounds.minX - tsBuf.bounds.minX) < 1e-4);
        assert.ok(Math.abs(ruBuf.bounds.minY - tsBuf.bounds.minY) < 1e-4);
        assert.ok(Math.abs(ruBuf.bounds.minZ - tsBuf.bounds.minZ) < 1e-4);
        assert.ok(Math.abs(ruBuf.bounds.maxX - tsBuf.bounds.maxX) < 1e-4);
        assert.ok(Math.abs(ruBuf.bounds.maxY - tsBuf.bounds.maxY) < 1e-4);
        assert.ok(Math.abs(ruBuf.bounds.maxZ - tsBuf.bounds.maxZ) < 1e-4);

        if (layer !== 'cutout') {
          // Opaque & water match vertex-for-vertex in exact order
          for (let i = 0; i < tsBuf.positions.length; i += 1) {
            assert.ok(
              Math.abs(ruBuf.positions[i] - tsBuf.positions[i]) < 1e-4,
              `Overworld ${layer} pos[${i}] mismatch: rust=${ruBuf.positions[i]} ts=${tsBuf.positions[i]}`,
            );
            assert.ok(
              Math.abs(ruBuf.normals[i] - tsBuf.normals[i]) < 1e-4,
              `Overworld ${layer} norm[${i}] mismatch`,
            );
            assert.ok(
              Math.abs(ruBuf.colors[i] - tsBuf.colors[i]) < 2e-3,
              `Overworld ${layer} color[${i}] mismatch: rust=${ruBuf.colors[i]} ts=${tsBuf.colors[i]}`,
            );
          }
          assert.deepEqual(Array.from(ruBuf.indices), Array.from(tsBuf.indices), `Overworld ${layer} indices must match`);
        } else {
          // Cutout has appended special block (Torch) after Rust-built Glass/TallGrass/Leaves: verify exact vertex multiset
          const toSortedKeys = (b: typeof tsBuf) => {
            const keys: string[] = [];
            const vc = b.positions.length / 3;
            for (let v = 0; v < vc; v += 1) {
              const p3 = v * 3;
              keys.push(
                `${b.positions[p3].toFixed(3)},${b.positions[p3 + 1].toFixed(3)},${b.positions[p3 + 2].toFixed(3)}|` +
                  `${b.colors[p3].toFixed(2)},${b.colors[p3 + 1].toFixed(2)},${b.colors[p3 + 2].toFixed(2)}`,
              );
            }
            return keys.sort();
          };
          assert.deepEqual(toSortedKeys(ruBuf), toSortedKeys(tsBuf), 'Overworld cutout vertex multiset must match');
        }
        if (tsBuf.tileRects && ruBuf.tileRects) {
          assert.equal(ruBuf.tileRects.length, tsBuf.tileRects.length);
        }
        if (tsBuf.sways && ruBuf.sways) {
          assert.equal(ruBuf.sways.length, tsBuf.sways.length);
        }
      }
    }

    assert.ok(rustNether.opaque && tsNether.opaque);
    assert.equal(rustNether.opaque.positions.length, tsNether.opaque.positions.length);
    assert.equal(rustNether.opaque.indices.length, tsNether.opaque.indices.length);

    const stats = getRustLiveLogicStats();
    assert.ok(stats.chunksMeshed >= 3, `expected >=3 chunks meshed in Rust, got ${stats.chunksMeshed}`);
    assert.ok(stats.lightGridsComputed >= 3);
    assert.ok(stats.verticesBuilt > 1000);
    assert.ok(stats.indicesBuilt > 1500);
  } finally {
    setRustLiveLogicTestKernel(null);
  }
});

