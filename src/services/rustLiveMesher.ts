/**
 * Pure-Rust Chunk Lighting & 4K PBR Geometry Mesher Bridge (`mc_canary.wasm`).
 *
 * Rust computes:
 *  - 3D RGB Colored Block-Light BFS + Overworld Skylight Columns & Lateral Spill
 *  - 18x66x18 padded block & opacity halo
 *  - Cross-billboard flora (`aSway = 0.82`), Leaves (`aSway = 0.24`), Glass, Ice, Lava, Water
 *  - 2D-slice Greedy Opaque Meshing with 8-neighbor smooth AO, smooth RGB light,
 *    diagonal flip, 4x4 grass foliage patches, and 4K PBR `aTileRect` UVs
 *  - Capped 4x4 Greedy Flat Water surfaces (`y + 0.88`)
 *  - Analytical AABB + BoundingSphere bounds
 *
 * TypeScript + Three.js purely displays the resulting Float32Array / Uint16Array / Uint32Array buffers.
 */

import {
  BFLAG_FULL_OPAQUE_CUBE,
  BLOCK_EMISSION_LUT,
  BLOCK_FLAGS_LUT,
  BLOCK_OPAQUE_LUT,
  BlockId,
  getItemDef,
} from '../game/blocks';
import type {
  ChunkMeshExtraContext,
  SerializableBounds,
  SerializableChunkMeshes,
  SerializableGeometryBuffers,
} from '../game/chunkMesherCore';
import {
  getBlockEmissionRGB,
  LIGHT_GRID_SLICE,
  LIGHT_GRID_TOTAL,
  LIGHT_GRID_W,
  LIGHT_HALO,
  MAX_BLOCK_LIGHT,
} from '../game/lighting';
import {
  FACE_TILE_LUT,
  TILE_U0,
  TILE_U1,
  TILE_V0,
  TILE_V1,
} from '../game/mesher/mesherConstants';
import { emitSpecialBlockGeometry } from '../game/mesher/specialBlocks';
import { TypedMeshBuilder } from '../game/perfOptimizer';
import { CHUNK_HEIGHT, CHUNK_SIZE } from '../game/world';
import type { RustCanaryKernel } from './rustCanaryWasm';
import { getActiveRustLiveKernel } from './rustLiveLogic';

const CHUNK_BYTE_LEN = CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE; // 16,384

// Metadata bit flags matching canary-rust/crates/mc_wasm/src/live_mesher.rs
const MFLAG_FULL_OPAQUE_CUBE = 1 << 0;
const MFLAG_OPAQUE = 1 << 1;
const MFLAG_LIQUID = 1 << 2;
const MFLAG_WATER = 1 << 3;
const MFLAG_LAVA = 1 << 4;
const MFLAG_GLASS = 1 << 5;
const MFLAG_ICE = 1 << 6;
const MFLAG_LEAVES = 1 << 7;
const MFLAG_GRASS = 1 << 8;
const MFLAG_CROSS = 1 << 9;
const MFLAG_TALL_GRASS = 1 << 10;
const MFLAG_HAS_FACES = 1 << 11;
const MFLAG_SPECIAL_SHAPE = 1 << 12;

const configuredMesherKernels = new WeakSet<RustCanaryKernel>();

// Scratch builders used ONLY when a chunk contains rare interactive special blocks (torches/fences/slabs/pistons)
const HYBRID_OPAQUE = new TypedMeshBuilder(4096, 6144);
const HYBRID_CUTOUT = new TypedMeshBuilder(1024, 1536);
const HYBRID_WATER = new TypedMeshBuilder(512, 768);

export interface RustChunkMeshDelta {
  chunksMeshed: number;
  lightGridsComputed: number;
  verticesBuilt: number;
  indicesBuilt: number;
}

