import {
  buildChunkMeshBuffersFromSnapshot,
  buildChunkMeshBuffersFromWorld,
  type ChunkMeshSnapshot,
  collectMeshTransferables,
  type SerializableChunkMeshes,
} from '../game/chunkMesherCore';
import { buildLodRingBuffers, type LodRingBufferData, type LodRingSpec } from '../game/distantHorizons';
import { type SerializableWorkerChunkData, VoxelWorld, type WorldWorkerConfig } from '../game/world';
import { loadRustCanaryWasm } from '../services/rustCanaryWasm';
import { getLocalRustMeshCounters, type RustChunkMeshDelta } from '../services/rustLiveMesher';

export interface ChunkSnapshotWorkerRequest {
  kind?: 'snapshot';
  jobId: number;
  generation: number;
  snapshot: ChunkMeshSnapshot;
}

export interface ChunkGenMeshWorkerRequest {
  kind: 'genMesh';
  jobId: number;
  generation: number;
  cx: number;
  cz: number;
  worldConfig: WorldWorkerConfig;
}

export interface LodRingWorkerRequest {
  kind: 'lodRing';
  jobId: number;
  generation: number;
  anchorChunkX: number;
  anchorChunkZ: number;
  spec: LodRingSpec;
  worldConfig: WorldWorkerConfig;
}

export type ChunkWorkerRequest =
  | ChunkSnapshotWorkerRequest
  | ChunkGenMeshWorkerRequest
  | LodRingWorkerRequest;

export interface ChunkMeshWorkerResponse {
  kind?: 'mesh';
  jobId: number;
  generation: number;
  cx: number;
  cz: number;
  meshes: SerializableChunkMeshes;
  chunkData?: SerializableWorkerChunkData;
  rustMeshDelta?: RustChunkMeshDelta;
}

export interface LodRingWorkerResponse {
  kind: 'lodRing';
  jobId: number;
  generation: number;
  ringIndex: number;
  built: LodRingBufferData;
}

export type ChunkWorkerResponse = ChunkMeshWorkerResponse | LodRingWorkerResponse;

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

let workerWorld: VoxelWorld | null = null;
let workerWorldKey = '';
let workerChunkOps = 0;

function makeWorldConfigKey(cfg: WorldWorkerConfig): string {
  const geoKey = cfg.geoProfile ? `${cfg.geoProfile.placeName}:${cfg.geoProfile.centerLat}:${cfg.geoProfile.centerLng}` : '';
  return `${cfg.seed}|${cfg.dimension}|${cfg.worldPreset}|${geoKey}`;
}

function getOrCreateWorkerWorld(cfg: WorldWorkerConfig): VoxelWorld {
  const key = makeWorldConfigKey(cfg);
  if (workerWorld && workerWorldKey === key) {
    return workerWorld;
  }
  workerWorld = new VoxelWorld(cfg.seed, cfg.dimension, cfg.geoProfile, cfg.worldPreset);
  workerWorldKey = key;
  workerChunkOps = 0;
  return workerWorld;
}

function collectLodTransferables(built: LodRingBufferData): Transferable[] {
  const list: Transferable[] = [];
  const pushBuf = (g: LodRingBufferData['opaque']) => {
    if (!g) return;
    // Clone views to detached buffers so shared worker scratch arrays remain reusable safely
    g.positions = g.positions.slice();
    g.normals = g.normals.slice();
    g.colors = g.colors.slice();
    g.indices = g.indices.slice();
    list.push(g.positions.buffer, g.normals.buffer, g.colors.buffer, g.indices.buffer);
  };
  pushBuf(built.opaque);
  pushBuf(built.water);
  return list;
}

