import {
  type ChunkMeshSnapshot,
  type SerializableChunkMeshes,
} from '../game/chunkMesherCore';
import type { LodRingBufferData, LodRingSpec } from '../game/distantHorizons';
import { fastChunkKey } from '../game/graphicsMath';
import type { SerializableWorkerChunkData, WorldWorkerConfig } from '../game/world';
import { recordWorkerRustMeshStats } from '../services/rustLiveLogic';
import type { ChunkWorkerRequest, ChunkWorkerResponse } from './chunkWorker';

export interface CompletedChunkMeshJob {
  cx: number;
  cz: number;
  key: number;
  meshes: SerializableChunkMeshes;
  chunkData?: SerializableWorkerChunkData;
}

export interface CompletedLodRingJob {
  ringIndex: number;
  generation: number;
  built: LodRingBufferData;
}

export interface ChunkWorkerLike {
  onmessage: ((event: MessageEvent<ChunkWorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage: (message: ChunkWorkerRequest, transfer: Transferable[]) => void;
  terminate: () => void;
}

export interface ChunkWorkerPoolStats {
  enabled: boolean;
  poolSize: number;
  busyWorkers: number;
  queued: number;
  pending: number;
  completed: number;
  generation: number;
}

interface WorkerSlot {
  worker: ChunkWorkerLike;
  busy: boolean;
  activeKey: number | null;
  activeKind: 'mesh' | 'lodRing' | null;
}

interface QueuedSnapshotJob {
  kind: 'snapshot';
  key: number;
  cx: number;
  cz: number;
  generation: number;
  snapshot: ChunkMeshSnapshot;
}

interface QueuedGenMeshJob {
  kind: 'genMesh';
  key: number;
  cx: number;
  cz: number;
  generation: number;
  worldConfig: WorldWorkerConfig;
}

interface QueuedLodRingJob {
  kind: 'lodRing';
  ringIndex: number;
  generation: number;
  anchorChunkX: number;
  anchorChunkZ: number;
  spec: LodRingSpec;
  worldConfig: WorldWorkerConfig;
}

type QueuedChunkJob = QueuedSnapshotJob | QueuedGenMeshJob;

export interface ChunkWorkerManagerOptions {
  poolSize?: number;
  workerFactory?: () => ChunkWorkerLike;
}

/**
 * Coordinates a multi-core pool of Rust WASM Web Workers for parallel off-thread:
 *  - Deterministic chunk terrain generation + compiled Rust WASM 3D RGB lighting & greedy meshing
 *  - Parallel 512-chunk Ultra-Horizon Distant Horizons LOD ring construction
 *  - Direct snapshot Rust WASM meshing for modified chunks
 * Features zero-copy Transferable ArrayBuffers, generation fencing across dimension/seed resets,
 * in-flight deduplication, player-distance prioritization, worker error recovery without key leaks,
 * out-of-range job pruning, and safe main-thread fallback when Worker is unavailable.
 */
export class ChunkWorkerManager {
  private readonly slots: WorkerSlot[] = [];
  private readonly queue: QueuedChunkJob[] = [];
  private readonly lodQueue: QueuedLodRingJob[] = [];
  private readonly inFlightKeys = new Set<number>();
  private readonly completedKeys = new Set<number>();
  private readonly completed: CompletedChunkMeshJob[] = [];
  private readonly completedLod: CompletedLodRingJob[] = [];
  private generation = 1;
  private lodGeneration = 1;
  private nextJobId = 1;
  private disposed = false;
  private readonly workerEnabled: boolean;

  constructor(optionsOrPoolSize?: number | ChunkWorkerManagerOptions) {
    const opts: ChunkWorkerManagerOptions =
      typeof optionsOrPoolSize === 'number'
        ? { poolSize: optionsOrPoolSize }
        : (optionsOrPoolSize ?? {});

    const customFactory = opts.workerFactory;
    const canUseNativeWorker =
      typeof Worker !== 'undefined' &&
      typeof window !== 'undefined' &&
      typeof import.meta !== 'undefined' &&
      typeof import.meta.url === 'string';

    if (!customFactory && !canUseNativeWorker) {
      this.workerEnabled = false;
      return;
    }

    const hw = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    // Scale pool across all spare CPU cores (up to 12 parallel Rust WASM workers)
    const targetCount = opts.poolSize ?? Math.min(12, Math.max(2, hw - 1));

    let created = 0;
    for (let i = 0; i < targetCount; i++) {
      try {
        const worker: ChunkWorkerLike = customFactory
          ? customFactory()
          : new Worker(new URL('./chunkWorker.ts', import.meta.url), { type: 'module' });
        const slot: WorkerSlot = { worker, busy: false, activeKey: null, activeKind: null };
        worker.onmessage = (event: MessageEvent<ChunkWorkerResponse>) => {
          this.handleWorkerMessage(slot, event.data);
        };
        worker.onerror = () => {
          // Release activeKey so failed chunks can be safely re-queued instead of stalling forever
          if (slot.activeKey !== null) {
            this.inFlightKeys.delete(slot.activeKey);
            slot.activeKey = null;
          }
          slot.activeKind = null;
          slot.busy = false;
          this.drainQueue();
        };
        this.slots.push(slot);
        created++;
      } catch {
        break;
      }
    }
    this.workerEnabled = created > 0;
  }

  get isAvailable(): boolean {
    return this.workerEnabled && !this.disposed;
  }

  get pendingCount(): number {
    return this.inFlightKeys.size;
  }

  get pendingLodCount(): number {
    let busyLod = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].busy && this.slots[i].activeKind === 'lodRing') busyLod++;
    }
    return this.lodQueue.length + busyLod;
  }

  hasInFlight(cx: number, cz: number): boolean {
    const key = fastChunkKey(cx, cz);
    return this.inFlightKeys.has(key) || this.completedKeys.has(key);
  }

  getStats(): ChunkWorkerPoolStats {
    let busyWorkers = 0;
    for (let i = 0; i < this.slots.length; i++) {
      if (this.slots[i].busy) busyWorkers++;
    }
    return {
      enabled: this.isAvailable,
      poolSize: this.slots.length,
      busyWorkers,
      queued: this.queue.length + this.lodQueue.length,
      pending: this.inFlightKeys.size,
      completed: this.completed.length,
      generation: this.generation,
    };
  }

  /**
   * Invalidates all queued and in-flight jobs (called on world reset, seed change, or dimension switch).
   */
  invalidateAll(): void {
    this.generation++;
    this.lodGeneration++;
    this.queue.length = 0;
    this.lodQueue.length = 0;
    this.inFlightKeys.clear();
    this.completedKeys.clear();
    this.completed.length = 0;
    this.completedLod.length = 0;
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].activeKey = null;
    }
  }

  /**
   * Invalidates only pending 512-chunk Distant Horizons LOD ring jobs (without disturbing near-chunk meshing).
   */
  invalidateLodJobs(): number {
    this.lodGeneration++;
    this.lodQueue.length = 0;
    this.completedLod.length = 0;
    return this.lodGeneration;
  }

  /**
   * Re-orders queued chunk jobs so chunks nearest the player are built first during rapid movement or flight.
   */
  prioritizeNear(pcx: number, pcz: number): void {
    if (this.queue.length <= 1) return;
    this.queue.sort((a, b) => {
      const da = (a.cx - pcx) * (a.cx - pcx) + (a.cz - pcz) * (a.cz - pcz);
      const db = (b.cx - pcx) * (b.cx - pcx) + (b.cz - pcz) * (b.cz - pcz);
      return da - db;
    });
  }

  /**
   * Cancels queued chunks that are no longer within the active circular near-detail radius during fast movement/flight.
   */
  pruneOutOfRange(pcx: number, pcz: number, maxRadius: number): void {
    const r = Math.max(0, maxRadius) + 0.5;
    const maxDistSq = r * r;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      const dx = q.cx - pcx;
      const dz = q.cz - pcz;
      if (dx * dx + dz * dz > maxDistSq) {
        this.inFlightKeys.delete(q.key);
        this.queue.splice(i, 1);
      }
    }
    for (let i = this.completed.length - 1; i >= 0; i--) {
      const c = this.completed[i];
      const dx = c.cx - pcx;
      const dz = c.cz - pcz;
      if (dx * dx + dz * dz > maxDistSq) {
        this.completedKeys.delete(c.key);
        this.completed.splice(i, 1);
      }
    }
  }

  /**
   * Enqueues a detached chunk snapshot for background Rust WASM Web Worker meshing.
   * Returns false if workers are unavailable or this chunk is already queued/in-flight.
   */
  enqueue(snapshot: ChunkMeshSnapshot): boolean {
    if (!this.isAvailable) return false;
    const key = fastChunkKey(snapshot.cx, snapshot.cz);
    if (this.inFlightKeys.has(key) || this.completedKeys.has(key)) return false;

    this.inFlightKeys.add(key);
    this.queue.push({
      kind: 'snapshot',
      key,
      cx: snapshot.cx,
      cz: snapshot.cz,
      generation: this.generation,
      snapshot,
    });
    this.drainQueue();
    return true;
  }

  /**
   * Fast-path O(1) coordinate dispatch: generates terrain + neighbors AND runs compiled Rust WASM
   * lighting & greedy meshing 100% off the main thread in parallel across all worker cores.
   */
  enqueueGenerateAndMesh(cx: number, cz: number, worldConfig: WorldWorkerConfig): boolean {
    if (!this.isAvailable) return false;
    const key = fastChunkKey(cx, cz);
    if (this.inFlightKeys.has(key) || this.completedKeys.has(key)) return false;

    this.inFlightKeys.add(key);
    this.queue.push({
      kind: 'genMesh',
      key,
      cx,
      cz,
      generation: this.generation,
      worldConfig,
    });
    this.drainQueue();
    return true;
  }

  /**
   * Dispatches a 512-chunk Ultra-Horizon Distant Horizons LOD ring to build in parallel on a worker core.
   */
  enqueueLodRing(
    worldConfig: WorldWorkerConfig,
    anchorChunkX: number,
    anchorChunkZ: number,
    spec: LodRingSpec,
    generation = this.lodGeneration,
  ): boolean {
    if (!this.isAvailable) return false;
    this.lodQueue.push({
      kind: 'lodRing',
      ringIndex: spec.ringIndex,
      generation,
      anchorChunkX,
      anchorChunkZ,
      spec,
      worldConfig,
    });
    this.drainQueue();
    return true;
  }

  /**
   * Consumes completed off-thread chunk mesh buffers ready for ~0.05ms GPU upload on the main thread.
   */
  drainCompleted(maxCount = 4): CompletedChunkMeshJob[] {
    if (this.completed.length === 0) return [];
    const batch =
      this.completed.length <= maxCount
        ? this.completed.splice(0, this.completed.length)
        : this.completed.splice(0, maxCount);
    for (let i = 0; i < batch.length; i++) {
      this.completedKeys.delete(batch[i].key);
    }
    return batch;
  }

  /**
   * Consumes completed off-thread 512-chunk Ultra-Horizon LOD ring buffers for instant GPU attachment.
   */
  drainCompletedLodRings(): CompletedLodRingJob[] {
    if (this.completedLod.length === 0) return [];
    return this.completedLod.splice(0, this.completedLod.length);
  }

  private preferredRegionSlot(cx: number, cz: number): number {
    const count = this.slots.length;
    if (count <= 1) return 0;
    const rx = cx >> 2;
    const rz = cz >> 2;
    const h = (Math.imul(rx, 73856093) ^ Math.imul(rz, 19349663)) >>> 0;
    return h % count;
  }

  private takeNextJobForSlot(slotIndex: number): QueuedChunkJob | null {
    // Drop any stale generation jobs at the head first
    while (this.queue.length > 0 && this.queue[0].generation !== this.generation) {
      const stale = this.queue.shift()!;
      this.inFlightKeys.delete(stale.key);
    }
    if (this.queue.length === 0) return null;

    // Prefer a genMesh job in the same 4x4 chunk super-region so this worker reuses its cached neighbors.
    // Limit scan window to the closest front jobs so near-to-far streaming priority is strictly preserved.
    const scanLimit = Math.min(this.queue.length, this.slots.length * 4);
    for (let idx = 0; idx < scanLimit; idx++) {
      const candidate = this.queue[idx];
      if (candidate.generation !== this.generation) {
        this.inFlightKeys.delete(candidate.key);
        this.queue.splice(idx, 1);
        idx--;
        continue;
      }
      if (candidate.kind === 'genMesh' && this.preferredRegionSlot(candidate.cx, candidate.cz) === slotIndex) {
        this.queue.splice(idx, 1);
        return candidate;
      }
    }

    // Work-stealing fallback: never leave a worker core idle
    while (this.queue.length > 0) {
      const next = this.queue.shift()!;
      if (next.generation !== this.generation) {
        this.inFlightKeys.delete(next.key);
        continue;
      }
      return next;
    }
    return null;
  }

  private drainQueue(): void {
    if (this.disposed) return;
    if (this.lodQueue.length === 0 && this.queue.length === 0) return;

    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.busy) continue;

      // Prioritize parallel Ultra-Horizon LOD rings first if any were explicitly queued
      while (this.lodQueue.length > 0) {
        const lodJob = this.lodQueue.shift()!;
        if (lodJob.generation !== this.lodGeneration) continue;
        slot.busy = true;
        slot.activeKey = null;
        slot.activeKind = 'lodRing';
        slot.worker.postMessage(
          {
            kind: 'lodRing',
            jobId: this.nextJobId++,
            generation: lodJob.generation,
            anchorChunkX: lodJob.anchorChunkX,
            anchorChunkZ: lodJob.anchorChunkZ,
            spec: lodJob.spec,
            worldConfig: lodJob.worldConfig,
          },
          [],
        );
        break;
      }
      if (slot.busy) continue;

      const job = this.takeNextJobForSlot(i);
      if (job) {
        slot.busy = true;
        slot.activeKey = job.key;
        slot.activeKind = 'mesh';

        if (job.kind === 'genMesh') {
          slot.worker.postMessage(
            {
              kind: 'genMesh',
              jobId: this.nextJobId++,
              generation: job.generation,
              cx: job.cx,
              cz: job.cz,
              worldConfig: job.worldConfig,
            },
            [],
          );
        } else {
          const transferables: Transferable[] = [];
          for (let n = 0; n < job.snapshot.neighbors.length; n++) {
            const arr = job.snapshot.neighbors[n];
            if (arr) transferables.push(arr.buffer);
          }
          slot.worker.postMessage(
            {
              kind: 'snapshot',
              jobId: this.nextJobId++,
              generation: job.generation,
              snapshot: job.snapshot,
            },
            transferables,
          );
        }
      }

      if (this.lodQueue.length === 0 && this.queue.length === 0) break;
    }
  }

  private handleWorkerMessage(slot: WorkerSlot, data: ChunkWorkerResponse): void {
    slot.busy = false;
    slot.activeKey = null;
    slot.activeKind = null;
    if (this.disposed) return;

    if (data.kind === 'lodRing') {
      if (data.generation === this.lodGeneration) {
        this.completedLod.push({
          ringIndex: data.ringIndex,
          generation: data.generation,
          built: data.built,
        });
      }
      this.drainQueue();
      return;
    }

    if (data.rustMeshDelta) {
      recordWorkerRustMeshStats(data.rustMeshDelta);
    }

    const key = fastChunkKey(data.cx, data.cz);
    this.inFlightKeys.delete(key);

    if (data.generation === this.generation && !this.completedKeys.has(key)) {
      this.completedKeys.add(key);
      this.completed.push({
        cx: data.cx,
        cz: data.cz,
        key,
        meshes: data.meshes,
        chunkData: data.chunkData,
      });
    }
    this.drainQueue();
  }

  dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
    this.lodQueue.length = 0;
    this.inFlightKeys.clear();
    this.completedKeys.clear();
    this.completed.length = 0;
    this.completedLod.length = 0;
    for (const slot of this.slots) {
      slot.activeKey = null;
      slot.activeKind = null;
      slot.worker.terminate();
    }
    this.slots.length = 0;
  }
}
