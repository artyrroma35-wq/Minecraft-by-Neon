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
import { ChunkWorkerManager, type ChunkWorkerLike } from './ChunkWorkerManager';
import type { ChunkWorkerRequest, ChunkWorkerResponse } from './chunkWorker';
import { buildChunkGeometry, hydrateChunkMeshes } from './mesher';

class FakeChunkWorker implements ChunkWorkerLike {
  onmessage: ((event: MessageEvent<ChunkWorkerResponse>) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  readonly received: Array<{ req: ChunkWorkerRequest; transferCount: number }> = [];
  terminated = false;

  postMessage(message: ChunkWorkerRequest, transfer: Transferable[]): void {
    this.received.push({ req: message, transferCount: transfer.length });
  }

  completeLatest(): void {
    const last = this.received[this.received.length - 1];
    if (!last || !this.onmessage) return;
    const meshes = buildChunkMeshBuffersFromSnapshot(last.req.snapshot);
    this.onmessage({
      data: {
        jobId: last.req.jobId,
        generation: last.req.generation,
        cx: last.req.snapshot.cx,
        cz: last.req.snapshot.cz,
        meshes,
      },
    } as MessageEvent<ChunkWorkerResponse>);
  }

  failLatest(): void {
    this.onerror?.(new Event('error') as ErrorEvent);
  }

  terminate(): void {
    this.terminated = true;
  }
}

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
  assert.equal(manager.getStats().poolSize, 0);

  const world = new VoxelWorld('FALLBACK-TEST', 'overworld');
  const snap = extractChunkMeshSnapshot(world, 0, 0);
  assert.equal(manager.enqueue(snap), false);

  manager.pruneOutOfRange(0, 0, 4);
  manager.prioritizeNear(0, 0);
  manager.invalidateAll();
  manager.dispose();
  assert.equal(manager.isAvailable, false);
});

test('ChunkWorkerManager enforces deduplication, distance prioritization, generation fencing, and error key-leak recovery', () => {
  const workers: FakeChunkWorker[] = [];
  const manager = new ChunkWorkerManager({
    poolSize: 1,
    workerFactory: () => {
      const w = new FakeChunkWorker();
      workers.push(w);
      return w;
    },
  });

  assert.equal(manager.isAvailable, true);
  assert.equal(workers.length, 1);
  const world = new VoxelWorld('POOL-SCHEDULE-TEST', 'overworld');

  // Enqueue chunk (0, 0) -> dispatched immediately to worker[0]
  assert.equal(manager.enqueue(extractChunkMeshSnapshot(world, 0, 0)), true);
  // Duplicate enqueue must be rejected while in-flight
  assert.equal(manager.enqueue(extractChunkMeshSnapshot(world, 0, 0)), false);
  assert.equal(workers[0].received.length, 1);
  assert.ok(workers[0].received[0].transferCount >= 1);

  // Enqueue far chunk (5, 5) then near chunk (1, 0), then prioritize near (1, 0)
  assert.equal(manager.enqueue(extractChunkMeshSnapshot(world, 5, 5)), true);
  assert.equal(manager.enqueue(extractChunkMeshSnapshot(world, 1, 0)), true);
  manager.prioritizeNear(1, 0);

  // Simulate worker error on (0, 0): must release (0, 0) from inFlightKeys and immediately dispatch closest queued chunk (1, 0)
  workers[0].failLatest();
  assert.equal(manager.hasInFlight(0, 0), false, 'Failed chunk key must not leak in inFlightKeys');
  assert.equal(workers[0].received.length, 2);
  assert.equal(workers[0].received[1].req.snapshot.cx, 1);
  assert.equal(workers[0].received[1].req.snapshot.cz, 0);

  // Prune far chunk (5, 5) out of radius 2
  manager.pruneOutOfRange(1, 0, 2);
  assert.equal(manager.hasInFlight(5, 5), false);

  // Complete (1, 0) and verify result drains cleanly
  workers[0].completeLatest();
  const completed = manager.drainCompleted(4);
  assert.equal(completed.length, 1);
  assert.equal(completed[0].cx, 1);
  assert.equal(completed[0].cz, 0);

  // Generation fencing: invalidateAll drops stale in-flight completions
  assert.equal(manager.enqueue(extractChunkMeshSnapshot(world, 2, 2)), true);
  manager.invalidateAll();
  workers[0].completeLatest();
  assert.deepEqual(manager.drainCompleted(), []);

  // Dispose terminates workers
  manager.dispose();
  assert.equal(workers[0].terminated, true);
  assert.equal(manager.isAvailable, false);
});
