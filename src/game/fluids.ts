import { BlockId, isBlockSolid } from './blocks';
import type { DimensionId } from './dimensions';
import { packBlockKey, unpackBlockKey, type UnpackedCoord } from './perfOptimizer';

export const WATER_SOURCE_LEVEL = 8;
export const FLUID_FALLING_LEVEL = 9;
export const WATER_MAX_SPREAD = 7;
export const LAVA_MAX_SPREAD_OVERWORLD = 3;
export const LAVA_MAX_SPREAD_NETHER = 6;

export interface FluidWorldAdapter {
  dimension: DimensionId;
  getBlock(x: number, y: number, z: number): BlockId;
  setBlock(x: number, y: number, z: number, id: BlockId): boolean;
}

export interface FluidChangeEvent {
  x: number;
  y: number;
  z: number;
  id: BlockId;
}

export interface FluidReactionEvent {
  x: number;
  y: number;
  z: number;
  result: BlockId;
}

export interface FluidTickResult {
  changed: FluidChangeEvent[];
  reactions: FluidReactionEvent[];
  washedDrops: FluidChangeEvent[];
}

const HORIZONTAL_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const NEIGHBOR_6: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export function fluidKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function parseFluidKey(key: string): [number, number, number] {
  const parts = key.split(',');
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
}

export function isLiquidBlock(id: BlockId): boolean {
  return id === BlockId.Water || id === BlockId.Lava;
}

export function isFluidReplaceable(id: BlockId): boolean {
  return (
    id === BlockId.Air ||
    id === BlockId.TallGrass ||
    id === BlockId.FlowerRed ||
    id === BlockId.FlowerYellow ||
    id === BlockId.Torch ||
    id === BlockId.RedstoneDust ||
    id === BlockId.RedstoneTorch ||
    id === BlockId.WheatStage0 ||
    id === BlockId.WheatStage1 ||
    id === BlockId.WheatStage2 ||
    id === BlockId.Cobweb ||
    id === BlockId.GlowVines
  );
}

export function getWashedDropId(id: BlockId): BlockId | null {
  switch (id) {
    case BlockId.Torch:
      return BlockId.Torch;
    case BlockId.RedstoneDust:
      return BlockId.RedstoneDust;
    case BlockId.RedstoneTorch:
      return BlockId.RedstoneTorch;
    case BlockId.FlowerRed:
      return BlockId.FlowerRed;
    case BlockId.FlowerYellow:
      return BlockId.FlowerYellow;
    case BlockId.WheatStage0:
    case BlockId.WheatStage1:
      return BlockId.WheatSeeds;
    case BlockId.WheatStage2:
      return BlockId.Wheat;
    default:
      return null;
  }
}

/**
 * Sparse cellular-automata fluid simulator supporting:
 * - Natural waterfalls & lavafalls cascading down cliffs
 * - Distance-limited horizontal flow (7 blocks for Water, 3 for Overworld Lava, 6 for Nether Lava)
 * - Smart slope-seeking flow toward nearby drop-offs
 * - Drainage & evaporation when a source block is scooped or sealed off
 * - Infinite water source formation (2+ horizontal water sources over solid ground)
 * - Automatic Cobblestone / Obsidian / Stone generation when Water meets Lava
 * - Directional current vectors that push players and dropped items downstream
 */
const ZERO_FLOW = Object.freeze({ vx: 0, vy: 0, vz: 0 });
const FLUID_UNPACK: UnpackedCoord = { x: 0, y: 0, z: 0 };

export class FluidSimulation {
  private readonly levels = new Map<number, number>();
  private readonly waterQueue = new Set<number>();
  private readonly lavaQueue = new Set<number>();
  private readonly batchScratch: number[] = [];

  clear(): void {
    this.levels.clear();
    this.waterQueue.clear();
    this.lavaQueue.clear();
  }

