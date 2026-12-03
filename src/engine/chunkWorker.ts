import {
  buildChunkMeshBuffersFromSnapshot,
  type ChunkMeshSnapshot,
  collectMeshTransferables,
  type SerializableChunkMeshes,
} from '../game/chunkMesherCore';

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
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<ChunkWorkerRequest>) => void) | null;
  postMessage: (message: ChunkWorkerResponse, transfer: Transferable[]) => void;
};

workerScope.onmessage = (event: MessageEvent<ChunkWorkerRequest>) => {
  const { jobId, generation, snapshot } = event.data;
  const meshes = buildChunkMeshBuffersFromSnapshot(snapshot);
  const transferables = collectMeshTransferables(meshes);
  workerScope.postMessage(
    {
      jobId,
      generation,
      cx: snapshot.cx,
      cz: snapshot.cz,
      meshes,
    },
    transferables,
  );
};
