import {
  BFLAG_FULL_OPAQUE_CUBE,
  BLOCK_EMISSION_LUT,
  BLOCK_FLAGS_LUT,
  BLOCK_OPAQUE_LUT,
  BlockId,
  getItemDef,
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
  LIGHT_GRID_SLICE,
  LIGHT_GRID_W,
  LIGHT_HALO,
  shouldFlipQuadDiagonal,
} from './lighting';
import {
  AO_CURVE,
  CORNER_UV_SIGNS,
  FACE_TILE_LUT,
  FACES,
  isFoliageTintedBlock,
  TILE_U0,
  TILE_U1,
  TILE_USPAN,
  TILE_V0,
  TILE_V1,
  TILE_VSPAN,
  TINT_RGB,
  vertexAOIndex,
} from './mesher/mesherConstants';
import { emitSpecialBlockGeometry } from './mesher/specialBlocks';
import { TypedMeshBuilder } from './perfOptimizer';
import { type FacingDir } from './redstone';
import { CHUNK_HEIGHT, CHUNK_SIZE, VoxelWorld } from './world';
import { buildChunkMeshBuffersInRust } from '../services/rustLiveMesher';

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

// Flat 18 x 66 x 18 padded chunk halo (1-voxel border on X/Z/Y) for branchless O(1) neighbor & AO lookups!
// Index layout: (y + 1) * 324 + (lz + 1) * 18 + (lx + 1), so y = -1 is slice 0 (always Air) and y = 64 is slice 65 (always Air).
const PADDED_W = CHUNK_SIZE + 2; // 18
const PADDED_SLICE = PADDED_W * PADDED_W; // 324
const PADDED_H = CHUNK_HEIGHT + 2; // 66
const PADDED_TOTAL = PADDED_H * PADDED_SLICE; // 21384
const PADDED_BLOCKS = new Uint8Array(PADDED_TOTAL);
const PADDED_OPAQUE = new Uint8Array(PADDED_TOTAL);
let lastPaddedDirtyEnd = PADDED_TOTAL;

function fillPaddedHalo(neighbors: Array<Uint8Array | undefined>, haloMaxY: number): void {
  const chunkSize = CHUNK_SIZE;
  const chunkHeight = CHUNK_HEIGHT;
  const opaqueLut = BLOCK_OPAQUE_LUT;
  const padBlocks = PADDED_BLOCKS;
  const padOpaque = PADDED_OPAQUE;

  const clampedMaxY = haloMaxY >= chunkHeight ? chunkHeight - 1 : haloMaxY < 0 ? 0 : haloMaxY;
  const activeEnd = (clampedMaxY + 2) * PADDED_SLICE;
  const clearEnd = activeEnd > lastPaddedDirtyEnd ? activeEnd : lastPaddedDirtyEnd;
  // Slice 0 (y = -1) is permanently zero; clear from slice 1 through clearEnd
  padBlocks.fill(0, PADDED_SLICE, clearEnd);
  padOpaque.fill(0, PADDED_SLICE, clearEnd);
  lastPaddedDirtyEnd = activeEnd;

  const center = neighbors[4];
  const nNorth = neighbors[1]; // dz = -1, dx = 0  -> writes pz = 0, reads nz = 15
  const nSouth = neighbors[7]; // dz = +1, dx = 0  -> writes pz = 17, reads nz = 0
  const nWest = neighbors[3]; // dz = 0,  dx = -1 -> writes px = 0, reads nx = 15
  const nEast = neighbors[5]; // dz = 0,  dx = +1 -> writes px = 17, reads nx = 0
  const nNW = neighbors[0];
  const nNE = neighbors[2];
  const nSW = neighbors[6];
  const nSE = neighbors[8];

  for (let y = 0; y <= clampedMaxY; y++) {
    const yOff = y << 8;
    const pY = (y + 1) * PADDED_SLICE;

    if (center) {
      for (let lz = 0; lz < chunkSize; lz++) {
        const zOff = yOff | (lz << 4);
        const pRow = pY + (lz + 1) * PADDED_W + 1;
        for (let lx = 0; lx < chunkSize; lx++) {
          const id = center[zOff | lx];
          if (id !== 0) {
            padBlocks[pRow + lx] = id;
            padOpaque[pRow + lx] = opaqueLut[id];
          }
        }
      }
    }

    if (nNorth) {
      const zOff = yOff | (15 << 4);
      const pRow = pY + 1;
      for (let lx = 0; lx < chunkSize; lx++) {
        const id = nNorth[zOff | lx];
        if (id !== 0) {
          padBlocks[pRow + lx] = id;
          padOpaque[pRow + lx] = opaqueLut[id];
        }
      }
    }

    if (nSouth) {
      const pRow = pY + 17 * PADDED_W + 1;
      for (let lx = 0; lx < chunkSize; lx++) {
        const id = nSouth[yOff | lx];
        if (id !== 0) {
          padBlocks[pRow + lx] = id;
          padOpaque[pRow + lx] = opaqueLut[id];
        }
      }
    }

    if (nWest) {
      for (let lz = 0; lz < chunkSize; lz++) {
        const id = nWest[yOff | (lz << 4) | 15];
        if (id !== 0) {
          const pIdx = pY + (lz + 1) * PADDED_W;
          padBlocks[pIdx] = id;
          padOpaque[pIdx] = opaqueLut[id];
        }
      }
    }

    if (nEast) {
      for (let lz = 0; lz < chunkSize; lz++) {
        const id = nEast[yOff | (lz << 4)];
        if (id !== 0) {
          const pIdx = pY + (lz + 1) * PADDED_W + 17;
          padBlocks[pIdx] = id;
          padOpaque[pIdx] = opaqueLut[id];
        }
      }
    }

    if (nNW) {
      const id = nNW[yOff | (15 << 4) | 15];
      if (id !== 0) {
        padBlocks[pY] = id;
        padOpaque[pY] = opaqueLut[id];
      }
    }
    if (nNE) {
      const id = nNE[yOff | (15 << 4)];
      if (id !== 0) {
        padBlocks[pY + 17] = id;
        padOpaque[pY + 17] = opaqueLut[id];
      }
    }
    if (nSW) {
      const id = nSW[yOff | 15];
      if (id !== 0) {
        padBlocks[pY + 17 * PADDED_W] = id;
        padOpaque[pY + 17 * PADDED_W] = opaqueLut[id];
      }
    }
    if (nSE) {
      const id = nSE[yOff];
      if (id !== 0) {
        padBlocks[pY + 17 * PADDED_W + 17] = id;
        padOpaque[pY + 17 * PADDED_W + 17] = opaqueLut[id];
      }
    }
  }
}

// Pooled module-level TypedMeshBuilders reused across every chunk build (ZERO JS array boxing / GC!)
const OPAQUE_BUILDER = new TypedMeshBuilder(4096, 6144);
const CUTOUT_BUILDER = new TypedMeshBuilder(1024, 1536);
const WATER_BUILDER = new TypedMeshBuilder(512, 768);
const MESH_NEIGHBORS: Array<Uint8Array | undefined> = new Array(9);
const AO_SCRATCH = new Float32Array(4);

