import { BLOCK_EMISSION_LUT, BLOCK_OPAQUE_LUT, BlockId } from './blocks';
import { CHUNK_HEIGHT, CHUNK_SIZE, VoxelWorld } from './world';

/** Maximum Minecraft-style voxel block-light level (0..15). */
export const MAX_BLOCK_LIGHT = 15;
/** Hostile mobs only spawn in dark areas at or below this block-light level. */
export const HOSTILE_SPAWN_MAX_LIGHT = 7;

export const LIGHT_HALO = 4; // 4-block border around chunk so torches & skylights cross chunk seams cleanly
export const LIGHT_GRID_W = CHUNK_SIZE + LIGHT_HALO * 2; // 24
export const LIGHT_GRID_SLICE = LIGHT_GRID_W * LIGHT_GRID_W; // 576
export const LIGHT_GRID_TOTAL = CHUNK_HEIGHT * LIGHT_GRID_SLICE; // 36864

const HALO = LIGHT_HALO;
const GRID_W = LIGHT_GRID_W;
const GRID_SLICE = LIGHT_GRID_SLICE;
const GRID_TOTAL = LIGHT_GRID_TOTAL;

// Zero-GC reusable scratch buffers for chunk light computation (eliminates per-build allocations)
const POOLED_BLOCK_LEVELS = new Uint8Array(GRID_TOTAL);
const POOLED_LIGHT_R = new Uint8Array(GRID_TOTAL);
const POOLED_LIGHT_G = new Uint8Array(GRID_TOTAL);
const POOLED_LIGHT_B = new Uint8Array(GRID_TOTAL);
const POOLED_SKY_LEVELS = new Uint8Array(GRID_TOTAL);
const POOLED_QUEUE = new Int32Array(GRID_TOTAL);

// Precomputed flat-index -> (gx, gz, y) coordinate LUTs eliminate integer divisions in hot BFS loops
const IDX_TO_GX = new Uint8Array(GRID_TOTAL);
const IDX_TO_GZ = new Uint8Array(GRID_TOTAL);
const IDX_TO_Y = new Uint8Array(GRID_TOTAL);
for (let y = 0; y < CHUNK_HEIGHT; y++) {
  const yOff = y * GRID_SLICE;
  for (let gz = 0; gz < GRID_W; gz++) {
    const zOff = yOff + gz * GRID_W;
    for (let gx = 0; gx < GRID_W; gx++) {
      const idx = zOff + gx;
      IDX_TO_GX[idx] = gx;
      IDX_TO_GZ[idx] = gz;
      IDX_TO_Y[idx] = y;
    }
  }
}

// O(1) RGB Colored Block-Light LUT (3 bytes per BlockId: [R, G, B] each in 0..15)
const BLOCK_LIGHT_RGB_LUT = new Uint8Array(256 * 3);
const BLOCK_LIGHT_HEX_LUT = new Uint32Array(256);

function initBlockLightRgbLut(): void {
  for (let id = 0; id < 256; id++) {
    const em = BLOCK_EMISSION_LUT[id];
    if (em <= 0) {
      BLOCK_LIGHT_HEX_LUT[id] = 0xffa83e;
      continue;
    }
    let rf = 1.0;
    let gf = 0.72;
    let bf = 0.34;
    let hex = 0xffa83e;

    if (id === BlockId.SeaLantern || id === BlockId.Beacon || id === BlockId.Conduit) {
      rf = 0.48;
      gf = 0.94;
      bf = 1.0;
      hex = 0x72ebff;
    } else if (id === BlockId.SculkSensor) {
      rf = 0.20;
      gf = 0.92;
      bf = 1.0;
      hex = 0x2ce8ff;
    } else if (
      id === BlockId.NetherPortal ||
      id === BlockId.AmethystCluster ||
      id === BlockId.EnchantingTable ||
      id === BlockId.EndPortal ||
      id === BlockId.DragonEgg
    ) {
      rf = 0.74;
      gf = 0.36;
      bf = 1.0;
      hex = 0xa254ff;
    } else if (id === BlockId.RedstoneTorch || id === BlockId.RedstoneOre) {
      rf = 1.0;
      gf = 0.28;
      bf = 0.18;
      hex = 0xef4432;
    } else if (id === BlockId.Lava) {
      rf = 1.0;
      gf = 0.56;
      bf = 0.16;
      hex = 0xff7a1c;
    } else if (id === BlockId.GlowVines || id === BlockId.GlowBerries) {
      rf = 1.0;
      gf = 0.78;
      bf = 0.36;
      hex = 0xffc252;
    }

    const off = id * 3;
    BLOCK_LIGHT_RGB_LUT[off] = Math.min(15, Math.max(0, Math.round(em * rf)));
    BLOCK_LIGHT_RGB_LUT[off + 1] = Math.min(15, Math.max(0, Math.round(em * gf)));
    BLOCK_LIGHT_RGB_LUT[off + 2] = Math.min(15, Math.max(0, Math.round(em * bf)));
    BLOCK_LIGHT_HEX_LUT[id] = hex;
  }
}
initBlockLightRgbLut();

