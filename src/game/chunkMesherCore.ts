import {
  BFLAG_FULL_OPAQUE_CUBE,
  BLOCK_EMISSION_LUT,
  BLOCK_FLAGS_LUT,
  BLOCK_OPAQUE_LUT,
  BLOCK_TILE_BOTTOM_LUT,
  BLOCK_TILE_FRONT_LUT,
  BLOCK_TILE_SIDE_LUT,
  BLOCK_TILE_TOP_LUT,
  BlockId,
  getItemDef,
  isBlockSolid,
  TILE,
} from './blocks';
import { computeVoxelVertexTintInto } from './graphicsMath';
import {
  applyBlockLightTintInto,
  applyColoredBlockLightTintInto,
  type ChunkLightGrid,
  type ChunkLightNeighborMeta,
  computeChunkBlockLight,
  computeChunkBlockLightFromNeighbors,
  computeSmoothCornerLight,
  sampleLightBFromGrid,
  sampleLightFromGrid,
  sampleLightGFromGrid,
  sampleLightRFromGrid,
  sampleSkyFromGrid,
  shouldFlipQuadDiagonal,
} from './lighting';
import { TypedMeshBuilder } from './perfOptimizer';
import { computeRailTopology } from './rails';
import { FacingDir, isRedstoneConnectable } from './redstone';
import { ATLAS_GRID, computeTileUVRect, TileUVRect } from './textureSpec';
import { CHUNK_HEIGHT, CHUNK_SIZE, VoxelWorld } from './world';

export interface SerializableBounds {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  radius: number;
}

export interface SerializableGeometryBuffers {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  tileRects: Float32Array | null;
  colors: Float32Array;
  sways: Float32Array | null;
  indices: Uint16Array | Uint32Array;
  bounds: SerializableBounds | null;
}

export interface SerializableChunkMeshes {
  opaque: SerializableGeometryBuffers | null;
  cutout: SerializableGeometryBuffers | null;
  water: SerializableGeometryBuffers | null;
}

export interface ChunkMeshSnapshot {
  cx: number;
  cz: number;
  isNether: boolean;
  maxNonAirY: number;
  nonEmptySliceLo: number;
  nonEmptySliceHi: number;
  neighbors: Array<Uint8Array | null>;
  neighborMeta: Array<ChunkLightNeighborMeta | null>;
}

export interface ChunkMeshExtraContext {
  getFluidHeight?: (x: number, y: number, z: number) => number;
  getRedstonePower?: (x: number, y: number, z: number) => number;
  getPistonFacing?: (x: number, y: number, z: number) => FacingDir;
  isPistonExtended?: (x: number, y: number, z: number) => boolean;
  isPistonHeadSticky?: (x: number, y: number, z: number) => boolean;
  isSculkSensorActive?: (x: number, y: number, z: number) => boolean;
  getRepeaterState?: (x: number, y: number, z: number) => { facing: FacingDir; delayTicks: 1 | 2 | 3 | 4; outputOn: boolean };
}

/**
 * Extracts a detached 3x3 chunk neighborhood snapshot suitable for zero-copy Transferable dispatch to a Web Worker.
 */
export function extractChunkMeshSnapshot(world: VoxelWorld, cx: number, cz: number): ChunkMeshSnapshot {
  const centerChunk = world.getChunk(cx, cz);
  const neighbors: Array<Uint8Array | null> = new Array(9);
  const neighborMeta: Array<ChunkLightNeighborMeta | null> = new Array(9);
  let slot = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ch = dx === 0 && dz === 0 ? centerChunk : world.getChunkIfLoaded(cx + dx, cz + dz);
      if (ch) {
        neighbors[slot] = ch.blocks.slice();
        neighborMeta[slot] = {
          maxNonAirY: ch.maxNonAirY,
          minEmissiveY: ch.minEmissiveY,
          maxEmissiveY: ch.maxEmissiveY,
        };
      } else {
        neighbors[slot] = null;
        neighborMeta[slot] = null;
      }
      slot++;
    }
  }
  return {
    cx,
    cz,
    isNether: world.dimension === 'nether',
    maxNonAirY: centerChunk.maxNonAirY,
    nonEmptySliceLo: centerChunk.nonEmptySliceLo,
    nonEmptySliceHi: centerChunk.nonEmptySliceHi,
    neighbors,
    neighborMeta,
  };
}

/**
 * Collects every underlying ArrayBuffer from a SerializableChunkMeshes payload for zero-copy postMessage transfer.
 */
export function collectMeshTransferables(meshes: SerializableChunkMeshes): Transferable[] {
  const list: Transferable[] = [];
  const pushGeo = (g: SerializableGeometryBuffers | null) => {
    if (!g) return;
    list.push(g.positions.buffer, g.normals.buffer, g.uvs.buffer, g.colors.buffer, g.indices.buffer);
    if (g.tileRects) list.push(g.tileRects.buffer);
    if (g.sways) list.push(g.sways.buffer);
  };
  pushGeo(meshes.opaque);
  pushGeo(meshes.cutout);
  pushGeo(meshes.water);
  return list;
}

// Pre-computed UV rects for all 256 atlas tiles (flat Float32Array for zero object deref)
const TILE_COUNT = ATLAS_GRID * ATLAS_GRID;
const TILE_UV_CACHE: TileUVRect[] = Array.from({ length: TILE_COUNT }, (_, tileIndex) =>
  computeTileUVRect(tileIndex),
);
const TILE_U0 = new Float32Array(TILE_COUNT);
const TILE_V0 = new Float32Array(TILE_COUNT);
const TILE_U1 = new Float32Array(TILE_COUNT);
const TILE_V1 = new Float32Array(TILE_COUNT);
const TILE_USPAN = new Float32Array(TILE_COUNT);
const TILE_VSPAN = new Float32Array(TILE_COUNT);

for (let i = 0; i < TILE_COUNT; i++) {
  const r = TILE_UV_CACHE[i];
  TILE_U0[i] = r.u0;
  TILE_V0[i] = r.v0;
  TILE_U1[i] = r.u1;
  TILE_V1[i] = r.v1;
  TILE_USPAN[i] = r.u1 - r.u0;
  TILE_VSPAN[i] = r.v1 - r.v0;
}

// Pooled module-level TypedMeshBuilders reused across every chunk build (ZERO JS array boxing / GC!)
const OPAQUE_BUILDER = new TypedMeshBuilder(4096, 6144);
const CUTOUT_BUILDER = new TypedMeshBuilder(1024, 1536);
const WATER_BUILDER = new TypedMeshBuilder(512, 768);
const MESH_NEIGHBORS: Array<Uint8Array | undefined> = new Array(9);
const TINT_RGB = new Float32Array(3);
const AO_SCRATCH = new Float32Array(4);
const AO_IDX_SCRATCH = new Uint8Array(4);

function toSerializableBuffers(
  builder: TypedMeshBuilder,
  withTileRect: boolean,
  withSway: boolean,
): SerializableGeometryBuffers | null {
  const ic = builder.indexCount;
  const vc = builder.vertexCount;
  if (ic === 0 || vc === 0) return null;

  let indices: Uint16Array | Uint32Array;
  if (vc <= 65535) {
    const idx16 = new Uint16Array(ic);
    const src = builder.indices;
    for (let i = 0; i < ic; i++) idx16[i] = src[i];
    indices = idx16;
  } else {
    indices = builder.indices.slice(0, ic);
  }

  return {
    positions: builder.positions.slice(0, vc * 3),
    normals: builder.normals.slice(0, vc * 3),
    uvs: builder.uvs.slice(0, vc * 2),
    tileRects: withTileRect ? builder.tileRects.slice(0, vc * 4) : null,
    colors: builder.colors.slice(0, vc * 3),
    sways: withSway ? builder.sways.slice(0, vc) : null,
    indices,
    bounds: builder.computeAnalyticalBounds(),
  };
}

function getFaceTileFast(id: BlockId, fi: number): number {
  if (fi === 0) return BLOCK_TILE_TOP_LUT[id];
  if (fi === 1) return BLOCK_TILE_BOTTOM_LUT[id];
  if (fi === 4) return BLOCK_TILE_FRONT_LUT[id];
  return BLOCK_TILE_SIDE_LUT[id];
}

interface FaceSpec {
  dir: [number, number, number];
  corners: [number, number, number][];
  uvOrder: [number, number][];
  shade: number;
  sideType: 'top' | 'bottom' | 'side' | 'front';
  uAxis: [number, number, number];
  vAxis: [number, number, number];
}

// Counter-clockwise outward-facing cube faces
const FACES: FaceSpec[] = [
  {
    dir: [0, 1, 0],
    corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
    uvOrder: [[0, 0], [1, 0], [1, 1], [0, 1]],
    shade: 1.0,
    sideType: 'top',
    uAxis: [1, 0, 0],
    vAxis: [0, 0, -1],
  },
  {
    dir: [0, -1, 0],
    corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    uvOrder: [[0, 0], [1, 0], [1, 1], [0, 1]],
    shade: 0.56,
    sideType: 'bottom',
    uAxis: [1, 0, 0],
    vAxis: [0, 0, 1],
  },
  {
    dir: [1, 0, 0],
    corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
    uvOrder: [[0, 0], [1, 0], [1, 1], [0, 1]],
    shade: 0.84,
    sideType: 'side',
    uAxis: [0, 0, -1],
    vAxis: [0, 1, 0],
  },
  {
    dir: [-1, 0, 0],
    corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    uvOrder: [[0, 0], [1, 0], [1, 1], [0, 1]],
    shade: 0.78,
    sideType: 'side',
    uAxis: [0, 0, 1],
    vAxis: [0, 1, 0],
  },
  {
    dir: [0, 0, 1],
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    uvOrder: [[0, 0], [1, 0], [1, 1], [0, 1]],
    shade: 0.9,
    sideType: 'front',
    uAxis: [1, 0, 0],
    vAxis: [0, 1, 0],
  },
  {
    dir: [0, 0, -1],
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
    uvOrder: [[0, 0], [1, 0], [1, 1], [0, 1]],
    shade: 0.72,
    sideType: 'side',
    uAxis: [-1, 0, 0],
    vAxis: [0, 1, 0],
  },
];

