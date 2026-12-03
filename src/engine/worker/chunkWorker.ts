import { buildChunkMesh, type ChunkNeighbors } from '../../core/mesher';
import { VoxelWorldGenerator, type WorldArchetypeId } from '../../core/worldGen';

export interface WorkerGenerateRequest {
  type: 'generate';
  jobId: number;
  cx: number;
  cz: number;
  seed: string;
  archetype: WorldArchetypeId;
}

export interface WorkerMeshRequest {
  type: 'mesh';
  jobId: number;
  cx: number;
  cz: number;
  blocks: Uint8Array;
  neighbors: ChunkNeighbors;
}

type WorkerRequest = WorkerGenerateRequest | WorkerMeshRequest;

let cachedGenKey = '';
let cachedGen: VoxelWorldGenerator | null = null;

function getGenerator(seed: string, archetype: WorldArchetypeId): VoxelWorldGenerator {
  const key = `${seed}::${archetype}`;
  if (cachedGen && cachedGenKey === key) return cachedGen;
  cachedGen = new VoxelWorldGenerator(seed, archetype);
  cachedGenKey = key;
  return cachedGen;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  if (msg.type === 'generate') {
    const gen = getGenerator(msg.seed, msg.archetype);
    const blocks = gen.generateChunk(msg.cx, msg.cz);
    const mesh = buildChunkMesh(blocks, { px: null, nx: null, pz: null, nz: null });

    const transfer: Transferable[] = [
      blocks.buffer,
      mesh.opaque.positions.buffer,
      mesh.opaque.normals.buffer,
      mesh.opaque.uvs.buffer,
      mesh.opaque.tileRects.buffer,
      mesh.opaque.colors.buffer,
      mesh.opaque.indices.buffer,
      mesh.water.positions.buffer,
      mesh.water.normals.buffer,
      mesh.water.uvs.buffer,
      mesh.water.tileRects.buffer,
      mesh.water.colors.buffer,
      mesh.water.indices.buffer,
      mesh.emissive.positions.buffer,
      mesh.emissive.normals.buffer,
      mesh.emissive.uvs.buffer,
      mesh.emissive.tileRects.buffer,
      mesh.emissive.colors.buffer,
      mesh.emissive.indices.buffer,
    ];

    (self as unknown as Worker).postMessage(
      { type: 'generated', jobId: msg.jobId, cx: msg.cx, cz: msg.cz, blocks, mesh },
      transfer,
    );
    return;
  }

  if (msg.type === 'mesh') {
    const mesh = buildChunkMesh(msg.blocks, msg.neighbors);
    const transfer: Transferable[] = [
      mesh.opaque.positions.buffer,
      mesh.opaque.normals.buffer,
      mesh.opaque.uvs.buffer,
      mesh.opaque.tileRects.buffer,
      mesh.opaque.colors.buffer,
      mesh.opaque.indices.buffer,
      mesh.water.positions.buffer,
      mesh.water.normals.buffer,
      mesh.water.uvs.buffer,
      mesh.water.tileRects.buffer,
      mesh.water.colors.buffer,
      mesh.water.indices.buffer,
      mesh.emissive.positions.buffer,
      mesh.emissive.normals.buffer,
      mesh.emissive.uvs.buffer,
      mesh.emissive.tileRects.buffer,
      mesh.emissive.colors.buffer,
      mesh.emissive.indices.buffer,
    ];

    (self as unknown as Worker).postMessage(
      { type: 'meshed', jobId: msg.jobId, cx: msg.cx, cz: msg.cz, mesh },
      transfer,
    );
  }
};