/**
 * Returns the authentic Vibrant Visuals RGB point-light hex color for an emissive block ID.
 */
export function getBlockLightColorHex(id: BlockId): number {
  return BLOCK_LIGHT_HEX_LUT[id & 255] || 0xffa83e;
}

/**
 * Returns the intrinsic RGB channel light levels [0..15, 0..15, 0..15] emitted by a block ID.
 */
export function getBlockEmissionRGB(id: BlockId): [number, number, number] {
  const off = (id & 255) * 3;
  return [BLOCK_LIGHT_RGB_LUT[off], BLOCK_LIGHT_RGB_LUT[off + 1], BLOCK_LIGHT_RGB_LUT[off + 2]];
}

// Precomputed 3x3 chunk-prefetch LUTs for branchless neighbor block sampling inside [0..GRID_W-1]
const LIGHT_NEIGHBORS: Array<Uint8Array | null> = new Array(9).fill(null);
const GX_TO_DX = new Uint8Array(GRID_W);
const GX_TO_LX = new Uint8Array(GRID_W);
const GZ_TO_DZ3 = new Uint8Array(GRID_W);
const GZ_TO_LZ4 = new Uint8Array(GRID_W);

for (let g = 0; g < GRID_W; g++) {
  const o = g - HALO;
  if (o < 0) {
    GX_TO_DX[g] = 0;
    GX_TO_LX[g] = o + CHUNK_SIZE;
    GZ_TO_DZ3[g] = 0;
    GZ_TO_LZ4[g] = (o + CHUNK_SIZE) << 4;
  } else if (o >= CHUNK_SIZE) {
    GX_TO_DX[g] = 2;
    GX_TO_LX[g] = o - CHUNK_SIZE;
    GZ_TO_DZ3[g] = 6;
    GZ_TO_LZ4[g] = (o - CHUNK_SIZE) << 4;
  } else {
    GX_TO_DX[g] = 1;
    GX_TO_LX[g] = o;
    GZ_TO_DZ3[g] = 3;
    GZ_TO_LZ4[g] = o << 4;
  }
}

export interface ChunkLightGrid {
  /** Scalar block light levels [0..15] (max of RGB channels) indexed by (y * GRID_SLICE + (lz + HALO) * GRID_W + (lx + HALO)). */
  levels: Uint8Array;
  /** Red block-light channel [0..15]. */
  lightR: Uint8Array;
  /** Green block-light channel [0..15]. */
  lightG: Uint8Array;
  /** Blue block-light channel [0..15]. */
  lightB: Uint8Array;
  /** Sky light levels [0..15] for natural cave & overhang shadowing. */
  skyLevels: Uint8Array;
  /** True iff at least one emissive voxel contributed block light inside this chunk's 24x24 halo. */
  hasBlockLight: boolean;
  sample(lx: number, y: number, lz: number): number;
  sampleR(lx: number, y: number, lz: number): number;
  sampleG(lx: number, y: number, lz: number): number;
  sampleB(lx: number, y: number, lz: number): number;
  sampleSky(lx: number, y: number, lz: number): number;
}

