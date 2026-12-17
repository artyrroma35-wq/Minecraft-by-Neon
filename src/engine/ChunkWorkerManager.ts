import {
  type ChunkMeshSnapshot,
  type SerializableChunkMeshes,
} from '../game/chunkMesherCore';
import { fastChunkKey } from '../game/graphicsMath';
import { recordWorkerRustMeshStats } from '../services/rustLiveLogic';
import type { ChunkWorkerRequest, ChunkWorkerResponse } from './chunkWorker';

export interface CompletedChunkMeshJob {
  cx: number;
  cz: number;
  key: number;
  meshes: SerializableChunkMeshes;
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
}

interface QueuedJob {
  key: number;
  cx: number;
  cz: number;
  generation: number;
  snapshot: ChunkMeshSnapshot;
}

export interface ChunkWorkerManagerOptions {
  poolSize?: number;
  workerFactory?: () => ChunkWorkerLike;
}

/**
 * Coordinates a lightweight pool of Web Workers for off-thread chunk meshing and 3D BFS lighting.
 * Features zero-copy Transferable ArrayBuffers, generation fencing across dimension/seed resets,
 * in-flight deduplication, player-distance prioritization, worker error recovery without key leaks,
 * out-of-range job pruning, and safe main-thread fallback when Worker is unavailable.
 */
export class ChunkWorkerManager {
  private readonly slots: WorkerSlot[] = [];
  private readonly queue: QueuedJob[] = [];
  private readonly inFlightKeys = new Set<number>();
  private readonly completed: CompletedChunkMeshJob[] = [];
  private generation = 1;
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
    const targetCount = opts.poolSize ?? Math.min(6, Math.max(2, Math.floor(hw * 0.6)));

    let created = 0;
    for (let i = 0; i < targetCount; i++) {
      try {
        const worker: ChunkWorkerLike = customFactory
          ? customFactory()
          : new Worker(new URL('./chunkWorker.ts', import.meta.url), { type: 'module' });
        const slot: WorkerSlot = { worker, busy: false, activeKey: null };
        worker.onmessage = (event: MessageEvent<ChunkWorkerResponse>) => {
          this.handleWorkerMessage(slot, event.data);
        };
        worker.onerror = () => {
          // Release activeKey so failed chunks can be safely re-queued instead of stalling forever
          if (slot.activeKey !== null) {
            this.inFlightKeys.delete(slot.activeKey);
            slot.activeKey = null;
          }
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

  hasInFlight(cx: number, cz: number): boolean {
    return this.inFlightKeys.has(fastChunkKey(cx, cz));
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
      queued: this.queue.length,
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
    this.queue.length = 0;
    this.inFlightKeys.clear();
    this.completed.length = 0;
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i].activeKey = null;
    }
  }

  /**
   * Re-orders queued jobs so chunks nearest the player are meshed first during rapid movement or flight.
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
        this.completed.splice(i, 1);
      }
    }
  }

  /**
   * Enqueues a detached chunk snapshot for background Web Worker meshing.
   * Returns false if workers are unavailable or this chunk is already queued/in-flight.
   */
  enqueue(snapshot: ChunkMeshSnapshot): boolean {
    if (!this.isAvailable) return false;
    const key = fastChunkKey(snapshot.cx, snapshot.cz);
    if (this.inFlightKeys.has(key)) return false;

    this.inFlightKeys.add(key);
    this.queue.push({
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
   * Consumes completed off-thread chunk mesh buffers ready for ~0.05ms GPU upload on the main thread.
   */
  drainCompleted(maxCount = 4): CompletedChunkMeshJob[] {
    if (this.completed.length === 0) return [];
    if (this.completed.length <= maxCount) {
      return this.completed.splice(0, this.completed.length);
    }
    return this.completed.splice(0, maxCount);
  }

  private drainQueue(): void {
    if (this.disposed || this.queue.length === 0) return;
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      if (slot.busy || this.queue.length === 0) continue;
      const job = this.queue.shift()!;
      if (job.generation !== this.generation) {
        this.inFlightKeys.delete(job.key);
        continue;
      }
      slot.busy = true;
      slot.activeKey = job.key;
      const transferables: Transferable[] = [];
      for (let n = 0; n < job.snapshot.neighbors.length; n++) {
        const arr = job.snapshot.neighbors[n];
        if (arr) transferables.push(arr.buffer);
      }
      const req: ChunkWorkerRequest = {
        jobId: this.nextJobId++,
        generation: job.generation,
        snapshot: job.snapshot,
      };
      slot.worker.postMessage(req, transferables);
    }
  }

  private handleWorkerMessage(slot: WorkerSlot, data: ChunkWorkerResponse): void {
    slot.busy = false;
    slot.activeKey = null;
    if (this.disposed) return;

    if (data.rustMeshDelta) {
      recordWorkerRustMeshStats(data.rustMeshDelta);
    }

    const key = fastChunkKey(data.cx, data.cz);
    this.inFlightKeys.delete(key);

    if (data.generation === this.generation) {
      this.completed.push({
        cx: data.cx,
        cz: data.cz,
        key,
        meshes: data.meshes,
      });
    }
    this.drainQueue();
  }

  dispose(): void {
    this.disposed = true;
    this.queue.length = 0;
    this.inFlightKeys.clear();
    this.completed.length = 0;
    for (const slot of this.slots) {
      slot.activeKey = null;
      slot.worker.terminate();
    }
    this.slots.length = 0;
  }
}
