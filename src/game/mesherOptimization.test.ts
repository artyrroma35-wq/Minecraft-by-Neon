import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from './blocks';
import {
  buildChunkMeshBuffersFromSnapshot,
  type ChunkMeshSnapshot,
  type SerializableGeometryBuffers,
} from './chunkMesherCore';
import { computeChunkBlockLightFromNeighbors, type ChunkLightNeighborMeta } from './lighting';
import { STRONGHOLD_PORTAL_X, STRONGHOLD_PORTAL_Z } from './endDimension';
import { CHUNK_HEIGHT, CHUNK_SIZE, VoxelWorld } from './world';
import { buildSyntheticGeoDemoProfile } from './geoWorld';

function createFlatChunk(fillY = 12, block: BlockId = BlockId.Stone): Uint8Array {
  const blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
  for (let x = 0; x < CHUNK_SIZE; x++) {
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let y = 0; y <= fillY; y++) {
        blocks[x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE] = block;
      }
    }
  }
  return blocks;
}

function setLocal(blocks: Uint8Array, lx: number, y: number, lz: number, id: BlockId): void {
  blocks[lx + lz * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE] = id;
}

function makeMeta(hasEmitter = false): ChunkLightNeighborMeta {
  return {
    maxNonAirY: CHUNK_HEIGHT - 1,
    minEmissiveY: hasEmitter ? 0 : CHUNK_HEIGHT,
    maxEmissiveY: hasEmitter ? CHUNK_HEIGHT - 1 : -1,
  };
}

function makeSnapshot(
  center: Uint8Array,
  neighbor: Uint8Array | null = null,
  hasEmitter = true,
): ChunkMeshSnapshot {
  const neighbors: Array<Uint8Array | null> = new Array(9).fill(neighbor);
  neighbors[4] = center;
  const neighborMeta: Array<ChunkLightNeighborMeta | null> = neighbors.map((b) =>
    b ? makeMeta(hasEmitter) : null,
  );
  return {
    cx: 0,
    cz: 0,
    isNether: false,
    maxNonAirY: CHUNK_HEIGHT - 1,
    nonEmptySliceLo: 0xffffffff,
    nonEmptySliceHi: 0xffffffff,
    neighbors,
    neighborMeta,
  };
}

function assertValidLayer(layer: SerializableGeometryBuffers | null, label: string): void {
  assert.ok(layer, `${label}: expected non-null geometry`);
  assert.equal(layer.positions.length % 3, 0, `${label}: positions must be multiple of 3`);
  assert.equal(layer.normals.length, layer.positions.length, `${label}: normals length matches positions`);
  assert.equal(layer.colors.length, layer.positions.length, `${label}: colors length matches positions`);
  const vertCount = layer.positions.length / 3;
  assert.equal(layer.uvs.length, vertCount * 2, `${label}: uvs length matches vertCount*2`);
  assert.equal(layer.indices.length % 3, 0, `${label}: indices multiple of 3`);
  for (let i = 0; i < layer.positions.length; i++) {
    assert.ok(Number.isFinite(layer.positions[i]), `${label}: finite position[${i}]`);
    assert.ok(Number.isFinite(layer.normals[i]), `${label}: finite normal[${i}]`);
    assert.ok(Number.isFinite(layer.colors[i]), `${label}: finite color[${i}]`);
  }
  for (let i = 0; i < layer.indices.length; i++) {
    assert.ok(layer.indices[i] < vertCount, `${label}: index[${i}] in range`);
  }
}

test('ChunkLightGrid.hasBlockLight fast-path toggles accurately for emitters inside chunk and halo', () => {
  const plain = createFlatChunk(10, BlockId.Stone);
  const plainNeighbors: Array<Uint8Array | null> = new Array(9).fill(plain);
  const noEmitterMeta = plainNeighbors.map(() => makeMeta(false));
  const noEmitterGrid = computeChunkBlockLightFromNeighbors(plainNeighbors, noEmitterMeta, false);
  assert.equal(noEmitterGrid.hasBlockLight, false);

  // Emitter inside center chunk
  const inside = createFlatChunk(10, BlockId.Stone);
  setLocal(inside, 8, 12, 8, BlockId.Torch);
  const insideNeighbors: Array<Uint8Array | null> = new Array(9).fill(plain);
  insideNeighbors[4] = inside;
  const insideMeta = insideNeighbors.map((_, idx) => makeMeta(idx === 4));
  const insideGrid = computeChunkBlockLightFromNeighbors(insideNeighbors, insideMeta, false);
  assert.equal(insideGrid.hasBlockLight, true);

  // Emitter 2 blocks outside chunk border in -X neighbor (index 3 in 3x3)
  const haloNeighbor = createFlatChunk(10, BlockId.Stone);
  setLocal(haloNeighbor, 14, 12, 8, BlockId.Lava);
  const haloNeighbors: Array<Uint8Array | null> = new Array(9).fill(plain);
  haloNeighbors[3] = haloNeighbor;
  const haloMeta = haloNeighbors.map((_, idx) => makeMeta(idx === 3));
  const haloGrid = computeChunkBlockLightFromNeighbors(haloNeighbors, haloMeta, false);
  assert.equal(haloGrid.hasBlockLight, true);
});