// Reusable singleton view (zero closure allocations per chunk build!)
let activeIsNether = false;
const REUSABLE_LIGHT_GRID: ChunkLightGrid = {
  levels: POOLED_BLOCK_LEVELS,
  lightR: POOLED_LIGHT_R,
  lightG: POOLED_LIGHT_G,
  lightB: POOLED_LIGHT_B,
  skyLevels: POOLED_SKY_LEVELS,
  hasBlockLight: false,
  sample(lx: number, y: number, lz: number): number {
    if (y < 0 || y >= CHUNK_HEIGHT) return 0;
    const gx = lx + HALO;
    const gz = lz + HALO;
    if (gx < 0 || gx >= GRID_W || gz < 0 || gz >= GRID_W) return 0;
    return POOLED_BLOCK_LEVELS[y * GRID_SLICE + gz * GRID_W + gx];
  },
  sampleR(lx: number, y: number, lz: number): number {
    if (y < 0 || y >= CHUNK_HEIGHT) return 0;
    const gx = lx + HALO;
    const gz = lz + HALO;
    if (gx < 0 || gx >= GRID_W || gz < 0 || gz >= GRID_W) return 0;
    return POOLED_LIGHT_R[y * GRID_SLICE + gz * GRID_W + gx];
  },
  sampleG(lx: number, y: number, lz: number): number {
    if (y < 0 || y >= CHUNK_HEIGHT) return 0;
    const gx = lx + HALO;
    const gz = lz + HALO;
    if (gx < 0 || gx >= GRID_W || gz < 0 || gz >= GRID_W) return 0;
    return POOLED_LIGHT_G[y * GRID_SLICE + gz * GRID_W + gx];
  },
  sampleB(lx: number, y: number, lz: number): number {
    if (y < 0 || y >= CHUNK_HEIGHT) return 0;
    const gx = lx + HALO;
    const gz = lz + HALO;
    if (gx < 0 || gx >= GRID_W || gz < 0 || gz >= GRID_W) return 0;
    return POOLED_LIGHT_B[y * GRID_SLICE + gz * GRID_W + gx];
  },
  sampleSky(lx: number, y: number, lz: number): number {
    if (y >= CHUNK_HEIGHT) return activeIsNether ? 5 : MAX_BLOCK_LIGHT;
    if (y < 0) return 0;
    const gx = lx + HALO;
    const gz = lz + HALO;
    if (gx < 0 || gx >= GRID_W || gz < 0 || gz >= GRID_W) {
      return activeIsNether ? 5 : MAX_BLOCK_LIGHT;
    }
    return POOLED_SKY_LEVELS[y * GRID_SLICE + gz * GRID_W + gx];
  },
};

/**
 * Returns the intrinsic emitted light level (0..15) of a block ID in O(1) via flat LUT.
 */
export function getBlockEmission(id: BlockId): number {
  return BLOCK_EMISSION_LUT[id & 255];
}

// Track highest dirty index written to POOLED_BLOCK_LEVELS so consecutive dark chunks skip clearing altogether
let lastBlockLightDirtyEnd = GRID_TOTAL;

export interface ChunkLightNeighborMeta {
  maxNonAirY: number;
  minEmissiveY: number;
  maxEmissiveY: number;
}

/**
 * Computes BOTH a chunk's 3D RGB Colored BFS block-light field (R/G/B 0..15) AND 3D skylight field (0..15)
 * using 3x3 chunk prefetch LUTs, emissive Y-band skipping, dirty-range clearing,
 * division-free coordinate LUTs, unrolled 6-neighbor BFS, and zero-GC pooled typed buffers.
 */
export function computeChunkBlockLight(world: VoxelWorld, cx: number, cz: number): ChunkLightGrid {
  const isNether = world.dimension === 'nether';
  let maxY = 1;
  let haloMinEmY = CHUNK_HEIGHT;
  let haloMaxEmY = -1;
  let nSlot = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const ch = world.getChunkIfLoaded(cx + dx, cz + dz);
      if (ch) {
        LIGHT_NEIGHBORS[nSlot] = ch.blocks;
        if (ch.maxNonAirY > maxY) maxY = ch.maxNonAirY;
        if (ch.maxEmissiveY >= ch.minEmissiveY) {
          if (ch.minEmissiveY < haloMinEmY) haloMinEmY = ch.minEmissiveY;
          if (ch.maxEmissiveY > haloMaxEmY) haloMaxEmY = ch.maxEmissiveY;
        }
      } else {
        LIGHT_NEIGHBORS[nSlot] = null;
      }
      nSlot++;
    }
  }
  return computeChunkBlockLightInternal(isNether, maxY, haloMinEmY, haloMaxEmY);
}

/**
 * Worker-safe entry point that computes the exact same 3D RGB BFS block light + skylight
 * directly from a detached 3x3 chunk neighborhood snapshot (zero VoxelWorld dependency).
 */
