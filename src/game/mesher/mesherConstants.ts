import {
  BLOCK_TILE_BOTTOM_LUT,
  BLOCK_TILE_FRONT_LUT,
  BLOCK_TILE_SIDE_LUT,
  BLOCK_TILE_TOP_LUT,
  BlockId,
} from '../blocks';
import { ATLAS_GRID, computeTileUVRect, type TileUVRect } from '../textureSpec';

export interface FaceSpec {
  dir: [number, number, number];
  corners: [number, number, number][];
  uvOrder: [number, number][];
  shade: number;
  sideType: 'top' | 'bottom' | 'side' | 'front';
  uAxis: [number, number, number];
  vAxis: [number, number, number];
}

// Counter-clockwise outward-facing cube faces
export const FACES: FaceSpec[] = [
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

export const CORNER_UV_SIGNS: [number, number][] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];

export const AO_CURVE = new Float32Array([0.44, 0.65, 0.83, 1.0]);

// Pre-computed UV rects for all 256 atlas tiles (flat Float32Arrays for zero object deref)
const TILE_COUNT = ATLAS_GRID * ATLAS_GRID;
const TILE_UV_CACHE: TileUVRect[] = Array.from({ length: TILE_COUNT }, (_, tileIndex) =>
  computeTileUVRect(tileIndex),
);

export const TILE_U0 = new Float32Array(TILE_COUNT);
export const TILE_V0 = new Float32Array(TILE_COUNT);
export const TILE_U1 = new Float32Array(TILE_COUNT);
export const TILE_V1 = new Float32Array(TILE_COUNT);
export const TILE_USPAN = new Float32Array(TILE_COUNT);
export const TILE_VSPAN = new Float32Array(TILE_COUNT);

for (let i = 0; i < TILE_COUNT; i++) {
  const r = TILE_UV_CACHE[i];
  TILE_U0[i] = r.u0;
  TILE_V0[i] = r.v0;
  TILE_U1[i] = r.u1;
  TILE_V1[i] = r.v1;
  TILE_USPAN[i] = r.u1 - r.u0;
  TILE_VSPAN[i] = r.v1 - r.v0;
}

/** Shared zero-GC 3-float scratch buffer for voxel vertex tinting inside a single chunk mesh pass. */
export const TINT_RGB = new Float32Array(3);

/** Precomputed flat lookup table: FACE_TILE_LUT[(blockId << 3) | faceIndex] -> atlas tile index (0..255). */
export const FACE_TILE_LUT = new Uint8Array(256 * 8);
for (let id = 0; id < 256; id++) {
  const base = id << 3;
  FACE_TILE_LUT[base] = BLOCK_TILE_TOP_LUT[id];
  FACE_TILE_LUT[base + 1] = BLOCK_TILE_BOTTOM_LUT[id];
  FACE_TILE_LUT[base + 2] = BLOCK_TILE_SIDE_LUT[id];
  FACE_TILE_LUT[base + 3] = BLOCK_TILE_SIDE_LUT[id];
  FACE_TILE_LUT[base + 4] = BLOCK_TILE_FRONT_LUT[id];
  FACE_TILE_LUT[base + 5] = BLOCK_TILE_SIDE_LUT[id];
}

export function getFaceTileFast(id: BlockId, fi: number): number {
  return FACE_TILE_LUT[(id << 3) | fi];
}

export function vertexAOIndex(side1: number, side2: number, corner: number): number {
  if (side1 && side2) return 0;
  return 3 - (side1 + side2 + corner);
}

export function isFoliageTintedBlock(id: BlockId, sideType: FaceSpec['sideType']): boolean {
  if (id === BlockId.OakLeaves || id === BlockId.BirchLeaves || id === BlockId.SpruceLeaves) return true;
  if (id === BlockId.Grass && sideType === 'top') return true;
  return false;
}
