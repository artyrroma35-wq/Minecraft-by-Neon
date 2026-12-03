import { ATLAS_GRID, BlockId, getBlockDef, isTransparentBlock } from './blocks';
import { CHUNK_HEIGHT, CHUNK_SIZE, chunkIndex } from './worldGen';

export interface MeshGeometryBuffers {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  tileRects: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
}

export interface ChunkMeshResult {
  opaque: MeshGeometryBuffers;
  water: MeshGeometryBuffers;
  emissive: MeshGeometryBuffers;
}

export interface ChunkNeighbors {
  px: Uint8Array | null;
  nx: Uint8Array | null;
  pz: Uint8Array | null;
  nz: Uint8Array | null;
}

/**
 * Computes 3D skylight (high 4 bits) + emissive blocklight (low 4 bits) per voxel
 * using fast 3D BFS propagation.
 */
export function computeChunkLight(blocks: Uint8Array): Uint8Array {
  const size = CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE;
  const light = new Uint8Array(size);
  const skyQueue = new Int32Array(size);
  const blockQueue = new Int32Array(size);
  let skyHead = 0;
  let skyTail = 0;
  let blkHead = 0;
  let blkTail = 0;

  // 1. Direct skylight top-down + collect emissive sources
  for (let z = 0; z < CHUNK_SIZE; z++) {
    for (let x = 0; x < CHUNK_SIZE; x++) {
      let sky = 15;
      for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
        const idx = chunkIndex(x, y, z);
        const id = blocks[idx] as BlockId;
        const def = getBlockDef(id);
        if (def.lightLevel > 0) {
          light[idx] = (light[idx] & 0xf0) | def.lightLevel;
          blockQueue[blkTail++] = idx;
        }
        if (id === BlockId.Air || def.crossPlant) {
          if (sky > 0) {
            light[idx] = (sky << 4) | (light[idx] & 0x0f);
            if (sky === 15) skyQueue[skyTail++] = idx;
          }
        } else if (def.liquid || id === BlockId.Ice || id === BlockId.Glass) {
          sky = Math.max(0, sky - (def.liquid ? 2 : 1));
          if (sky > 0) {
            light[idx] = (sky << 4) | (light[idx] & 0x0f);
            skyQueue[skyTail++] = idx;
          }
        } else {
          sky = 0;
        }
      }
    }
  }

  const dirs = [1, -1, 16, -16, 256, -256];

  // 2. BFS Skylight spread into caves/overhangs
  while (skyHead < skyTail) {
    const idx = skyQueue[skyHead++];
    const level = light[idx] >> 4;
    if (level <= 1) continue;
    const lx = idx & 15;
    const lz = (idx >> 4) & 15;
    const y = idx >> 8;
    const nextLvl = level - 1;

    for (let d = 0; d < 6; d++) {
      if (d === 0 && lx === 15) continue;
      if (d === 1 && lx === 0) continue;
      if (d === 2 && lz === 15) continue;
      if (d === 3 && lz === 0) continue;
      if (d === 4 && y === CHUNK_HEIGHT - 1) continue;
      if (d === 5 && y === 0) continue;
      const nIdx = idx + dirs[d];
      const nId = blocks[nIdx] as BlockId;
      if (!isTransparentBlock(nId)) continue;
      if ((light[nIdx] >> 4) < nextLvl) {
        light[nIdx] = (nextLvl << 4) | (light[nIdx] & 0x0f);
        skyQueue[skyTail++] = nIdx;
      }
    }
  }

  // 3. BFS Emissive Blocklight spread (lanterns, crystals, beacons, lava)
  while (blkHead < blkTail) {
    const idx = blockQueue[blkHead++];
    const level = light[idx] & 0x0f;
    if (level <= 1) continue;
    const lx = idx & 15;
    const lz = (idx >> 4) & 15;
    const y = idx >> 8;
    const nextLvl = level - 1;

    for (let d = 0; d < 6; d++) {
      if (d === 0 && lx === 15) continue;
      if (d === 1 && lx === 0) continue;
      if (d === 2 && lz === 15) continue;
      if (d === 3 && lz === 0) continue;
      if (d === 4 && y === CHUNK_HEIGHT - 1) continue;
      if (d === 5 && y === 0) continue;
      const nIdx = idx + dirs[d];
      const nId = blocks[nIdx] as BlockId;
      if (!isTransparentBlock(nId)) continue;
      if ((light[nIdx] & 0x0f) < nextLvl) {
        light[nIdx] = (light[nIdx] & 0xf0) | nextLvl;
        blockQueue[blkTail++] = nIdx;
      }
    }
  }

  return light;
}