export function computeChunkBlockLightFromNeighbors(
  neighbors: ReadonlyArray<Uint8Array | null | undefined>,
  meta: ReadonlyArray<ChunkLightNeighborMeta | null | undefined>,
  isNether: boolean,
): ChunkLightGrid {
  let maxY = 1;
  let haloMinEmY = CHUNK_HEIGHT;
  let haloMaxEmY = -1;
  for (let i = 0; i < 9; i++) {
    const blocks = neighbors[i] ?? null;
    LIGHT_NEIGHBORS[i] = blocks;
    const m = meta[i];
    if (blocks && m) {
      if (m.maxNonAirY > maxY) maxY = m.maxNonAirY;
      if (m.maxEmissiveY >= m.minEmissiveY) {
        if (m.minEmissiveY < haloMinEmY) haloMinEmY = m.minEmissiveY;
        if (m.maxEmissiveY > haloMaxEmY) haloMaxEmY = m.maxEmissiveY;
      }
    }
  }
  return computeChunkBlockLightInternal(isNether, maxY, haloMinEmY, haloMaxEmY);
}

function computeChunkBlockLightInternal(
  isNether: boolean,
  maxY: number,
  haloMinEmY: number,
  haloMaxEmY: number,
): ChunkLightGrid {
  activeIsNether = isNether;
  REUSABLE_LIGHT_GRID.hasBlockLight = false;

  const opaqueLut = BLOCK_OPAQUE_LUT;
  const emissionLut = BLOCK_EMISSION_LUT;
  const chunkHeight = CHUNK_HEIGHT;
  const oakLeavesId = BlockId.OakLeaves;
  const birchLeavesId = BlockId.BirchLeaves;
  const spruceLeavesId = BlockId.SpruceLeaves;
  const waterId = BlockId.Water;
  const neighbors = LIGHT_NEIGHBORS;
  const blockLevels = POOLED_BLOCK_LEVELS;
  const lightR = POOLED_LIGHT_R;
  const lightG = POOLED_LIGHT_G;
  const lightB = POOLED_LIGHT_B;
  const skyLevels = POOLED_SKY_LEVELS;
  const queue = POOLED_QUEUE;

  const scanTop = Math.min(chunkHeight - 1, maxY + 2);
  const topY = Math.min(chunkHeight - 1, scanTop + 1);
  const activeClearEnd = Math.min(GRID_TOTAL, (topY + 2) * GRID_SLICE);

  // Only zero previously dirtied block-light range (O(0) across consecutive emitter-free chunks!)
  if (lastBlockLightDirtyEnd > 0) {
    blockLevels.fill(0, 0, lastBlockLightDirtyEnd);
    lightR.fill(0, 0, lastBlockLightDirtyEnd);
    lightG.fill(0, 0, lastBlockLightDirtyEnd);
    lightB.fill(0, 0, lastBlockLightDirtyEnd);
    lastBlockLightDirtyEnd = 0;
  }
  skyLevels.fill(isNether ? 5 : 0, 0, activeClearEnd);

  // 1. Seed & propagate 3D RGB Colored BFS Block Light ONLY inside the exact vertical band containing emissives
  if (haloMaxEmY >= haloMinEmY) {
    let head = 0;
    let tail = 0;
    let maxTouchedIdx = 0;
    const emStartY = haloMinEmY < 0 ? 0 : haloMinEmY;
    const emEndY = haloMaxEmY > scanTop ? scanTop : haloMaxEmY;

    for (let y = emStartY; y <= emEndY; y++) {
      const yOff = y * GRID_SLICE;
      const yShift = y << 8;
      for (let gz = 0; gz < GRID_W; gz++) {
        const dz3 = GZ_TO_DZ3[gz];
        const lz4 = GZ_TO_LZ4[gz];
        const zOff = yOff + gz * GRID_W;
        for (let gx = 0; gx < GRID_W; gx++) {
          const chBlocks = neighbors[dz3 + GX_TO_DX[gx]];
          if (!chBlocks) continue;
          const id = chBlocks[yShift | lz4 | GX_TO_LX[gx]];
          if (id === 0) continue;
          const em = emissionLut[id];
          if (em > 0) {
            const idx = zOff + gx;
            const rgbOff = id * 3;
            const er = BLOCK_LIGHT_RGB_LUT[rgbOff];
            const eg = BLOCK_LIGHT_RGB_LUT[rgbOff + 1];
            const eb = BLOCK_LIGHT_RGB_LUT[rgbOff + 2];
            if (em > blockLevels[idx]) blockLevels[idx] = em;
            if (er > lightR[idx]) lightR[idx] = er;
            if (eg > lightG[idx]) lightG[idx] = eg;
            if (eb > lightB[idx]) lightB[idx] = eb;
            queue[tail++] = idx;
            if (idx > maxTouchedIdx) maxTouchedIdx = idx;
          }
        }
      }
    }

    if (tail > 0) {
      REUSABLE_LIGHT_GRID.hasBlockLight = true;

      const tryRelaxBlockLight = (
        nIdx: number,
        nx: number,
        ny: number,
        nz: number,
        nextLvl: number,
        nextR: number,
        nextG: number,
        nextB: number,
      ): void => {
        if (
          blockLevels[nIdx] >= nextLvl &&
          lightR[nIdx] >= nextR &&
          lightG[nIdx] >= nextG &&
          lightB[nIdx] >= nextB
        ) {
          return;
        }
        const ch = neighbors[GZ_TO_DZ3[nz] + GX_TO_DX[nx]];
        if (ch !== null && opaqueLut[ch[(ny << 8) | GZ_TO_LZ4[nz] | GX_TO_LX[nx]]] === 1) return;
        if (nextLvl > blockLevels[nIdx]) blockLevels[nIdx] = nextLvl;
        if (nextR > lightR[nIdx]) lightR[nIdx] = nextR;
        if (nextG > lightG[nIdx]) lightG[nIdx] = nextG;
        if (nextB > lightB[nIdx]) lightB[nIdx] = nextB;
        if (tail < GRID_TOTAL) {
          queue[tail++] = nIdx;
        }
        if (nIdx > maxTouchedIdx) maxTouchedIdx = nIdx;
      };

      while (head < tail) {
        const idx = queue[head++];
        const curLvl = blockLevels[idx];
        const curR = lightR[idx];
        const curG = lightG[idx];
        const curB = lightB[idx];
        if (curLvl <= 1 && curR <= 1 && curG <= 1 && curB <= 1) continue;

        const gx = IDX_TO_GX[idx];
        const gz = IDX_TO_GZ[idx];
        const y = IDX_TO_Y[idx];
        const nextLvl = curLvl > 0 ? curLvl - 1 : 0;
        const nextR = curR > 0 ? curR - 1 : 0;
        const nextG = curG > 0 ? curG - 1 : 0;
        const nextB = curB > 0 ? curB - 1 : 0;

        if (gx + 1 < GRID_W) tryRelaxBlockLight(idx + 1, gx + 1, y, gz, nextLvl, nextR, nextG, nextB);
        if (gx > 0) tryRelaxBlockLight(idx - 1, gx - 1, y, gz, nextLvl, nextR, nextG, nextB);
        if (y + 1 < chunkHeight) tryRelaxBlockLight(idx + GRID_SLICE, gx, y + 1, gz, nextLvl, nextR, nextG, nextB);
        if (y > 0) tryRelaxBlockLight(idx - GRID_SLICE, gx, y - 1, gz, nextLvl, nextR, nextG, nextB);
        if (gz + 1 < GRID_W) tryRelaxBlockLight(idx + GRID_W, gx, y, gz + 1, nextLvl, nextR, nextG, nextB);
        if (gz > 0) tryRelaxBlockLight(idx - GRID_W, gx, y, gz - 1, nextLvl, nextR, nextG, nextB);
      }
      lastBlockLightDirtyEnd = Math.min(GRID_TOTAL, maxTouchedIdx + 1);
    }
  }

  // 2. Compute Overworld Vertical Skylight Columns + Frontier-Gated Lateral Spill into caves & overhangs
  if (!isNether) {
    skyLevels.fill(MAX_BLOCK_LIGHT, topY * GRID_SLICE, GRID_TOTAL);

    const topBase = topY * GRID_SLICE;
    for (let gz = 0; gz < GRID_W; gz++) {
      const dz3 = GZ_TO_DZ3[gz];
      const lz4 = GZ_TO_LZ4[gz];
      const zOff = gz * GRID_W;
      for (let gx = 0; gx < GRID_W; gx++) {
        const chBlocks = neighbors[dz3 + GX_TO_DX[gx]];
        let idx = topBase + zOff + gx;
        if (!chBlocks) {
          for (let y = topY; y >= 0; y--, idx -= GRID_SLICE) {
            skyLevels[idx] = MAX_BLOCK_LIGHT;
          }
          continue;
        }
        const col = lz4 | GX_TO_LX[gx];
        let sky = MAX_BLOCK_LIGHT;
        for (let y = topY; y >= 0; y--, idx -= GRID_SLICE) {
          const id = chBlocks[(y << 8) | col];
          if (id !== 0) {
            if (opaqueLut[id] === 1) {
              break;
            }
            if (id === oakLeavesId || id === birchLeavesId || id === spruceLeavesId || id === waterId) {
              sky = sky > 2 ? sky - 2 : 0;
            }
          }
          skyLevels[idx] = sky;
        }
      }
    }

    let skyHead = 0;
    let skyTail = 0;
    for (let y = 0; y <= scanTop; y++) {
      const yOff = y * GRID_SLICE;
      const hasDown = y > 0;
      for (let gz = 0; gz < GRID_W; gz++) {
        const zOff = yOff + gz * GRID_W;
        const hasZPlus = gz + 1 < GRID_W;
        const hasZMinus = gz > 0;
        for (let gx = 0; gx < GRID_W; gx++) {
          const idx = zOff + gx;
          const curSky = skyLevels[idx];
          if (curSky <= 2) continue;
          const threshold = curSky - 2;
          if (
            (gx + 1 < GRID_W && skyLevels[idx + 1] < threshold) ||
            (gx > 0 && skyLevels[idx - 1] < threshold) ||
            (hasZPlus && skyLevels[idx + GRID_W] < threshold) ||
            (hasZMinus && skyLevels[idx - GRID_W] < threshold) ||
            (hasDown && skyLevels[idx - GRID_SLICE] < threshold)
          ) {
            queue[skyTail++] = idx;
          }
        }
      }
    }

    while (skyHead < skyTail) {
      const idx = queue[skyHead++];
      const curSky = skyLevels[idx];
      if (curSky <= 2) continue;
      const gx = IDX_TO_GX[idx];
      const gz = IDX_TO_GZ[idx];
      const y = IDX_TO_Y[idx];
      const nextSky = curSky - 2;
      const yShift = y << 8;
      const dz3 = GZ_TO_DZ3[gz];
      const lz4 = GZ_TO_LZ4[gz];

      if (gx + 1 < GRID_W) {
        const nIdx = idx + 1;
        if (skyLevels[nIdx] < nextSky) {
          const ch = neighbors[dz3 + GX_TO_DX[gx + 1]];
          if (ch === null || opaqueLut[ch[yShift | lz4 | GX_TO_LX[gx + 1]]] === 0) {
            skyLevels[nIdx] = nextSky;
            queue[skyTail++] = nIdx;
          }
        }
      }
      if (gx > 0) {
        const nIdx = idx - 1;
        if (skyLevels[nIdx] < nextSky) {
          const ch = neighbors[dz3 + GX_TO_DX[gx - 1]];
          if (ch === null || opaqueLut[ch[yShift | lz4 | GX_TO_LX[gx - 1]]] === 0) {
            skyLevels[nIdx] = nextSky;
            queue[skyTail++] = nIdx;
          }
        }
      }
      if (y + 1 <= scanTop) {
        const nIdx = idx + GRID_SLICE;
        if (skyLevels[nIdx] < nextSky) {
          const ch = neighbors[dz3 + GX_TO_DX[gx]];
          if (ch === null || opaqueLut[ch[((y + 1) << 8) | lz4 | GX_TO_LX[gx]]] === 0) {
            skyLevels[nIdx] = nextSky;
            queue[skyTail++] = nIdx;
          }
        }
      }
      if (y > 0) {
        const nIdx = idx - GRID_SLICE;
        if (skyLevels[nIdx] < nextSky) {
          const ch = neighbors[dz3 + GX_TO_DX[gx]];
          if (ch === null || opaqueLut[ch[((y - 1) << 8) | lz4 | GX_TO_LX[gx]]] === 0) {
            skyLevels[nIdx] = nextSky;
            queue[skyTail++] = nIdx;
          }
        }
      }
      if (gz + 1 < GRID_W) {
        const nIdx = idx + GRID_W;
        if (skyLevels[nIdx] < nextSky) {
          const ch = neighbors[GZ_TO_DZ3[gz + 1] + GX_TO_DX[gx]];
          if (ch === null || opaqueLut[ch[yShift | GZ_TO_LZ4[gz + 1] | GX_TO_LX[gx]]] === 0) {
            skyLevels[nIdx] = nextSky;
            queue[skyTail++] = nIdx;
          }
        }
      }
      if (gz > 0) {
        const nIdx = idx - GRID_W;
        if (skyLevels[nIdx] < nextSky) {
          const ch = neighbors[GZ_TO_DZ3[gz - 1] + GX_TO_DX[gx]];
          if (ch === null || opaqueLut[ch[yShift | GZ_TO_LZ4[gz - 1] | GX_TO_LX[gx]]] === 0) {
            skyLevels[nIdx] = nextSky;
            queue[skyTail++] = nIdx;
          }
        }
      }
    }
  } else if (activeClearEnd < GRID_TOTAL) {
    skyLevels.fill(5, activeClearEnd);
  }

  return REUSABLE_LIGHT_GRID;
}