// Reusable scratch buffers for 2D Greedy Meshing slices (max 16x64 = 1024 cells)
const GREEDY_MASK = new Int32Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_TILE = new Uint16Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_LIGHT = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_SKY = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_AO = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_EMISSIVE = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT);
const GREEDY_FOLIAGE = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT);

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
    idx16.set(builder.indices.subarray(0, ic));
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

export function buildChunkMeshBuffersFromWorld(
  world: VoxelWorld,
  cx: number,
  cz: number,
  extra?: ChunkMeshExtraContext,
): SerializableChunkMeshes {
  const centerChunk = world.getChunk(cx, cz);
  const centerBlocks = centerChunk.blocks;
  const isNether = world.dimension === 'nether';

  const neighbors = MESH_NEIGHBORS;
  let haloMaxY = centerChunk.maxNonAirY;
  let haloMinEmY = CHUNK_HEIGHT;
  let haloMaxEmY = -1;
  let nSlot = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ch = dx === 0 && dz === 0 ? centerChunk : world.getChunkIfLoaded(cx + dx, cz + dz);
      neighbors[nSlot++] = ch?.blocks;
      if (ch) {
        if (ch.maxNonAirY > haloMaxY) haloMaxY = ch.maxNonAirY;
        if (ch.maxEmissiveY >= ch.minEmissiveY) {
          if (ch.minEmissiveY < haloMinEmY) haloMinEmY = ch.minEmissiveY;
          if (ch.maxEmissiveY > haloMaxEmY) haloMaxEmY = ch.maxEmissiveY;
        }
      }
    }
  }

  // Primary path: Rust WASM builds 3D RGB/skylight + greedy opaque/cutout/water geometry buffers
  const rustBuilt = buildChunkMeshBuffersInRust(
    cx,
    cz,
    neighbors,
    isNether,
    centerChunk.maxNonAirY,
    haloMaxY,
    haloMinEmY,
    haloMaxEmY,
    centerChunk.nonEmptySliceLo,
    centerChunk.nonEmptySliceHi,
    extra,
  );
  if (rustBuilt) {
    return rustBuilt;
  }

  const lightGrid = computeChunkBlockLight(world, cx, cz);

  return buildChunkMeshBuffersInternal(
    cx,
    cz,
    centerBlocks,
    neighbors,
    lightGrid,
    isNether,
    centerChunk.maxNonAirY,
    haloMaxY,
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

  const neighbors = MESH_NEIGHBORS;
  let haloMaxY = snapshot.maxNonAirY;
  let haloMinEmY = CHUNK_HEIGHT;
  let haloMaxEmY = -1;
  for (let i = 0; i < 9; i++) {
    neighbors[i] = snapshot.neighbors[i] ?? undefined;
    const m = snapshot.neighborMeta[i];
    if (m) {
      if (m.maxNonAirY > haloMaxY) haloMaxY = m.maxNonAirY;
      if (m.maxEmissiveY >= m.minEmissiveY) {
        if (m.minEmissiveY < haloMinEmY) haloMinEmY = m.minEmissiveY;
        if (m.maxEmissiveY > haloMaxEmY) haloMaxEmY = m.maxEmissiveY;
      }
    }
  }

  // Primary path: Rust WASM builds 3D RGB/skylight + greedy opaque/cutout/water geometry buffers
  const rustBuilt = buildChunkMeshBuffersInRust(
    snapshot.cx,
    snapshot.cz,
    neighbors,
    snapshot.isNether,
    snapshot.maxNonAirY,
    haloMaxY,
    haloMinEmY,
    haloMaxEmY,
    snapshot.nonEmptySliceLo,
    snapshot.nonEmptySliceHi,
    extra,
  );
  if (rustBuilt) {
    return rustBuilt;
  }

  const lightGrid = computeChunkBlockLightFromNeighbors(
    snapshot.neighbors,
    snapshot.neighborMeta,
    snapshot.isNether,
  );

  return buildChunkMeshBuffersInternal(
    snapshot.cx,
    snapshot.cz,
    centerBlocks,
    neighbors,
    lightGrid,
    snapshot.isNether,
    snapshot.maxNonAirY,
    haloMaxY,
    snapshot.nonEmptySliceLo,
    snapshot.nonEmptySliceHi,
    extra,
  );
}

// Module-level Pass 1 flat-water summary outputs (zero per-chunk result object allocation)
let pass1HasFlatWater = false;
let pass1FlatWaterMinY = 64;
let pass1FlatWaterMaxY = -1;

/**
 * Module-level single-face emitter for Pass 1 cutouts and liquids (zero per-chunk closure allocation).
 */