class MeshBuilder {
  private pos: number[] = [];
  private norm: number[] = [];
  private uv: number[] = [];
  private rect: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];

  pushQuad(
    v0: [number, number, number],
    v1: [number, number, number],
    v2: [number, number, number],
    v3: [number, number, number],
    normal: [number, number, number],
    tileIndex: number,
    uSpan: number,
    vSpan: number,
    c0: [number, number, number],
    c1: [number, number, number],
    c2: [number, number, number],
    c3: [number, number, number],
    flipDiag = false,
  ): void {
    const base = this.pos.length / 3;
    const tx = (tileIndex % ATLAS_GRID) / ATLAS_GRID;
    const ty = 1 - (Math.floor(tileIndex / ATLAS_GRID) + 1) / ATLAS_GRID;
    const ts = 1 / ATLAS_GRID;

    const verts = [v0, v1, v2, v3];
    const uvs: [number, number][] = [
      [0, 0],
      [uSpan, 0],
      [uSpan, vSpan],
      [0, vSpan],
    ];
    const cols = [c0, c1, c2, c3];

    for (let i = 0; i < 4; i++) {
      this.pos.push(verts[i][0], verts[i][1], verts[i][2]);
      this.norm.push(normal[0], normal[1], normal[2]);
      this.uv.push(uvs[i][0], uvs[i][1]);
      this.rect.push(tx, ty, ts, ts);
      this.col.push(cols[i][0], cols[i][1], cols[i][2]);
    }

    if (flipDiag) {
      this.idx.push(base, base + 1, base + 3, base + 1, base + 2, base + 3);
    } else {
      this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  finish(): MeshGeometryBuffers {
    return {
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.norm),
      uvs: new Float32Array(this.uv),
      tileRects: new Float32Array(this.rect),
      colors: new Float32Array(this.col),
      indices: new Uint32Array(this.idx),
      vertexCount: this.pos.length / 3,
    };
  }
}

const AO_CURVE = [0.46, 0.66, 0.84, 1.0];

function vertexAO(side1: boolean, side2: boolean, corner: boolean): number {
  if (side1 && side2) return AO_CURVE[0];
  const occluders = (side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0);
  return AO_CURVE[3 - occluders];
}

/**
 * Pure, zero-Three.js Voxel Chunk Mesher with 4-corner smooth Ambient Occlusion,
 * 3D BFS sky+blocklight vertex coloring, cross-plant foliage, and separated
 * Opaque / Water / Emissive geometry passes.
 */