export function sampleLightFromGrid(grid: ChunkLightGrid, lx: number, y: number, lz: number): number {
  return grid.sample(lx, y, lz);
}

export function sampleLightRFromGrid(grid: ChunkLightGrid, lx: number, y: number, lz: number): number {
  return grid.sampleR(lx, y, lz);
}

export function sampleLightGFromGrid(grid: ChunkLightGrid, lx: number, y: number, lz: number): number {
  return grid.sampleG(lx, y, lz);
}

export function sampleLightBFromGrid(grid: ChunkLightGrid, lx: number, y: number, lz: number): number {
  return grid.sampleB(lx, y, lz);
}

export function sampleSkyFromGrid(grid: ChunkLightGrid, lx: number, y: number, lz: number): number {
  return grid.sampleSky(lx, y, lz);
}

/**
 * Samples local block light level (0..15) at a world coordinate by checking nearby emissive
 * blocks within Manhattan radius 8 (used for hostile mob spawn prevention near lit bases).
 * Short-circuits immediately if maximum light (15) is reached.
 */
export function sampleWorldBlockLight(world: VoxelWorld, wx: number, wy: number, wz: number): number {
  let maxLight = 0;
  const r = 8;
  for (let dy = -4; dy <= 4; dy++) {
    const y = wy + dy;
    if (y < 0 || y >= CHUNK_HEIGHT) continue;
    const ady = dy < 0 ? -dy : dy;
    for (let dz = -r; dz <= r; dz++) {
      const adz = dz < 0 ? -dz : dz;
      const yzDist = ady + adz;
      if (yzDist > 14) continue;
      for (let dx = -r; dx <= r; dx++) {
        const dist = yzDist + (dx < 0 ? -dx : dx);
        if (dist > 14) continue;
        if (MAX_BLOCK_LIGHT - dist <= maxLight) continue;
        const em = BLOCK_EMISSION_LUT[world.getBlock(wx + dx, y, wz + dz)];
        if (em > dist) {
          const attenuated = em - dist;
          if (attenuated > maxLight) {
            maxLight = attenuated;
            if (maxLight >= MAX_BLOCK_LIGHT) return MAX_BLOCK_LIGHT;
          }
        }
      }
    }
  }
  return maxLight;
}