function configureMesherLuts(kernel: RustCanaryKernel): void {
  const raw = kernel.raw;
  for (let t = 0; t < 256; t += 1) {
    raw.rust_mesh_set_tile_uv(t, TILE_U0[t], TILE_V0[t], TILE_U1[t], TILE_V1[t]);
  }

  for (let id = 0; id < 256; id += 1) {
    const bid = id as BlockId;
    const def = getItemDef(bid);
    let flags = 0;
    if ((BLOCK_FLAGS_LUT[id] & BFLAG_FULL_OPAQUE_CUBE) !== 0) flags |= MFLAG_FULL_OPAQUE_CUBE;
    if (BLOCK_OPAQUE_LUT[id] === 1) flags |= MFLAG_OPAQUE;
    if (def?.liquid === true) flags |= MFLAG_LIQUID;
    if (bid === BlockId.Water) flags |= MFLAG_WATER;
    if (bid === BlockId.Lava) flags |= MFLAG_LAVA;
    if (bid === BlockId.Glass) flags |= MFLAG_GLASS;
    if (bid === BlockId.Ice) flags |= MFLAG_ICE;
    if (bid === BlockId.OakLeaves || bid === BlockId.BirchLeaves || bid === BlockId.SpruceLeaves) {
      flags |= MFLAG_LEAVES;
    }
    if (bid === BlockId.Grass) flags |= MFLAG_GRASS;
    if (def?.cross === true) flags |= MFLAG_CROSS;
    if (bid === BlockId.TallGrass) flags |= MFLAG_TALL_GRASS;
    if (def?.faces) flags |= MFLAG_HAS_FACES;
    if (def?.torch === true || (def?.shape !== undefined && def.shape !== null)) {
      flags |= MFLAG_SPECIAL_SHAPE;
    }

    const emission = BLOCK_EMISSION_LUT[id];
    const [emR, emG, emB] = getBlockEmissionRGB(bid);
    const base = id << 3;
    raw.rust_mesh_set_block_meta(
      id,
      flags,
      emission,
      emR,
      emG,
      emB,
      FACE_TILE_LUT[base],
      FACE_TILE_LUT[base + 1],
      FACE_TILE_LUT[base + 2],
      FACE_TILE_LUT[base + 4],
    );
  }
}

function getConfiguredMesherKernel(): RustCanaryKernel | null {
  const kernel = getActiveRustLiveKernel();
  if (!kernel) return null;
  if (!configuredMesherKernels.has(kernel)) {
    configureMesherLuts(kernel);
    configuredMesherKernels.add(kernel);
  }
  return kernel;
}

function readLayerDirect(
  raw: RustCanaryKernel['raw'],
  layer: 0 | 1 | 2,
  withTileRect: boolean,
  withSway: boolean,
): SerializableGeometryBuffers | null {
  const vc = raw.rust_mesh_vertex_count(layer) >>> 0;
  const ic = raw.rust_mesh_index_count(layer) >>> 0;
  if (vc === 0 || ic === 0) return null;

  const mem = raw.memory.buffer;
  const posPtr = raw.rust_mesh_positions_ptr(layer) >>> 0;
  const normPtr = raw.rust_mesh_normals_ptr(layer) >>> 0;
  const uvPtr = raw.rust_mesh_uvs_ptr(layer) >>> 0;
  const colPtr = raw.rust_mesh_colors_ptr(layer) >>> 0;
  const idxPtr = raw.rust_mesh_indices_ptr(layer) >>> 0;
  const bndPtr = raw.rust_mesh_bounds_ptr(layer) >>> 0;

  const positions = new Float32Array(mem, posPtr, vc * 3).slice();
  const normals = new Float32Array(mem, normPtr, vc * 3).slice();
  const uvs = new Float32Array(mem, uvPtr, vc * 2).slice();
  const colors = new Float32Array(mem, colPtr, vc * 3).slice();

  let tileRects: Float32Array | null = null;
  if (withTileRect) {
    const trPtr = raw.rust_mesh_tile_rects_ptr(layer) >>> 0;
    tileRects = new Float32Array(mem, trPtr, vc * 4).slice();
  }

  let sways: Float32Array | null = null;
  if (withSway) {
    const swPtr = raw.rust_mesh_sways_ptr(layer) >>> 0;
    sways = new Float32Array(mem, swPtr, vc).slice();
  }

  const rawIdx = new Uint32Array(mem, idxPtr, ic);
  let indices: Uint16Array | Uint32Array;
  if (vc <= 65535) {
    const idx16 = new Uint16Array(ic);
    idx16.set(rawIdx);
    indices = idx16;
  } else {
    indices = rawIdx.slice();
  }

  const b = new Float32Array(mem, bndPtr, 10);
  const bounds: SerializableBounds = {
    minX: b[0],
    minY: b[1],
    minZ: b[2],
    maxX: b[3],
    maxY: b[4],
    maxZ: b[5],
    centerX: b[6],
    centerY: b[7],
    centerZ: b[8],
    radius: b[9],
  };

  return { positions, normals, uvs, tileRects, colors, sways, indices, bounds };
}

