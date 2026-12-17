import {
  buildChunkMeshBuffersFromSnapshot,
  type ChunkMeshSnapshot,
  collectMeshTransferables,
  type SerializableChunkMeshes,
} from '../game/chunkMesherCore';
import { loadRustCanaryWasm } from '../services/rustCanaryWasm';
import { getLocalRustMeshCounters, type RustChunkMeshDelta } from '../services/rustLiveMesher';

export interface ChunkWorkerRequest {
  jobId: number;
  generation: number;
  snapshot: ChunkMeshSnapshot;
}

export interface ChunkWorkerResponse {
  jobId: number;
  generation: number;
  cx: number;
  cz: number;
  meshes: SerializableChunkMeshes;
  rustMeshDelta?: RustChunkMeshDelta;
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ChunkWorkerRequest>) => void) | null;
  postMessage: (message: ChunkWorkerResponse, transfer: Transferable[]) => void;
};

// Boot compiled Rust WASM mesher & lighting kernel inside every chunk Web Worker thread
const wasmReadyPromise =
  typeof fetch === 'function' ? loadRustCanaryWasm('/wasm/mc_canary.wasm').catch(() => null) : Promise.resolve(null);

let wasmInitialized = false;
void wasmReadyPromise.then(() => {
  wasmInitialized = true;
});

workerScope.onmessage = async (event: MessageEvent<ChunkWorkerRequest>) => {
  if (!wasmInitialized) {
    await wasmReadyPromise;
    wasmInitialized = true;
  }
  const { jobId, generation, snapshot } = event.data;
  const before = getLocalRustMeshCounters();
  const meshes = buildChunkMeshBuffersFromSnapshot(snapshot);
  const after = getLocalRustMeshCounters();
  let rustMeshDelta: RustChunkMeshDelta | undefined;
  if (after) {
    const chunksMeshed = after.chunksMeshed - (before?.chunksMeshed ?? 0);
    if (chunksMeshed > 0) {
      rustMeshDelta = {
        chunksMeshed,
        lightGridsComputed: after.lightGridsComputed - (before?.lightGridsComputed ?? 0),
        verticesBuilt: after.verticesBuilt - (before?.verticesBuilt ?? 0),
        indicesBuilt: after.indicesBuilt - (before?.indicesBuilt ?? 0),
      };
    }
  }
  const transferables = collectMeshTransferables(meshes);
  workerScope.postMessage(
    {
      jobId,
      generation,
      cx: snapshot.cx,
      cz: snapshot.cz,
      meshes,
      rustMeshDelta,
    },
    transferables,
  );
};