/**
 * Returns true when a world coordinate is dark enough for hostile mobs to spawn.
 */
export function canHostileSpawnAtLight(blockLight: number): boolean {
  return blockLight <= HOSTILE_SPAWN_MAX_LIGHT;
}

/**
 * Authentic Minecraft Java Edition 4-neighbor smooth corner light interpolation.
 * Averages light across `(center, side1, side2, diagonal)` while excluding solid occluders.
 * If both adjacent side blocks are opaque, light cannot leak diagonally through the corner.
 */
export function computeSmoothCornerLight(
  center: number,
  side1: number,
  side2: number,
  diag: number,
  side1Opaque: number,
  side2Opaque: number,
  diagOpaque: number,
): number {
  let sum = center;
  let count = 1;
  if (side1Opaque === 0) {
    sum += side1;
    count++;
  }
  if (side2Opaque === 0) {
    sum += side2;
    count++;
  }
  if ((side1Opaque === 0 || side2Opaque === 0) && diagOpaque === 0) {
    sum += diag;
    count++;
  }
  return sum / count;
}

/**
 * Returns true when a quad's triangulation diagonal should be flipped to avoid
 * anisotropic interpolation artifacts across AO and smooth lighting gradients.
 */
export function shouldFlipQuadDiagonal(l0: number, l1: number, l2: number, l3: number): boolean {
  return l0 + l2 < l1 + l3;
}