function loadLayerIntoBuilder(
  builder: TypedMeshBuilder,
  raw: RustCanaryKernel['raw'],
  layer: 0 | 1 | 2,
  withTileRect: boolean,
  withSway: boolean,
): void {
  builder.reset();
  const vc = raw.rust_mesh_vertex_count(layer) >>> 0;
  const ic = raw.rust_mesh_index_count(layer) >>> 0;
  if (vc === 0 || ic === 0) return;

  builder.ensureVertices(vc);
  builder.ensureIndices(ic);

  const mem = raw.memory.buffer;
  builder.positions.set(new Float32Array(mem, raw.rust_mesh_positions_ptr(layer) >>> 0, vc * 3));
  builder.normals.set(new Float32Array(mem, raw.rust_mesh_normals_ptr(layer) >>> 0, vc * 3));
  builder.uvs.set(new Float32Array(mem, raw.rust_mesh_uvs_ptr(layer) >>> 0, vc * 2));
  if (withTileRect) {
    builder.tileRects.set(new Float32Array(mem, raw.rust_mesh_tile_rects_ptr(layer) >>> 0, vc * 4));
  }
  builder.colors.set(new Float32Array(mem, raw.rust_mesh_colors_ptr(layer) >>> 0, vc * 3));
  if (withSway) {
    builder.sways.set(new Float32Array(mem, raw.rust_mesh_sways_ptr(layer) >>> 0, vc));
  }
  builder.indices.set(new Uint32Array(mem, raw.rust_mesh_indices_ptr(layer) >>> 0, ic));

  const b = new Float32Array(mem, raw.rust_mesh_bounds_ptr(layer) >>> 0, 10);
  builder.vertexCount = vc;
  builder.indexCount = ic;
  builder.minX = b[0];
  builder.minY = b[1];
  builder.minZ = b[2];
  builder.maxX = b[3];
  builder.maxY = b[4];
  builder.maxZ = b[5];
}