function emitSingleFace(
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
  lightGrid: ChunkLightGrid,
  isNether: boolean,
  topSkyValue: number,
): void {
  const chunkHeight = CHUNK_HEIGHT;
  const lightHalo = LIGHT_HALO;
  const lightGridW = LIGHT_GRID_W;
  const lightGridSlice = LIGHT_GRID_SLICE;
  const padOpaque = PADDED_OPAQUE;
  const aoCurve = AO_CURVE;
  const cornerSigns = CORNER_UV_SIGNS;
  const tintRgb = TINT_RGB;
  const aos = AO_SCRATCH;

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
    useSway && (id === BlockId.OakLeaves || id === BlockId.BirchLeaves || id === BlockId.SpruceLeaves) ? 0.24 : 0;

  const skyLevels = lightGrid.skyLevels;
  const blockLevels = lightGrid.levels;
  const lightR = lightGrid.lightR;
  const lightG = lightGrid.lightG;
  const lightB = lightGrid.lightB;
  const hasBlockLight = lightGrid.hasBlockLight;

  const nInY = nly >= 0 && nly < chunkHeight;
  const nlIdx = nInY ? nly * lightGridSlice + (nlz + lightHalo) * lightGridW + (nlx + lightHalo) : -1;
  const faceR = isEmissive ? 15 : hasBlockLight && nlIdx >= 0 ? lightR[nlIdx] : 0;
  const faceG = isEmissive ? 15 : hasBlockLight && nlIdx >= 0 ? lightG[nlIdx] : 0;
  const faceB = isEmissive ? 15 : hasBlockLight && nlIdx >= 0 ? lightB[nlIdx] : 0;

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
      const sign = cornerSigns[ci];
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

      const s1 = padOpaque[(s1y + 1) * PADDED_SLICE + (s1z + 1) * PADDED_W + (s1x + 1)];
      const s2 = padOpaque[(s2y + 1) * PADDED_SLICE + (s2z + 1) * PADDED_W + (s2x + 1)];
      const cr = padOpaque[(cry + 1) * PADDED_SLICE + (crz + 1) * PADDED_W + (crx + 1)];
      ao = aoCurve[vertexAOIndex(s1, s2, cr)];

      const lIdx1 = s1 === 0 && s1y >= 0 && s1y < chunkHeight ? s1y * lightGridSlice + (s1z + lightHalo) * lightGridW + (s1x + lightHalo) : -1;
      const lIdx2 = s2 === 0 && s2y >= 0 && s2y < chunkHeight ? s2y * lightGridSlice + (s2z + lightHalo) * lightGridW + (s2x + lightHalo) : -1;
      const lIdxC = cr === 0 && cry >= 0 && cry < chunkHeight ? cry * lightGridSlice + (crz + lightHalo) * lightGridW + (crx + lightHalo) : -1;

      const sk1 = s1 === 0 ? (lIdx1 >= 0 ? skyLevels[lIdx1] : s1y >= chunkHeight ? topSkyValue : 0) : 0;
      const sk2 = s2 === 0 ? (lIdx2 >= 0 ? skyLevels[lIdx2] : s2y >= chunkHeight ? topSkyValue : 0) : 0;
      const skC = cr === 0 ? (lIdxC >= 0 ? skyLevels[lIdxC] : cry >= chunkHeight ? topSkyValue : 0) : 0;
      cornerSky = computeSmoothCornerLight(faceSky, sk1, sk2, skC, s1, s2, cr);

      if (hasBlockLight) {
        const l1 = lIdx1 >= 0 ? blockLevels[lIdx1] : 0;
        const l2 = lIdx2 >= 0 ? blockLevels[lIdx2] : 0;
        const lc = lIdxC >= 0 ? blockLevels[lIdxC] : 0;
        cornerLight = computeSmoothCornerLight(faceLight, l1, l2, lc, s1, s2, cr);
        if (faceLight > 0 || l1 > 0 || l2 > 0 || lc > 0) {
          cornerR = computeSmoothCornerLight(
            faceR,
            lIdx1 >= 0 ? lightR[lIdx1] : 0,
            lIdx2 >= 0 ? lightR[lIdx2] : 0,
            lIdxC >= 0 ? lightR[lIdxC] : 0,
            s1,
            s2,
            cr,
          );
          cornerG = computeSmoothCornerLight(
            faceG,
            lIdx1 >= 0 ? lightG[lIdx1] : 0,
            lIdx2 >= 0 ? lightG[lIdx2] : 0,
            lIdxC >= 0 ? lightG[lIdxC] : 0,
            s1,
            s2,
            cr,
          );
          cornerB = computeSmoothCornerLight(
            faceB,
            lIdx1 >= 0 ? lightB[lIdx1] : 0,
            lIdx2 >= 0 ? lightB[lIdx2] : 0,
            lIdxC >= 0 ? lightB[lIdxC] : 0,
            s1,
            s2,
            cr,
          );
        }
      }
    }
    const maxCornerLight = cornerSky > cornerLight ? cornerSky : cornerLight;
    aos[ci] = ao * (0.52 + 0.48 * (maxCornerLight * (1 / 15)));

    computeVoxelVertexTintInto(
      tintRgb,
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
      applyColoredBlockLightTintInto(tintRgb, cornerR, cornerG, cornerB);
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
      tintRgb[0],
      tintRgb[1],
      tintRgb[2],
      isLeafSway,
    );
  }

  target.pushQuadIndices(baseVertex, shouldFlipQuadDiagonal(aos[0], aos[1], aos[2], aos[3]));
}

/**
 * Pass 1: Non-full shapes, cross plants, torches, lanterns, portals, cutout blocks, and liquids.
 */
function runNonOpaquePass(
  startX: number,
  startZ: number,
  centerBlocks: Uint8Array,
  neighbors: Array<Uint8Array | undefined>,
  lightGrid: ChunkLightGrid,
  isNether: boolean,
  maxY: number,
  sliceLo: number,
  sliceHi: number,
  opaque: TypedMeshBuilder,
  cutout: TypedMeshBuilder,
  water: TypedMeshBuilder,
  extra?: ChunkMeshExtraContext,
): void {
  const chunkSize = CHUNK_SIZE;
  const chunkHeight = CHUNK_HEIGHT;
  const flagsLut = BLOCK_FLAGS_LUT;
  const fullOpaqueBit = BFLAG_FULL_OPAQUE_CUBE;
  const emissionLut = BLOCK_EMISSION_LUT;
  const faceTileLut = FACE_TILE_LUT;
  const faces = FACES;
  const lightHalo = LIGHT_HALO;
  const lightGridW = LIGHT_GRID_W;
  const lightGridSlice = LIGHT_GRID_SLICE;
  const padBlocks = PADDED_BLOCKS;
  const padOpaque = PADDED_OPAQUE;
  const waterId = BlockId.Water;
  const lavaId = BlockId.Lava;
  const glassId = BlockId.Glass;
  const iceId = BlockId.Ice;

  const skyLevels = lightGrid.skyLevels;
  const blockLevels = lightGrid.levels;
  const hasBlockLight = lightGrid.hasBlockLight;
  const topSkyValue = isNether ? 5 : 15;

  const sampleLocal = (lx: number, y: number, lz: number): BlockId => {
    if (y < 0 || y >= chunkHeight) return 0 as BlockId;
    if (lx >= -1 && lx <= chunkSize && lz >= -1 && lz <= chunkSize) {
      return padBlocks[(y + 1) * PADDED_SLICE + (lz + 1) * PADDED_W + (lx + 1)] as BlockId;
    }
    let ox = 1;
    let oz = 1;
    let bx = lx;
    let bz = lz;
    if (bx < 0) {
      ox = 0;
      bx += chunkSize;
    } else if (bx >= chunkSize) {
      ox = 2;
      bx -= chunkSize;
    }
    if (bz < 0) {
      oz = 0;
      bz += chunkSize;
    } else if (bz >= chunkSize) {
      oz = 2;
      bz -= chunkSize;
    }
    const arr = neighbors[oz * 3 + ox];
    if (!arr) return 0 as BlockId;
    return arr[(y << 8) | (bz << 4) | bx] as BlockId;
  };

  let hasFlatWater = false;
  let flatWaterMinY = chunkHeight;
  let flatWaterMaxY = -1;

  for (let y = 0; y <= maxY; y++) {
    const sliceBit = y < 32 ? sliceLo & (1 << y) : sliceHi & (1 << (y - 32));
    if (sliceBit === 0) continue;

    const yOffset = y << 8;
    const pY = (y + 1) * PADDED_SLICE;
    const lY = y * lightGridSlice;
    for (let lz = 0; lz < chunkSize; lz++) {
      const wz = startZ + lz;
      const zOffset = yOffset | (lz << 4);
      const pRow = pY + (lz + 1) * PADDED_W + 1;
      const lRow = lY + (lz + lightHalo) * lightGridW + lightHalo;
      for (let lx = 0; lx < chunkSize; lx++) {
        const id = centerBlocks[zOffset | lx] as BlockId;
        if (id === 0) continue;

        // O(1) bitmask skip: full opaque cubes are greedy-meshed in Pass 2!
        if ((flagsLut[id] & fullOpaqueBit) !== 0) continue;

        const def = getItemDef(id);
        if (!def.faces) continue;

        const wx = startX + lx;
        const lIdx = lRow + lx;
        const centerLight = hasBlockLight ? blockLevels[lIdx] : 0;
        const centerSky = skyLevels[lIdx];

        if (
          emitSpecialBlockGeometry(
            opaque,
            cutout,
            water,
            id,
            def,
            wx,
            y,
            wz,
            lx,
            lz,
            startX,
            startZ,
            centerLight,
            centerSky,
            isNether,
            sampleLocal,
            extra,
          )
        ) {
          continue;
        }

        const isWater = id === waterId;
        const isLava = id === lavaId;
        const isLiquid = def.liquid === true;
        const isEmissive = emissionLut[id] > 0;
        const target = isWater ? water : isLava ? opaque : cutout;
        const targetUseTileRect = isLava;
        const targetUseSway = !isWater && !isLava;
        const pCenter = pRow + lx;
        const aboveSameLiquid = isLiquid && padBlocks[pCenter + PADDED_SLICE] === id;
        const liquidTopY = isLiquid
          ? aboveSameLiquid
            ? 1.0
            : extra?.getFluidHeight?.(wx, y, wz) ?? 0.88
          : 1.0;

        for (let fi = 0; fi < 6; fi++) {
          const face = faces[fi];
          const nlx = lx + face.dir[0];
          const nly = y + face.dir[1];
          const nlz = lz + face.dir[2];
          const pN = pCenter + face.dir[0] + face.dir[2] * PADDED_W + face.dir[1] * PADDED_SLICE;
          const neighbor = padBlocks[pN] as BlockId;

          if (isLiquid) {
            if (padOpaque[pN] === 1) continue;
            if (neighbor === id) {
              if (fi === 0 || fi === 1) continue;
              const nwx = startX + nlx;
              const nwz = startZ + nlz;
              const nAboveSame = padBlocks[pN + PADDED_SLICE] === id;
              const nTopY = nAboveSame ? 1.0 : extra?.getFluidHeight?.(nwx, nly, nwz) ?? 0.88;
              if (liquidTopY <= nTopY + 0.02) continue;
            }
            if (isWater && fi === 0 && !aboveSameLiquid && Math.abs(liquidTopY - 0.88) < 0.005) {
              hasFlatWater = true;
              if (y < flatWaterMinY) flatWaterMinY = y;
              if (y > flatWaterMaxY) flatWaterMaxY = y;
              continue;
            }
          } else {
            if (id === glassId && neighbor === glassId) continue;
            if (id === iceId && neighbor === iceId) continue;
            if (padOpaque[pN] === 1) continue;
          }

          const tile = faceTileLut[(id << 3) | fi];
          let faceLight = 0;
          let faceSky = topSkyValue;
          if (isEmissive) {
            faceLight = 15;
            faceSky = 15;
          } else if (nly < 0) {
            faceSky = 0;
          } else if (nly < chunkHeight) {
            const nlIdx = nly * lightGridSlice + (nlz + lightHalo) * lightGridW + (nlx + lightHalo);
            faceLight = hasBlockLight ? blockLevels[nlIdx] : 0;
            faceSky = skyLevels[nlIdx];
          }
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
            lightGrid,
            isNether,
            topSkyValue,
          );
        }
      }
    }
  }

  pass1HasFlatWater = hasFlatWater;
  pass1FlatWaterMinY = flatWaterMinY;
  pass1FlatWaterMaxY = flatWaterMaxY;
}