/**
 * Zero-allocation in-place RGB Colored block-light tinting onto `rgb[0..2]`.
 */
export function applyColoredBlockLightTintInto(
  rgb: Float32Array,
  lightR: number,
  lightG: number,
  lightB: number,
): void {
  if (lightR <= 0.01 && lightG <= 0.01 && lightB <= 0.01) return;
  const invMax = 1 / MAX_BLOCK_LIGHT;
  const tr = lightR >= MAX_BLOCK_LIGHT ? 1 : lightR <= 0 ? 0 : lightR * invMax;
  const tg = lightG >= MAX_BLOCK_LIGHT ? 1 : lightG <= 0 ? 0 : lightG * invMax;
  const tb = lightB >= MAX_BLOCK_LIGHT ? 1 : lightB <= 0 ? 0 : lightB * invMax;
  const gr = tr * tr * 0.62 + tr * 0.16;
  const gg = tg * tg * 0.62 + tg * 0.16;
  const gb = tb * tb * 0.62 + tb * 0.16;
  const nr = rgb[0] + gr * 0.60;
  const ng = rgb[1] + gg * 0.56;
  const nb = rgb[2] + gb * 0.56;
  rgb[0] = nr > 1.46 ? 1.46 : nr;
  rgb[1] = ng > 1.42 ? 1.42 : ng;
  rgb[2] = nb > 1.44 ? 1.44 : nb;
}