test('Padded halo mesher culls cross-chunk seam faces and propagates colored RGB light', () => {
  const blocks = createFlatChunk(10, BlockId.Stone);
  const fullNeighbor = createFlatChunk(10, BlockId.Stone);

  const isolated = buildChunkMeshBuffersFromSnapshot(makeSnapshot(blocks, null));
  const withNeighbors = buildChunkMeshBuffersFromSnapshot(makeSnapshot(blocks, fullNeighbor));

  assertValidLayer(isolated.opaque, 'isolated.opaque');
  assertValidLayer(withNeighbors.opaque, 'withNeighbors.opaque');
  assert.ok(
    withNeighbors.opaque!.indices.length < isolated.opaque!.indices.length,
    'Solid neighbors must cull cross-chunk seam faces',
  );

  // Enclosed dark stone room lit by cyan SeaLantern
  const room = createFlatChunk(18, BlockId.Stone);
  for (let x = 5; x <= 11; x++) {
    for (let z = 5; z <= 11; z++) {
      for (let y = 6; y <= 11; y++) {
        setLocal(room, x, y, z, BlockId.Air);
      }
    }
  }
  setLocal(room, 8, 7, 8, BlockId.SeaLantern);
  const solidOuter = createFlatChunk(18, BlockId.Stone);
  const lit = buildChunkMeshBuffersFromSnapshot(makeSnapshot(room, solidOuter));
  assertValidLayer(lit.opaque, 'sea-lantern-room');

  let maxBlueLead = 0;
  const colors = lit.opaque!.colors;
  for (let i = 0; i < colors.length; i += 3) {
    const r = colors[i];
    const b = colors[i + 2];
    if (b - r > maxBlueLead) maxBlueLead = b - r;
  }
  assert.ok(maxBlueLead > 0.04, `Expected cool cyan SeaLantern RGB lead, got ${maxBlueLead}`);
});

test('Extracted specialBlocks module builds valid geometry for custom non-cube blocks', () => {
  const blocks = createFlatChunk(10, BlockId.Stone);
  const specials: BlockId[] = [
    BlockId.OakSlab,
    BlockId.OakStairs,
    BlockId.OakFence,
    BlockId.Lantern,
    BlockId.Campfire,
    BlockId.Beacon,
    BlockId.Rail,
    BlockId.RedstoneRepeater,
    BlockId.Hopper,
    BlockId.DragonEgg,
    BlockId.SculkSensor,
    BlockId.Conduit,
  ];
  specials.forEach((id, idx) => {
    const lx = 2 + (idx % 6) * 2;
    const lz = 2 + Math.floor(idx / 6) * 4;
    setLocal(blocks, lx, 11, lz, id);
  });

  const mesh = buildChunkMeshBuffersFromSnapshot(makeSnapshot(blocks, null));
  assertValidLayer(mesh.opaque, 'specials.opaque');

  const totalTris =
    ((mesh.opaque?.indices.length ?? 0) +
      (mesh.cutout?.indices.length ?? 0) +
      (mesh.water?.indices.length ?? 0)) /
    3;
  assert.ok(totalTris > 200, `Expected rich special-block triangle output, got ${totalTris}`);
});

test('Extracted worldStructures and worldGeoStructures generate deterministic landmarks', () => {
  const world = new VoxelWorld('STRUCT-SPLIT-42', 'overworld');

  // Desert Pyramid at chunk (2, 2) must contain hidden TNT trap and chests
  const pyrChunk = world.getChunk(2, 2);
  let hasTnt = false;
  let hasChest = false;
  for (let i = 0; i < pyrChunk.blocks.length; i++) {
    if (pyrChunk.blocks[i] === BlockId.TNT) hasTnt = true;
    if (pyrChunk.blocks[i] === BlockId.Chest) hasChest = true;
  }
  assert.ok(hasTnt, 'Desert Pyramid chunk (2,2) must generate hidden TNT trap');
  assert.ok(hasChest, 'Desert Pyramid chunk (2,2) must generate treasure chests');

  // Stronghold around (STRONGHOLD_PORTAL_X, STRONGHOLD_PORTAL_Z) must generate all 12 End Portal Frames
  const shCx = Math.floor(STRONGHOLD_PORTAL_X / CHUNK_SIZE);
  const shCz = Math.floor(STRONGHOLD_PORTAL_Z / CHUNK_SIZE);
  let portalFrames = 0;
  for (let dcx = -1; dcx <= 1; dcx++) {
    for (let dcz = -1; dcz <= 1; dcz++) {
      const shChunk = world.getChunk(shCx + dcx, shCz + dcz);
      for (let i = 0; i < shChunk.blocks.length; i++) {
        const b = shChunk.blocks[i];
        if (b === BlockId.EndPortalFrame || b === BlockId.EndPortalFrameEye) portalFrames++;
      }
    }
  }
  assert.equal(portalFrames, 12, 'Stronghold must generate all 12 End Portal Frames (filled + empty)');

  // GeoWorld arrival plaza & roads via extracted worldGeoStructures
  const geoProfile = buildSyntheticGeoDemoProfile();
  const geoWorld = new VoxelWorld('GEO-SPLIT-7', 'overworld', geoProfile);
  const centerChunk = geoWorld.getChunk(0, 0);
  let hasPlazaOrRoad = false;
  for (let i = 0; i < centerChunk.blocks.length; i++) {
    const id = centerChunk.blocks[i];
    if (id === BlockId.Cobblestone || id === BlockId.Deepslate || id === BlockId.Glowstone) {
      hasPlazaOrRoad = true;
      break;
    }
  }
  assert.ok(hasPlazaOrRoad, 'GeoWorld chunk (0,0) must generate Arrival Plaza / road blocks');
});
