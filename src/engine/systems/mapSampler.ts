import { BLOCK_MINIMAP_ABGR_LUT, BLOCK_MINIMAP_HEX_LUT, type BlockId } from '../../game/blocks';
import { type DimensionId } from '../../game/dimensions';
import { type BiomeType } from '../../game/world';

export interface MinimapData {
  gridSize: number;
  step: number;
  colors: string[];
  abgrPixels: Uint32Array;
  terrainVersion: number;
  mobs: Array<{ dx: number; dz: number; hostile: boolean }>;
  players: Array<{ dx: number; dz: number; color: string }>;
  yaw: number;
}

export interface WorldMapSample {
  size: number;
  centerX: number;
  centerZ: number;
  colors: string[];
}

export interface MinimapWorldReader {
  readonly terrainVersion: number;
  getMinimapTopBlock(wx: number, wz: number): BlockId;
}

export interface WorldMapReader {
  findHighestSolidYIfLoaded(wx: number, wz: number): number;
  getBlock(wx: number, wy: number, wz: number): BlockId;
  getBiomeAt(wx: number, wz: number): BiomeType;
}

export interface MinimapMobSnapshot {
  x: number;
  z: number;
  dead: boolean;
  dyingTimer: number;
  hostile: boolean;
}

export interface MinimapPlayerSnapshot {
  x: number;
  z: number;
  dimension: DimensionId;
  color: string;
}

/**
 * Zero-GC cached HUD minimap sampler. Recomputes the 21x21 surface grid only when
 * the player moves across integer blocks, terrain changes, or dimensions switch.
 */
export class MinimapSampler {
  private readonly gridSize: number;
  private readonly step: number;
  private readonly abgr: Uint32Array;
  private readonly colors: string[];
  private readonly mobsScratch: Array<{ dx: number; dz: number; hostile: boolean }> = [];
  private readonly playersScratch: Array<{ dx: number; dz: number; color: string }> = [];
  private lastPx = 999999;
  private lastPz = 999999;
  private lastWorldVer = -1;
  private lastDim: DimensionId | null = null;
  private terrainVersion = 0;

  constructor(gridSize = 21, step = 2) {
    this.gridSize = gridSize;
    this.step = step;
    this.abgr = new Uint32Array(gridSize * gridSize);
    this.colors = new Array(gridSize * gridSize).fill('#1d2733');
  }

  sample(
    world: MinimapWorldReader,
    dimension: DimensionId,
    playerX: number,
    playerZ: number,
    playerYaw: number,
    allMobs: readonly MinimapMobSnapshot[],
    mpPlayers: readonly MinimapPlayerSnapshot[],
  ): MinimapData {
    const half = (this.gridSize - 1) / 2;
    const px = Math.floor(playerX);
    const pz = Math.floor(playerZ);
    const worldVer = world.terrainVersion;

    if (
      px !== this.lastPx ||
      pz !== this.lastPz ||
      worldVer !== this.lastWorldVer ||
      dimension !== this.lastDim
    ) {
      this.lastPx = px;
      this.lastPz = pz;
      this.lastWorldVer = worldVer;
      this.lastDim = dimension;
      this.terrainVersion++;

      let idx = 0;
      for (let gz = -half; gz <= half; gz++) {
        const wz = pz + gz * this.step;
        for (let gx = -half; gx <= half; gx++) {
          const wx = px + gx * this.step;
          const id = world.getMinimapTopBlock(wx, wz);
          this.abgr[idx] = BLOCK_MINIMAP_ABGR_LUT[id];
          this.colors[idx] = BLOCK_MINIMAP_HEX_LUT[id];
          idx++;
        }
      }
    }

    const maxRange = half * this.step;
    const mobs = this.mobsScratch;
    mobs.length = 0;
    for (let i = 0; i < allMobs.length; i++) {
      const m = allMobs[i];
      if (m.dead || m.dyingTimer > 0) continue;
      const dx = m.x - playerX;
      const dz = m.z - playerZ;
      if (dx >= -maxRange && dx <= maxRange && dz >= -maxRange && dz <= maxRange) {
        mobs.push({ dx: dx / maxRange, dz: dz / maxRange, hostile: m.hostile });
      }
    }

    const players = this.playersScratch;
    players.length = 0;
    for (let i = 0; i < mpPlayers.length; i++) {
      const p = mpPlayers[i];
      if (p.dimension !== dimension) continue;
      const dx = p.x - playerX;
      const dz = p.z - playerZ;
      if (dx >= -maxRange && dx <= maxRange && dz >= -maxRange && dz <= maxRange) {
        players.push({ dx: dx / maxRange, dz: dz / maxRange, color: p.color });
      }
    }

    return {
      gridSize: this.gridSize,
      step: this.step,
      colors: this.colors,
      abgrPixels: this.abgr,
      terrainVersion: this.terrainVersion,
      mobs,
      players,
      yaw: playerYaw,
    };
  }
}

/**
 * Samples a square grid of surface colors around the player for the fullscreen interactive World Map.
 */
export function sampleWorldMapGrid(
  world: WorldMapReader,
  playerX: number,
  playerZ: number,
  radius = 56,
  step = 2,
): WorldMapSample {
  const cells = Math.floor((radius * 2) / step) + 1;
  const cx0 = Math.round(playerX);
  const cz0 = Math.round(playerZ);
  const colors: string[] = new Array(cells * cells);
  let idx = 0;
  for (let gz = 0; gz < cells; gz++) {
    const wz = cz0 - radius + gz * step;
    for (let gx = 0; gx < cells; gx++) {
      const wx = cx0 - radius + gx * step;
      const topY = world.findHighestSolidYIfLoaded(wx, wz);
      if (topY > 0) {
        const id = world.getBlock(wx, topY, wz);
        colors[idx++] = BLOCK_MINIMAP_HEX_LUT[id] ?? '#475569';
      } else {
        const biome = world.getBiomeAt(wx, wz);
        colors[idx++] =
          biome === 'Desert'
            ? '#c2b280'
            : biome === 'Snowy Peaks'
              ? '#cbd5e1'
              : biome === 'Swamp'
                ? '#3f5e45'
                : biome === 'Oak Forest' || biome === 'Birch Forest' || biome === 'Taiga'
                  ? '#2f6a39'
                  : '#4b8340';
      }
    }
  }
  return { size: cells, centerX: cx0, centerZ: cz0, colors };
}