  hasPendingUpdates(): boolean {
    return this.waterQueue.size > 0 || this.lavaQueue.size > 0;
  }

  /**
   * Returns true only when this chunk (or its 1-block border) contains player-created
   * dynamic flowing fluid cells; O(1) false when no dynamic fluids exist so Rust WASM runs natively.
   */
  hasDynamicFluidInChunk(cx: number, cz: number): boolean {
    if (this.levels.size === 0) return false;
    const minX = cx * 16 - 1;
    const maxX = cx * 16 + 16;
    const minZ = cz * 16 - 1;
    const maxZ = cz * 16 + 16;
    for (const key of this.levels.keys()) {
      unpackBlockKey(key, FLUID_UNPACK);
      if (
        FLUID_UNPACK.x >= minX &&
        FLUID_UNPACK.x <= maxX &&
        FLUID_UNPACK.z >= minZ &&
        FLUID_UNPACK.z <= maxZ
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Returns 0 if not liquid, 1..7 for flowing horizontal level, 8 for source, 9 for falling waterfall column.
   * Untracked world liquid blocks (e.g. ocean / lava lake) default to source level 8.
   */
  getLevel(world: FluidWorldAdapter, x: number, y: number, z: number): number {
    const id = world.getBlock(x, y, z);
    if (!isLiquidBlock(id)) return 0;
    return this.levels.get(packBlockKey(x, y, z)) ?? WATER_SOURCE_LEVEL;
  }

  isSource(world: FluidWorldAdapter, x: number, y: number, z: number): boolean {
    const id = world.getBlock(x, y, z);
    if (!isLiquidBlock(id)) return false;
    return (this.levels.get(packBlockKey(x, y, z)) ?? WATER_SOURCE_LEVEL) === WATER_SOURCE_LEVEL;
  }

  /**
   * Normalized 0..1 fluid block top height for sloped/cascading liquid meshing.
   */
  getVisualHeight(world: FluidWorldAdapter, x: number, y: number, z: number): number {
    const id = world.getBlock(x, y, z);
    if (!isLiquidBlock(id)) return 0;
    const lvl = this.levels.get(packBlockKey(x, y, z)) ?? WATER_SOURCE_LEVEL;
    if (lvl >= FLUID_FALLING_LEVEL) return 1.0;
    if (lvl === WATER_SOURCE_LEVEL) return 0.88;
    const maxSpread =
      id === BlockId.Water
        ? WATER_MAX_SPREAD
        : world.dimension === 'nether'
          ? LAVA_MAX_SPREAD_NETHER
          : LAVA_MAX_SPREAD_OVERWORLD;
    const frac = Math.max(0.12, Math.min(1, lvl / Math.max(1, maxSpread)));
    return 0.16 + frac * 0.66;
  }

  /**
   * Places a fresh liquid source block (e.g., from WaterBucket or LavaBucket) and queues immediate flow.
   */
  placeSource(world: FluidWorldAdapter, x: number, y: number, z: number, liquidId: BlockId.Water | BlockId.Lava): void {
    if (y <= 1 || y >= 62) return;
    world.setBlock(x, y, z, liquidId);
    this.levels.delete(packBlockKey(x, y, z)); // absence in sparse map = source level 8
    this.enqueueNeighborhood(world, x, y, z);
  }

  /**
   * Called whenever ANY block is placed, broken, pushed by a piston, or scooped.
   * Wakes up nearby fluids so dams break, water drains, or cobblestone generators immediately regenerate.
   */
  onBlockChanged(world: FluidWorldAdapter, x: number, y: number, z: number): void {
    const id = world.getBlock(x, y, z);
    if (!isLiquidBlock(id)) {
      this.levels.delete(packBlockKey(x, y, z));
    }
    this.enqueueNeighborhood(world, x, y, z);
  }

  private enqueueNeighborhood(world: FluidWorldAdapter, x: number, y: number, z: number): void {
    const centerId = world.getBlock(x, y, z);
    if (centerId === BlockId.Water) this.waterQueue.add(packBlockKey(x, y, z));
    else if (centerId === BlockId.Lava) this.lavaQueue.add(packBlockKey(x, y, z));

    for (let i = 0; i < 6; i++) {
      const dir = NEIGHBOR_6[i];
      const nx = x + dir[0];
      const ny = y + dir[1];
      const nz = z + dir[2];
      const nid = world.getBlock(nx, ny, nz);
      if (nid === BlockId.Water) this.waterQueue.add(packBlockKey(nx, ny, nz));
      else if (nid === BlockId.Lava) this.lavaQueue.add(packBlockKey(nx, ny, nz));
    }
  }

  stepWater(world: FluidWorldAdapter, maxUpdates = 48): FluidTickResult {
    return this.stepLiquidType(world, BlockId.Water, this.waterQueue, maxUpdates);
  }

  stepLava(world: FluidWorldAdapter, maxUpdates = 24): FluidTickResult {
    return this.stepLiquidType(world, BlockId.Lava, this.lavaQueue, maxUpdates);
  }

  private stepLiquidType(
    world: FluidWorldAdapter,
    liquidId: BlockId.Water | BlockId.Lava,
    queue: Set<number>,
    maxUpdates: number,
  ): FluidTickResult {
    const result: FluidTickResult = { changed: [], reactions: [], washedDrops: [] };
    if (queue.size === 0) return result;

    const maxSpread =
      liquidId === BlockId.Water
        ? WATER_MAX_SPREAD
        : world.dimension === 'nether'
          ? LAVA_MAX_SPREAD_NETHER
          : LAVA_MAX_SPREAD_OVERWORLD;
    const otherLiquid = liquidId === BlockId.Water ? BlockId.Lava : BlockId.Water;

    // Drain a deterministic batch snapshot using reusable scratch array
    const batch = this.batchScratch;
    batch.length = 0;
    for (const key of queue) {
      batch.push(key);
      if (batch.length >= maxUpdates) break;
    }
    for (let i = 0; i < batch.length; i++) {
      queue.delete(batch[i]);
    }

    for (let i = 0; i < batch.length; i++) {
      const key = batch[i];
      unpackBlockKey(key, FLUID_UNPACK);
      const x = FLUID_UNPACK.x;
      const y = FLUID_UNPACK.y;
      const z = FLUID_UNPACK.z;
      if (y <= 1 || y >= 62) continue;

      const curId = world.getBlock(x, y, z);
      if (curId !== liquidId) {
        this.levels.delete(key);
        continue;
      }

      // 1. Check immediate horizontal/vertical contact with the opposite liquid for Cobblestone / Obsidian / Stone!
      if (this.resolveAdjacentReactions(world, x, y, z, liquidId, otherLiquid, result)) {
        // If this cell itself hardened into Stone/Cobblestone/Obsidian, wake neighbors and stop
        if (world.getBlock(x, y, z) !== liquidId) {
          this.levels.delete(key);
          this.enqueueNeighborhood(world, x, y, z);
          continue;
        }
      }

      let curLevel = this.levels.get(key) ?? WATER_SOURCE_LEVEL;

      // 2. If non-source, validate parent support & check Infinite Water Source rule
      if (curLevel !== WATER_SOURCE_LEVEL) {
        const aboveId = world.getBlock(x, y + 1, z);
        let expectedLevel = 0;

        if (aboveId === liquidId) {
          expectedLevel = FLUID_FALLING_LEVEL;
        } else {
          let maxNeighbor = 0;
          let adjacentSources = 0;
          for (const [dx, dz] of HORIZONTAL_DIRS) {
            const nid = world.getBlock(x + dx, y, z + dz);
            if (nid !== liquidId) continue;
            const nLvl = this.levels.get(packBlockKey(x + dx, y, z + dz)) ?? WATER_SOURCE_LEVEL;
            if (nLvl === WATER_SOURCE_LEVEL) {
              adjacentSources++;
              maxNeighbor = Math.max(maxNeighbor, maxSpread + 1);
            } else if (nLvl === FLUID_FALLING_LEVEL) {
              maxNeighbor = Math.max(maxNeighbor, maxSpread + 1);
            } else {
              maxNeighbor = Math.max(maxNeighbor, nLvl);
            }
          }

          // Classic Infinite Water Source: 2+ horizontal water sources above a solid block or water
          const belowId = world.getBlock(x, y - 1, z);
          if (
            liquidId === BlockId.Water &&
            adjacentSources >= 2 &&
            (isBlockSolid(belowId) || belowId === BlockId.Water)
          ) {
            expectedLevel = WATER_SOURCE_LEVEL;
          } else if (maxNeighbor > 1) {
            expectedLevel = Math.min(maxSpread, maxNeighbor - 1);
          } else {
            expectedLevel = 0;
          }
        }

        if (expectedLevel !== curLevel) {
          if (expectedLevel <= 0) {
            // Drain / evaporate back to Air
            world.setBlock(x, y, z, BlockId.Air);
            this.levels.delete(key);
            result.changed.push({ x, y, z, id: BlockId.Air });
            this.enqueueNeighborhood(world, x, y, z);
            continue;
          } else {
            curLevel = expectedLevel;
            if (curLevel === WATER_SOURCE_LEVEL) {
              this.levels.delete(key);
            } else {
              this.levels.set(key, curLevel);
            }
            result.changed.push({ x, y, z, id: liquidId });
            this.enqueueNeighborhood(world, x, y, z);
          }
        }
      }

      // 3. Flow straight downward (Waterfall / Lavafall)
      const belowId = world.getBlock(x, y - 1, z);
      if (y > 2 && belowId === otherLiquid) {
        // Liquid pouring directly onto opposite liquid from above
        const belowKey = packBlockKey(x, y - 1, z);
        const belowLvl = this.levels.get(belowKey) ?? WATER_SOURCE_LEVEL;
        const hardened =
          liquidId === BlockId.Water
            ? belowLvl === WATER_SOURCE_LEVEL
              ? BlockId.Obsidian
              : BlockId.Stone
            : BlockId.Cobblestone;
        world.setBlock(x, y - 1, z, hardened);
        this.levels.delete(belowKey);
        result.changed.push({ x, y: y - 1, z, id: hardened });
        result.reactions.push({ x, y: y - 1, z, result: hardened });
        this.enqueueNeighborhood(world, x, y - 1, z);
        continue;
      }

      if (y > 2 && (isFluidReplaceable(belowId) || belowId === liquidId)) {
        if (belowId !== liquidId) {
          const drop = getWashedDropId(belowId);
          if (drop !== null) result.washedDrops.push({ x, y: y - 1, z, id: drop });
          world.setBlock(x, y - 1, z, liquidId);
          this.levels.set(packBlockKey(x, y - 1, z), FLUID_FALLING_LEVEL);
          result.changed.push({ x, y: y - 1, z, id: liquidId });
          this.enqueueNeighborhood(world, x, y - 1, z);
        } else {
          // Ensure non-source cell directly under fluid becomes falling level
          const belowKey = packBlockKey(x, y - 1, z);
          const belowLvl = this.levels.get(belowKey) ?? WATER_SOURCE_LEVEL;
          if (belowLvl !== WATER_SOURCE_LEVEL && belowLvl !== FLUID_FALLING_LEVEL) {
            this.levels.set(belowKey, FLUID_FALLING_LEVEL);
            queue.add(belowKey);
          }
        }
        // Flowing non-source columns don't fan out mid-air while falling; sources DO fan out!
        if (curLevel !== WATER_SOURCE_LEVEL) {
          continue;
        }
      }

      // 4. Horizontal spreading across terrain
      const nextHorizLevel =
        curLevel === WATER_SOURCE_LEVEL || curLevel === FLUID_FALLING_LEVEL ? maxSpread : curLevel - 1;
      if (nextHorizLevel < 1) continue;

      const preferredDirs = this.findBestSlopeDirections(world, x, y, z, liquidId);

      for (const [dx, dz] of preferredDirs) {
        const nx = x + dx;
        const nz = z + dz;
        const nid = world.getBlock(nx, y, nz);
        const nKey = packBlockKey(nx, y, nz);

        if (nid === otherLiquid) {
          // Flowing Lava into Water -> Cobblestone; Water into Lava source -> Obsidian; Water into flowing Lava -> Cobblestone
          const nLvl = this.levels.get(nKey) ?? WATER_SOURCE_LEVEL;
          const hardened =
            liquidId === BlockId.Lava
              ? curLevel === WATER_SOURCE_LEVEL
                ? BlockId.Obsidian
                : BlockId.Cobblestone
              : nLvl === WATER_SOURCE_LEVEL
                ? BlockId.Obsidian
                : BlockId.Cobblestone;
          world.setBlock(nx, y, nz, hardened);
          this.levels.delete(nKey);
          result.changed.push({ x: nx, y, z: nz, id: hardened });
          result.reactions.push({ x: nx, y, z: nz, result: hardened });
          this.enqueueNeighborhood(world, nx, y, nz);
          continue;
        }

        if (isFluidReplaceable(nid)) {
          const drop = getWashedDropId(nid);
          if (drop !== null) result.washedDrops.push({ x: nx, y, z: nz, id: drop });
          world.setBlock(nx, y, nz, liquidId);
          this.levels.set(nKey, nextHorizLevel);
          result.changed.push({ x: nx, y, z: nz, id: liquidId });
          this.enqueueNeighborhood(world, nx, y, nz);
        } else if (nid === liquidId) {
          const existingLvl = this.levels.get(nKey) ?? WATER_SOURCE_LEVEL;
          if (existingLvl < nextHorizLevel) {
            this.levels.set(nKey, nextHorizLevel);
            result.changed.push({ x: nx, y, z: nz, id: liquidId });
            queue.add(nKey);
          }
        }
      }
    }

    return result;
  }

  /**
   * Resolves immediate contact reactions when a liquid cell is already touching the opposite liquid.
   */
  private resolveAdjacentReactions(
    world: FluidWorldAdapter,
    x: number,
    y: number,
    z: number,
    liquidId: BlockId.Water | BlockId.Lava,
    otherLiquid: BlockId.Water | BlockId.Lava,
    result: FluidTickResult,
  ): boolean {
    if (liquidId !== BlockId.Lava) return false;
    const centerKey = packBlockKey(x, y, z);
    const lavaLevel = this.levels.get(centerKey) ?? WATER_SOURCE_LEVEL;
    for (const [dx, dy, dz] of NEIGHBOR_6) {
      if (dy < 0) continue; // water below is handled separately
      if (world.getBlock(x + dx, y + dy, z + dz) === otherLiquid) {
        const hardened = lavaLevel === WATER_SOURCE_LEVEL ? BlockId.Obsidian : BlockId.Cobblestone;
        world.setBlock(x, y, z, hardened);
        this.levels.delete(centerKey);
        result.changed.push({ x, y, z, id: hardened });
        result.reactions.push({ x, y, z, result: hardened });
        return true;
      }
    }
    return false;
  }

  /**
   * Classic Minecraft slope-seeking heuristic: checks up to 3 blocks away for a drop-off
   * so streams naturally funnel toward cliffs & channels instead of blindly spreading uphill.
   */
  private findBestSlopeDirections(
    world: FluidWorldAdapter,
    x: number,
    y: number,
    z: number,
    liquidId: BlockId.Water | BlockId.Lava,
  ): Array<readonly [number, number]> {
    let bestDist = 4;
    const dirScores: Array<{ dir: readonly [number, number]; dist: number }> = [];

    for (const dir of HORIZONTAL_DIRS) {
      const [dx, dz] = dir;
      const nx = x + dx;
      const nz = z + dz;
      const nid = world.getBlock(nx, y, nz);
      if (!isFluidReplaceable(nid) && nid !== liquidId && nid !== (liquidId === BlockId.Water ? BlockId.Lava : BlockId.Water)) {
        continue;
      }

      let dist = 4;
      for (let step = 1; step <= 3; step++) {
        const sx = x + dx * step;
        const sz = z + dz * step;
        const sid = world.getBlock(sx, y, sz);
        if (step > 1 && !isFluidReplaceable(sid) && sid !== liquidId) break;
        const below = world.getBlock(sx, y - 1, sz);
        if (isFluidReplaceable(below) || below === liquidId) {
          dist = step;
          break;
        }
      }

      if (dist < bestDist) bestDist = dist;
      dirScores.push({ dir, dist });
    }

    if (bestDist < 4) {
      return dirScores.filter((d) => d.dist === bestDist).map((d) => d.dir);
    }
    return dirScores.map((d) => d.dir);
  }

  /**
   * Computes the smooth horizontal & vertical current velocity vector (m/s) at world position (px, py, pz)
   * from surrounding fluid level gradients. Pushes players and dropped loot downstream!
   */
  computeFlowVector(world: FluidWorldAdapter, px: number, py: number, pz: number): { vx: number; vy: number; vz: number } {
    const bx = Math.floor(px);
    const by = Math.floor(py);
    const bz = Math.floor(pz);
    const id = world.getBlock(bx, by, bz);
    if (!isLiquidBlock(id)) return ZERO_FLOW;
    // Fast-path: still natural ocean/lake water with no active dynamic flowing cells nearby
    if (this.levels.size === 0 && id === BlockId.Water) {
      const n1 = world.getBlock(bx + 1, by, bz);
      const n2 = world.getBlock(bx - 1, by, bz);
      const n3 = world.getBlock(bx, by, bz + 1);
      const n4 = world.getBlock(bx, by, bz - 1);
      if (n1 === id && n2 === id && n3 === id && n4 === id) return ZERO_FLOW;
    }

    const curLvl = this.getLevel(world, bx, by, bz);
    const curEff = curLvl >= WATER_SOURCE_LEVEL ? 8 : curLvl;

    let gx = 0;
    let gz = 0;
    for (const [dx, dz] of HORIZONTAL_DIRS) {
      const nid = world.getBlock(bx + dx, by, bz + dz);
      if (nid === id) {
        const nLvl = this.getLevel(world, bx + dx, by, bz + dz);
        const nEff = nLvl >= WATER_SOURCE_LEVEL ? 8 : nLvl;
        // Flow points from higher level toward lower level
        const diff = curEff - nEff;
        if (diff !== 0) {
          gx += dx * diff;
          gz += dz * diff;
        }
      } else if (isFluidReplaceable(nid)) {
        // Slight pull toward open waterfall edge
        const belowEdge = world.getBlock(bx + dx, by - 1, bz + dz);
        if (isFluidReplaceable(belowEdge) || belowEdge === id) {
          gx += dx * 1.5;
          gz += dz * 1.5;
        }
      }
    }

    const strength = id === BlockId.Water ? 2.65 : 1.05;
    const len = Math.hypot(gx, gz);
    const vx = len > 0.01 ? (gx / len) * strength : 0;
    const vz = len > 0.01 ? (gz / len) * strength : 0;
    const vy = curLvl === FLUID_FALLING_LEVEL ? (id === BlockId.Water ? -1.4 : -0.75) : 0;
    return { vx, vy, vz };
  }
}