/**
 * Pure tuple variant of `applyColoredBlockLightTintInto`.
 */
export function applyColoredBlockLightTint(
  r: number,
  g: number,
  b: number,
  lightR: number,
  lightG: number,
  lightB: number,
): [number, number, number] {
  if (lightR <= 0.01 && lightG <= 0.01 && lightB <= 0.01) return [r, g, b];
  const invMax = 1 / MAX_BLOCK_LIGHT;
  const tr = lightR >= MAX_BLOCK_LIGHT ? 1 : lightR <= 0 ? 0 : lightR * invMax;
  const tg = lightG >= MAX_BLOCK_LIGHT ? 1 : lightG <= 0 ? 0 : lightG * invMax;
  const tb = lightB >= MAX_BLOCK_LIGHT ? 1 : lightB <= 0 ? 0 : lightB * invMax;
  const gr = tr * tr * 0.62 + tr * 0.16;
  const gg = tg * tg * 0.62 + tg * 0.16;
  const gb = tb * tb * 0.62 + tb * 0.16;
  const nr = r + gr * 0.60;
  const ng = g + gg * 0.56;
  const nb = b + gb * 0.56;
  return [
    nr > 1.46 ? 1.46 : nr,
    ng > 1.42 ? 1.42 : ng,
    nb > 1.44 ? 1.44 : nb,
  ];
}

/**
 * Zero-allocation in-place warm blackbody torch/lantern/lava block-light tinting onto `rgb[0..2]`.
 */
export function applyBlockLightTintInto(rgb: Float32Array, blockLight: number): void {
  if (blockLight <= 0) return;
  const t = blockLight >= MAX_BLOCK_LIGHT ? 1 : blockLight * (1 / MAX_BLOCK_LIGHT);
  const glow = t * t * 0.64 + t * 0.17;
  const nr = rgb[0] + glow * 0.58;
  const ng = rgb[1] + glow * 0.40;
  const nb = rgb[2] + glow * 0.16;
  rgb[0] = nr > 1.44 ? 1.44 : nr;
  rgb[1] = ng > 1.36 ? 1.36 : ng;
  rgb[2] = nb > 1.24 ? 1.24 : nb;
}

/**
 * Blends warm blackbody torch/lantern/glowstone/lava block light onto a voxel vertex RGB tint.
 * Matches `applyBlockLightTintInto` bit-for-bit.
 */
export function applyBlockLightTint(
  r: number,
  g: number,
  b: number,
  blockLight: number,
): [number, number, number] {
  if (blockLight <= 0) return [r, g, b];
  const t = blockLight >= MAX_BLOCK_LIGHT ? 1 : blockLight * (1 / MAX_BLOCK_LIGHT);
  const glow = t * t * 0.64 + t * 0.17;
  const nr = r + glow * 0.58;
  const ng = g + glow * 0.40;
  const nb = b + glow * 0.16;
  return [
    nr > 1.44 ? 1.44 : nr,
    ng > 1.36 ? 1.36 : ng,
    nb > 1.24 ? 1.24 : nb,
  ];
}