function measureRustDelta(before: RustChunkMeshDelta | null): RustChunkMeshDelta | undefined {
  const after = getLocalRustMeshCounters();
  if (!after) return undefined;
  const chunksMeshed = after.chunksMeshed - (before?.chunksMeshed ?? 0);
  if (chunksMeshed <= 0) return undefined;
  return {
    chunksMeshed,
    lightGridsComputed: after.lightGridsComputed - (before?.lightGridsComputed ?? 0),
    verticesBuilt: after.verticesBuilt - (before?.verticesBuilt ?? 0),
    indicesBuilt: after.indicesBuilt - (before?.indicesBuilt ?? 0),
  };
}

workerScope.onmessage = async (event: MessageEvent<ChunkWorkerRequest>) => {
  if (!wasmInitialized) {
    await wasmReadyPromise;
    wasmInitialized = true;
  }

  const req = event.data;

  // 1. Parallel off-thread 512-chunk Ultra-Horizon Distant Horizons LOD ring build
  if (req.kind === 'lodRing') {
    const world = getOrCreateWorkerWorld(req.worldConfig);
    const built = buildLodRingBuffers(world, req.anchorChunkX, req.anchorChunkZ, req.spec, {
      circularInnerMask: true,
    });
    const transferables = collectLodTransferables(built);
    workerScope.postMessage(
      {
        kind: 'lodRing',
        jobId: req.jobId,
        generation: req.generation,
        ringIndex: req.spec.ringIndex,
        built,
      },
      transferables,
    );
    return;
  }

  // 2. Parallel off-thread terrain generation + compiled Rust WASM lighting & greedy meshing
  if (req.kind === 'genMesh') {
    const world = getOrCreateWorkerWorld(req.worldConfig);
    const { cx, cz } = req;
    const center = world.getChunk(cx, cz);
    world.getChunk(cx + 1, cz);
    world.getChunk(cx - 1, cz);
    world.getChunk(cx, cz + 1);
    world.getChunk(cx, cz - 1);

    const before = getLocalRustMeshCounters();
    const meshes = buildChunkMeshBuffersFromWorld(world, cx, cz);
    const rustMeshDelta = measureRustDelta(before);

    // Clone center chunk typed arrays for zero-copy transfer while preserving worker neighbor cache
    const blocksCopy = center.blocks.slice();
    const heightMapCopy = center.heightMap.slice();
    const minimapCopy = center.minimapBlockId.slice();
    const chunkData: SerializableWorkerChunkData = {
      cx,
      cz,
      blocks: blocksCopy,
      heightMap: heightMapCopy,
      minimapBlockId: minimapCopy,
      maxNonAirY: center.maxNonAirY,
      nonEmptySliceLo: center.nonEmptySliceLo,
      nonEmptySliceHi: center.nonEmptySliceHi,
      minEmissiveY: center.minEmissiveY,
      maxEmissiveY: center.maxEmissiveY,
      hasPlayerMods: center.hasPlayerMods,
    };

    // Periodically bound worker terrain cache so RAM stays flat while retaining hot neighbor chunks
    if ((++workerChunkOps & 31) === 0 && world.getLoadedChunkCount() > 220) {
      world.pruneDistantChunks(cx, cz, 5, 160);
    }

    const transferables = collectMeshTransferables(meshes);
    transferables.push(blocksCopy.buffer, heightMapCopy.buffer, minimapCopy.buffer);

    workerScope.postMessage(
      {
        kind: 'mesh',
        jobId: req.jobId,
        generation: req.generation,
        cx,
        cz,
        meshes,
        chunkData,
        rustMeshDelta,
      },
      transferables,
    );
    return;
  }

  // 3. Direct snapshot Rust WASM meshing (for chunks with player block edits or unit tests)
  const { jobId, generation, snapshot } = req;
  const before = getLocalRustMeshCounters();
  const meshes = buildChunkMeshBuffersFromSnapshot(snapshot);
  const rustMeshDelta = measureRustDelta(before);
  const transferables = collectMeshTransferables(meshes);
  workerScope.postMessage(
    {
      kind: 'mesh',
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