const CORNER_UV_SIGNS: [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

const AO_CURVE = [0.44, 0.65, 0.83, 1.0];

function vertexAOIndex(side1: number, side2: number, corner: number): number {
  if (side1 && side2) return 0;
  return 3 - (side1 + side2 + corner);
}

function isFoliageTintedBlock(id: BlockId, sideType: FaceSpec['sideType']): boolean {
  if (id === BlockId.OakLeaves || id === BlockId.BirchLeaves || id === BlockId.SpruceLeaves) return true;
  if (id === BlockId.Grass && sideType === 'top') return true;
  return false;
}

// Reusable scratch buffers for 2D Greedy Meshing slices (max 16x64 = 1024 cells)
const GREEDY_MASK = new Int32Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_TILE = new Uint16Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_LIGHT = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_SKY = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_AO = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_EMISSIVE = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_FOLIAGE = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT);

export function buildChunkMeshBuffersFromWorld(
  world: VoxelWorld,
  cx: number,
  cz: number,
  extra?: ChunkMeshExtraContext,
): SerializableChunkMeshes {
  const centerChunk = world.getChunk(cx, cz);
  const centerBlocks = centerChunk.blocks;
  const isNether = world.dimension === 'nether';
  const lightGrid = computeChunkBlockLight(world, cx, cz);

  const neighbors = MESH_NEIGHBORS;
  let nSlot = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      neighbors[nSlot++] =
        dx === 0 && dz === 0
          ? centerBlocks
          : world.getChunkIfLoaded(cx + dx, cz + dz)?.blocks;
    }
  }

  return buildChunkMeshBuffersInternal(
    cx,
    cz,
    centerBlocks,
    neighbors,
    lightGrid,
    isNether,
    centerChunk.maxNonAirY,
    centerChunk.nonEmptySliceLo,
    centerChunk.nonEmptySliceHi,
    extra,
  );
}

/**
 * Pure Web Worker entry point: meshes a detached 3x3 chunk snapshot into Transferable typed arrays
 * with zero Three.js or VoxelWorld dependency.
 */
export function buildChunkMeshBuffersFromSnapshot(
  snapshot: ChunkMeshSnapshot,
  extra?: ChunkMeshExtraContext,
): SerializableChunkMeshes {
  const centerBlocks = snapshot.neighbors[4];
  if (!centerBlocks) {
    return { opaque: null, cutout: null, water: null };
  }
  const lightGrid = computeChunkBlockLightFromNeighbors(
    snapshot.neighbors,
    snapshot.neighborMeta,
    snapshot.isNether,
  );

  const neighbors = MESH_NEIGHBORS;
  for (let i = 0; i < 9; i++) {
    neighbors[i] = snapshot.neighbors[i] ?? undefined;
  }

  return buildChunkMeshBuffersInternal(
    snapshot.cx,
    snapshot.cz,
    centerBlocks,
    neighbors,
    lightGrid,
    snapshot.isNether,
    snapshot.maxNonAirY,
    snapshot.nonEmptySliceLo,
    snapshot.nonEmptySliceHi,
    extra,
  );
}