function builderToSerializable(
  builder: TypedMeshBuilder,
  withTileRect: boolean,
  withSway: boolean,
): SerializableGeometryBuffers | null {
  const vc = builder.vertexCount;
  const ic = builder.indexCount;
  if (vc === 0 || ic === 0) return null;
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

/**
 * Returns the live cumulative Rust WASM mesher counters for the current thread's kernel.
 */
export function getLocalRustMeshCounters(): RustChunkMeshDelta | null {
  const kernel = getActiveRustLiveKernel();
  if (!kernel) return null;
  const raw = kernel.raw;
  return {
    chunksMeshed: raw.rust_mesh_chunks_meshed() >>> 0,
    lightGridsComputed: raw.rust_mesh_light_grids_computed() >>> 0,
    verticesBuilt: raw.rust_mesh_vertices_built() >>> 0,
    indicesBuilt: raw.rust_mesh_indices_built() >>> 0,
  };
}

/**
 * Builds complete 4K PBR chunk geometry (`opaque`, `cutout`, `water`) and 3D RGB/skylight
 * natively inside compiled Rust WASM (`mc_canary.wasm`).
 *
 * Returns `null` ONLY if the WASM kernel has not loaded yet (or when `extra?.getFluidHeight`
 * requires custom dynamic flowing-water geometry), allowing safe fallback.
 */
export function buildChunkMeshBuffersInRust(
  cx: number,
  cz: number,
  neighbors: ReadonlyArray<Uint8Array | null | undefined>,
  isNether: boolean,
  maxNonAirY: number,
  haloMaxY: number,
  haloMinEmY: number,
  haloMaxEmY: number,
  sliceLo: number,
  sliceHi: number,
  extra?: ChunkMeshExtraContext,
): SerializableChunkMeshes | null {
  // Dynamic fluid-level edits with per-block heights stay seamless via TS fluid pass
  if (extra?.getFluidHeight) {
    return null;
  }

  const kernel = getConfiguredMesherKernel();
  if (!kernel) return null;

  const center = neighbors[4];
  if (!center) {
    return { opaque: null, cutout: null, water: null };
  }

  const raw = kernel.raw;
  const basePtr = raw.rust_mesh_neighbors_ptr() >>> 0;
  const staging = new Uint8Array(raw.memory.buffer, basePtr, 9 * CHUNK_BYTE_LEN);

  let presentMask = 0;
  for (let i = 0; i < 9; i += 1) {
    const arr = neighbors[i];
    if (arr && arr.byteLength >= CHUNK_BYTE_LEN) {
      presentMask |= 1 << i;
      staging.set(
        arr.byteLength === CHUNK_BYTE_LEN ? arr : arr.subarray(0, CHUNK_BYTE_LEN),
        i * CHUNK_BYTE_LEN,
      );
    }
  }

  raw.rust_mesh_build_chunk(
    cx | 0,
    cz | 0,
    presentMask >>> 0,
    isNether ? 1 : 0,
    maxNonAirY | 0,
    haloMaxY | 0,
    haloMinEmY | 0,
    haloMaxEmY | 0,
    sliceLo >>> 0,
    sliceHi >>> 0,
    0,
  );

  const specialCount = raw.rust_mesh_special_count() >>> 0;

  // Fast path: 100% pure Rust output (no torches/fences/slabs/pistons in this chunk)
  if (specialCount === 0) {
    return {
      opaque: readLayerDirect(raw, 0, true, false),
      cutout: readLayerDirect(raw, 1, false, true),
      water: readLayerDirect(raw, 2, false, false),
    };
  }

  // Hybrid special-block append: start with Rust's already-built terrain/leaves/water/flora buffers
  // and append ONLY the `specialCount` non-cube interactive shapes using Rust's computed 3D light grid!
  loadLayerIntoBuilder(HYBRID_OPAQUE, raw, 0, true, false);
  loadLayerIntoBuilder(HYBRID_CUTOUT, raw, 1, false, true);
  loadLayerIntoBuilder(HYBRID_WATER, raw, 2, false, false);

  const mem = raw.memory.buffer;
  const specialCoords = new Uint16Array(mem, raw.rust_mesh_special_ptr() >>> 0, specialCount).slice();
  const hasBlockLight = (raw.rust_mesh_light_has_block_light() >>> 0) !== 0;
  const blockLevels = new Uint8Array(mem, raw.rust_mesh_light_levels_ptr() >>> 0, LIGHT_GRID_TOTAL);
  const skyLevels = new Uint8Array(mem, raw.rust_mesh_light_sky_ptr() >>> 0, LIGHT_GRID_TOTAL);

  const startX = cx * CHUNK_SIZE;
  const startZ = cz * CHUNK_SIZE;
  const sampleLocal = (lx: number, y: number, lz: number): BlockId => {
    if (y < 0 || y >= CHUNK_HEIGHT) return 0 as BlockId;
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
    if (!arr) return 0 as BlockId;
    return arr[(y << 8) | (bz << 4) | bx] as BlockId;
  };

  for (let i = 0; i < specialCoords.length; i += 1) {
    const packed = specialCoords[i];
    const y = packed >> 8;
    const lz = (packed >> 4) & 15;
    const lx = packed & 15;
    const id = center[packed] as BlockId;
    const def = getItemDef(id);
    if (!def?.faces) continue;
    const lIdx = y * LIGHT_GRID_SLICE + (lz + LIGHT_HALO) * LIGHT_GRID_W + (lx + LIGHT_HALO);
    const centerLight = hasBlockLight ? blockLevels[lIdx] : 0;
    const centerSky = y < CHUNK_HEIGHT ? skyLevels[lIdx] : isNether ? 5 : MAX_BLOCK_LIGHT;
    emitSpecialBlockGeometry(
      HYBRID_OPAQUE,
      HYBRID_CUTOUT,
      HYBRID_WATER,
      id,
      def,
      startX + lx,
      y,
      startZ + lz,
      lx,
      lz,
      startX,
      startZ,
      centerLight,
      centerSky,
      isNether,
      sampleLocal,
      extra,
    );
  }

  return {
    opaque: builderToSerializable(HYBRID_OPAQUE, true, false),
    cutout: builderToSerializable(HYBRID_CUTOUT, false, true),
    water: builderToSerializable(HYBRID_WATER, false, false),
  };
}
