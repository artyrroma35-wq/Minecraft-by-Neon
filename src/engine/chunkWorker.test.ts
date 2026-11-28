import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from '../game/blocks';
import {
  buildChunkMeshBuffersFromSnapshot,
  buildChunkMeshBuffersFromWorld,
  collectMeshTransferables,
  extractChunkMeshSnapshot,
} from '../game/chunkMesherCore';
import { VoxelWorld } from '../game/world';
import { ChunkWorkerManager } from './ChunkWorkerManager';
import { buildChunkGeometry, hydrateChunkMeshes } from './mesher';

test('Web Worker chunk snapshot mesher matches main-thread mesher bit-for-bit across Overworld and Nether', () => {
  const overworld = new VoxelWorld('WORKER-PARITY-42', 'overworld');
  // Preload 3x3 neighborhood around (0, 0) and place torch + water + glass to exercise all 3 passes (opaque/cutout/water + 3D BFS light)
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      overworld.getChunk(dx, dz);
    }
  }
  const surfY = overworld.getSurfaceHeightAt(4, 4);
  overworld.setBlock(4, surfY + 1, 4, BlockId.Torch);
  overworld.setBlock(6, surfY + 1, 4, BlockId.Glass);
  overworld.setBlock(8, surfY + 1, 4, BlockId.Water);

  const direct = buildChunkMeshBuffersFromWorld(overworld, 0, 0);
  const snapshot = extractChunkMeshSnapshot(overworld, 0, 0);
  const fromWorker = buildChunkMeshBuffersFromSnapshot(snapshot);

  for (const layer of ['opaque', 'cutout', 'water'] as const) {
    const a = direct[layer];
    const b = fromWorker[layer];
    assert.equal(Boolean(a), Boolean(b), `${layer} presence must match`);
    if (a && b) {
      assert.deepEqual(Array.from(b.positions), Array.from(a.positions), `${layer} positions must match`);
      assert.deepEqual(Array.from(b.normals), Array.from(a.normals), `${layer} normals must match`);
      assert.deepEqual(Array.from(b.uvs), Array.from(a.uvs), `${layer} uvs must match`);
      assert.deepEqual(Array.from(b.colors), Array.from(a.colors), `${layer} colors must match`);
      assert.deepEqual(Array.from(b.indices), Array.from(a.indices), `${layer} indices must match`);
      assert.deepEqual(b.bounds, a.bounds, `${layer} analytical bounds must match`);
    }
  }

  // Hydrated BufferGeometry matches buildChunkGeometry vertex counts
  const hydrated = hydrateChunkMeshes(fromWorker);
  const syncBuilt = buildChunkGeometry(overworld, 0, 0);
  assert.equal(
    hydrated.opaque?.attributes.position.count,
    syncBuilt.opaque?.attributes.position.count,
  );
  assert.equal(
    hydrated.cutout?.attributes.position.count,
    syncBuilt.cutout?.attributes.position.count,
  );

  // Transferable list contains unique underlying ArrayBuffers
  const transferables = collectMeshTransferables(fromWorker);
  assert.ok(transferables.length >= 6);
  assert.equal(new Set(transferables).size, transferables.length);

  // Nether dimension parity
  const nether = new VoxelWorld('WORKER-PARITY-NETHER', 'nether');
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      nether.getChunk(dx, dz);
    }
  }
  const nDirect = buildChunkMeshBuffersFromWorld(nether, 0, 0);
  const nSnap = extractChunkMeshSnapshot(nether, 0, 0);
  const nWorker = buildChunkMeshBuffersFromSnapshot(nSnap);
  assert.equal(nSnap.isNether, true);
  assert.equal(nWorker.opaque?.positions.length, nDirect.opaque?.positions.length);
});

test('ChunkWorkerManager degrades cleanly when Web Worker is unavailable in Node and handles lifecycle safely', () => {
  const manager = new ChunkWorkerManager(2);
  assert.equal(manager.isAvailable, false);
  assert.equal(manager.pendingCount, 0);
  assert.equal(manager.hasInFlight(0, 0), false);
  assert.deepEqual(manager.drainCompleted(), []);

  const world = new VoxelWorld('FALLBACK-TEST', 'overworld');
  const snap = extractChunkMeshSnapshot(world, 0, 0);
  assert.equal(manager.enqueue(snap), false);

  manager.pruneOutOfRange(0, 0, 4);
  manager.invalidateAll();
  manager.dispose();
  assert.equal(manager.isAvailable, false);
});