function buildChunkMeshBuffersInternal(
  cx: number,
  cz: number,
  centerBlocks: Uint8Array,
  neighbors: Array<Uint8Array | undefined>,
  lightGrid: ChunkLightGrid,
  isNether: boolean,
  maxNonAirY: number,
  sliceLo: number,
  sliceHi: number,
  extra?: ChunkMeshExtraContext,
): SerializableChunkMeshes {
  OPAQUE_BUILDER.reset();
  CUTOUT_BUILDER.reset();
  WATER_BUILDER.reset();
  const opaque = OPAQUE_BUILDER;
  const cutout = CUTOUT_BUILDER;
  const water = WATER_BUILDER;

  const sampleLocal = (lx: number, y: number, lz: number): BlockId => {
    if (y < 0 || y >= CHUNK_HEIGHT) return BlockId.Air;
    let ox = 1;
    let oz = 1;
    let bx = lx;
    let bz = lz;
    if (bx < 0) {
      ox = 0;
      bx += CHUNK_SIZE;
    } else if (bx >= CHUNK_SIZE) {
      ox = 2;
      bx -= CHUNK_SIZE;
    }
    if (bz < 0) {
      oz = 0;
      bz += CHUNK_SIZE;
    } else if (bz >= CHUNK_SIZE) {
      oz = 2;
      bz -= CHUNK_SIZE;
    }
    const arr = neighbors[oz * 3 + ox];
    if (!arr) return BlockId.Air;
    return arr[(y << 8) | (bz << 4) | bx] as BlockId;
  };

  const startX = cx * CHUNK_SIZE;
  const startZ = cz * CHUNK_SIZE;
  const maxY = Math.min(CHUNK_HEIGHT - 1, maxNonAirY);
  const aos = AO_SCRATCH;
  const aoIndices = AO_IDX_SCRATCH;

  // Emit a single unmerged face (zero allocations!)
  const emitSingleFace = (
    target: TypedMeshBuilder,
    useTileRect: boolean,
    useSway: boolean,
    fi: number,
    id: BlockId,
    tile: number,
    wx: number,
    y: number,
    wz: number,
    nlx: number,
    nly: number,
    nlz: number,
    isLiquid: boolean,
    isEmissive: boolean,
    foliageTint: boolean,
    liquidTopY: number,
    faceLight: number,
    faceSky: number,
  ) => {
    const face = FACES[fi];
    const t = tile & 255;
    const u0 = TILE_U0[t];
    const v0 = TILE_V0[t];
    const u1 = TILE_U1[t];
    const v1 = TILE_V1[t];
    const uSpan = TILE_USPAN[t];
    const vSpan = TILE_VSPAN[t];

    target.ensureVertices(4);
    const baseVertex = target.vertexCount;
    const isTop = fi === 0;
    const isBottom = fi === 1;
    const dirX = face.dir[0];
    const dirY = face.dir[1];
    const dirZ = face.dir[2];
    const isLeafSway =
      useSway &&
      (id === BlockId.OakLeaves || id === BlockId.BirchLeaves || id === BlockId.SpruceLeaves)
        ? 0.24
        : 0;

    const faceR = isEmissive ? 15 : sampleLightRFromGrid(lightGrid, nlx, nly, nlz);
    const faceG = isEmissive ? 15 : sampleLightGFromGrid(lightGrid, nlx, nly, nlz);
    const faceB = isEmissive ? 15 : sampleLightBFromGrid(lightGrid, nlx, nly, nlz);

    for (let ci = 0; ci < 4; ci++) {
      const c = face.corners[ci];
      const py = isLiquid && c[1] === 1 ? y + liquidTopY : y + c[1];
      const uo = face.uvOrder[ci];
      const uvU = useTileRect ? uo[0] : uo[0] === 0 ? u0 : u1;
      const uvV = useTileRect ? uo[1] : uo[1] === 0 ? v0 : v1;

      let ao = 1.0;
      let cornerSky = faceSky;
      let cornerLight = faceLight;
      let cornerR = faceR;
      let cornerG = faceG;
      let cornerB = faceB;
      if (!isLiquid && !isEmissive) {
        const sign = CORNER_UV_SIGNS[ci];
        const su = sign[0];
        const sv = sign[1];
        const s1x = nlx + face.uAxis[0] * su;
        const s1y = nly + face.uAxis[1] * su;
        const s1z = nlz + face.uAxis[2] * su;
        const s2x = nlx + face.vAxis[0] * sv;
        const s2y = nly + face.vAxis[1] * sv;
        const s2z = nlz + face.vAxis[2] * sv;
        const crx = nlx + face.uAxis[0] * su + face.vAxis[0] * sv;
        const cry = nly + face.uAxis[1] * su + face.vAxis[1] * sv;
        const crz = nlz + face.uAxis[2] * su + face.vAxis[2] * sv;

        const s1 = BLOCK_OPAQUE_LUT[sampleLocal(s1x, s1y, s1z)];
        const s2 = BLOCK_OPAQUE_LUT[sampleLocal(s2x, s2y, s2z)];
        const cr = BLOCK_OPAQUE_LUT[sampleLocal(crx, cry, crz)];
        ao = AO_CURVE[vertexAOIndex(s1, s2, cr)];

        // True Minecraft Java 4-neighbor smooth vertex sky & RGB colored block lighting!
        cornerSky = computeSmoothCornerLight(
          faceSky,
          s1 === 0 ? sampleSkyFromGrid(lightGrid, s1x, s1y, s1z) : 0,
          s2 === 0 ? sampleSkyFromGrid(lightGrid, s2x, s2y, s2z) : 0,
          cr === 0 ? sampleSkyFromGrid(lightGrid, crx, cry, crz) : 0,
          s1,
          s2,
          cr,
        );
        const l1 = s1 === 0 ? sampleLightFromGrid(lightGrid, s1x, s1y, s1z) : 0;
        const l2 = s2 === 0 ? sampleLightFromGrid(lightGrid, s2x, s2y, s2z) : 0;
        const lc = cr === 0 ? sampleLightFromGrid(lightGrid, crx, cry, crz) : 0;
        cornerLight = computeSmoothCornerLight(faceLight, l1, l2, lc, s1, s2, cr);
        if (faceLight > 0 || l1 > 0 || l2 > 0 || lc > 0) {
          cornerR = computeSmoothCornerLight(
            faceR,
            s1 === 0 ? sampleLightRFromGrid(lightGrid, s1x, s1y, s1z) : 0,
            s2 === 0 ? sampleLightRFromGrid(lightGrid, s2x, s2y, s2z) : 0,
            cr === 0 ? sampleLightRFromGrid(lightGrid, crx, cry, crz) : 0,
            s1,
            s2,
            cr,
          );
          cornerG = computeSmoothCornerLight(
            faceG,
            s1 === 0 ? sampleLightGFromGrid(lightGrid, s1x, s1y, s1z) : 0,
            s2 === 0 ? sampleLightGFromGrid(lightGrid, s2x, s2y, s2z) : 0,
            cr === 0 ? sampleLightGFromGrid(lightGrid, crx, cry, crz) : 0,
            s1,
            s2,
            cr,
          );
          cornerB = computeSmoothCornerLight(
            faceB,
            s1 === 0 ? sampleLightBFromGrid(lightGrid, s1x, s1y, s1z) : 0,
            s2 === 0 ? sampleLightBFromGrid(lightGrid, s2x, s2y, s2z) : 0,
            cr === 0 ? sampleLightBFromGrid(lightGrid, crx, cry, crz) : 0,
            s1,
            s2,
            cr,
          );
        }
      }
      // Track combined corner luminance (AO + smooth sky/block light) for anisotropy-free diagonal split
      const maxCornerLight = cornerSky > cornerLight ? cornerSky : cornerLight;
      aos[ci] = ao * (0.52 + 0.48 * (maxCornerLight * (1 / 15)));

      computeVoxelVertexTintInto(
        TINT_RGB,
        face.shade,
        ao,
        isTop,
        isBottom,
        wx,
        wz,
        foliageTint,
        isEmissive,
        cornerSky,
        isNether,
      );
      if (!isEmissive && cornerLight > 0.01) {
        applyColoredBlockLightTintInto(TINT_RGB, cornerR, cornerG, cornerB);
      }

      target.pushVertex(
        wx + c[0],
        py,
        wz + c[2],
        dirX,
        dirY,
        dirZ,
        uvU,
        uvV,
        u0,
        v0,
        uSpan,
        vSpan,
        TINT_RGB[0],
        TINT_RGB[1],
        TINT_RGB[2],
        isLeafSway,
      );
    }

    target.pushQuadIndices(baseVertex, shouldFlipQuadDiagonal(aos[0], aos[1], aos[2], aos[3]));
  };

  // PASS 1: Non-full shapes, cross plants, torches, lanterns, portals, cutout blocks, and liquids
  let hasFlatWater = false;
  let flatWaterMinY = CHUNK_HEIGHT;
  let flatWaterMaxY = -1;
  for (let y = 0; y <= maxY; y++) {
    // 64-bit Y-slice occupancy bitmask skip for empty layers!
    const sliceBit = y < 32 ? sliceLo & (1 << y) : sliceHi & (1 << (y - 32));
    if (sliceBit === 0) continue;

    const yOffset = y << 8;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const wz = startZ + lz;
      const zOffset = yOffset | (lz << 4);
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const id = centerBlocks[zOffset | lx] as BlockId;
        if (id === 0) continue;

        // O(1) bitmask skip: full opaque cubes are greedy-meshed in Pass 2!
        const flags = BLOCK_FLAGS_LUT[id];
        if ((flags & BFLAG_FULL_OPAQUE_CUBE) !== 0) continue;

        const def = getItemDef(id);
        if (!def.faces) continue;

        const wx = startX + lx;
        const centerLight = sampleLightFromGrid(lightGrid, lx, y, lz);
        const centerSky = sampleSkyFromGrid(lightGrid, lx, y, lz);

        if (def.cross) {
          addCrossBillboard(cutout, wx, y, wz, def.faces.side, id === BlockId.TallGrass, centerLight, centerSky, isNether);
          continue;
        }
        if (def.torch) {
          addTorchGeometry(cutout, wx, y, wz, def.faces.side);
          continue;
        }
        if (def.shape === 'lantern') {
          addLanternGeometry(opaque, wx, y, wz, def.faces.side, isBlockSolid(sampleLocal(lx, y + 1, lz)));
          continue;
        }
        if (def.shape === 'portal') {
          addPortalGeometry(water, wx, y, wz, def.faces.side, sampleLocal, lx, lz);
          continue;
        }
        if (def.shape === 'slab') {
          addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.5, 1, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
          continue;
        }
        if (def.shape === 'stairs') {
          addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.5, 1, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
          addBoxGeometry(opaque, wx, y, wz, 0, 0.5, 0, 1, 1, 0.5, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
          continue;
        }
        if (def.shape === 'fence') {
          addBoxGeometry(opaque, wx, y, wz, 0.375, 0, 0.375, 0.625, 1, 0.625, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
          const connects = (nid: BlockId) => nid === BlockId.OakFence || isBlockSolid(nid);
          if (connects(sampleLocal(lx + 1, y, lz))) {
            addBoxGeometry(opaque, wx, y, wz, 0.625, 0.75, 0.4375, 1, 0.92, 0.5625, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
            addBoxGeometry(opaque, wx, y, wz, 0.625, 0.35, 0.4375, 1, 0.52, 0.5625, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
          }
          if (connects(sampleLocal(lx - 1, y, lz))) {
            addBoxGeometry(opaque, wx, y, wz, 0, 0.75, 0.4375, 0.375, 0.92, 0.5625, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
            addBoxGeometry(opaque, wx, y, wz, 0, 0.35, 0.4375, 0.375, 0.52, 0.5625, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
          }
          if (connects(sampleLocal(lx, y, lz + 1))) {
            addBoxGeometry(opaque, wx, y, wz, 0.4375, 0.75, 0.625, 0.5625, 0.92, 1, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
            addBoxGeometry(opaque, wx, y, wz, 0.4375, 0.35, 0.625, 0.5625, 0.52, 1, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
          }
          if (connects(sampleLocal(lx, y, lz - 1))) {
            addBoxGeometry(opaque, wx, y, wz, 0.4375, 0.75, 0, 0.5625, 0.92, 0.375, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
            addBoxGeometry(opaque, wx, y, wz, 0.4375, 0.35, 0, 0.5625, 0.52, 0.375, def.faces.top, def.faces.bottom, def.faces.side, centerLight, centerSky, isNether, false);
          }
          continue;
        }
        if (def.shape === 'ladder') {
          addLadderGeometry(cutout, wx, y, wz, def.faces.side, sampleLocal, lx, lz, centerLight, centerSky, isNether);
          continue;
        }
        if (def.shape === 'lever') {
          addLeverGeometry(opaque, wx, y, wz, def.faces.bottom, def.faces.side, id === BlockId.LeverOn, centerLight, centerSky, isNether);
          continue;
        }
        if (def.shape === 'enchant') {
          addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.75, 1, def.faces.top, def.faces.bottom, def.faces.side, Math.max(centerLight, 7), centerSky, isNether, true);
          continue;
        }
        if (def.shape === 'beacon') {
          addBeaconGeometry(opaque, wx, y, wz);
          continue;
        }
        if (def.shape === 'campfire') {
          addCampfireGeometry(opaque, cutout, wx, y, wz, centerSky, isNether);
          continue;
        }
        if (def.shape === 'anvil') {
          addAnvilGeometry(opaque, wx, y, wz, def.faces.top, centerLight, centerSky, isNether);
          continue;
        }
        if (def.shape === 'rail') {
          const topo = computeRailTopology(
            (rx, ry, rz) => sampleLocal(rx - startX, ry, rz - startZ),
            wx,
            y,
            wz,
          );
          addRailGeometry(
            cutout,
            wx,
            y,
            wz,
            def.faces.top,
            topo,
            id === BlockId.PoweredRail ? 10 : centerLight,
            centerSky,
            isNether,
            id === BlockId.PoweredRail,
          );
          continue;
        }
        if (def.shape === 'plate') {
          const pressed = id === BlockId.PressurePlatePressed;
          addBoxGeometry(
            opaque,
            wx,
            y,
            wz,
            0.08,
            0,
            0.08,
            0.92,
            pressed ? 0.035 : 0.09,
            0.92,
            def.faces.top,
            def.faces.bottom,
            def.faces.side,
            centerLight,
            centerSky,
            isNether,
            false,
          );
          continue;
        }
        if (def.shape === 'button') {
          const pressed = id === BlockId.StoneButtonPressed;
          addBoxGeometry(
            opaque,
            wx,
            y,
            wz,
            0.31,
            0,
            0.37,
            0.69,
            pressed ? 0.055 : 0.14,
            0.63,
            def.faces.top,
            def.faces.bottom,
            def.faces.side,
            pressed ? Math.max(centerLight, 8) : centerLight,
            centerSky,
            isNether,
            pressed,
          );
          continue;
        }
        if (def.shape === 'dust') {
          const power = extra?.getRedstonePower?.(wx, y, wz) ?? 0;
          addRedstoneDustGeometry(
            opaque,
            wx,
            y,
            wz,
            sampleLocal,
            lx,
            lz,
            power,
            centerLight,
            centerSky,
            isNether,
          );
          continue;
        }
        if (def.shape === 'piston') {
          const facing = extra?.getPistonFacing?.(wx, y, wz) ?? 'up';
          const extended = extra?.isPistonExtended?.(wx, y, wz) ?? false;
          const sticky = id === BlockId.StickyPiston;
          addPistonGeometry(opaque, wx, y, wz, facing, sticky, extended, centerLight, centerSky, isNether);
          continue;
        }
        if (def.shape === 'piston_head') {
          const facing = extra?.getPistonFacing?.(wx, y, wz) ?? 'up';
          const sticky = extra?.isPistonHeadSticky?.(wx, y, wz) ?? false;
          addPistonHeadGeometry(opaque, wx, y, wz, facing, sticky, centerLight, centerSky, isNether);
          continue;
        }
        if (def.shape === 'end_portal_frame') {
          addBoxGeometry(
            opaque,
            wx,
            y,
            wz,
            0,
            0,
            0,
            1,
            0.8125,
            1,
            def.faces.top,
            def.faces.bottom,
            def.faces.side,
            centerLight,
            centerSky,
            isNether,
            false,
          );
          if (id === BlockId.EndPortalFrameEye) {
            addBoxGeometry(
              opaque,
              wx,
              y,
              wz,
              0.25,
              0.8125,
              0.25,
              0.75,
              1.0,
              0.75,
              TILE.END_PORTAL_EYE,
              TILE.END_PORTAL_EYE,
              TILE.END_PORTAL_EYE,
              15,
              15,
              isNether,
              true,
            );
          }
          continue;
        }
        if (def.shape === 'end_portal') {
          addBoxGeometry(
            opaque,
            wx,
            y,
            wz,
            0,
            0.68,
            0,
            1,
            0.76,
            1,
            TILE.END_PORTAL,
            TILE.END_PORTAL,
            TILE.END_PORTAL,
            15,
            15,
            isNether,
            true,
          );
          continue;
        }
        if (def.shape === 'dragon_egg') {
          // Iconic 3-tier tapered voxel Dragon Egg!
          addBoxGeometry(opaque, wx, y, wz, 0.18, 0.0, 0.18, 0.82, 0.38, 0.82, TILE.DRAGON_EGG, TILE.DRAGON_EGG, TILE.DRAGON_EGG, Math.max(centerLight, 8), centerSky, isNether, false);
          addBoxGeometry(opaque, wx, y, wz, 0.12, 0.22, 0.12, 0.88, 0.64, 0.88, TILE.DRAGON_EGG, TILE.DRAGON_EGG, TILE.DRAGON_EGG, Math.max(centerLight, 8), centerSky, isNether, false);
          addBoxGeometry(opaque, wx, y, wz, 0.24, 0.64, 0.24, 0.76, 0.86, 0.76, TILE.DRAGON_EGG, TILE.DRAGON_EGG, TILE.DRAGON_EGG, Math.max(centerLight, 9), centerSky, isNether, false);
          addBoxGeometry(opaque, wx, y, wz, 0.36, 0.86, 0.36, 0.64, 0.98, 0.64, TILE.DRAGON_EGG, TILE.DRAGON_EGG, TILE.DRAGON_EGG, Math.max(centerLight, 10), centerSky, isNether, false);
          continue;
        }
        if (def.shape === 'sculk_sensor') {
          addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.5, 1, TILE.SCULK_SENSOR, TILE.SCULK_BLOCK, TILE.SCULK_SENSOR, Math.max(centerLight, 9), centerSky, isNether, false);
          // 4 acoustic tendrils on corners
          for (const [tx, tz] of [[0.14, 0.14], [0.74, 0.14], [0.14, 0.74], [0.74, 0.74]]) {
            addBoxGeometry(opaque, wx, y, wz, tx, 0.5, tz, tx + 0.12, 0.92, tz + 0.12, TILE.SCULK_SENSOR, TILE.SCULK_SENSOR, TILE.SCULK_SENSOR, 14, centerSky, isNether, true);
          }
          continue;
        }
        if (def.shape === 'repeater') {
          const powered = (extra?.getRedstonePower?.(wx, y, wz) ?? 0) > 0;
          const topTile = powered ? TILE.REPEATER_ON : TILE.REPEATER_OFF;
          addBoxGeometry(opaque, wx, y, wz, 0, 0, 0, 1, 0.14, 1, topTile, TILE.STONE, TILE.STONE, powered ? 14 : centerLight, centerSky, isNether, powered);
          const torchTile = powered ? TILE.REDSTONE_DUST_ON : TILE.REDSTONE_DUST;
          addBoxGeometry(opaque, wx, y, wz, 0.42, 0.14, 0.18, 0.58, 0.42, 0.34, torchTile, torchTile, torchTile, powered ? 15 : centerLight, centerSky, isNether, powered);
          addBoxGeometry(opaque, wx, y, wz, 0.42, 0.14, 0.66, 0.58, 0.42, 0.82, torchTile, torchTile, torchTile, powered ? 15 : centerLight, centerSky, isNether, powered);
          continue;
        }
        if (def.shape === 'hopper') {
          // Wide collection basin + tapered spout funnel
          addBoxGeometry(opaque, wx, y, wz, 0.0, 0.62, 0.0, 1.0, 1.0, 1.0, TILE.HOPPER_TOP, TILE.HOPPER_SIDE, TILE.HOPPER_SIDE, centerLight, centerSky, isNether, false);
          addBoxGeometry(opaque, wx, y, wz, 0.22, 0.25, 0.22, 0.78, 0.62, 0.78, TILE.HOPPER_SIDE, TILE.HOPPER_SIDE, TILE.HOPPER_SIDE, centerLight, centerSky, isNether, false);
          addBoxGeometry(opaque, wx, y, wz, 0.36, 0.0, 0.36, 0.64, 0.25, 0.64, TILE.HOPPER_SIDE, TILE.HOPPER_SIDE, TILE.HOPPER_SIDE, centerLight, centerSky, isNether, false);
          continue;
        }
        if (def.shape === 'conduit') {
          // Floating glowing marine core cube
          addBoxGeometry(opaque, wx, y, wz, 0.26, 0.26, 0.26, 0.74, 0.74, 0.74, TILE.CONDUIT, TILE.CONDUIT, TILE.CONDUIT, 15, 15, isNether, true);
          continue;
        }

        const isWater = id === BlockId.Water;
        const isLava = id === BlockId.Lava;
        const isLiquid = def.liquid === true;
        const isEmissive = BLOCK_EMISSION_LUT[id] > 0;
        const target = isWater ? water : isLava ? opaque : cutout;
        const targetUseTileRect = isLava;
        const targetUseSway = !isWater && !isLava;
        const aboveSameLiquid = isLiquid && sampleLocal(lx, y + 1, lz) === id;
        const liquidTopY = isLiquid
          ? aboveSameLiquid
            ? 1.0
            : extra?.getFluidHeight?.(wx, y, wz) ?? 0.88
          : 1.0;

        for (let fi = 0; fi < FACES.length; fi++) {
          const face = FACES[fi];
          const nlx = lx + face.dir[0];
          const nly = y + face.dir[1];
          const nlz = lz + face.dir[2];
          const neighbor = sampleLocal(nlx, nly, nlz);

          if (isLiquid) {
            if (BLOCK_OPAQUE_LUT[neighbor] === 1) continue;
            if (neighbor === id) {
              if (fi === 0 || fi === 1) continue;
              const nwx = startX + nlx;
              const nwz = startZ + nlz;
              const nAboveSame = sampleLocal(nlx, nly + 1, nlz) === id;
              const nTopY = nAboveSame ? 1.0 : extra?.getFluidHeight?.(nwx, nly, nwz) ?? 0.88;
              if (liquidTopY <= nTopY + 0.02) continue;
            }
            if (isWater && fi === 0 && !aboveSameLiquid && Math.abs(liquidTopY - 0.88) < 0.005) {
              // Deferred to Pass 2B for 4x4 capped greedy water meshing (~93% fewer water surface triangles)
              hasFlatWater = true;
              if (y < flatWaterMinY) flatWaterMinY = y;
              if (y > flatWaterMaxY) flatWaterMaxY = y;
              continue;
            }
          } else {
            if (id === BlockId.Glass && neighbor === BlockId.Glass) continue;
            if (id === BlockId.Ice && neighbor === BlockId.Ice) continue;
            if (BLOCK_OPAQUE_LUT[neighbor] === 1) continue;
          }

          const tile = getFaceTileFast(id, fi);
          const faceLight = isEmissive ? 15 : sampleLightFromGrid(lightGrid, nlx, nly, nlz);
          const faceSky = isEmissive ? 15 : sampleSkyFromGrid(lightGrid, nlx, nly, nlz);
          const foliageTint = isFoliageTintedBlock(id, face.sideType);

          emitSingleFace(
            target,
            targetUseTileRect,
            targetUseSway,
            fi,
            id,
            tile,
            wx,
            y,
            wz,
            nlx,
            nly,
            nlz,
            isLiquid,
            isEmissive,
            foliageTint,
            liquidTopY,
            faceLight,
            faceSky,
          );
        }
      }
    }
  }

  // PASS 2: True 2D-Slice Greedy Meshing for full-cube opaque faces (zero-GC LUT fast path)
  const sliceCountH = maxY + 1;

  for (let fi = 0; fi < FACES.length; fi++) {
    const face = FACES[fi];
    const isYFace = fi === 0 || fi === 1;
    const isXFace = fi === 2 || fi === 3;
    const isTop = fi === 0;
    const isBottom = fi === 1;
    const dirX = face.dir[0];
    const dirY = face.dir[1];
    const dirZ = face.dir[2];

    const dLimit = isYFace ? sliceCountH : CHUNK_SIZE;
    const uLimit = CHUNK_SIZE;
    const vLimit = isYFace ? CHUNK_SIZE : sliceCountH;

    for (let d = 0; d < dLimit; d++) {
      // Skip empty Y-layers for top/bottom faces via 64-bit occupancy bitmask!
      if (isYFace) {
        const yBit = d < 32 ? sliceLo & (1 << d) : sliceHi & (1 << (d - 32));
        if (yBit === 0) continue;
      }

      const sliceLen = uLimit * vLimit;
      GREEDY_MASK.fill(0, 0, sliceLen);
      let anyFaceInSlice = false;

      for (let v = 0; v < vLimit; v++) {
        if (!isYFace) {
          const yBit = v < 32 ? sliceLo & (1 << v) : sliceHi & (1 << (v - 32));
          if (yBit === 0) continue;
        }
        const rowOff = v * uLimit;
        for (let u = 0; u < uLimit; u++) {
          const lx = isYFace ? u : isXFace ? d : u;
          const y = isYFace ? d : v;
          const lz = isYFace ? v : isXFace ? u : d;

          const id = centerBlocks[(y << 8) | (lz << 4) | lx] as BlockId;
          if ((BLOCK_FLAGS_LUT[id] & BFLAG_FULL_OPAQUE_CUBE) === 0) continue;

          const nlx = lx + dirX;
          const nly = y + dirY;
          const nlz = lz + dirZ;
          if (BLOCK_OPAQUE_LUT[sampleLocal(nlx, nly, nlz)] === 1) continue;

          const tile = getFaceTileFast(id, fi);
          const isEmissive = BLOCK_EMISSION_LUT[id] > 0;
          const faceLight = isEmissive ? 15 : sampleLightFromGrid(lightGrid, nlx, nly, nlz);
          const faceSky = isEmissive ? 15 : sampleSkyFromGrid(lightGrid, nlx, nly, nlz);
          const foliageTint = isTop && id === BlockId.Grass;

          let uniformAoIdx = 3;
          // Any face illuminated by block light routes through smooth 4-corner RGB interpolation
          let isUniformSurface = faceLight === 0;
          if (!isEmissive) {
            for (let ci = 0; ci < 4; ci++) {
              const sign = CORNER_UV_SIGNS[ci];
              const su = sign[0];
              const sv = sign[1];
              const s1x = nlx + face.uAxis[0] * su;
              const s1y = nly + face.uAxis[1] * su;
              const s1z = nlz + face.uAxis[2] * su;
              const s2x = nlx + face.vAxis[0] * sv;
              const s2y = nly + face.vAxis[1] * sv;
              const s2z = nlz + face.vAxis[2] * sv;
              const crx = nlx + face.uAxis[0] * su + face.vAxis[0] * sv;
              const cry = nly + face.uAxis[1] * su + face.vAxis[1] * sv;
              const crz = nlz + face.uAxis[2] * su + face.vAxis[2] * sv;

              const s1 = BLOCK_OPAQUE_LUT[sampleLocal(s1x, s1y, s1z)];
              const s2 = BLOCK_OPAQUE_LUT[sampleLocal(s2x, s2y, s2z)];
              const cr = BLOCK_OPAQUE_LUT[sampleLocal(crx, cry, crz)];
              aoIndices[ci] = vertexAOIndex(s1, s2, cr);

              // Preserve smooth lighting on every torch/block-light halo and on all sunlit top/side skylight gradients
              if (isUniformSurface) {
                const checkSkyGrad = !isBottom;
                if (
                  (s1 === 0 && (sampleLightFromGrid(lightGrid, s1x, s1y, s1z) !== faceLight || (checkSkyGrad && sampleSkyFromGrid(lightGrid, s1x, s1y, s1z) !== faceSky))) ||
                  (s2 === 0 && (sampleLightFromGrid(lightGrid, s2x, s2y, s2z) !== faceLight || (checkSkyGrad && sampleSkyFromGrid(lightGrid, s2x, s2y, s2z) !== faceSky))) ||
                  (cr === 0 && (sampleLightFromGrid(lightGrid, crx, cry, crz) !== faceLight || (checkSkyGrad && sampleSkyFromGrid(lightGrid, crx, cry, crz) !== faceSky)))
                ) {
                  isUniformSurface = false;
                }
              }
            }
            uniformAoIdx = aoIndices[0];
            if (
              aoIndices[1] !== uniformAoIdx ||
              aoIndices[2] !== uniformAoIdx ||
              aoIndices[3] !== uniformAoIdx
            ) {
              isUniformSurface = false;
            }
          }

          if (!isUniformSurface) {
            emitSingleFace(
              opaque,
              true,
              false,
              fi,
              id,
              tile,
              startX + lx,
              y,
              startZ + lz,
              nlx,
              nly,
              nlz,
              false,
              isEmissive,
              foliageTint,
              1.0,
              faceLight,
              faceSky,
            );
            continue;
          }

          // Grass tops merge cleanly inside each 4x4 organic foliage patch (16x fewer meadow triangles)
          const foliagePatchBits = foliageTint
            ? (1 << 20) | ((((lx >> 2) & 3) | (((lz >> 2) & 3) << 2)) << 21)
            : 0;
          const cell = rowOff + u;
          GREEDY_MASK[cell] =
            foliagePatchBits |
            ((tile & 0xff) << 12) |
            ((faceLight & 0xf) << 8) |
            ((faceSky & 0xf) << 4) |
            ((uniformAoIdx & 0x3) << 2) |
            (isEmissive ? 2 : 0) |
            1;
          GREEDY_TILE[cell] = tile;
          GREEDY_LIGHT[cell] = faceLight;
          GREEDY_SKY[cell] = faceSky;
          GREEDY_AO[cell] = uniformAoIdx;
          GREEDY_EMISSIVE[cell] = isEmissive ? 1 : 0;
          GREEDY_FOLIAGE[cell] = foliageTint ? 1 : 0;
          anyFaceInSlice = true;
        }
      }

      if (!anyFaceInSlice) continue;

      // Greedy 2D rectangle sweep across the populated mask (scalar emission, zero tuple allocs!)
      for (let v = 0; v < vLimit; v++) {
        const vRow = v * uLimit;
        for (let u = 0; u < uLimit; ) {
          const cell = vRow + u;
          const key = GREEDY_MASK[cell];
          if (key === 0) {
            u++;
            continue;
          }

          let w = 1;
          while (u + w < uLimit && GREEDY_MASK[cell + w] === key) {
            w++;
          }

          let h = 1;
          outerH: while (v + h < vLimit) {
            const nextRow = (v + h) * uLimit + u;
            for (let k = 0; k < w; k++) {
              if (GREEDY_MASK[nextRow + k] !== key) {
                break outerH;
              }
            }
            h++;
          }

          for (let dv = 0; dv < h; dv++) {
            const clearRow = (v + dv) * uLimit + u;
            for (let du = 0; du < w; du++) {
              GREEDY_MASK[clearRow + du] = 0;
            }
          }

          const tile = GREEDY_TILE[cell] & 255;
          const faceLight = GREEDY_LIGHT[cell];
          const faceSky = GREEDY_SKY[cell];
          const ao = AO_CURVE[GREEDY_AO[cell]];
          const isEmissive = GREEDY_EMISSIVE[cell] === 1;
          const isFoliage = GREEDY_FOLIAGE[cell] === 1;
          const u0 = TILE_U0[tile];
          const v0 = TILE_V0[tile];
          const uSpan = TILE_USPAN[tile];
          const vSpan = TILE_VSPAN[tile];

          const baseX = startX + (isYFace ? u : isXFace ? d : u);
          const baseY = isYFace ? d : v;
          const baseZ = startZ + (isYFace ? v : isXFace ? u : d);

          computeVoxelVertexTintInto(
            TINT_RGB,
            face.shade,
            ao,
            isTop,
            isBottom,
            baseX,
            baseZ,
            isFoliage,
            isEmissive,
            faceSky,
            isNether,
          );
          if (!isEmissive && faceLight > 0) {
            applyBlockLightTintInto(TINT_RGB, faceLight);
          }
          const cr = TINT_RGB[0];
          const cg = TINT_RGB[1];
          const cb = TINT_RGB[2];

          opaque.ensureVertices(4);
          const baseVertex = opaque.vertexCount;

          let x0: number, y0: number, z0: number;
          let x1: number, y1: number, z1: number;
          let x2: number, y2: number, z2: number;
          let x3: number, y3: number, z3: number;

          if (fi === 0) {
            x0 = baseX; y0 = baseY + 1; z0 = baseZ + h;
            x1 = baseX + w; y1 = baseY + 1; z1 = baseZ + h;
            x2 = baseX + w; y2 = baseY + 1; z2 = baseZ;
            x3 = baseX; y3 = baseY + 1; z3 = baseZ;
          } else if (fi === 1) {
            x0 = baseX; y0 = baseY; z0 = baseZ;
            x1 = baseX + w; y1 = baseY; z1 = baseZ;
            x2 = baseX + w; y2 = baseY; z2 = baseZ + h;
            x3 = baseX; y3 = baseY; z3 = baseZ + h;
          } else if (fi === 2) {
            x0 = baseX + 1; y0 = baseY; z0 = baseZ + w;
            x1 = baseX + 1; y1 = baseY; z1 = baseZ;
            x2 = baseX + 1; y2 = baseY + h; z2 = baseZ;
            x3 = baseX + 1; y3 = baseY + h; z3 = baseZ + w;
          } else if (fi === 3) {
            x0 = baseX; y0 = baseY; z0 = baseZ;
            x1 = baseX; y1 = baseY; z1 = baseZ + w;
            x2 = baseX; y2 = baseY + h; z2 = baseZ + w;
            x3 = baseX; y3 = baseY + h; z3 = baseZ;
          } else if (fi === 4) {
            x0 = baseX; y0 = baseY; z0 = baseZ + 1;
            x1 = baseX + w; y1 = baseY; z1 = baseZ + 1;
            x2 = baseX + w; y2 = baseY + h; z2 = baseZ + 1;
            x3 = baseX; y3 = baseY + h; z3 = baseZ + 1;
          } else {
            x0 = baseX + w; y0 = baseY; z0 = baseZ;
            x1 = baseX; y1 = baseY; z1 = baseZ;
            x2 = baseX; y2 = baseY + h; z2 = baseZ;
            x3 = baseX + w; y3 = baseY + h; z3 = baseZ;
          }

          opaque.pushVertex(x0, y0, z0, dirX, dirY, dirZ, 0, 0, u0, v0, uSpan, vSpan, cr, cg, cb, 0);
          opaque.pushVertex(x1, y1, z1, dirX, dirY, dirZ, w, 0, u0, v0, uSpan, vSpan, cr, cg, cb, 0);
          opaque.pushVertex(x2, y2, z2, dirX, dirY, dirZ, w, h, u0, v0, uSpan, vSpan, cr, cg, cb, 0);
          opaque.pushVertex(x3, y3, z3, dirX, dirY, dirZ, 0, h, u0, v0, uSpan, vSpan, cr, cg, cb, 0);
          opaque.pushQuadIndices(baseVertex, false);

          u += w;
        }
      }
    }
  }

  // PASS 2B: Capped 4x4 Greedy Meshing for flat water surfaces (preserves vertex wave ripples while slashing ocean triangles ~93%)
  if (hasFlatWater) {
    const MAX_WATER_MERGE = 4;
    const waterTile = TILE.WATER & 255;
    const wu0 = TILE_U0[waterTile];
    const wv0 = TILE_V0[waterTile];
    const wu1 = TILE_U1[waterTile];
    const wv1 = TILE_V1[waterTile];
    const wuSpan = TILE_USPAN[waterTile];
    const wvSpan = TILE_VSPAN[waterTile];
    const topShade = FACES[0].shade;

    for (let y = flatWaterMinY; y <= flatWaterMaxY; y++) {
      const yBit = y < 32 ? sliceLo & (1 << y) : sliceHi & (1 << (y - 32));
      if (yBit === 0) continue;

      GREEDY_MASK.fill(0, 0, CHUNK_SIZE * CHUNK_SIZE);
      let anyWaterInSlice = false;
      const yOffset = y << 8;

      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const zOffset = yOffset | (lz << 4);
        const rowOff = lz << 4;
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          if (centerBlocks[zOffset | lx] !== BlockId.Water) continue;
          const above = sampleLocal(lx, y + 1, lz);
          if (above === BlockId.Water || BLOCK_OPAQUE_LUT[above] === 1) continue;
          if (extra?.getFluidHeight) {
            const lh = extra.getFluidHeight(startX + lx, y, startZ + lz);
            if (Math.abs(lh - 0.88) >= 0.005) continue;
          }
          const faceLight = sampleLightFromGrid(lightGrid, lx, y + 1, lz);
          const faceSky = sampleSkyFromGrid(lightGrid, lx, y + 1, lz);
          const cell = rowOff + lx;
          GREEDY_MASK[cell] = ((faceLight & 0xf) << 5) | ((faceSky & 0xf) << 1) | 1;
          GREEDY_LIGHT[cell] = faceLight;
          GREEDY_SKY[cell] = faceSky;
          anyWaterInSlice = true;
        }
      }

      if (!anyWaterInSlice) continue;

      const py = y + 0.88;
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const vRow = lz << 4;
        for (let lx = 0; lx < CHUNK_SIZE; ) {
          const cell = vRow + lx;
          const key = GREEDY_MASK[cell];
          if (key === 0) {
            lx++;
            continue;
          }

          let w = 1;
          while (w < MAX_WATER_MERGE && lx + w < CHUNK_SIZE && GREEDY_MASK[cell + w] === key) {
            w++;
          }

          let h = 1;
          outerWaterH: while (h < MAX_WATER_MERGE && lz + h < CHUNK_SIZE) {
            const nextRow = ((lz + h) << 4) + lx;
            for (let k = 0; k < w; k++) {
              if (GREEDY_MASK[nextRow + k] !== key) {
                break outerWaterH;
              }
            }
            h++;
          }

          for (let dz = 0; dz < h; dz++) {
            const clearRow = ((lz + dz) << 4) + lx;
            for (let dx = 0; dx < w; dx++) {
              GREEDY_MASK[clearRow + dx] = 0;
            }
          }

          const faceLight = GREEDY_LIGHT[cell];
          const faceSky = GREEDY_SKY[cell];
          const baseX = startX + lx;
          const baseZ = startZ + lz;

          computeVoxelVertexTintInto(
            TINT_RGB,
            topShade,
            1.0,
            true,
            false,
            baseX,
            baseZ,
            false,
            false,
            faceSky,
            isNether,
          );
          if (faceLight > 0) {
            const wr = sampleLightRFromGrid(lightGrid, lx, y + 1, lz);
            const wg = sampleLightGFromGrid(lightGrid, lx, y + 1, lz);
            const wb = sampleLightBFromGrid(lightGrid, lx, y + 1, lz);
            applyColoredBlockLightTintInto(TINT_RGB, wr, wg, wb);
          }
          const cr = TINT_RGB[0];
          const cg = TINT_RGB[1];
          const cb = TINT_RGB[2];

          water.ensureVertices(4);
          const baseVertex = water.vertexCount;
          water.pushVertex(baseX, py, baseZ + h, 0, 1, 0, wu0, wv0, wu0, wv0, wuSpan, wvSpan, cr, cg, cb, 0);
          water.pushVertex(baseX + w, py, baseZ + h, 0, 1, 0, wu1, wv0, wu0, wv0, wuSpan, wvSpan, cr, cg, cb, 0);
          water.pushVertex(baseX + w, py, baseZ, 0, 1, 0, wu1, wv1, wu0, wv0, wuSpan, wvSpan, cr, cg, cb, 0);
          water.pushVertex(baseX, py, baseZ, 0, 1, 0, wu0, wv1, wu0, wv0, wuSpan, wvSpan, cr, cg, cb, 0);
          water.pushQuadIndices(baseVertex, false);

          lx += w;
        }
      }
    }
  }

  return {
    opaque: toSerializableBuffers(opaque, true, false),
    cutout: toSerializableBuffers(cutout, false, true),
    water: toSerializableBuffers(water, false, false),
  };
}

function addBoxGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  wy: number,
  wz: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  topTile: number,
  bottomTile: number,
  sideTile: number,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
  isEmissive: boolean,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const useTileRect = acc === OPAQUE_BUILDER;

  acc.ensureVertices(24);
  for (let fi = 0; fi < FACES.length; fi++) {
    const face = FACES[fi];
    const tile = (fi === 0 ? topTile : fi === 1 ? bottomTile : sideTile) & 255;
    const u0 = TILE_U0[tile];
    const v0 = TILE_V0[tile];
    const u1 = TILE_U1[tile];
    const v1 = TILE_V1[tile];
    const uSpan = TILE_USPAN[tile];
    const vSpan = TILE_VSPAN[tile];
    const base = acc.vertexCount;

    computeVoxelVertexTintInto(
      TINT_RGB,
      face.shade,
      0.95,
      fi === 0,
      fi === 1,
      wx,
      wz,
      false,
      isEmissive,
      skyLight,
      isNether,
    );
    if (!isEmissive && blockLight > 0) {
      applyBlockLightTintInto(TINT_RGB, blockLight);
    }
    const cr = TINT_RGB[0];
    const cg = TINT_RGB[1];
    const cb = TINT_RGB[2];
    const dirX = face.dir[0];
    const dirY = face.dir[1];
    const dirZ = face.dir[2];

    for (let ci = 0; ci < 4; ci++) {
      const c = face.corners[ci];
      const uo = face.uvOrder[ci];
      const uvU = useTileRect ? uo[0] : uo[0] === 0 ? u0 : u1;
      const uvV = useTileRect ? uo[1] : uo[1] === 0 ? v0 : v1;
      acc.pushVertex(
        wx + x0 + c[0] * dx,
        wy + y0 + c[1] * dy,
        wz + z0 + c[2] * dz,
        dirX,
        dirY,
        dirZ,
        uvU,
        uvV,
        u0,
        v0,
        uSpan,
        vSpan,
        cr,
        cg,
        cb,
        0,
      );
    }
    acc.pushQuadIndices(base, false);
  }
}

function addLanternGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  hanging: boolean,
): void {
  const yOff = hanging ? 0.14 : 0.0;
  // Main glowing lantern body
  addBoxGeometry(acc, wx, y, wz, 0.31, yOff, 0.31, 0.69, yOff + 0.48, 0.69, tile, tile, tile, 15, 15, false, true);
  // Top metallic cap
  addBoxGeometry(acc, wx, y, wz, 0.36, yOff + 0.48, 0.36, 0.64, yOff + 0.6, 0.64, tile, tile, tile, 15, 15, false, true);
  // Hanging chain link if attached to ceiling
  if (hanging) {
    addBoxGeometry(acc, wx, y, wz, 0.46, yOff + 0.6, 0.46, 0.54, 1.0, 0.54, tile, tile, tile, 12, 15, false, false);
  }
}