/**
 * Pass 2: Branchless 2D-Slice Greedy Meshing + Zero-Recomputation Smooth Lighting for full opaque cubes.
 * Uses constant-stride voxel/padded-halo pointers inside the inner u-loop and zero redundant mask clears.
 */
function runOpaqueGreedyPass(
  startX: number,
  startZ: number,
  centerBlocks: Uint8Array,
  lightGrid: ChunkLightGrid,
  isNether: boolean,
  maxY: number,
  sliceLo: number,
  sliceHi: number,
  opaque: TypedMeshBuilder,
): void {
  const chunkSize = CHUNK_SIZE;
  const chunkHeight = CHUNK_HEIGHT;
  const flagsLut = BLOCK_FLAGS_LUT;
  const fullOpaqueBit = BFLAG_FULL_OPAQUE_CUBE;
  const emissionLut = BLOCK_EMISSION_LUT;
  const faceTileLut = FACE_TILE_LUT;
  const faces = FACES;
  const aoCurve = AO_CURVE;
  const tileU0 = TILE_U0;
  const tileV0 = TILE_V0;
  const tileUSpan = TILE_USPAN;
  const tileVSpan = TILE_VSPAN;
  const tintRgb = TINT_RGB;
  const lightHalo = LIGHT_HALO;
  const lightGridW = LIGHT_GRID_W;
  const lightGridSlice = LIGHT_GRID_SLICE;
  const padOpaque = PADDED_OPAQUE;
  const greedyMask = GREEDY_MASK;
  const greedyTile = GREEDY_TILE;
  const greedyLight = GREEDY_LIGHT;
  const greedySky = GREEDY_SKY;
  const greedyAo = GREEDY_AO;
  const greedyEmissive = GREEDY_EMISSIVE;
  const greedyFoliage = GREEDY_FOLIAGE;
  const grassId = BlockId.Grass;

  const skyLevels = lightGrid.skyLevels;
  const blockLevels = lightGrid.levels;
  const lightR = lightGrid.lightR;
  const lightG = lightGrid.lightG;
  const lightB = lightGrid.lightB;
  const hasBlockLight = lightGrid.hasBlockLight;
  const topSkyValue = isNether ? 5 : 15;
  const sliceCountH = maxY + 1;

  for (let fi = 0; fi < 6; fi++) {
    const face = faces[fi];
    const isYFace = fi === 0 || fi === 1;
    const isXFace = fi === 2 || fi === 3;
    const isTop = fi === 0;
    const isBottom = fi === 1;
    const checkSkyGrad = !isBottom;
    const dirX = face.dir[0];
    const dirY = face.dir[1];
    const dirZ = face.dir[2];
    const faceShade = face.shade;

    // Precomputed flat strides inside PADDED_OPAQUE (18x66x18) and lightGrid (24x64x24)
    const pDir = dirX + dirZ * PADDED_W + dirY * PADDED_SLICE;
    const pU = face.uAxis[0] + face.uAxis[2] * PADDED_W + face.uAxis[1] * PADDED_SLICE;
    const pV = face.vAxis[0] + face.vAxis[2] * PADDED_W + face.vAxis[1] * PADDED_SLICE;
    const pNegU = -pU;
    const pNegV = -pV;
    const pD0 = pNegU + pNegV;
    const pD1 = pU + pNegV;
    const pD2 = pU + pV;
    const pD3 = pNegU + pV;

    const lU = face.uAxis[0] + face.uAxis[2] * lightGridW + face.uAxis[1] * lightGridSlice;
    const lV = face.vAxis[0] + face.vAxis[2] * lightGridW + face.vAxis[1] * lightGridSlice;
    const lNegU = -lU;
    const lNegV = -lV;
    const lD0 = lNegU + lNegV;
    const lD1 = lU + lNegV;
    const lD2 = lU + lV;
    const lD3 = lNegU + lV;

    // Corner offsets for direct non-uniform emission without array indexing
    const c0x = face.corners[0][0], c0y = face.corners[0][1], c0z = face.corners[0][2];
    const c1x = face.corners[1][0], c1y = face.corners[1][1], c1z = face.corners[1][2];
    const c2x = face.corners[2][0], c2y = face.corners[2][1], c2z = face.corners[2][2];
    const c3x = face.corners[3][0], c3y = face.corners[3][1], c3z = face.corners[3][2];

    const dLimit = isYFace ? sliceCountH : chunkSize;
    const uLimit = chunkSize;
    const vLimit = isYFace ? chunkSize : sliceCountH;

    // Constant per-u strides in centerBlocks, PADDED_OPAQUE, and lightGrid
    const cStep = isXFace ? 16 : 1;
    const pStep = isXFace ? PADDED_W : 1;
    const lStep = isXFace ? lightGridW : 1;

    for (let d = 0; d < dLimit; d++) {
      if (isYFace) {
        const yBit = d < 32 ? sliceLo & (1 << d) : sliceHi & (1 << (d - 32));
        if (yBit === 0) continue;
      }

      // Note: greedyMask is guaranteed all-zeros entering every slice because the greedy sweep clears every written cell!
      let anyFaceInSlice = false;

      for (let v = 0; v < vLimit; v++) {
        if (!isYFace) {
          const yBit = v < 32 ? sliceLo & (1 << v) : sliceHi & (1 << (v - 32));
          if (yBit === 0) continue;
        }
        const rowOff = v * uLimit;
        const y = isYFace ? d : v;
        const nly = y + dirY;
        const yInLightBounds = nly >= 0 && nly < chunkHeight;
        const outOfBoundsSky = nly >= chunkHeight ? topSkyValue : 0;
        const hasVBelow = isYFace ? yInLightBounds : y > 0;
        const hasVAbove = isYFace ? yInLightBounds : y < chunkHeight - 1;
        const yOff = y << 8;
        const pY = (y + 1) * PADDED_SLICE;
        const lNY = yInLightBounds ? nly * lightGridSlice : 0;

        let cIdx: number;
        let pN: number;
        let lN: number;
        if (isYFace) {
          cIdx = yOff | (v << 4);
          pN = pY + (v + 1) * PADDED_W + 1 + pDir;
          lN = yInLightBounds ? lNY + (v + dirZ + lightHalo) * lightGridW + (dirX + lightHalo) : -1;
        } else if (isXFace) {
          cIdx = yOff | d;
          pN = pY + PADDED_W + (d + 1) + pDir;
          lN = yInLightBounds ? lNY + (dirZ + lightHalo) * lightGridW + (d + dirX + lightHalo) : -1;
        } else {
          cIdx = yOff | (d << 4);
          pN = pY + (d + 1) * PADDED_W + 1 + pDir;
          lN = yInLightBounds ? lNY + (d + dirZ + lightHalo) * lightGridW + (dirX + lightHalo) : -1;
        }

        for (let u = 0; u < uLimit; u++, cIdx += cStep, pN += pStep, lN += lStep) {
          const id = centerBlocks[cIdx];
          if ((flagsLut[id] & fullOpaqueBit) === 0) continue;

          // Branchless padded-halo occlusion check
          if (padOpaque[pN] === 1) continue;

          const tile = faceTileLut[(id << 3) | fi];
          const isEmissive = emissionLut[id] > 0;

          if (isEmissive) {
            const cell = rowOff + u;
            greedyMask[cell] = ((tile & 0xff) << 12) | (15 << 8) | (15 << 4) | (3 << 2) | 2 | 1;
            greedyTile[cell] = tile;
            greedyLight[cell] = 15;
            greedySky[cell] = 15;
            greedyAo[cell] = 3;
            greedyEmissive[cell] = 1;
            greedyFoliage[cell] = 0;
            anyFaceInSlice = true;
            continue;
          }

          const foliageTint = isTop && id === grassId;

          // Sample the 8 shared surrounding opaque neighbors ONCE (4 sides + 4 diagonals, zero branches!)
          const sU0 = padOpaque[pN + pNegU];
          const sU1 = padOpaque[pN + pU];
          const sV0 = padOpaque[pN + pNegV];
          const sV1 = padOpaque[pN + pV];
          const d0 = padOpaque[pN + pD0];
          const d1 = padOpaque[pN + pD1];
          const d2 = padOpaque[pN + pD2];
          const d3 = padOpaque[pN + pD3];

          const ao0 = sU0 & sV0 ? 0 : 3 - sU0 - sV0 - d0;
          const ao1 = sU1 & sV0 ? 0 : 3 - sU1 - sV0 - d1;
          const ao2 = sU1 & sV1 ? 0 : 3 - sU1 - sV1 - d2;
          const ao3 = sU0 & sV1 ? 0 : 3 - sU0 - sV1 - d3;

          const faceSky = yInLightBounds ? skyLevels[lN] : outOfBoundsSky;
          const faceLight = hasBlockLight && yInLightBounds ? blockLevels[lN] : 0;

          // Read the 8 neighbor skylight values once from flat skyLevels
          let skyU0 = 0, skyU1 = 0, skyV0 = 0, skyV1 = 0;
          let skyD0 = 0, skyD1 = 0, skyD2 = 0, skyD3 = 0;
          if (yInLightBounds) {
            if (sU0 === 0) skyU0 = skyLevels[lN + lNegU];
            if (sU1 === 0) skyU1 = skyLevels[lN + lU];
            if (hasVBelow) {
              if (sV0 === 0) skyV0 = skyLevels[lN + lNegV];
              if (d0 === 0) skyD0 = skyLevels[lN + lD0];
              if (d1 === 0) skyD1 = skyLevels[lN + lD1];
            }
            if (hasVAbove) {
              if (sV1 === 0) skyV1 = skyLevels[lN + lV];
              if (d2 === 0) skyD2 = skyLevels[lN + lD2];
              if (d3 === 0) skyD3 = skyLevels[lN + lD3];
            } else if (!isYFace) {
              if (sV1 === 0) skyV1 = topSkyValue;
              if (d2 === 0) skyD2 = topSkyValue;
              if (d3 === 0) skyD3 = topSkyValue;
            }
          } else if (outOfBoundsSky > 0) {
            if (sU0 === 0) skyU0 = outOfBoundsSky;
            if (sU1 === 0) skyU1 = outOfBoundsSky;
            if (sV0 === 0) skyV0 = outOfBoundsSky;
            if (sV1 === 0) skyV1 = outOfBoundsSky;
            if (d0 === 0) skyD0 = outOfBoundsSky;
            if (d1 === 0) skyD1 = outOfBoundsSky;
            if (d2 === 0) skyD2 = outOfBoundsSky;
            if (d3 === 0) skyD3 = outOfBoundsSky;
          }

          // Check block light neighbors ONLY if this chunk has any emissives!
          let blU0 = 0, blU1 = 0, blV0 = 0, blV1 = 0;
          let blD0 = 0, blD1 = 0, blD2 = 0, blD3 = 0;
          let anyBl = faceLight > 0;
          if (hasBlockLight && yInLightBounds) {
            if (sU0 === 0) { blU0 = blockLevels[lN + lNegU]; if (blU0 > 0) anyBl = true; }
            if (sU1 === 0) { blU1 = blockLevels[lN + lU]; if (blU1 > 0) anyBl = true; }
            if (hasVBelow) {
              if (sV0 === 0) { blV0 = blockLevels[lN + lNegV]; if (blV0 > 0) anyBl = true; }
              if (d0 === 0) { blD0 = blockLevels[lN + lD0]; if (blD0 > 0) anyBl = true; }
              if (d1 === 0) { blD1 = blockLevels[lN + lD1]; if (blD1 > 0) anyBl = true; }
            }
            if (hasVAbove) {
              if (sV1 === 0) { blV1 = blockLevels[lN + lV]; if (blV1 > 0) anyBl = true; }
              if (d2 === 0) { blD2 = blockLevels[lN + lD2]; if (blD2 > 0) anyBl = true; }
              if (d3 === 0) { blD3 = blockLevels[lN + lD3]; if (blD3 > 0) anyBl = true; }
            }
          }

          // Determine if all 4 corners are identical -> eligible for 2D greedy rectangle merging!
          let isUniformSurface = !anyBl && ao0 === ao1 && ao0 === ao2 && ao0 === ao3;
          if (isUniformSurface && checkSkyGrad) {
            if (
              (sU0 === 0 && skyU0 !== faceSky) ||
              (sU1 === 0 && skyU1 !== faceSky) ||
              (sV0 === 0 && skyV0 !== faceSky) ||
              (sV1 === 0 && skyV1 !== faceSky) ||
              (d0 === 0 && skyD0 !== faceSky) ||
              (d1 === 0 && skyD1 !== faceSky) ||
              (d2 === 0 && skyD2 !== faceSky) ||
              (d3 === 0 && skyD3 !== faceSky)
            ) {
              isUniformSurface = false;
            }
          }

          const lx = isXFace ? d : u;
          const lz = isYFace ? v : isXFace ? u : d;

          if (isUniformSurface) {
            // Grass tops merge cleanly inside each 4x4 organic foliage patch (16x fewer meadow triangles)
            const foliagePatchBits = foliageTint
              ? (1 << 20) | ((((lx >> 2) & 3) | (((lz >> 2) & 3) << 2)) << 21)
              : 0;
            const cell = rowOff + u;
            greedyMask[cell] =
              foliagePatchBits |
              ((tile & 0xff) << 12) |
              ((faceSky & 0xf) << 4) |
              ((ao0 & 0x3) << 2) |
              1;
            greedyTile[cell] = tile;
            greedyLight[cell] = 0;
            greedySky[cell] = faceSky;
            greedyAo[cell] = ao0;
            greedyEmissive[cell] = 0;
            greedyFoliage[cell] = foliageTint ? 1 : 0;
            anyFaceInSlice = true;
            continue;
          }

          // NON-UNIFORM FACE: Emit directly using ALREADY-LOADED AO + Sky + BlockLight registers (ZERO recomputation!)
          const wx = startX + lx;
          const wz = startZ + lz;
          const t = tile & 255;
          const u0 = tileU0[t];
          const v0 = tileV0[t];
          const uSpan = tileUSpan[t];
          const vSpan = tileVSpan[t];

          const o0u = sU0 === 0, o0v = sV0 === 0, o0d = (o0u || o0v) && d0 === 0;
          const c0Inv = 1 / (1 + (o0u ? 1 : 0) + (o0v ? 1 : 0) + (o0d ? 1 : 0));
          const cSky0 = (faceSky + (o0u ? skyU0 : 0) + (o0v ? skyV0 : 0) + (o0d ? skyD0 : 0)) * c0Inv;

          const o1u = sU1 === 0, o1v = o0v, o1d = (o1u || o1v) && d1 === 0;
          const c1Inv = 1 / (1 + (o1u ? 1 : 0) + (o1v ? 1 : 0) + (o1d ? 1 : 0));
          const cSky1 = (faceSky + (o1u ? skyU1 : 0) + (o1v ? skyV0 : 0) + (o1d ? skyD1 : 0)) * c1Inv;

          const o2u = o1u, o2v = sV1 === 0, o2d = (o2u || o2v) && d2 === 0;
          const c2Inv = 1 / (1 + (o2u ? 1 : 0) + (o2v ? 1 : 0) + (o2d ? 1 : 0));
          const cSky2 = (faceSky + (o2u ? skyU1 : 0) + (o2v ? skyV1 : 0) + (o2d ? skyD2 : 0)) * c2Inv;

          const o3u = o0u, o3v = o2v, o3d = (o3u || o3v) && d3 === 0;
          const c3Inv = 1 / (1 + (o3u ? 1 : 0) + (o3v ? 1 : 0) + (o3d ? 1 : 0));
          const cSky3 = (faceSky + (o3u ? skyU0 : 0) + (o3v ? skyV1 : 0) + (o3d ? skyD3 : 0)) * c3Inv;

          const fAo0 = aoCurve[ao0];
          const fAo1 = aoCurve[ao1];
          const fAo2 = aoCurve[ao2];
          const fAo3 = aoCurve[ao3];

          let cBl0 = 0, cBl1 = 0, cBl2 = 0, cBl3 = 0;
          let r0 = 0, g0 = 0, b0 = 0;
          let r1 = 0, g1 = 0, b1 = 0;
          let r2 = 0, g2 = 0, b2 = 0;
          let r3 = 0, g3 = 0, b3 = 0;

          if (anyBl && yInLightBounds) {
            cBl0 = (faceLight + (o0u ? blU0 : 0) + (o0v ? blV0 : 0) + (o0d ? blD0 : 0)) * c0Inv;
            cBl1 = (faceLight + (o1u ? blU1 : 0) + (o1v ? blV0 : 0) + (o1d ? blD1 : 0)) * c1Inv;
            cBl2 = (faceLight + (o2u ? blU1 : 0) + (o2v ? blV1 : 0) + (o2d ? blD2 : 0)) * c2Inv;
            cBl3 = (faceLight + (o3u ? blU0 : 0) + (o3v ? blV1 : 0) + (o3d ? blD3 : 0)) * c3Inv;

            const fR = lightR[lN], fG = lightG[lN], fB = lightB[lN];
            const rU0 = o0u ? lightR[lN + lNegU] : 0, gU0 = o0u ? lightG[lN + lNegU] : 0, bU0 = o0u ? lightB[lN + lNegU] : 0;
            const rU1 = o1u ? lightR[lN + lU] : 0, gU1 = o1u ? lightG[lN + lU] : 0, bU1 = o1u ? lightB[lN + lU] : 0;
            const rV0 = hasVBelow && o0v ? lightR[lN + lNegV] : 0, gV0 = hasVBelow && o0v ? lightG[lN + lNegV] : 0, bV0 = hasVBelow && o0v ? lightB[lN + lNegV] : 0;
            const rV1 = hasVAbove && o2v ? lightR[lN + lV] : 0, gV1 = hasVAbove && o2v ? lightG[lN + lV] : 0, bV1 = hasVAbove && o2v ? lightB[lN + lV] : 0;

            if (cBl0 > 0.01) {
              const rd = hasVBelow && o0d ? lightR[lN + lD0] : 0;
              const gd = hasVBelow && o0d ? lightG[lN + lD0] : 0;
              const bd = hasVBelow && o0d ? lightB[lN + lD0] : 0;
              r0 = (fR + rU0 + rV0 + rd) * c0Inv;
              g0 = (fG + gU0 + gV0 + gd) * c0Inv;
              b0 = (fB + bU0 + bV0 + bd) * c0Inv;
            }
            if (cBl1 > 0.01) {
              const rd = hasVBelow && o1d ? lightR[lN + lD1] : 0;
              const gd = hasVBelow && o1d ? lightG[lN + lD1] : 0;
              const bd = hasVBelow && o1d ? lightB[lN + lD1] : 0;
              r1 = (fR + rU1 + rV0 + rd) * c1Inv;
              g1 = (fG + gU1 + gV0 + gd) * c1Inv;
              b1 = (fB + bU1 + bV0 + bd) * c1Inv;
            }
            if (cBl2 > 0.01) {
              const rd = hasVAbove && o2d ? lightR[lN + lD2] : 0;
              const gd = hasVAbove && o2d ? lightG[lN + lD2] : 0;
              const bd = hasVAbove && o2d ? lightB[lN + lD2] : 0;
              r2 = (fR + rU1 + rV1 + rd) * c2Inv;
              g2 = (fG + gU1 + gV1 + gd) * c2Inv;
              b2 = (fB + bU1 + bV1 + bd) * c2Inv;
            }
            if (cBl3 > 0.01) {
              const rd = hasVAbove && o3d ? lightR[lN + lD3] : 0;
              const gd = hasVAbove && o3d ? lightG[lN + lD3] : 0;
              const bd = hasVAbove && o3d ? lightB[lN + lD3] : 0;
              r3 = (fR + rU0 + rV1 + rd) * c3Inv;
              g3 = (fG + gU0 + gV1 + gd) * c3Inv;
              b3 = (fB + bU0 + bV1 + bd) * c3Inv;
            }
          }

          const lMax0 = cSky0 > cBl0 ? cSky0 : cBl0;
          const lMax1 = cSky1 > cBl1 ? cSky1 : cBl1;
          const lMax2 = cSky2 > cBl2 ? cSky2 : cBl2;
          const lMax3 = cSky3 > cBl3 ? cSky3 : cBl3;
          const lum0 = fAo0 * (0.52 + 0.48 * (lMax0 * (1 / 15)));
          const lum1 = fAo1 * (0.52 + 0.48 * (lMax1 * (1 / 15)));
          const lum2 = fAo2 * (0.52 + 0.48 * (lMax2 * (1 / 15)));
          const lum3 = fAo3 * (0.52 + 0.48 * (lMax3 * (1 / 15)));

          opaque.ensureVertices(4);
          const baseVertex = opaque.vertexCount;

          computeVoxelVertexTintInto(tintRgb, faceShade, fAo0, isTop, isBottom, wx, wz, foliageTint, false, cSky0, isNether);
          if (cBl0 > 0.01) applyColoredBlockLightTintInto(tintRgb, r0, g0, b0);
          opaque.pushVertex(wx + c0x, y + c0y, wz + c0z, dirX, dirY, dirZ, 0, 0, u0, v0, uSpan, vSpan, tintRgb[0], tintRgb[1], tintRgb[2], 0);

          computeVoxelVertexTintInto(tintRgb, faceShade, fAo1, isTop, isBottom, wx, wz, foliageTint, false, cSky1, isNether);
          if (cBl1 > 0.01) applyColoredBlockLightTintInto(tintRgb, r1, g1, b1);
          opaque.pushVertex(wx + c1x, y + c1y, wz + c1z, dirX, dirY, dirZ, 1, 0, u0, v0, uSpan, vSpan, tintRgb[0], tintRgb[1], tintRgb[2], 0);

          computeVoxelVertexTintInto(tintRgb, faceShade, fAo2, isTop, isBottom, wx, wz, foliageTint, false, cSky2, isNether);
          if (cBl2 > 0.01) applyColoredBlockLightTintInto(tintRgb, r2, g2, b2);
          opaque.pushVertex(wx + c2x, y + c2y, wz + c2z, dirX, dirY, dirZ, 1, 1, u0, v0, uSpan, vSpan, tintRgb[0], tintRgb[1], tintRgb[2], 0);

          computeVoxelVertexTintInto(tintRgb, faceShade, fAo3, isTop, isBottom, wx, wz, foliageTint, false, cSky3, isNether);
          if (cBl3 > 0.01) applyColoredBlockLightTintInto(tintRgb, r3, g3, b3);
          opaque.pushVertex(wx + c3x, y + c3y, wz + c3z, dirX, dirY, dirZ, 0, 1, u0, v0, uSpan, vSpan, tintRgb[0], tintRgb[1], tintRgb[2], 0);

          opaque.pushQuadIndices(baseVertex, lum0 + lum2 < lum1 + lum3);
        }
      }

      if (!anyFaceInSlice) continue;

      // Greedy 2D rectangle sweep across the populated mask (clears every written cell back to 0!)
      for (let v = 0; v < vLimit; v++) {
        const vRow = v * uLimit;
        for (let u = 0; u < uLimit; ) {
          const cell = vRow + u;
          const key = greedyMask[cell];
          if (key === 0) {
            u++;
            continue;
          }

          let w = 1;
          while (u + w < uLimit && greedyMask[cell + w] === key) {
            w++;
          }

          let h = 1;
          outerH: while (v + h < vLimit) {
            const nextRow = (v + h) * uLimit + u;
            for (let k = 0; k < w; k++) {
              if (greedyMask[nextRow + k] !== key) {
                break outerH;
              }
            }
            h++;
          }

          for (let dv = 0; dv < h; dv++) {
            const clearRow = (v + dv) * uLimit + u;
            for (let du = 0; du < w; du++) {
              greedyMask[clearRow + du] = 0;
            }
          }

          const tile = greedyTile[cell] & 255;
          const faceLight = greedyLight[cell];
          const faceSky = greedySky[cell];
          const ao = aoCurve[greedyAo[cell]];
          const isEmissive = greedyEmissive[cell] === 1;
          const isFoliage = greedyFoliage[cell] === 1;
          const u0 = tileU0[tile];
          const v0 = tileV0[tile];
          const uSpan = tileUSpan[tile];
          const vSpan = tileVSpan[tile];

          const baseX = startX + (isXFace ? d : u);
          const baseY = isYFace ? d : v;
          const baseZ = startZ + (isYFace ? v : isXFace ? u : d);

          computeVoxelVertexTintInto(
            tintRgb,
            faceShade,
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
            applyBlockLightTintInto(tintRgb, faceLight);
          }
          const cr = tintRgb[0];
          const cg = tintRgb[1];
          const cb = tintRgb[2];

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
}

/**
 * Pass 2B: Capped 4x4 Greedy Meshing for flat water surfaces (preserves vertex wave ripples while slashing ocean triangles ~93%).
 */
function runFlatWaterGreedyPass(
  startX: number,
  startZ: number,
  centerBlocks: Uint8Array,
  lightGrid: ChunkLightGrid,
  isNether: boolean,
  flatWaterMinY: number,
  flatWaterMaxY: number,
  sliceLo: number,
  sliceHi: number,
  water: TypedMeshBuilder,
  extra?: ChunkMeshExtraContext,
): void {
  const chunkSize = CHUNK_SIZE;
  const chunkHeight = CHUNK_HEIGHT;
  const lightHalo = LIGHT_HALO;
  const lightGridW = LIGHT_GRID_W;
  const lightGridSlice = LIGHT_GRID_SLICE;
  const padBlocks = PADDED_BLOCKS;
  const padOpaque = PADDED_OPAQUE;
  const greedyMask = GREEDY_MASK;
  const greedyLight = GREEDY_LIGHT;
  const greedySky = GREEDY_SKY;
  const tintRgb = TINT_RGB;
  const waterId = BlockId.Water;
  const skyLevels = lightGrid.skyLevels;
  const blockLevels = lightGrid.levels;
  const lightR = lightGrid.lightR;
  const lightG = lightGrid.lightG;
  const lightB = lightGrid.lightB;
  const hasBlockLight = lightGrid.hasBlockLight;
  const topSkyValue = isNether ? 5 : 15;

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

    let anyWaterInSlice = false;
    const yOffset = y << 8;
    const pAboveY = (y + 2) * PADDED_SLICE;
    const lAboveY = y + 1 < chunkHeight ? (y + 1) * lightGridSlice : -1;

    for (let lz = 0; lz < chunkSize; lz++) {
      const zOffset = yOffset | (lz << 4);
      const rowOff = lz << 4;
      const pRow = pAboveY + (lz + 1) * PADDED_W + 1;
      const lRow = lAboveY >= 0 ? lAboveY + (lz + lightHalo) * lightGridW + lightHalo : -1;
      for (let lx = 0; lx < chunkSize; lx++) {
        if (centerBlocks[zOffset | lx] !== waterId) continue;
        const above = padBlocks[pRow + lx];
        if (above === waterId || padOpaque[pRow + lx] === 1) continue;
        if (extra?.getFluidHeight) {
          const lh = extra.getFluidHeight(startX + lx, y, startZ + lz);
          if (Math.abs(lh - 0.88) >= 0.005) continue;
        }
        const faceLight = lRow >= 0 && hasBlockLight ? blockLevels[lRow + lx] : 0;
        const faceSky = lRow >= 0 ? skyLevels[lRow + lx] : topSkyValue;
        const cell = rowOff + lx;
        greedyMask[cell] = ((faceLight & 0xf) << 5) | ((faceSky & 0xf) << 1) | 1;
        greedyLight[cell] = faceLight;
        greedySky[cell] = faceSky;
        anyWaterInSlice = true;
      }
    }

    if (!anyWaterInSlice) continue;

    const py = y + 0.88;
    for (let lz = 0; lz < chunkSize; lz++) {
      const vRow = lz << 4;
      for (let lx = 0; lx < chunkSize; ) {
        const cell = vRow + lx;
        const key = greedyMask[cell];
        if (key === 0) {
          lx++;
          continue;
        }

        let w = 1;
        while (w < MAX_WATER_MERGE && lx + w < chunkSize && greedyMask[cell + w] === key) {
          w++;
        }

        let h = 1;
        outerWaterH: while (h < MAX_WATER_MERGE && lz + h < chunkSize) {
          const nextRow = ((lz + h) << 4) + lx;
          for (let k = 0; k < w; k++) {
            if (greedyMask[nextRow + k] !== key) {
              break outerWaterH;
            }
          }
          h++;
        }

        for (let dz = 0; dz < h; dz++) {
          const clearRow = ((lz + dz) << 4) + lx;
          for (let dx = 0; dx < w; dx++) {
            greedyMask[clearRow + dx] = 0;
          }
        }

        const faceLight = greedyLight[cell];
        const faceSky = greedySky[cell];
        const baseX = startX + lx;
        const baseZ = startZ + lz;

        computeVoxelVertexTintInto(
          tintRgb,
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
        if (faceLight > 0 && lAboveY >= 0) {
          const wlIdx = lAboveY + (lz + lightHalo) * lightGridW + (lx + lightHalo);
          applyColoredBlockLightTintInto(tintRgb, lightR[wlIdx], lightG[wlIdx], lightB[wlIdx]);
        }
        const cr = tintRgb[0];
        const cg = tintRgb[1];
        const cb = tintRgb[2];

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

function buildChunkMeshBuffersInternal(
  cx: number,
  cz: number,
  centerBlocks: Uint8Array,
  neighbors: Array<Uint8Array | undefined>,
  lightGrid: ChunkLightGrid,
  isNether: boolean,
  maxNonAirY: number,
  haloMaxY: number,
  sliceLo: number,
  sliceHi: number,
  extra?: ChunkMeshExtraContext,
): SerializableChunkMeshes {
  OPAQUE_BUILDER.reset();
  CUTOUT_BUILDER.reset();
  WATER_BUILDER.reset();

  // Pre-pack 18x66x18 flat padded block & opacity halo once per chunk (<0.05 ms!)
  fillPaddedHalo(neighbors, haloMaxY);

  const startX = cx * CHUNK_SIZE;
  const startZ = cz * CHUNK_SIZE;
  const maxY = Math.min(CHUNK_HEIGHT - 1, maxNonAirY);

  runNonOpaquePass(
    startX,
    startZ,
    centerBlocks,
    neighbors,
    lightGrid,
    isNether,
    maxY,
    sliceLo,
    sliceHi,
    OPAQUE_BUILDER,
    CUTOUT_BUILDER,
    WATER_BUILDER,
    extra,
  );

  runOpaqueGreedyPass(
    startX,
    startZ,
    centerBlocks,
    lightGrid,
    isNether,
    maxY,
    sliceLo,
    sliceHi,
    OPAQUE_BUILDER,
  );

  if (pass1HasFlatWater) {
    runFlatWaterGreedyPass(
      startX,
      startZ,
      centerBlocks,
      lightGrid,
      isNether,
      pass1FlatWaterMinY,
      pass1FlatWaterMaxY,
      sliceLo,
      sliceHi,
      WATER_BUILDER,
      extra,
    );
  }

  return {
    opaque: toSerializableBuffers(OPAQUE_BUILDER, true, false),
    cutout: toSerializableBuffers(CUTOUT_BUILDER, false, true),
    water: toSerializableBuffers(WATER_BUILDER, false, false),
  };
}