export function buildChunkMesh(
  blocks: Uint8Array,
  neighbors: ChunkNeighbors,
): ChunkMeshResult {
  const light = computeChunkLight(blocks);
  const opaque = new MeshBuilder();
  const water = new MeshBuilder();
  const emissive = new MeshBuilder();

  const sampleBlock = (x: number, y: number, z: number): BlockId => {
    if (y < 0 || y >= CHUNK_HEIGHT) return BlockId.Air;
    if (x < 0) return neighbors.nx ? (neighbors.nx[chunkIndex(CHUNK_SIZE - 1, y, z)] as BlockId) : BlockId.Air;
    if (x >= CHUNK_SIZE) return neighbors.px ? (neighbors.px[chunkIndex(0, y, z)] as BlockId) : BlockId.Air;
    if (z < 0) return neighbors.nz ? (neighbors.nz[chunkIndex(x, y, CHUNK_SIZE - 1)] as BlockId) : BlockId.Air;
    if (z >= CHUNK_SIZE) return neighbors.pz ? (neighbors.pz[chunkIndex(x, y, 0)] as BlockId) : BlockId.Air;
    return blocks[chunkIndex(x, y, z)] as BlockId;
  };

  const isOccluding = (x: number, y: number, z: number): boolean => {
    const id = sampleBlock(x, y, z);
    if (id === BlockId.Air) return false;
    return !isTransparentBlock(id);
  };

  const sampleLightColor = (
    x: number,
    y: number,
    z: number,
    faceShade: number,
    ao: number,
  ): [number, number, number] => {
    let sky = 15;
    let blk = 0;
    if (y >= 0 && y < CHUNK_HEIGHT && x >= 0 && x < CHUNK_SIZE && z >= 0 && z < CHUNK_SIZE) {
      const packed = light[chunkIndex(x, y, z)];
      sky = packed >> 4;
      blk = packed & 0x0f;
    }
    const skyF = 0.24 + (sky / 15) * 0.76;
    const blkF = (blk / 15) * 0.92;
    const r = Math.min(1, Math.max(skyF * 0.98, blkF * 1.05)) * faceShade * ao;
    const g = Math.min(1, Math.max(skyF * 1.0, blkF * 0.96)) * faceShade * ao;
    const b = Math.min(1, Math.max(skyF * 1.04, blkF * 0.88)) * faceShade * ao;
    return [r, g, b];
  };

  // Face descriptors: normal, tangent U, tangent V, 4 local corner offsets, face shade, tile slot (0=top,1=side,2=bottom)
  const FACES: {
    dir: [number, number, number];
    u: [number, number, number];
    v: [number, number, number];
    corners: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]];
    shade: number;
    tileSlot: 0 | 1 | 2;
  }[] = [
    // +Y Top
    {
      dir: [0, 1, 0],
      u: [1, 0, 0],
      v: [0, 0, -1],
      corners: [
        [0, 1, 1],
        [1, 1, 1],
        [1, 1, 0],
        [0, 1, 0],
      ],
      shade: 1.0,
      tileSlot: 0,
    },
    // -Y Bottom
    {
      dir: [0, -1, 0],
      u: [1, 0, 0],
      v: [0, 0, 1],
      corners: [
        [0, 0, 0],
        [1, 0, 0],
        [1, 0, 1],
        [0, 0, 1],
      ],
      shade: 0.58,
      tileSlot: 2,
    },
    // +X East
    {
      dir: [1, 0, 0],
      u: [0, 0, -1],
      v: [0, 1, 0],
      corners: [
        [1, 0, 1],
        [1, 0, 0],
        [1, 1, 0],
        [1, 1, 1],
      ],
      shade: 0.82,
      tileSlot: 1,
    },
    // -X West
    {
      dir: [-1, 0, 0],
      u: [0, 0, 1],
      v: [0, 1, 0],
      corners: [
        [0, 0, 0],
        [0, 0, 1],
        [0, 1, 1],
        [0, 1, 0],
      ],
      shade: 0.78,
      tileSlot: 1,
    },
    // +Z South
    {
      dir: [0, 0, 1],
      u: [1, 0, 0],
      v: [0, 1, 0],
      corners: [
        [0, 0, 1],
        [1, 0, 1],
        [1, 1, 1],
        [0, 1, 1],
      ],
      shade: 0.9,
      tileSlot: 1,
    },
    // -Z North
    {
      dir: [0, 0, -1],
      u: [-1, 0, 0],
      v: [0, 1, 0],
      corners: [
        [1, 0, 0],
        [0, 0, 0],
        [0, 1, 0],
        [1, 1, 0],
      ],
      shade: 0.86,
      tileSlot: 1,
    },
  ];

  // Corner sign mappings in (u, v) plane for 4-corner voxel AO
  const UV_SIGNS: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];

  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const id = blocks[chunkIndex(x, y, z)] as BlockId;
        if (id === BlockId.Air) continue;
        const def = getBlockDef(id);

        // Cross-billboard plants (TallGrass, CrystalFlower)
        if (def.crossPlant) {
          const target = def.lightLevel >= 6 ? emissive : opaque;
          const col = sampleLightColor(x, y, z, 0.95, 1.0);
          const tile = def.tiles[1];
          const p0: [number, number, number] = [x + 0.14, y, z + 0.14];
          const p1: [number, number, number] = [x + 0.86, y, z + 0.86];
          const p2: [number, number, number] = [x + 0.86, y + 0.88, z + 0.86];
          const p3: [number, number, number] = [x + 0.14, y + 0.88, z + 0.14];
          target.pushQuad(p0, p1, p2, p3, [0, 1, 0], tile, 1, 1, col, col, col, col);
          target.pushQuad(p1, p0, p3, p2, [0, 1, 0], tile, 1, 1, col, col, col, col);

          const q0: [number, number, number] = [x + 0.86, y, z + 0.14];
          const q1: [number, number, number] = [x + 0.14, y, z + 0.86];
          const q2: [number, number, number] = [x + 0.14, y + 0.88, z + 0.86];
          const q3: [number, number, number] = [x + 0.86, y + 0.88, z + 0.14];
          target.pushQuad(q0, q1, q2, q3, [0, 1, 0], tile, 1, 1, col, col, col, col);
          target.pushQuad(q1, q0, q3, q2, [0, 1, 0], tile, 1, 1, col, col, col, col);
          continue;
        }

        const isWater = Boolean(def.liquid);
        const isEmissive = def.lightLevel >= 9 && !isWater;
        const target = isWater ? water : isEmissive ? emissive : opaque;

        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nx = x + face.dir[0];
          const ny = y + face.dir[1];
          const nz = z + face.dir[2];
          const neighborId = sampleBlock(nx, ny, nz);

          if (isWater) {
            if (neighborId === BlockId.Water) continue;
            if (!isTransparentBlock(neighborId)) continue;
          } else if (id === BlockId.Glass || id === BlockId.Ice) {
            if (neighborId === id || (!isTransparentBlock(neighborId) && neighborId !== BlockId.Air)) {
              continue;
            }
          } else {
            if (!isTransparentBlock(neighborId)) continue;
          }

          const yTopDrop = isWater && sampleBlock(x, y + 1, z) !== BlockId.Water ? -0.12 : 0;
          const v0: [number, number, number] = [
            x + face.corners[0][0],
            y + face.corners[0][1] + (face.corners[0][1] === 1 ? yTopDrop : 0),
            z + face.corners[0][2],
          ];
          const v1: [number, number, number] = [
            x + face.corners[1][0],
            y + face.corners[1][1] + (face.corners[1][1] === 1 ? yTopDrop : 0),
            z + face.corners[1][2],
          ];
          const v2: [number, number, number] = [
            x + face.corners[2][0],
            y + face.corners[2][1] + (face.corners[2][1] === 1 ? yTopDrop : 0),
            z + face.corners[2][2],
          ];
          const v3: [number, number, number] = [
            x + face.corners[3][0],
            y + face.corners[3][1] + (face.corners[3][1] === 1 ? yTopDrop : 0),
            z + face.corners[3][2],
          ];

          // Compute smooth 4-corner Ambient Occlusion
          const aos = [1, 1, 1, 1];
          if (!isWater && !isEmissive) {
            for (let c = 0; c < 4; c++) {
              const [su, sv] = UV_SIGNS[c];
              const s1 = isOccluding(nx + face.u[0] * su, ny + face.u[1] * su, nz + face.u[2] * su);
              const s2 = isOccluding(nx + face.v[0] * sv, ny + face.v[1] * sv, nz + face.v[2] * sv);
              const cr = isOccluding(
                nx + face.u[0] * su + face.v[0] * sv,
                ny + face.u[1] * su + face.v[1] * sv,
                nz + face.u[2] * su + face.v[2] * sv,
              );
              aos[c] = vertexAO(s1, s2, cr);
            }
          }

          const c0 = isEmissive ? ([1, 1, 1] as [number, number, number]) : sampleLightColor(nx, ny, nz, face.shade, aos[0]);
          const c1 = isEmissive ? ([1, 1, 1] as [number, number, number]) : sampleLightColor(nx, ny, nz, face.shade, aos[1]);
          const c2 = isEmissive ? ([1, 1, 1] as [number, number, number]) : sampleLightColor(nx, ny, nz, face.shade, aos[2]);
          const c3 = isEmissive ? ([1, 1, 1] as [number, number, number]) : sampleLightColor(nx, ny, nz, face.shade, aos[3]);

          // Flip quad diagonal when AO anisotropy requires it (eliminates dark diagonal artifacts)
          const flip = aos[0] + aos[2] < aos[1] + aos[3];
          target.pushQuad(
            v0,
            v1,
            v2,
            v3,
            face.dir,
            def.tiles[face.tileSlot],
            1,
            1,
            c0,
            c1,
            c2,
            c3,
            flip,
          );
        }
      }
    }
  }

  return {
    opaque: opaque.finish(),
    water: water.finish(),
    emissive: emissive.finish(),
  };
}