function emitDoubleSidedQuad(
  acc: TypedMeshBuilder,
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number,
  x3: number, y3: number, z3: number,
  nx: number, ny: number, nz: number,
  u0: number, v0: number, u1: number, v1: number,
  rBottom: number, gBottom: number, bBottom: number,
  rTop: number, gTop: number, bTop: number,
  swayTop: number,
  flipNormal = true,
): void {
  acc.ensureVertices(8);
  // Front face
  let base = acc.vertexCount;
  acc.pushVertex(x0, y0, z0, nx, ny, nz, u0, v0, 0, 0, 0, 0, rBottom, gBottom, bBottom, 0);
  acc.pushVertex(x1, y1, z1, nx, ny, nz, u1, v0, 0, 0, 0, 0, rBottom, gBottom, bBottom, 0);
  acc.pushVertex(x2, y2, z2, nx, ny, nz, u1, v1, 0, 0, 0, 0, rTop, gTop, bTop, swayTop);
  acc.pushVertex(x3, y3, z3, nx, ny, nz, u0, v1, 0, 0, 0, 0, rTop, gTop, bTop, swayTop);
  acc.pushQuadIndices(base, false);

  // Back face
  const bnx = flipNormal ? -nx : nx;
  const bny = flipNormal ? -ny : ny;
  const bnz = flipNormal ? -nz : nz;
  base = acc.vertexCount;
  acc.pushVertex(x1, y1, z1, bnx, bny, bnz, u0, v0, 0, 0, 0, 0, rBottom, gBottom, bBottom, 0);
  acc.pushVertex(x0, y0, z0, bnx, bny, bnz, u1, v0, 0, 0, 0, 0, rBottom, gBottom, bBottom, 0);
  acc.pushVertex(x3, y3, z3, bnx, bny, bnz, u1, v1, 0, 0, 0, 0, rTop, gTop, bTop, swayTop);
  acc.pushVertex(x2, y2, z2, bnx, bny, bnz, u0, v1, 0, 0, 0, 0, rTop, gTop, bTop, swayTop);
  acc.pushQuadIndices(base, false);
}

function addPortalGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  sampleLocal: (lx: number, by: number, lz: number) => BlockId,
  lx: number,
  lz: number,
): void {
  const t = tile & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const u1 = TILE_U1[t];
  const v1 = TILE_V1[t];
  const xNeighbor =
    sampleLocal(lx + 1, y, lz) === BlockId.NetherPortal ||
    sampleLocal(lx - 1, y, lz) === BlockId.NetherPortal ||
    sampleLocal(lx + 1, y, lz) === BlockId.Obsidian ||
    sampleLocal(lx - 1, y, lz) === BlockId.Obsidian;

  if (xNeighbor) {
    emitDoubleSidedQuad(acc, wx, y, wz + 0.5, wx + 1, y, wz + 0.5, wx + 1, y + 1, wz + 0.5, wx, y + 1, wz + 0.5, 0, 0, 1, u0, v0, u1, v1, 1.22, 0.72, 1.38, 1.22, 0.72, 1.38, 0, true);
  } else {
    emitDoubleSidedQuad(acc, wx + 0.5, y, wz, wx + 0.5, y, wz + 1, wx + 0.5, y + 1, wz + 1, wx + 0.5, y + 1, wz, 1, 0, 0, u0, v0, u1, v1, 1.22, 0.72, 1.38, 1.22, 0.72, 1.38, 0, true);
  }
}

function addLadderGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  sampleLocal: (lx: number, by: number, lz: number) => BlockId,
  lx: number,
  lz: number,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  const t = tile & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const u1 = TILE_U1[t];
  const v1 = TILE_V1[t];
  const off = 0.06;

  computeVoxelVertexTintInto(TINT_RGB, 0.92, 1, false, false, wx, wz, false, false, skyLight, isNether);
  if (blockLight > 0) applyBlockLightTintInto(TINT_RGB, blockLight);
  const cr = TINT_RGB[0];
  const cg = TINT_RGB[1];
  const cb = TINT_RGB[2];

  if (isBlockSolid(sampleLocal(lx, y, lz - 1))) {
    emitDoubleSidedQuad(acc, wx, y, wz + off, wx + 1, y, wz + off, wx + 1, y + 1, wz + off, wx, y + 1, wz + off, 0, 0, 1, u0, v0, u1, v1, cr, cg, cb, cr, cg, cb, 0, true);
  } else if (isBlockSolid(sampleLocal(lx, y, lz + 1))) {
    emitDoubleSidedQuad(acc, wx + 1, y, wz + 1 - off, wx, y, wz + 1 - off, wx, y + 1, wz + 1 - off, wx + 1, y + 1, wz + 1 - off, 0, 0, -1, u0, v0, u1, v1, cr, cg, cb, cr, cg, cb, 0, true);
  } else if (isBlockSolid(sampleLocal(lx - 1, y, lz))) {
    emitDoubleSidedQuad(acc, wx + off, y, wz + 1, wx + off, y, wz, wx + off, y + 1, wz, wx + off, y + 1, wz + 1, 1, 0, 0, u0, v0, u1, v1, cr, cg, cb, cr, cg, cb, 0, true);
  } else {
    emitDoubleSidedQuad(acc, wx + 1 - off, y, wz, wx + 1 - off, y, wz + 1, wx + 1 - off, y + 1, wz + 1, wx + 1 - off, y + 1, wz, -1, 0, 0, u0, v0, u1, v1, cr, cg, cb, cr, cg, cb, 0, true);
  }
}

function addLeverGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  baseTile: number,
  handleTile: number,
  active: boolean,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  addBoxGeometry(acc, wx, y, wz, 0.3, 0, 0.25, 0.7, 0.16, 0.75, baseTile, baseTile, baseTile, blockLight, skyLight, isNether, false);
  const zShift = active ? 0.12 : -0.12;
  addBoxGeometry(
    acc,
    wx,
    y,
    wz,
    0.44,
    0.16,
    0.44 + zShift,
    0.56,
    0.66,
    0.56 + zShift,
    handleTile,
    handleTile,
    handleTile,
    active ? 12 : blockLight,
    skyLight,
    isNether,
    active,
  );
}

function addCrossBillboard(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  isGrass: boolean,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  const t = tile & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const u1 = TILE_U1[t];
  const v1 = TILE_V1[t];
  const inset = 0.14;
  const xA = wx + inset;
  const xB = wx + 1 - inset;
  const zA = wz + inset;
  const zB = wz + 1 - inset;
  const yTop = y + 0.92;

  computeVoxelVertexTintInto(TINT_RGB, 1.0, 1.0, true, false, wx, wz, isGrass, false, skyLight, isNether);
  if (blockLight > 0) applyBlockLightTintInto(TINT_RGB, blockLight);
  const tr = TINT_RGB[0];
  const tg = TINT_RGB[1];
  const tb = TINT_RGB[2];
  const br = tr * 0.74;
  const bg = tg * 0.74;
  const bb = tb * 0.74;

  emitDoubleSidedQuad(acc, xA, y, zA, xB, y, zB, xB, yTop, zB, xA, yTop, zA, 0, 1, 0, u0, v0, u1, v1, br, bg, bb, tr, tg, tb, 0.82, false);
  emitDoubleSidedQuad(acc, xB, y, zA, xA, y, zB, xA, yTop, zB, xB, yTop, zA, 0, 1, 0, u0, v0, u1, v1, br, bg, bb, tr, tg, tb, 0.82, false);
}

function addTorchGeometry(acc: TypedMeshBuilder, wx: number, y: number, wz: number, tile: number): void {
  const t = tile & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const uSpan = TILE_USPAN[t];
  const v1 = TILE_V1[t];
  const w = 0.12;
  const h = 0.65;
  const x0 = wx + 0.5 - w * 0.5;
  const x1 = wx + 0.5 + w * 0.5;
  const z0 = wz + 0.5 - w * 0.5;
  const z1 = wz + 0.5 + w * 0.5;
  const y1 = y + h;
  const uMid0 = u0 + uSpan * 0.42;
  const uMid1 = u0 + uSpan * 0.58;

  acc.ensureVertices(20);
  const pushTorchQuad = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    nx: number, ny: number, nz: number,
  ) => {
    const base = acc.vertexCount;
    acc.pushVertex(ax, ay, az, nx, ny, nz, uMid0, v0, 0, 0, 0, 0, 1.15, 1.1, 0.95, 0);
    acc.pushVertex(bx, by, bz, nx, ny, nz, uMid1, v0, 0, 0, 0, 0, 1.15, 1.1, 0.95, 0);
    acc.pushVertex(cx, cy, cz, nx, ny, nz, uMid1, v1, 0, 0, 0, 0, 1.15, 1.1, 0.95, 0);
    acc.pushVertex(dx, dy, dz, nx, ny, nz, uMid0, v1, 0, 0, 0, 0, 1.15, 1.1, 0.95, 0);
    acc.pushQuadIndices(base, false);
  };

  pushTorchQuad(x0, y, z1, x1, y, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1);
  pushTorchQuad(x1, y, z0, x0, y, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1);
  pushTorchQuad(x1, y, z1, x1, y, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0);
  pushTorchQuad(x0, y, z0, x0, y, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0);
  pushTorchQuad(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0);
}

function addBeaconGeometry(acc: TypedMeshBuilder, wx: number, y: number, wz: number): void {
  addBoxGeometry(acc, wx, y, wz, 0.1, 0.0, 0.1, 0.9, 0.2, 0.9, TILE.OBSIDIAN, TILE.OBSIDIAN, TILE.OBSIDIAN, 15, 15, false, false);
  addBoxGeometry(acc, wx, y, wz, 0.22, 0.2, 0.22, 0.78, 0.82, 0.78, TILE.BEACON_CORE, TILE.BEACON_CORE, TILE.BEACON_CORE, 15, 15, false, true);
  addBoxGeometry(acc, wx, y, wz, 0.03, 0.02, 0.03, 0.11, 0.96, 0.11, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true);
  addBoxGeometry(acc, wx, y, wz, 0.89, 0.02, 0.03, 0.97, 0.96, 0.11, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true);
  addBoxGeometry(acc, wx, y, wz, 0.03, 0.02, 0.89, 0.11, 0.96, 0.97, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true);
  addBoxGeometry(acc, wx, y, wz, 0.89, 0.02, 0.89, 0.97, 0.96, 0.97, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true);
  addBoxGeometry(acc, wx, y, wz, 0.04, 0.92, 0.04, 0.96, 0.99, 0.12, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true);
  addBoxGeometry(acc, wx, y, wz, 0.04, 0.92, 0.88, 0.96, 0.99, 0.96, TILE.GLASS, TILE.GLASS, TILE.GLASS, 15, 15, false, true);
}

function addCampfireGeometry(
  opaque: TypedMeshBuilder,
  cutout: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  skyLight: number,
  isNether: boolean,
): void {
  addBoxGeometry(opaque, wx, y, wz, 0.04, 0.0, 0.08, 0.96, 0.22, 0.32, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, 14, skyLight, isNether, false);
  addBoxGeometry(opaque, wx, y, wz, 0.04, 0.0, 0.68, 0.96, 0.22, 0.92, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, 14, skyLight, isNether, false);
  addBoxGeometry(opaque, wx, y, wz, 0.08, 0.18, 0.04, 0.32, 0.38, 0.96, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, 14, skyLight, isNether, false);
  addBoxGeometry(opaque, wx, y, wz, 0.68, 0.18, 0.04, 0.92, 0.38, 0.96, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, TILE.CAMPFIRE_LOG, 14, skyLight, isNether, false);
  addBoxGeometry(opaque, wx, y, wz, 0.24, 0.05, 0.24, 0.76, 0.22, 0.76, TILE.LAVA, TILE.LAVA, TILE.LAVA, 15, 15, false, true);

  const t = TILE.CAMPFIRE_FIRE & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const u1 = TILE_U1[t];
  const v1 = TILE_V1[t];
  const inset = 0.22;
  const xA = wx + inset;
  const xB = wx + 1 - inset;
  const zA = wz + inset;
  const zB = wz + 1 - inset;

  emitDoubleSidedQuad(cutout, xA, y + 0.18, zA, xB, y + 0.18, zB, xB, y + 0.95, zB, xA, y + 0.95, zA, 0, 1, 0, u0, v0, u1, v1, 1.25, 1.15, 0.95, 1.25, 1.15, 0.95, 0.45, false);
  emitDoubleSidedQuad(cutout, xB, y + 0.18, zA, xA, y + 0.18, zB, xA, y + 0.95, zB, xB, y + 0.95, zA, 0, 1, 0, u0, v0, u1, v1, 1.25, 1.15, 0.95, 1.25, 1.15, 0.95, 0.45, false);
}

function addAnvilGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  addBoxGeometry(acc, wx, y, wz, 0.12, 0.0, 0.12, 0.88, 0.25, 0.88, tile, tile, tile, blockLight, skyLight, isNether, false);
  addBoxGeometry(acc, wx, y, wz, 0.22, 0.25, 0.18, 0.78, 0.36, 0.82, tile, tile, tile, blockLight, skyLight, isNether, false);
  addBoxGeometry(acc, wx, y, wz, 0.31, 0.36, 0.26, 0.69, 0.62, 0.74, tile, tile, tile, blockLight, skyLight, isNether, false);
  addBoxGeometry(acc, wx, y, wz, 0.18, 0.62, 0.02, 0.82, 1.0, 0.98, tile, tile, tile, blockLight, skyLight, isNether, false);
}

function addRailGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  tile: number,
  topo: ReturnType<typeof computeRailTopology>,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
  isPowered: boolean,
): void {
  const t = tile & 255;
  const u0 = TILE_U0[t];
  const v0 = TILE_V0[t];
  const u1 = TILE_U1[t];
  const v1 = TILE_V1[t];
  const yBase = y + 0.04;
  let y0 = yBase;
  let y1 = yBase;
  let y2 = yBase;
  let y3 = yBase;

  let rotate90 = topo === 'ew' || topo === 'slope_e' || topo === 'slope_w';
  if (topo === 'slope_n') {
    y2 = yBase + 1;
    y3 = yBase + 1;
  } else if (topo === 'slope_s') {
    y0 = yBase + 1;
    y1 = yBase + 1;
  } else if (topo === 'slope_e') {
    y1 = yBase + 1;
    y2 = yBase + 1;
  } else if (topo === 'slope_w') {
    y0 = yBase + 1;
    y3 = yBase + 1;
  }

  let vx0 = wx, vy0 = y0, vz0 = wz + 1;
  let vx1 = wx + 1, vy1 = y1, vz1 = wz + 1;
  let vx2 = wx + 1, vy2 = y2, vz2 = wz;
  let vx3 = wx, vy3 = y3, vz3 = wz;

  if (topo === 'curve_ne') {
    vx0 = wx + 0.12; vy0 = yBase; vz0 = wz;
    vx1 = wx + 1.0; vy1 = yBase; vz1 = wz + 0.88;
    vx2 = wx + 1.0; vy2 = yBase; vz2 = wz + 0.12;
    vx3 = wx + 0.88; vy3 = yBase; vz3 = wz;
    rotate90 = false;
  } else if (topo === 'curve_nw') {
    vx0 = wx; vy0 = yBase; vz0 = wz + 0.88;
    vx1 = wx + 0.88; vy1 = yBase; vz1 = wz;
    vx2 = wx + 0.12; vy2 = yBase; vz2 = wz;
    vx3 = wx; vy3 = yBase; vz3 = wz + 0.12;
    rotate90 = false;
  } else if (topo === 'curve_se') {
    vx0 = wx + 0.12; vy0 = yBase; vz0 = wz + 1.0;
    vx1 = wx + 0.88; vy1 = yBase; vz1 = wz + 1.0;
    vx2 = wx + 1.0; vy2 = yBase; vz2 = wz + 0.88;
    vx3 = wx + 1.0; vy3 = yBase; vz3 = wz + 0.12;
    rotate90 = false;
  } else if (topo === 'curve_sw') {
    vx0 = wx; vy0 = yBase; vz0 = wz + 0.12;
    vx1 = wx; vy1 = yBase; vz1 = wz + 0.88;
    vx2 = wx + 0.12; vy2 = yBase; vz2 = wz + 1.0;
    vx3 = wx + 0.88; vy3 = yBase; vz3 = wz + 1.0;
    rotate90 = false;
  }

  computeVoxelVertexTintInto(TINT_RGB, 1.0, 0.96, true, false, wx, wz, false, isPowered, skyLight, isNether);
  if (!isPowered && blockLight > 0) applyBlockLightTintInto(TINT_RGB, blockLight);
  const cr = TINT_RGB[0];
  const cg = TINT_RGB[1];
  const cb = TINT_RGB[2];

  const tu0 = rotate90 ? u0 : u0;
  const tv0 = rotate90 ? v1 : v0;
  const tu1 = rotate90 ? u0 : u1;
  const tv1 = rotate90 ? v0 : v0;
  const tu2 = rotate90 ? u1 : u1;
  const tv2 = rotate90 ? v0 : v1;
  const tu3 = rotate90 ? u1 : u0;
  const tv3 = rotate90 ? v1 : v1;

  acc.ensureVertices(8);
  let base = acc.vertexCount;
  acc.pushVertex(vx0, vy0, vz0, 0, 1, 0, tu0, tv0, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx1, vy1, vz1, 0, 1, 0, tu1, tv1, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx2, vy2, vz2, 0, 1, 0, tu2, tv2, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx3, vy3, vz3, 0, 1, 0, tu3, tv3, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushQuadIndices(base, false);

  base = acc.vertexCount;
  acc.pushVertex(vx1, vy1, vz1, 0, -1, 0, tu1, tv1, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx0, vy0, vz0, 0, -1, 0, tu0, tv0, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx3, vy3, vz3, 0, -1, 0, tu3, tv3, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushVertex(vx2, vy2, vz2, 0, -1, 0, tu2, tv2, 0, 0, 0, 0, cr, cg, cb, 0);
  acc.pushQuadIndices(base, false);
}

function addRedstoneDustGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  sampleLocal: (lx: number, y: number, lz: number) => BlockId,
  lx: number,
  lz: number,
  power: number,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  const powered = power > 0;
  const tile = powered ? TILE.REDSTONE_DUST_ON : TILE.REDSTONE_DUST;
  const light = powered ? Math.max(blockLight, 10) : blockLight;

  const connectsDir = (dx: number, dz: number): boolean => {
    if (isRedstoneConnectable(sampleLocal(lx + dx, y, lz + dz))) return true;
    if (sampleLocal(lx + dx, y + 1, lz + dz) === BlockId.RedstoneDust) return true;
    if (sampleLocal(lx + dx, y - 1, lz + dz) === BlockId.RedstoneDust) return true;
    return false;
  };

  addBoxGeometry(acc, wx, y, wz, 0.36, 0.0, 0.36, 0.64, 0.045, 0.64, tile, tile, tile, light, skyLight, isNether, powered);

  if (connectsDir(1, 0)) {
    addBoxGeometry(acc, wx, y, wz, 0.62, 0.0, 0.42, 1.0, 0.042, 0.58, tile, tile, tile, light, skyLight, isNether, powered);
  }
  if (connectsDir(-1, 0)) {
    addBoxGeometry(acc, wx, y, wz, 0.0, 0.0, 0.42, 0.38, 0.042, 0.58, tile, tile, tile, light, skyLight, isNether, powered);
  }
  if (connectsDir(0, 1)) {
    addBoxGeometry(acc, wx, y, wz, 0.42, 0.0, 0.62, 0.58, 0.042, 1.0, tile, tile, tile, light, skyLight, isNether, powered);
  }
  if (connectsDir(0, -1)) {
    addBoxGeometry(acc, wx, y, wz, 0.42, 0.0, 0.0, 0.58, 0.042, 0.38, tile, tile, tile, light, skyLight, isNether, powered);
  }
}

function addPistonGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  facing: FacingDir,
  sticky: boolean,
  extended: boolean,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  const plateTile = sticky ? TILE.PISTON_TOP_STICKY : TILE.PISTON_TOP;
  const bodyTile = TILE.PISTON_SIDE;
  const backTile = TILE.PISTON_BOTTOM;

  if (facing === 'up') {
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 0.76, 1, backTile, backTile, bodyTile, blockLight, skyLight, isNether, false);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0, 0.76, 0, 1, 1, 1, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false);
    }
  } else if (facing === 'down') {
    addBoxGeometry(acc, wx, y, wz, 0, 0.24, 0, 1, 1, 1, backTile, backTile, bodyTile, blockLight, skyLight, isNether, false);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 0.24, 1, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false);
    }
  } else if (facing === 'east') {
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 0.76, 1, 1, bodyTile, backTile, bodyTile, blockLight, skyLight, isNether, false);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0.76, 0, 0, 1, 1, 1, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false);
    }
  } else if (facing === 'west') {
    addBoxGeometry(acc, wx, y, wz, 0.24, 0, 0, 1, 1, 1, bodyTile, backTile, bodyTile, blockLight, skyLight, isNether, false);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 0.24, 1, 1, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false);
    }
  } else if (facing === 'south') {
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 1, 0.76, bodyTile, backTile, bodyTile, blockLight, skyLight, isNether, false);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0, 0, 0.76, 1, 1, 1, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false);
    }
  } else {
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0.24, 1, 1, 1, bodyTile, backTile, bodyTile, blockLight, skyLight, isNether, false);
    if (!extended) {
      addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 1, 0.24, plateTile, plateTile, plateTile, blockLight, skyLight, isNether, false);
    }
  }
}

function addPistonHeadGeometry(
  acc: TypedMeshBuilder,
  wx: number,
  y: number,
  wz: number,
  facing: FacingDir,
  sticky: boolean,
  blockLight: number,
  skyLight: number,
  isNether: boolean,
): void {
  const plateTile = sticky ? TILE.PISTON_TOP_STICKY : TILE.PISTON_TOP;
  const shaftTile = TILE.OAK_PLANKS;
  if (facing === 'up') {
    addBoxGeometry(acc, wx, y, wz, 0.36, -0.24, 0.36, 0.64, 0.76, 0.64, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false);
    addBoxGeometry(acc, wx, y, wz, 0, 0.76, 0, 1, 1, 1, plateTile, TILE.PISTON_TOP, TILE.PISTON_TOP, blockLight, skyLight, isNether, false);
  } else if (facing === 'down') {
    addBoxGeometry(acc, wx, y, wz, 0.36, 0.24, 0.36, 0.64, 1.24, 0.64, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false);
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 0.24, 1, TILE.PISTON_TOP, plateTile, TILE.PISTON_TOP, blockLight, skyLight, isNether, false);
  } else if (facing === 'east') {
    addBoxGeometry(acc, wx, y, wz, -0.24, 0.36, 0.36, 0.76, 0.64, 0.64, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false);
    addBoxGeometry(acc, wx, y, wz, 0.76, 0, 0, 1, 1, 1, TILE.PISTON_TOP, TILE.PISTON_TOP, plateTile, blockLight, skyLight, isNether, false);
  } else if (facing === 'west') {
    addBoxGeometry(acc, wx, y, wz, 0.24, 0.36, 0.36, 1.24, 0.64, 0.64, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false);
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 0.24, 1, 1, TILE.PISTON_TOP, TILE.PISTON_TOP, plateTile, blockLight, skyLight, isNether, false);
  } else if (facing === 'south') {
    addBoxGeometry(acc, wx, y, wz, 0.36, 0.36, -0.24, 0.64, 0.64, 0.76, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false);
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0.76, 1, 1, 1, TILE.PISTON_TOP, TILE.PISTON_TOP, plateTile, blockLight, skyLight, isNether, false);
  } else {
    addBoxGeometry(acc, wx, y, wz, 0.36, 0.36, 0.24, 0.64, 0.64, 1.24, shaftTile, shaftTile, shaftTile, blockLight, skyLight, isNether, false);
    addBoxGeometry(acc, wx, y, wz, 0, 0, 0, 1, 1, 0.24, TILE.PISTON_TOP, TILE.PISTON_TOP, plateTile, blockLight, skyLight, isNether, false);
  }
}
