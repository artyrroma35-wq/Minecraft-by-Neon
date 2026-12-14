import {
  BFLAG_MINIMAP_SKIP,
  BLOCK_EMISSION_LUT,
  BLOCK_FLAGS_LUT,
  BLOCK_SOLID_LUT,
  BlockId,
  isBlockSolid,
} from './blocks';
import type { DimensionId } from './dimensions';
export type { DimensionId } from './dimensions';
import {
  computeEndPillarPositions,
  END_ARRIVAL_Z,
  END_ISLAND_BASE_Y,
  END_ISLAND_RADIUS,
  STRONGHOLD_PORTAL_X,
  STRONGHOLD_PORTAL_Z,
} from './endDimension';
import {
  computeGeoSurfaceHeight,
  rasterizeRouteBlocks,
  sampleGeoElevationMeters,
  type GeoWorldPlace,
  type GeoWorldProfile,
} from './geoWorld';
import { fastChunkKey } from './graphicsMath';
import { SeededNoise } from './noise';
import { packBlockKey, unpackBlockKey, type UnpackedCoord } from './perfOptimizer';
import {
  applyAmplifiedRelief,
  computeNeoArchipelagoHeight,
  computeSkyblockColumnBounds,
  getSkyblockIslandForColumn,
  getSuperflatBlockAtY,
  normalizeWorldPreset,
  SKYBLOCK_SPAWN_ISLAND_Y,
  SUPERFLAT_SURFACE_Y,
  type WorldPresetId,
} from './worldPresets';

export const CHUNK_SIZE = 16;
export const CHUNK_HEIGHT = 64;
export const SEA_LEVEL = 22;
export const NETHER_LAVA_LEVEL = 15;

export type BiomeType =
  | 'Plains'
  | 'Oak Forest'
  | 'Birch Forest'
  | 'Taiga'
  | 'Swamp'
  | 'Desert'
  | 'Snowy Peaks'
  | 'Nether Wastes'
  | 'Soul Valley'
  | 'Nether Fortress'
  | 'The End';

export interface ChunkData {
  cx: number;
  cz: number;
  blocks: Uint8Array;
  dirty: boolean;
  /** Highest Y slice containing any non-air block (lets mesher skip empty sky layers). */
  maxNonAirY: number;
  /** O(1) per-column (lz*16 + lx) highest solid block Y for fast spawn, rain roof, & physics. */
  heightMap: Uint8Array;
  /** O(1) per-column (lz*16 + lx) top visible block ID for instant zero-scan minimap blitting. */
  minimapBlockId: Uint8Array;
  /** 64-bit Y-layer occupancy bitmask (lo = Y 0..31, hi = Y 32..63) so mesher skips empty slices. */
  nonEmptySliceLo: number;
  nonEmptySliceHi: number;
  /** True when the player or simulation has modified blocks inside this chunk (protects from LRU eviction). */
  hasPlayerMods: boolean;
  /** Monotonic access stamp for distant-chunk LRU eviction. */
  lastAccessTick: number;
  /** Lowest & highest Y layer containing any light-emitting block (CHUNK_HEIGHT / -1 when none). */
  minEmissiveY: number;
  maxEmissiveY: number;
}

export interface WorldModification {
  x: number;
  y: number;
  z: number;
  id: BlockId;
}

// Reusable zero-GC scratch buffers for Overworld chunk generation & key unpacking
const GEN_HEIGHTS = new Int16Array(CHUNK_SIZE * CHUNK_SIZE);
const GEN_BIOMES: BiomeType[] = new Array(CHUNK_SIZE * CHUNK_SIZE);
const UNPACK_SCRATCH: UnpackedCoord = { x: 0, y: 0, z: 0 };

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function blockIndex(lx: number, y: number, lz: number): number {
  return (y << 8) | (lz << 4) | lx;
}

export function worldToChunk(v: number): number {
  return Math.floor(v) >> 4;
}

export function worldToLocal(v: number): number {
  return Math.floor(v) & 15;
}

export class VoxelWorld {
  readonly seed: string;
  readonly dimension: DimensionId;
  readonly worldPreset: WorldPresetId;
  readonly geoProfile?: GeoWorldProfile;
  private readonly geoRoadSet: Set<number>;
  private readonly geoLampSet: Set<number>;
  private readonly noise: SeededNoise;
  private readonly biomeNoise: SeededNoise;
  private readonly caveNoise: SeededNoise;
  private readonly detailNoise: SeededNoise;
  private readonly chunks = new Map<number, ChunkData>();
  private readonly modifications = new Map<number, BlockId>();
  /** Per-chunk index of modifications so generateChunk applies mods in O(k) instead of O(all mods). */
  private readonly modsByChunk = new Map<number, Map<number, BlockId>>();

  // 16-slot direct-mapped L1 chunk lookup cache (4x4 spatial hash) eliminates Map.get across chunk borders
  private readonly cacheKeys = new Int32Array(16).fill(-1);
  private readonly cacheChunks: Array<ChunkData | undefined> = new Array(16);
  private accessClock = 0;
  /** Monotonic version incremented on every block mutation so minimap terrain cache invalidates cleanly. */
  terrainVersion = 0;

  constructor(
    seed = 'BLOCKCRAFT-42',
    dimension: DimensionId = 'overworld',
    geoProfile?: GeoWorldProfile,
    worldPreset: WorldPresetId = 'default',
  ) {
    this.seed = seed;
    this.dimension = dimension;
    this.worldPreset = dimension === 'overworld' && !geoProfile ? normalizeWorldPreset(worldPreset) : 'default';
    this.geoProfile = dimension === 'overworld' ? geoProfile : undefined;
    if (this.geoProfile) {
      const roadCells = new Set<number>();
      const lampCells = new Set<number>();
      const addPackedCoordKey = (set: Set<number>, coordStr: string) => {
        const comma = coordStr.indexOf(',');
        if (comma > 0) {
          const rx = Number(coordStr.slice(0, comma));
          const rz = Number(coordStr.slice(comma + 1));
          if (Number.isFinite(rx) && Number.isFinite(rz)) {
            set.add(fastChunkKey(rx, rz));
          }
        }
      };
      if (this.geoProfile.routePoints.length >= 2) {
        const raster = rasterizeRouteBlocks(this.geoProfile.routePoints, 1);
        for (const k of raster.roadSet) addPackedCoordKey(roadCells, k);
        for (const k of raster.lampSet) addPackedCoordKey(lampCells, k);
      }
      // Pave walkable cobblestone footpaths connecting Arrival Plaza (0,0) to nearby real-world places
      for (const place of this.geoProfile.places.slice(0, 8)) {
        const pathRaster = rasterizeRouteBlocks(
          [
            { x: 0, z: 0 },
            { x: place.x, z: place.z },
          ],
          0,
        );
        for (const k of pathRaster.roadSet) addPackedCoordKey(roadCells, k);
      }
      this.geoRoadSet = roadCells;
      this.geoLampSet = lampCells;
    } else {
      this.geoRoadSet = new Set();
      this.geoLampSet = new Set();
    }
    const dimTag = dimension === 'nether' ? ':nether' : dimension === 'end' ? ':end' : '';
    this.noise = new SeededNoise(`${seed}${dimTag}:terrain`);
    this.biomeNoise = new SeededNoise(`${seed}${dimTag}:biome`);
    this.caveNoise = new SeededNoise(`${seed}${dimTag}:cave`);
    this.detailNoise = new SeededNoise(`${seed}${dimTag}:detail`);
  }

  getBiomeAt(x: number, z: number): BiomeType {
    if (this.dimension === 'end') {
      return 'The End';
    }
    if (this.dimension === 'nether') {
      if (x >= 14 && x <= 34 && z >= -2 && z <= 18) return 'Nether Fortress';
      const soul = this.biomeNoise.fbm2D(x * 0.012, z * 0.012, 3);
      return soul > 0.14 ? 'Soul Valley' : 'Nether Wastes';
    }

    if (this.geoProfile) {
      const distGeo = Math.hypot(x, z);
      if (distGeo <= this.geoProfile.radiusBlocks + 16) {
        const elevM = sampleGeoElevationMeters(this.geoProfile, x, z);
        if (elevM >= 1900 || (this.geoProfile.baseBiome === 'Snowy Peaks' && elevM >= this.geoProfile.minElevationM + 200)) {
          return 'Snowy Peaks';
        }
        return this.geoProfile.baseBiome;
      }
    }

    // Keep the immediate spawn valley lush and welcoming (Plains / Oak Forest)
    const distOriginSq = x * x + z * z;
    const humid = this.biomeNoise.fbm2D(x * 0.0085 + 113.7, z * 0.0085 - 71.3, 3);
    if (distOriginSq < 484) {
      return humid > 0.08 ? 'Oak Forest' : 'Plains';
    }

    const ridge = this.noise.fbm2D(x * 0.012 + 40, z * 0.012 - 20, 3);
    if (ridge > 0.27) return 'Snowy Peaks';
    const temp = this.biomeNoise.fbm2D(x * 0.0085, z * 0.0085, 3);
    if (temp < -0.14) return 'Taiga';
    if (temp > 0.16 && humid < -0.02) return 'Desert';
    if (humid > 0.22 && ridge < 0.05) return 'Swamp';
    if (humid > 0.12) return 'Birch Forest';
    if (humid > -0.03) return 'Oak Forest';
    return 'Plains';
  }

  getSurfaceHeightAt(x: number, z: number, knownBiome?: BiomeType): number {
    if (this.dimension === 'end') {
      const distSq = x * x + z * z;
      if (distSq > (END_ISLAND_RADIUS + 6) * (END_ISLAND_RADIUS + 6)) return 0;
      const dist = Math.sqrt(distSq);
      const edgeWarp = this.noise.fbm2D(x * 0.05, z * 0.05, 2) * 4.5;
      if (dist > END_ISLAND_RADIUS + edgeWarp) return 0;
      const dome = Math.cos((dist / (END_ISLAND_RADIUS + 5)) * (Math.PI * 0.5));
      const detail = this.noise.fbm2D(x * 0.04 + 19, z * 0.04 - 13, 2) * 2.2;
      return Math.max(END_ISLAND_BASE_Y - 2, Math.floor(END_ISLAND_BASE_Y + dome * 2.6 + detail));
    }
    if (this.dimension === 'nether') {
      const n1 = this.noise.fbm2D(x * 0.024, z * 0.024, 3);
      const n2 = this.noise.fbm2D(x * 0.05 + 17, z * 0.05 - 11, 2);
      let h = NETHER_LAVA_LEVEL + 5 + n1 * 12 + n2 * 4;
      // Keep a safe solid ledge near Nether origin (0, 0) and Nether Fortress (24, 8)
      const distOriginSq = x * x + z * z;
      if (distOriginSq < 100) {
        const blend = 1 - Math.sqrt(distOriginSq) * 0.1;
        h = h * (1 - blend * 0.85) + 21 * (blend * 0.85);
      }
      const dfx = x - 24;
      const dfz = z - 8;
      const distFortressSq = dfx * dfx + dfz * dfz;
      if (distFortressSq < 144) {
        const blend = 1 - Math.sqrt(distFortressSq) * (1 / 12);
        h = h * (1 - blend * 0.8) + 21 * (blend * 0.8);
      }
      return Math.max(8, Math.min(40, Math.floor(h)));
    }

    if (this.worldPreset === 'superflat') {
      return SUPERFLAT_SURFACE_Y;
    }
    if (this.worldPreset === 'skyblock') {
      const island = getSkyblockIslandForColumn(x, z);
      return island ? island.topY : 0;
    }
    if (this.worldPreset === 'neo_archipelago') {
      const islandNoise = this.noise.fbm2D(x * 0.021 + 14.3, z * 0.021 - 8.7, 4);
      const ridgeNoise = this.noise.fbm2D(x * 0.045 - 31.2, z * 0.045 + 19.6, 3);
      return computeNeoArchipelagoHeight(x, z, islandNoise, ridgeNoise, SEA_LEVEL, CHUNK_HEIGHT);
    }

    const continent = this.noise.fbm2D(x * 0.012, z * 0.012, 4);
    const hills = this.noise.fbm2D(x * 0.032 + 52.1, z * 0.032 - 31.4, 3);
    const biome = knownBiome ?? this.getBiomeAt(x, z);

    if (this.geoProfile) {
      const geoH = computeGeoSurfaceHeight(this.geoProfile, x, z);
      const dist = Math.hypot(x, z);
      const r = this.geoProfile.radiusBlocks;
      if (dist <= r - 6) {
        // Subtle organic micro-detail (except underwater or directly on flat urban plazas)
        const micro = this.geoProfile.isUrban || geoH <= SEA_LEVEL ? 0 : hills * 0.7;
        return Math.max(5, Math.min(CHUNK_HEIGHT - 8, Math.round(geoH + micro)));
      }
      if (dist < r + 24) {
        const blend = (dist - (r - 6)) / 30;
        const procH = SEA_LEVEL + 3 + continent * 11 + hills * 3.5;
        return Math.max(5, Math.min(CHUNK_HEIGHT - 8, Math.round(geoH * (1 - blend) + procH * blend)));
      }
    }

    let height = SEA_LEVEL + 3 + continent * 14 + hills * 4.5;

    if (biome === 'Snowy Peaks') {
      const peak = Math.max(0, this.noise.fbm2D(x * 0.018 + 10, z * 0.018 + 10, 3) + 0.35);
      height += peak * 22;
    } else if (biome === 'Desert') {
      height = SEA_LEVEL + 2 + continent * 7 + hills * 2.2;
    } else if (biome === 'Swamp') {
      height = SEA_LEVEL + 0.8 + continent * 3.5 + hills * 1.4;
    } else if (biome === 'Taiga') {
      height = SEA_LEVEL + 4 + continent * 12 + hills * 3.8;
    } else if (biome === 'Plains') {
      height = SEA_LEVEL + 2.5 + continent * 8.5 + hills * 2.0;
    }

    // Gentle scenic spawn meadow near (0, 0) with a lake carved nearby at (+18, -14)
    const distOriginSq = x * x + z * z;
    if (distOriginSq < 144) {
      const blend = 1 - Math.sqrt(distOriginSq) * (1 / 12);
      const meadowH = SEA_LEVEL + 4;
      height = height * (1 - blend * 0.72) + meadowH * (blend * 0.72);
    }

    const dlx = x - 16;
    const dlz = z + 14;
    const distLakeSq = dlx * dlx + dlz * dlz;
    if (distLakeSq < 121) {
      const lakeFactor = Math.cos((Math.sqrt(distLakeSq) / 11) * (Math.PI / 2));
      height -= lakeFactor * lakeFactor * 7.5;
    }

    // Scenic mountain landmark north-west of spawn (-28, -32) so spawn vista has strong silhouette
    const dmx = x + 26;
    const dmz = z + 34;
    const distMountainSq = dmx * dmx + dmz * dmz;
    if (distMountainSq < 484) {
      const mFactor = Math.cos((Math.sqrt(distMountainSq) / 22) * (Math.PI / 2));
      height += mFactor * mFactor * 19;
    }

    if (this.worldPreset === 'amplified') {
      return applyAmplifiedRelief(height, SEA_LEVEL, CHUNK_HEIGHT);
    }

    return Math.max(5, Math.min(CHUNK_HEIGHT - 8, Math.floor(height)));
  }

  getChunk(cx: number, cz: number): ChunkData {
    const slot = ((cx & 3) << 2) | (cz & 3);
    const key = fastChunkKey(cx, cz);
    if (this.cacheKeys[slot] === key) {
      const hit = this.cacheChunks[slot];
      if (hit) {
        hit.lastAccessTick = ++this.accessClock;
        return hit;
      }
    }
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = this.generateChunk(cx, cz);
      this.chunks.set(key, chunk);
    }
    chunk.lastAccessTick = ++this.accessClock;
    this.cacheKeys[slot] = key;
    this.cacheChunks[slot] = chunk;
    return chunk;
  }

  getChunkIfLoaded(cx: number, cz: number): ChunkData | undefined {
    const slot = ((cx & 3) << 2) | (cz & 3);
    const key = fastChunkKey(cx, cz);
    if (this.cacheKeys[slot] === key) {
      return this.cacheChunks[slot];
    }
    const chunk = this.chunks.get(key);
    if (chunk) {
      chunk.lastAccessTick = ++this.accessClock;
      this.cacheKeys[slot] = key;
      this.cacheChunks[slot] = chunk;
    }
    return chunk;
  }

  hasChunk(cx: number, cz: number): boolean {
    return this.chunks.has(fastChunkKey(cx, cz));
  }

  getLoadedChunkCount(): number {
    return this.chunks.size;
  }

  getLoadedChunks(): ChunkData[] {
    return Array.from(this.chunks.values());
  }

  /**
   * Evicts unmodified distant chunks beyond `keepRadius` when loaded chunk count exceeds `maxCachedChunks`,
   * capping RAM during long Elytra/Creative flights while never discarding player edits.
   */
  pruneDistantChunks(pcx: number, pcz: number, keepRadius: number, maxCachedChunks = 160): number {
    if (this.chunks.size <= maxCachedChunks) return 0;
    const minDistSq = (keepRadius + 2) * (keepRadius + 2);
    let evicted = 0;

    for (const [key, ch] of this.chunks.entries()) {
      if (ch.hasPlayerMods) continue;
      const dx = ch.cx - pcx;
      const dz = ch.cz - pcz;
      if (dx * dx + dz * dz > minDistSq) {
        this.chunks.delete(key);
        const slot = ((ch.cx & 3) << 2) | (ch.cz & 3);
        if (this.cacheKeys[slot] === key) {
          this.cacheKeys[slot] = -1;
          this.cacheChunks[slot] = undefined;
        }
        evicted++;
        if (this.chunks.size <= maxCachedChunks) break;
      }
    }
    return evicted;
  }

  /**
   * Computes O(1) column heightmap, minimap top-block cache, maxNonAirY, and 64-bit Y-slice
   * occupancy bitmask for a newly generated chunk in one cache-friendly pass.
   */
  private finalizeChunk(cx: number, cz: number, blocks: Uint8Array, hasPlayerMods: boolean): ChunkData {
    const heightMap = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
    const minimapBlockId = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
    let maxNonAirY = 0;
    let sliceLo = 0;
    let sliceHi = 0;
    let minEmissiveY = CHUNK_HEIGHT;
    let maxEmissiveY = -1;

    for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
      const base = y << 8;
      let sliceHasBlock = false;
      for (let col = 0; col < 256; col++) {
        const id = blocks[base | col];
        if (id === 0) continue;
        sliceHasBlock = true;
        if (BLOCK_EMISSION_LUT[id] > 0) {
          if (y > maxEmissiveY) maxEmissiveY = y;
          if (y < minEmissiveY) minEmissiveY = y;
        }
        if (heightMap[col] === 0 && BLOCK_SOLID_LUT[id] === 1) {
          heightMap[col] = y;
        }
        if (
          minimapBlockId[col] === 0 &&
          y <= 60 &&
          y >= 14 &&
          (BLOCK_FLAGS_LUT[id] & BFLAG_MINIMAP_SKIP) === 0
        ) {
          minimapBlockId[col] = id;
        }
      }
      if (sliceHasBlock) {
        if (y > maxNonAirY) maxNonAirY = y;
        if (y < 32) sliceLo |= 1 << y;
        else sliceHi |= 1 << (y - 32);
      }
    }

    return {
      cx,
      cz,
      blocks,
      dirty: true,
      maxNonAirY,
      heightMap,
      minimapBlockId,
      nonEmptySliceLo: sliceLo,
      nonEmptySliceHi: sliceHi,
      hasPlayerMods,
      lastAccessTick: ++this.accessClock,
      minEmissiveY,
      maxEmissiveY,
    };
  }

  private applyChunkModifications(cx: number, cz: number, blocks: Uint8Array): boolean {
    const perChunk = this.modsByChunk.get(fastChunkKey(cx, cz));
    if (!perChunk || perChunk.size === 0) return false;
    for (const [mKey, mId] of perChunk.entries()) {
      unpackBlockKey(mKey, UNPACK_SCRATCH);
      const my = UNPACK_SCRATCH.y;
      if (my >= 0 && my < CHUNK_HEIGHT) {
        blocks[blockIndex(UNPACK_SCRATCH.x & 15, my, UNPACK_SCRATCH.z & 15)] = mId;
      }
    }
    return true;
  }

  private generateSuperflatChunk(cx: number, cz: number): ChunkData {
    const blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    for (let y = 0; y <= SUPERFLAT_SURFACE_Y; y++) {
      const id = getSuperflatBlockAtY(y);
      if (id === BlockId.Air) continue;
      const sliceOffset = y << 8;
      blocks.fill(id, sliceOffset, sliceOffset + 256);
    }
    const hasPlayerMods = this.applyChunkModifications(cx, cz, blocks);
    return this.finalizeChunk(cx, cz, blocks, hasPlayerMods);
  }

  private generateSkyblockChunk(cx: number, cz: number): ChunkData {
    const blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = startX + lx;
        const wz = startZ + lz;
        const island = getSkyblockIslandForColumn(wx, wz);
        if (!island) continue;
        const bounds = computeSkyblockColumnBounds(island, wx, wz);
        if (!bounds) continue;

        for (let y = bounds.bottomY; y <= bounds.topY; y++) {
          let id = island.coreBlock;
          if (y === bounds.topY) {
            id = island.topBlock;
          } else if (y >= bounds.topY - 1) {
            id = island.subBlock;
          } else if (island.cx === 0 && island.cz === 0 && wx === 0 && wz === 0 && y === bounds.bottomY) {
            id = BlockId.Bedrock;
          }
          blocks[blockIndex(lx, y, lz)] = id;
        }

        // Starter oak tree on starter island at (+2, -2) and center trees on wooded satellite islands
        const isStarterTree = island.cx === 0 && island.cz === 0 && wx === 2 && wz === -2;
        const isSatelliteTree =
          !(island.cx === 0 && island.cz === 0) && island.hasTree && wx === island.cx && wz === island.cz;
        if ((isStarterTree || isSatelliteTree) && lx >= 2 && lx <= 13 && lz >= 2 && lz <= 13) {
          const base = bounds.topY + 1;
          for (let ty = 0; ty < 4; ty++) {
            if (base + ty < CHUNK_HEIGHT) blocks[blockIndex(lx, base + ty, lz)] = BlockId.OakLog;
          }
          for (let dy = 2; dy <= 4; dy++) {
            const r = dy === 4 ? 1 : 2;
            for (let dz = -r; dz <= r; dz++) {
              for (let dx = -r; dx <= r; dx++) {
                if (dx === 0 && dz === 0 && dy < 4) continue;
                if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
                const nlx = lx + dx;
                const nlz = lz + dz;
                const ny = base + dy;
                if (nlx >= 0 && nlx < 16 && nlz >= 0 && nlz < 16 && ny < CHUNK_HEIGHT) {
                  if (blocks[blockIndex(nlx, ny, nlz)] === BlockId.Air) {
                    blocks[blockIndex(nlx, ny, nlz)] = BlockId.OakLeaves;
                  }
                }
              }
            }
          }
        }

        // Starter island chest & glowing lantern welcome landmark
        if (island.cx === 0 && island.cz === 0 && wx === -2 && wz === -2) {
          blocks[blockIndex(lx, SKYBLOCK_SPAWN_ISLAND_Y + 1, lz)] = BlockId.Chest;
        }
        if (island.cx === 0 && island.cz === 0 && wx === -2 && wz === 2) {
          blocks[blockIndex(lx, SKYBLOCK_SPAWN_ISLAND_Y + 1, lz)] = BlockId.Lantern;
        }
      }
    }

    const hasPlayerMods = this.applyChunkModifications(cx, cz, blocks);
    return this.finalizeChunk(cx, cz, blocks, hasPlayerMods);
  }

  private generateChunk(cx: number, cz: number): ChunkData {
    if (this.dimension === 'nether') {
      return this.generateNetherChunk(cx, cz);
    }
    if (this.dimension === 'end') {
      return this.generateEndChunk(cx, cz);
    }
    if (this.worldPreset === 'superflat') {
      return this.generateSuperflatChunk(cx, cz);
    }
    if (this.worldPreset === 'skyblock') {
      return this.generateSkyblockChunk(cx, cz);
    }

    const blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;

    const heights = GEN_HEIGHTS;
    const biomes = GEN_BIOMES;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = startX + lx;
        const wz = startZ + lz;
        const biome = this.getBiomeAt(wx, wz);
        // Pass already-computed biome to avoid redundant triple-FBM getBiomeAt() call per column!
        const surfaceY = this.getSurfaceHeightAt(wx, wz, biome);
        heights[(lz << 4) | lx] = surfaceY;
        biomes[(lz << 4) | lx] = biome;

        const fillTop = surfaceY > SEA_LEVEL ? surfaceY : SEA_LEVEL;
        const colOffset = (lz << 4) | lx;
        for (let y = 0; y <= fillTop; y++) {
          let id = BlockId.Air;

          if (y === 0) {
            id = BlockId.Bedrock;
          } else if (y === 1 && this.detailNoise.coordHash(wx, y, wz) < 0.5) {
            id = BlockId.Bedrock;
          } else if (y <= surfaceY) {
            const depth = surfaceY - y;
            if (depth === 0) {
              if (surfaceY <= SEA_LEVEL + 1 && biome !== 'Snowy Peaks' && biome !== 'Swamp') {
                id = BlockId.Sand;
              } else if (biome === 'Desert') {
                id = BlockId.Sand;
              } else if (biome === 'Snowy Peaks' && surfaceY >= SEA_LEVEL + 13) {
                id = BlockId.Snow;
              } else if (biome === 'Swamp' && surfaceY <= SEA_LEVEL) {
                id = this.detailNoise.coordHash(wx, 4, wz) > 0.72 ? BlockId.MossyCobble : BlockId.Dirt;
              } else if (surfaceY >= SEA_LEVEL + 18) {
                id = BlockId.Stone;
              } else {
                id = BlockId.Grass;
              }
            } else if (depth <= 3) {
              if (biome === 'Desert') {
                id = depth <= 2 ? BlockId.Sand : BlockId.Sandstone;
              } else if (surfaceY <= SEA_LEVEL + 1 && biome !== 'Swamp') {
                id = BlockId.Sand;
              } else if (surfaceY >= SEA_LEVEL + 18) {
                id = BlockId.Stone;
              } else {
                id = BlockId.Dirt;
              }
            } else {
              id = this.pickUndergroundBlock(wx, y, wz);
            }

            // Carve natural underground caves (with deep lava lakes at y <= 5)
            if (y > 2 && y < surfaceY - 3 && y < SEA_LEVEL - 1) {
              const cave = this.caveNoise.noise3D(wx * 0.075, y * 0.095, wz * 0.075);
              if (cave > 0.36) {
                id = y <= 5 ? BlockId.Lava : BlockId.Air;
              }
            }
          } else {
            id = biome === 'Snowy Peaks' && y === SEA_LEVEL ? BlockId.Ice : BlockId.Water;
          }

          if (id !== 0) {
            blocks[(y << 8) | colOffset] = id;
          }
        }
      }
    }

    // Underwater Aquatic Flora: Coral Reefs & Swaying Kelp in lakes/oceans
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const surfaceY = heights[(lz << 4) | lx];
        if (surfaceY >= SEA_LEVEL - 1) continue;
        const wx = startX + lx;
        const wz = startZ + lz;
        const aqH = this.detailNoise.coordHash(wx, 41, wz);
        const aboveY = surfaceY + 1;
        if (aboveY < SEA_LEVEL && blocks[blockIndex(lx, aboveY, lz)] === BlockId.Water) {
          if (aqH > 0.87) {
            const kelpH = Math.min(SEA_LEVEL - surfaceY - 1, 2 + Math.floor((aqH - 0.87) * 32));
            for (let ky = 1; ky <= kelpH; ky++) {
              blocks[blockIndex(lx, surfaceY + ky, lz)] = BlockId.Kelp;
            }
          } else if (aqH > 0.78 && aqH <= 0.83) {
            blocks[blockIndex(lx, aboveY, lz)] = aqH > 0.805 ? BlockId.CoralRed : BlockId.CoralBlue;
          }
        }
      }
    }

    // Place flora: trees (Oak, Birch, Spruce), cacti, flowers, tall grass
    const isLandmarkChunk =
      (cx === -1 && cz === -1) ||
      (cx === 1 && cz === -1) ||
      (cx === 0 && cz === -2) ||
      (cx === 2 && cz === 2) ||
      (cx === 2 && cz === -3) ||
      (cx === worldToChunk(STRONGHOLD_PORTAL_X) && cz === worldToChunk(STRONGHOLD_PORTAL_Z));

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = startX + lx;
        const wz = startZ + lz;
        const colIdx = (lz << 4) | lx;
        const surfaceY = heights[colIdx];
        const biome = biomes[colIdx];

        if (surfaceY <= SEA_LEVEL + 1 || surfaceY >= CHUNK_HEIGHT - 10) continue;

        // Keep immediate spawn clearing open (radius 5.5 around 0,0) so player never spawns in a tree
        const distOriginSq = wx * wx + wz * wz;
        const topBlock = blocks[blockIndex(lx, surfaceY, lz)] as BlockId;
        const h = this.detailNoise.coordHash(wx, 77, wz);

        if (biome === 'Desert' && topBlock === BlockId.Sand) {
          if (lx >= 1 && lx <= CHUNK_SIZE - 2 && lz >= 1 && lz <= CHUNK_SIZE - 2 && h > 0.985) {
            const cHeight = 2 + Math.floor(this.detailNoise.coordHash(wx, 19, wz) * 3);
            for (let cy = 1; cy <= cHeight; cy++) {
              if (surfaceY + cy < CHUNK_HEIGHT) {
                blocks[blockIndex(lx, surfaceY + cy, lz)] = BlockId.Cactus;
              }
            }
          }
          continue;
        }

        if (topBlock !== BlockId.Grass) continue;

        const canTree =
          !isLandmarkChunk &&
          distOriginSq > 30.25 &&
          lx >= 2 &&
          lx <= CHUNK_SIZE - 3 &&
          lz >= 2 &&
          lz <= CHUNK_SIZE - 3;

        const treeThreshold =
          biome === 'Taiga'
            ? 0.964
            : biome === 'Oak Forest'
              ? 0.968
              : biome === 'Birch Forest'
                ? 0.972
                : biome === 'Swamp'
                  ? 0.978
                  : biome === 'Plains'
                    ? 0.991
                    : 0.996;

        if (canTree && h > treeThreshold) {
          if (biome === 'Taiga') {
            this.placeSpruceTreeInChunk(blocks, lx, surfaceY + 1, lz, wx, wz);
          } else {
            const isBirch = biome === 'Birch Forest' || (biome === 'Oak Forest' && h > 0.99);
            this.placeTreeInChunk(blocks, lx, surfaceY + 1, lz, wx, wz, isBirch);
          }
        } else if (distOriginSq > 6.25 && blocks[blockIndex(lx, surfaceY + 1, lz)] === BlockId.Air) {
          if (h < 0.085) {
            blocks[blockIndex(lx, surfaceY + 1, lz)] = BlockId.TallGrass;
          } else if (h >= 0.085 && h < 0.102) {
            blocks[blockIndex(lx, surfaceY + 1, lz)] = BlockId.FlowerRed;
          } else if (h >= 0.102 && h < 0.12) {
            blocks[blockIndex(lx, surfaceY + 1, lz)] = BlockId.FlowerYellow;
          }
        }
      }
    }

    // Carve underground Lush Caves & Abandoned Mineshafts before surface structures
    this.placeUndergroundDungeonsInChunk(blocks, cx, cz, heights);

    if (this.geoProfile) {
      // Build real-world Google Maps features: Arrival Plaza, Routes API roads/bridges, and Places API 3D buildings
      this.placeGeoWorldFeaturesInChunk(blocks, cx, cz);
    } else {
      // Place procedural landmarks (Starter Cabin, Village Trading Post, Ruined Nether Portal, Desert Pyramid, Outposts)
      this.placeStructuresInChunk(blocks, cx, cz, heights, biomes);
    }

    // Apply any persisted player modifications inside this chunk in O(k)
    const hasMods = this.applyChunkModifications(cx, cz, blocks);
    return this.finalizeChunk(cx, cz, blocks, hasMods);
  }

  private placeGeoWorldFeaturesInChunk(blocks: Uint8Array, cx: number, cz: number): void {
    const profile = this.geoProfile;
    if (!profile) return;

    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;
    const endX = startX + CHUNK_SIZE - 1;
    const endZ = startZ + CHUNK_SIZE - 1;

    const setWorld = (wx: number, y: number, wz: number, id: BlockId) => {
      if (wx < startX || wx > endX || wz < startZ || wz > endZ || y < 1 || y >= CHUNK_HEIGHT - 1) return;
      blocks[blockIndex(wx - startX, y, wz - startZ)] = id;
    };

    const clearAbove = (wx: number, fromY: number, wz: number, toY = Math.min(CHUNK_HEIGHT - 2, fromY + 18)) => {
      if (wx < startX || wx > endX || wz < startZ || wz > endZ) return;
      for (let y = Math.max(1, fromY); y <= toY; y++) {
        blocks[blockIndex(wx - startX, y, wz - startZ)] = BlockId.Air;
      }
    };

    // 1. Pave Google Maps Routes API road & bridges inside this chunk (zero-allocation numeric key lookups)
    if (this.geoRoadSet.size > 0 || this.geoLampSet.size > 0) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const wx = startX + lx;
          const wz = startZ + lz;
          const key = fastChunkKey(wx, wz);
          if (this.geoRoadSet.has(key)) {
            const surfY = this.getSurfaceHeightAt(wx, wz);
            const roadY = Math.max(SEA_LEVEL + 1, surfY);
            const isBridge = surfY <= SEA_LEVEL;
            setWorld(wx, roadY, wz, isBridge ? BlockId.OakPlanks : BlockId.Cobblestone);
            if (!isBridge && roadY > 2) {
              setWorld(wx, roadY - 1, wz, BlockId.Stone);
            }
            clearAbove(wx, roadY + 1, wz, roadY + 5);
          } else if (this.geoLampSet.has(key)) {
            const surfY = this.getSurfaceHeightAt(wx, wz);
            const lampBaseY = Math.max(SEA_LEVEL + 1, surfY);
            setWorld(wx, lampBaseY, wz, BlockId.Cobblestone);
            setWorld(wx, lampBaseY + 1, wz, BlockId.OakFence);
            setWorld(wx, lampBaseY + 2, wz, BlockId.OakFence);
            setWorld(wx, lampBaseY + 3, wz, BlockId.OakFence);
            setWorld(wx, lampBaseY + 4, wz, BlockId.Lantern);
          }
        }
      }
    }

    // 2. Build Geo Arrival Plaza or Floating Pier at origin (0, 0)
    if (startX <= 5 && endX >= -5 && startZ <= 5 && endZ >= -5) {
      const originSurfY = this.getSurfaceHeightAt(0, 0);
      const isWaterOrigin = originSurfY <= SEA_LEVEL;
      const plazaY = isWaterOrigin ? SEA_LEVEL + 1 : originSurfY;

      for (let dz = -3; dz <= 3; dz++) {
        for (let dx = -3; dx <= 3; dx++) {
          if (isWaterOrigin) {
            setWorld(dx, plazaY, dz, BlockId.OakPlanks);
            if (Math.abs(dx) === 3 && Math.abs(dz) === 3) {
              for (let py = Math.max(2, originSurfY); py < plazaY; py++) {
                setWorld(dx, py, dz, BlockId.OakLog);
              }
            }
          } else {
            for (let y = Math.max(2, plazaY - 3); y < plazaY; y++) {
              setWorld(dx, y, dz, BlockId.Cobblestone);
            }
            const isBorder = Math.abs(dx) === 3 || Math.abs(dz) === 3;
            setWorld(dx, plazaY, dz, isBorder ? BlockId.ChiseledSandstone : BlockId.Cobblestone);
          }
          clearAbove(dx, plazaY + 1, dz, plazaY + 10);
        }
      }

      // Corner glowing lanterns
      for (const sx of [-3, 3]) {
        for (const sz of [-3, 3]) {
          setWorld(sx, plazaY + 1, sz, BlockId.OakFence);
          setWorld(sx, plazaY + 2, sz, BlockId.Lantern);
        }
      }

      // Flush golden compass inlay in plaza floor so player spawns with completely unobstructed skyline view
      setWorld(0, plazaY, 0, BlockId.Glowstone);
      setWorld(-1, plazaY, 0, BlockId.GoldBlock);
      setWorld(1, plazaY, 0, BlockId.GoldBlock);
      setWorld(0, plazaY, -1, BlockId.GoldBlock);
      setWorld(0, plazaY, 1, BlockId.GoldBlock);
    }

    // 3. Build 3D Voxel Architecture for every real nearby Google Maps Place intersecting this chunk
    for (const place of profile.places) {
      const pad = place.footprintRadius + 2;
      if (
        place.x + pad < startX ||
        place.x - pad > endX ||
        place.z + pad < startZ ||
        place.z - pad > endZ
      ) {
        continue;
      }
      this.buildGeoPlaceStructure(place, profile, setWorld, clearAbove);
    }

    // 4. Regional Urban Neighborhood Infill (charming regional townhouses, courtyards & boulevard trees)
    if (profile.isUrban) {
      this.stampGeoUrbanInfill(profile, startX, startZ, endX, endZ, setWorld, clearAbove);
    }
  }

  private getGeoPalette(style: GeoWorldProfile['archStyle']) {
    switch (style) {
      case 'asian':
        return {
          wall: BlockId.BirchLog,
          trim: BlockId.SpruceLog,
          roof: BlockId.Cobblestone,
          accent: BlockId.WoolRed,
          paving: BlockId.Stone,
        };
      case 'modern':
        return {
          wall: BlockId.Stone,
          trim: BlockId.IronBlock,
          roof: BlockId.Stone,
          accent: BlockId.SeaLantern,
          paving: BlockId.Stone,
        };
      case 'desert':
        return {
          wall: BlockId.Sandstone,
          trim: BlockId.ChiseledSandstone,
          roof: BlockId.Sandstone,
          accent: BlockId.GoldBlock,
          paving: BlockId.Sandstone,
        };
      case 'nordic':
        return {
          wall: BlockId.OakPlanks,
          trim: BlockId.SpruceLog,
          roof: BlockId.Cobblestone,
          accent: BlockId.Lantern,
          paving: BlockId.Cobblestone,
        };
      case 'coastal':
        return {
          wall: BlockId.ChiseledSandstone,
          trim: BlockId.BirchLog,
          roof: BlockId.Bricks,
          accent: BlockId.WoolBlue,
          paving: BlockId.Sandstone,
        };
      case 'european':
      default:
        return {
          wall: BlockId.ChiseledSandstone,
          trim: BlockId.Stone,
          roof: BlockId.Bricks,
          accent: BlockId.Lantern,
          paving: BlockId.Cobblestone,
        };
    }
  }

  private stampGeoUrbanInfill(
    profile: GeoWorldProfile,
    startX: number,
    startZ: number,
    endX: number,
    endZ: number,
    setWorld: (wx: number, y: number, wz: number, id: BlockId) => void,
    clearAbove: (wx: number, fromY: number, wz: number, toY?: number) => void,
  ): void {
    const pal = this.getGeoPalette(profile.archStyle);
    const cellStep = 14;
    const minCellX = Math.floor((startX - 5) / cellStep);
    const maxCellX = Math.floor((endX + 5) / cellStep);
    const minCellZ = Math.floor((startZ - 5) / cellStep);
    const maxCellZ = Math.floor((endZ + 5) / cellStep);

    for (let czIdx = minCellZ; czIdx <= maxCellZ; czIdx++) {
      for (let cxIdx = minCellX; cxIdx <= maxCellX; cxIdx++) {
        const bx = cxIdx * cellStep + 6;
        const bz = czIdx * cellStep + 6;
        const distFromOrigin = Math.hypot(bx, bz);
        if (distFromOrigin < 11 || distFromOrigin > profile.radiusBlocks - 9) continue;

        // Deterministic hash to leave 35% of plots as open plazas/boulevard trees
        const h = Math.abs(Math.imul(cxIdx, 73856093) ^ Math.imul(czIdx, 19349663)) % 100;
        if (h < 30) continue;

        // Skip if colliding with any real-world POI or road cell
        const nearPoi = profile.places.some(
          (p) => Math.hypot(p.x - bx, p.z - bz) < p.footprintRadius + 6.5,
        );
        if (nearPoi) continue;

        let hitsRoad = false;
        for (let oz = -3; oz <= 3 && !hitsRoad; oz++) {
          for (let ox = -3; ox <= 3; ox++) {
            if (this.geoRoadSet.has(fastChunkKey(bx + ox, bz + oz))) {
              hitsRoad = true;
              break;
            }
          }
        }
        if (hitsRoad) continue;

        const baseY = this.getSurfaceHeightAt(bx, bz);
        if (baseY <= SEA_LEVEL + 1 || baseY > CHUNK_HEIGHT - 12) continue;
        // Skip steep cliffs so townhouses sit cleanly on flat city terrain
        const hE = this.getSurfaceHeightAt(bx + 2, bz);
        const hS = this.getSurfaceHeightAt(bx, bz + 2);
        if (Math.abs(hE - baseY) > 2 || Math.abs(hS - baseY) > 2) continue;

        // Compact 5x5 regional townhouse (4 to 7 blocks tall) with pitched/cornice roof & warm windows
        const stories = profile.urbanDensity === 'metropolis' ? 5 + (h % 3) : 4 + (h % 2);
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            for (let y = Math.max(2, baseY - 2); y < baseY; y++) {
              setWorld(bx + dx, y, bz + dz, BlockId.Cobblestone);
            }
            setWorld(bx + dx, baseY, bz + dz, pal.paving);
            clearAbove(bx + dx, baseY + 1, bz + dz, baseY + stories + 3);
          }
        }
        for (let dy = 1; dy <= stories; dy++) {
          for (let dz = -2; dz <= 2; dz++) {
            for (let dx = -2; dx <= 2; dx++) {
              const onEdge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
              if (!onEdge) continue;
              const isCorner = Math.abs(dx) === 2 && Math.abs(dz) === 2;
              const isWindow = !isCorner && dy >= 2 && dy <= stories - 1 && (dx === 0 || dz === 0);
              const isDoor = dz === 2 && dx === 0 && dy <= 2;
              if (isDoor) {
                if (dy === 1) setWorld(bx, baseY + 1, bz + 2, BlockId.DoorClosed);
                continue;
              }
              setWorld(
                bx + dx,
                baseY + dy,
                bz + dz,
                isCorner ? pal.trim : isWindow ? BlockId.Glass : pal.wall,
              );
            }
          }
        }
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const onEdge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
            setWorld(bx + dx, baseY + stories + 1, bz + dz, onEdge ? pal.trim : pal.roof);
          }
        }
        // Subtle glowing window interior core on top floor for warm evening cityscape silhouette
        setWorld(bx, baseY + Math.max(2, stories - 1), bz, BlockId.Lantern);
      }
    }
  }

  private buildGeoPlaceStructure(
    place: GeoWorldPlace,
    profile: GeoWorldProfile,
    setWorld: (wx: number, y: number, wz: number, id: BlockId) => void,
    clearAbove: (wx: number, fromY: number, wz: number, toY?: number) => void,
  ): void {
    const pal = this.getGeoPalette(profile.archStyle);
    const cx = place.x;
    const cz = place.z;
    const rawY = this.getSurfaceHeightAt(cx, cz);
    const baseY = Math.max(SEA_LEVEL + 1, Math.min(CHUNK_HEIGHT - 19, rawY));

    const layFoundation = (rx: number, rz: number, floorId: BlockId, clearH = 18) => {
      for (let dz = -rz; dz <= rz; dz++) {
        for (let dx = -rx; dx <= rx; dx++) {
          for (let y = Math.max(2, baseY - 4); y < baseY; y++) {
            setWorld(cx + dx, y, cz + dz, BlockId.Cobblestone);
          }
          setWorld(cx + dx, baseY, cz + dz, floorId);
          clearAbove(cx + dx, baseY + 1, cz + dz, baseY + clearH);
        }
      }
    };

    switch (place.archetype) {
      case 'landmark': {
        // Iconic 4-Legged Arched Monument Tower (7x7 base with open central arches, balcony, gold ring & beacon spire, 16 blocks tall)
        layFoundation(3, 3, BlockId.ChiseledSandstone, 20);
        // 4 monumental corner legs + upper arches (dy 1..5)
        for (let dy = 1; dy <= 5; dy++) {
          for (const sx of [-2, 2]) {
            for (const sz of [-2, 2]) {
              const legBlock = dy === 1 ? BlockId.ChiseledSandstone : dy === 5 ? BlockId.IronBlock : BlockId.Stone;
              setWorld(cx + sx, baseY + dy, cz + sz, legBlock);
              // Inner diagonal leg bracing at base
              if (dy <= 2) {
                setWorld(cx + (sx > 0 ? 1 : -1), baseY + dy, cz + sz, BlockId.Stone);
                setWorld(cx + sx, baseY + dy, cz + (sz > 0 ? 1 : -1), BlockId.Stone);
              }
            }
          }
          // Arch crowns connecting the 4 legs at dy=4..5
          if (dy === 4 || dy === 5) {
            for (let d = -1; d <= 1; d++) {
              const archMat = dy === 5 ? BlockId.ChiseledSandstone : BlockId.Stone;
              setWorld(cx + d, baseY + dy, cz - 2, archMat);
              setWorld(cx + d, baseY + dy, cz + 2, archMat);
              setWorld(cx - 2, baseY + dy, cz + d, archMat);
              setWorld(cx + 2, baseY + dy, cz + d, archMat);
            }
          }
        }
        // First observation deck balcony (dy=6, 5x5 with iron railing & lanterns)
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            setWorld(cx + dx, baseY + 6, cz + dz, Math.abs(dx) === 2 || Math.abs(dz) === 2 ? BlockId.IronBlock : BlockId.ChiseledSandstone);
          }
        }
        for (const [lx, lz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) {
          setWorld(cx + lx, baseY + 7, cz + lz, BlockId.Lantern);
        }
        // Tapered lattice tower shaft (3x3, dy 7..12) with gold belt & glass observatory
        for (let dy = 7; dy <= 12; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              const onEdge = Math.abs(dx) === 1 || Math.abs(dz) === 1;
              if (!onEdge) continue;
              const isCorner = Math.abs(dx) === 1 && Math.abs(dz) === 1;
              let mat = BlockId.IronBlock;
              if (dy === 9) mat = BlockId.GoldBlock;
              else if (dy === 11) mat = isCorner ? BlockId.IronBlock : BlockId.Glass;
              else if (!isCorner && dy % 2 === 0) mat = BlockId.Glass;
              setWorld(cx + dx, baseY + dy, cz + dz, mat);
            }
          }
        }
        // Spire pinnacle with glowing beacon crown (dy 13..16)
        setWorld(cx, baseY + 13, cz, BlockId.GoldBlock);
        setWorld(cx, baseY + 14, cz, BlockId.IronBlock);
        setWorld(cx, baseY + 15, cz, BlockId.Beacon);
        setWorld(cx, baseY + 16, cz, BlockId.Glowstone);
        // Plaza corner lanterns
        for (const [lx, lz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
          setWorld(cx + lx, baseY + 1, cz + lz, BlockId.OakFence);
          setWorld(cx + lx, baseY + 2, cz + lz, BlockId.Lantern);
        }
        break;
      }

      case 'skyscraper': {
        // Modern Glass & Iron High-Rise / Hotel / Mall Tower (7x7, 15 blocks tall with glowing floor bands)
        layFoundation(3, 3, BlockId.Stone, 19);
        for (let dy = 1; dy <= 12; dy++) {
          for (let dz = -3; dz <= 3; dz++) {
            for (let dx = -3; dx <= 3; dx++) {
              const onEdge = Math.abs(dx) === 3 || Math.abs(dz) === 3;
              if (!onEdge) {
                // Interior glowing floor slabs every 4 blocks for warm skyline glow through glass
                if (dy % 4 === 0 && Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
                  setWorld(cx + dx, baseY + dy, cz + dz, dx === 0 && dz === 0 ? BlockId.SeaLantern : BlockId.Stone);
                }
                continue;
              }
              const isDoor = dz === 3 && Math.abs(dx) <= 1 && dy <= 2;
              if (isDoor) continue;
              const isCorner = Math.abs(dx) === 3 && Math.abs(dz) === 3;
              if (isCorner) {
                setWorld(cx + dx, baseY + dy, cz + dz, BlockId.IronBlock);
              } else if (dy === 1 || dy % 4 === 0) {
                setWorld(cx + dx, baseY + dy, cz + dz, BlockId.Stone);
              } else {
                setWorld(cx + dx, baseY + dy, cz + dz, BlockId.Glass);
              }
            }
          }
        }
        // Rooftop terrace & penthouse crown (dy 13..15)
        for (let dz = -3; dz <= 3; dz++) {
          for (let dx = -3; dx <= 3; dx++) {
            setWorld(
              cx + dx,
              baseY + 13,
              cz + dz,
              Math.abs(dx) === 3 || Math.abs(dz) === 3 ? BlockId.IronBlock : BlockId.Stone,
            );
          }
        }
        for (const [lx, lz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) {
          setWorld(cx + lx, baseY + 14, cz + lz, BlockId.Lantern);
        }
        setWorld(cx, baseY + 14, cz, BlockId.IronBlock);
        setWorld(cx, baseY + 15, cz, BlockId.SeaLantern);
        break;
      }

      case 'park': {
        // Lush Real-World Park with trees, flowers, stone border & central glowing water fountain
        layFoundation(4, 4, BlockId.Grass, 12);
        for (let dz = -4; dz <= 4; dz++) {
          for (let dx = -4; dx <= 4; dx++) {
            if (Math.abs(dx) === 4 || Math.abs(dz) === 4) {
              setWorld(cx + dx, baseY, cz + dz, BlockId.Cobblestone);
              if ((Math.abs(dx) === 4 && Math.abs(dz) === 4)) {
                setWorld(cx + dx, baseY + 1, cz + dz, BlockId.OakFence);
                setWorld(cx + dx, baseY + 2, cz + dz, BlockId.Lantern);
              }
            } else if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
              // Central fountain
              setWorld(cx + dx, baseY, cz + dz, BlockId.Stone);
              if (dx === 0 && dz === 0) {
                setWorld(cx, baseY + 1, cz, BlockId.Glowstone);
                setWorld(cx, baseY + 2, cz, BlockId.Water);
              } else {
                setWorld(cx + dx, baseY + 1, cz + dz, BlockId.Water);
              }
            } else if ((dx + dz) % 2 === 0 && Math.abs(dx) !== 3 && Math.abs(dz) !== 3) {
              setWorld(cx + dx, baseY + 1, cz + dz, (dx * 3 + dz) % 2 === 0 ? BlockId.FlowerRed : BlockId.FlowerYellow);
            }
          }
        }
        // Two miniature park trees at opposite corners
        for (const [tx, tz] of [[-3, -3], [3, 3]]) {
          for (let dy = 1; dy <= 3; dy++) setWorld(cx + tx, baseY + dy, cz + tz, BlockId.OakLog);
          for (let lx = -1; lx <= 1; lx++) {
            for (let lz = -1; lz <= 1; lz++) {
              setWorld(cx + tx + lx, baseY + 4, cz + tz + lz, BlockId.OakLeaves);
            }
          }
          setWorld(cx + tx, baseY + 5, cz + tz, BlockId.OakLeaves);
        }
        break;
      }

      case 'civic': {
        // Classical Museum / University / Library Hall (9x7, 6 blocks tall)
        layFoundation(4, 3, BlockId.Stone, 10);
        for (let dy = 1; dy <= 5; dy++) {
          for (let dz = -3; dz <= 3; dz++) {
            for (let dx = -4; dx <= 4; dx++) {
              const onEdge = Math.abs(dx) === 4 || Math.abs(dz) === 3;
              if (!onEdge) continue;
              const isEntrance = dz === 3 && Math.abs(dx) <= 1 && dy <= 2;
              if (isEntrance) {
                if (dx === 0 && dy === 1) setWorld(cx + dx, baseY + dy, cz + dz, BlockId.DoorClosed);
                continue;
              }
              const isColumn = Math.abs(dx) === 4 || (dz === 3 && Math.abs(dx) === 2);
              const isWindow = dy === 2 || dy === 3;
              setWorld(
                cx + dx,
                baseY + dy,
                cz + dz,
                isColumn ? BlockId.ChiseledSandstone : isWindow ? BlockId.Glass : BlockId.Stone,
              );
            }
          }
        }
        // Roof & warm interior bookshelves/lanterns
        for (let dz = -3; dz <= 3; dz++) {
          for (let dx = -4; dx <= 4; dx++) {
            setWorld(cx + dx, baseY + 6, cz + dz, Math.abs(dx) === 4 || Math.abs(dz) === 3 ? BlockId.ChiseledSandstone : BlockId.OakPlanks);
          }
        }
        setWorld(cx - 2, baseY + 1, cz - 2, BlockId.Bookshelf);
        setWorld(cx + 2, baseY + 1, cz - 2, BlockId.Bookshelf);
        setWorld(cx, baseY + 5, cz, BlockId.Lantern);
        break;
      }

      case 'worship': {
        // Stone Chapel / Cathedral with tall Bell Tower (7x7)
        layFoundation(3, 3, BlockId.Cobblestone, 15);
        for (let dy = 1; dy <= 4; dy++) {
          for (let dz = -3; dz <= 3; dz++) {
            for (let dx = -3; dx <= 3; dx++) {
              const onEdge = Math.abs(dx) === 3 || Math.abs(dz) === 3;
              if (!onEdge) continue;
              if (dz === 3 && dx === 0 && dy <= 2) {
                if (dy === 1) setWorld(cx, baseY + 1, cz + 3, BlockId.DoorClosed);
                continue;
              }
              setWorld(cx + dx, baseY + dy, cz + dz, dy === 2 && (dx === 0 || dz === 0) ? BlockId.Glass : BlockId.Stone);
            }
          }
        }
        for (let dz = -3; dz <= 3; dz++) {
          for (let dx = -3; dx <= 3; dx++) {
            setWorld(cx + dx, baseY + 5, cz + dz, BlockId.OakPlanks);
          }
        }
        // Central steeple / bell tower
        for (let dy = 6; dy <= 10; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (Math.abs(dx) === 1 || Math.abs(dz) === 1) {
                setWorld(cx + dx, baseY + dy, cz + dz, dy === 9 && (dx === 0 || dz === 0) ? BlockId.Air : BlockId.Stone);
              }
            }
          }
        }
        setWorld(cx, baseY + 9, cz, BlockId.Lantern);
        setWorld(cx, baseY + 11, cz, BlockId.GoldBlock);
        setWorld(cx, baseY + 12, cz, BlockId.Glowstone);
        break;
      }

      case 'transit': {
        // Iron & Stone Transit Station with actual Minecraft Rails!
        layFoundation(4, 2, BlockId.Stone, 8);
        for (let dx = -4; dx <= 4; dx++) {
          setWorld(cx + dx, baseY + 1, cz, BlockId.Rail);
          setWorld(cx + dx, baseY + 4, cz - 1, BlockId.IronBlock);
          setWorld(cx + dx, baseY + 4, cz, BlockId.Glass);
          setWorld(cx + dx, baseY + 4, cz + 1, BlockId.IronBlock);
        }
        for (const sx of [-4, 0, 4]) {
          for (let dy = 1; dy <= 3; dy++) {
            setWorld(cx + sx, baseY + dy, cz - 2, BlockId.IronBlock);
            setWorld(cx + sx, baseY + dy, cz + 2, BlockId.IronBlock);
          }
        }
        setWorld(cx - 2, baseY + 3, cz, BlockId.Lantern);
        setWorld(cx + 2, baseY + 3, cz, BlockId.Lantern);
        break;
      }

      case 'arena': {
        // Stepped Open-Air Stadium Arena (9x9) with 4 corner floodlights
        layFoundation(4, 4, BlockId.Grass, 10);
        for (let dz = -4; dz <= 4; dz++) {
          for (let dx = -4; dx <= 4; dx++) {
            const distEdge = Math.max(Math.abs(dx), Math.abs(dz));
            if (distEdge === 4) {
              setWorld(cx + dx, baseY + 1, cz + dz, BlockId.Stone);
              setWorld(cx + dx, baseY + 2, cz + dz, BlockId.Cobblestone);
            } else if (distEdge === 3) {
              setWorld(cx + dx, baseY + 1, cz + dz, BlockId.CobbleSlab);
            }
          }
        }
        for (const sx of [-4, 4]) {
          for (const sz of [-4, 4]) {
            for (let dy = 3; dy <= 6; dy++) setWorld(cx + sx, baseY + dy, cz + sz, BlockId.IronBlock);
            setWorld(cx + sx, baseY + 7, cz + sz, BlockId.Glowstone);
          }
        }
        break;
      }

      case 'waterfront': {
        // Oak Boardwalk Pier with Coastal Lighthouse Beacon, Pilings & Treasure Chest
        layFoundation(4, 2, BlockId.OakPlanks, 13);
        for (let dx = -4; dx <= 4; dx++) {
          setWorld(cx + dx, baseY + 1, cz - 2, BlockId.OakFence);
          setWorld(cx + dx, baseY + 1, cz + 2, BlockId.OakFence);
        }
        // Mini striped lighthouse beacon at pier end
        for (let dy = 1; dy <= 7; dy++) {
          const mat = dy === 6 ? BlockId.Glass : dy % 2 === 0 ? BlockId.WoolRed : BlockId.WoolWhite;
          setWorld(cx - 3, baseY + dy, cz, mat);
        }
        setWorld(cx - 3, baseY + 6, cz, BlockId.Glowstone);
        setWorld(cx - 3, baseY + 8, cz, BlockId.IronBlock);
        setWorld(cx + 4, baseY + 2, cz - 2, BlockId.Lantern);
        setWorld(cx + 4, baseY + 2, cz + 2, BlockId.Lantern);
        setWorld(cx + 1, baseY + 1, cz, BlockId.Chest);
        break;
      }

      case 'shop':
      default: {
        // Regional Boutique Cafe / Shop with Striped Awning & Lantern Porch
        layFoundation(3, 2, pal.paving, 8);
        for (let dy = 1; dy <= 3; dy++) {
          for (let dz = -2; dz <= 2; dz++) {
            for (let dx = -3; dx <= 3; dx++) {
              const onEdge = Math.abs(dx) === 3 || Math.abs(dz) === 2;
              if (!onEdge) continue;
              if (dz === 2 && dx === 0 && dy <= 2) {
                if (dy === 1) setWorld(cx, baseY + 1, cz + 2, BlockId.DoorClosed);
                continue;
              }
              const isCorner = Math.abs(dx) === 3 && Math.abs(dz) === 2;
              const isWindow = dy === 2 && (Math.abs(dx) === 1 || Math.abs(dx) === 2) && dz === 2;
              setWorld(
                cx + dx,
                baseY + dy,
                cz + dz,
                isCorner ? pal.trim : isWindow ? BlockId.Glass : pal.wall,
              );
            }
          }
        }
        // Regional roof & colorful striped cafe awning
        for (let dz = -2; dz <= 2; dz++) {
          for (let dx = -3; dx <= 3; dx++) {
            setWorld(cx + dx, baseY + 4, cz + dz, pal.roof);
          }
        }
        for (let dx = -3; dx <= 3; dx++) {
          setWorld(cx + dx, baseY + 3, cz + 3, dx % 2 === 0 ? BlockId.WoolRed : BlockId.WoolWhite);
        }
        setWorld(cx, baseY + 3, cz, BlockId.Lantern);
        setWorld(cx - 2, baseY + 1, cz - 1, BlockId.CraftingTable);
        break;
      }
    }
  }

  private placeStructuresInChunk(
    blocks: Uint8Array,
    cx: number,
    cz: number,
    heights: Int16Array,
    biomes: BiomeType[],
  ): void {
    const setLocal = (lx: number, y: number, lz: number, id: BlockId) => {
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 1 || y >= CHUNK_HEIGHT - 1) return;
      blocks[blockIndex(lx, y, lz)] = id;
    };

    // 1. Explorer Wooden Cabin in chunk (-3, 2) — natural exploration landmark southwest of spawn
    if (cx === -3 && cz === 2) {
      const baseY = Math.max(SEA_LEVEL + 2, heights[8 * CHUNK_SIZE + 8]);
      const x0 = 5;
      const z0 = 5;
      const w = 6;
      const d = 6;

      // Cobblestone foundation down into terrain so cabin sits solidly
      for (let dz = 0; dz < d; dz++) {
        for (let dx = 0; dx < w; dx++) {
          for (let y = Math.max(2, baseY - 4); y <= baseY; y++) {
            setLocal(x0 + dx, y, z0 + dz, y === baseY ? BlockId.OakPlanks : BlockId.Cobblestone);
          }
          // Clear air cleanly above roof to sky so no overhanging leaves float
          for (let y = baseY + 1; y < CHUNK_HEIGHT - 1; y++) {
            setLocal(x0 + dx, y, z0 + dz, BlockId.Air);
          }
        }
      }

      // Walls (height 3) + Oak Log corners + Glass windows
      for (let dy = 1; dy <= 3; dy++) {
        for (let dz = 0; dz < d; dz++) {
          for (let dx = 0; dx < w; dx++) {
            const onEdgeX = dx === 0 || dx === w - 1;
            const onEdgeZ = dz === 0 || dz === d - 1;
            if (!onEdgeX && !onEdgeZ) continue;
            const isCorner = onEdgeX && onEdgeZ;
            const isDoor = dz === d - 1 && dx === 2 && (dy === 1 || dy === 2);
            const isWindow = dy === 2 && ((onEdgeX && (dz === 2 || dz === 3)) || (dz === 0 && (dx === 2 || dx === 3)));

            if (isDoor) {
              setLocal(x0 + dx, baseY + dy, z0 + dz, dy === 1 ? BlockId.DoorClosed : BlockId.Air);
            } else if (isCorner) {
              setLocal(x0 + dx, baseY + dy, z0 + dz, BlockId.OakLog);
            } else if (isWindow) {
              setLocal(x0 + dx, baseY + dy, z0 + dz, BlockId.Glass);
            } else {
              setLocal(x0 + dx, baseY + dy, z0 + dz, BlockId.OakPlanks);
            }
          }
        }
      }

      // Stepped wooden roof
      for (let dz = 0; dz < d; dz++) {
        for (let dx = 0; dx < w; dx++) {
          setLocal(x0 + dx, baseY + 4, z0 + dz, BlockId.OakLog);
        }
      }
      for (let dz = 1; dz < d - 1; dz++) {
        for (let dx = 1; dx < w - 1; dx++) {
          setLocal(x0 + dx, baseY + 5, z0 + dz, BlockId.OakPlanks);
        }
      }

      // Cozy furnished interior: Loot Chest, Furnace, Crafting Table, Red Bed, Jukebox, and Torches!
      setLocal(x0 + 1, baseY + 1, z0 + 1, BlockId.Chest);
      setLocal(x0 + 2, baseY + 1, z0 + 1, BlockId.Furnace);
      setLocal(x0 + 3, baseY + 1, z0 + 1, BlockId.CraftingTable);
      setLocal(x0 + 4, baseY + 1, z0 + 1, BlockId.Bed);
      setLocal(x0 + 4, baseY + 1, z0 + 4, BlockId.Jukebox);
      setLocal(x0 + 1, baseY + 2, z0 + 4, BlockId.Torch);
      // Warm lantern porch light + automatic Stone Pressure Plate outside door + welcoming Campfire
      setLocal(x0 + 3, baseY + 2, z0 + d, BlockId.Lantern);
      for (let fy = Math.max(2, baseY - 3); fy <= baseY; fy++) {
        setLocal(x0 + 2, fy, z0 + d, BlockId.Cobblestone);
        setLocal(x0 + 1, fy, z0 + d + 1, BlockId.Cobblestone);
      }
      setLocal(x0 + 2, baseY + 1, z0 + d, BlockId.PressurePlate);
      setLocal(x0 + 2, baseY + 2, z0 + d, BlockId.Air);
      setLocal(x0 + 1, baseY + 1, z0 + d + 1, BlockId.Campfire);
      setLocal(x0 + 1, baseY + 2, z0 + d + 1, BlockId.Air);
      setLocal(x0 + 1, baseY + 3, z0 + d + 1, BlockId.Air);
      return;
    }

    // 1b. Village Trading Post in chunk (3, -2) — Hay bales, Farm plot, Lanterns & Villager spawn
    if (cx === 3 && cz === -2) {
      const baseY = Math.max(SEA_LEVEL + 2, heights[7 * CHUNK_SIZE + 8]);
      const x0 = 5;
      const z0 = 5;
      for (let dz = 0; dz < 6; dz++) {
        for (let dx = 0; dx < 6; dx++) {
          for (let y = Math.max(2, baseY - 4); y <= baseY; y++) {
            setLocal(x0 + dx, y, z0 + dz, y === baseY ? BlockId.Cobblestone : BlockId.MossyCobble);
          }
          for (let y = baseY + 1; y < CHUNK_HEIGHT - 1; y++) {
            setLocal(x0 + dx, y, z0 + dz, BlockId.Air);
          }
        }
      }
      // Authentic timber village post with Spruce beams & Oak plank roof
      for (let dy = 1; dy <= 3; dy++) {
        setLocal(x0, baseY + dy, z0, BlockId.SpruceLog);
        setLocal(x0 + 5, baseY + dy, z0, BlockId.SpruceLog);
        setLocal(x0, baseY + dy, z0 + 5, BlockId.SpruceLog);
        setLocal(x0 + 5, baseY + dy, z0 + 5, BlockId.SpruceLog);
        for (let dx = 1; dx <= 4; dx++) {
          setLocal(x0 + dx, baseY + dy, z0, dy === 2 && (dx === 2 || dx === 3) ? BlockId.Glass : BlockId.OakPlanks);
        }
      }
      for (let dz = 0; dz < 6; dz++) {
        for (let dx = 0; dx < 6; dx++) {
          const isBorder = dx === 0 || dx === 5 || dz === 0 || dz === 5;
          setLocal(x0 + dx, baseY + 4, z0 + dz, isBorder ? BlockId.SpruceLog : BlockId.OakPlanks);
        }
      }
      // Counter, Hay Bales, Lanterns, and Emerald display block
      for (let dx = 1; dx <= 4; dx++) {
        setLocal(x0 + dx, baseY + 1, z0 + 3, BlockId.OakSlab);
      }
      setLocal(x0 + 1, baseY + 1, z0 + 1, BlockId.Chest);
      setLocal(x0 + 2, baseY + 1, z0 + 1, BlockId.Anvil);
      setLocal(x0 + 4, baseY + 1, z0 + 1, BlockId.EmeraldBlock);
      setLocal(x0 + 1, baseY + 3, z0 + 5, BlockId.Lantern);
      setLocal(x0 + 4, baseY + 3, z0 + 5, BlockId.Lantern);
      // Hay bales & mini wheat patch beside trading post
      setLocal(x0 - 2, baseY + 1, z0 + 2, BlockId.HayBale);
      setLocal(x0 - 2, baseY + 1, z0 + 3, BlockId.HayBale);
      setLocal(x0 - 2, baseY + 2, z0 + 2, BlockId.HayBale);
      for (let dx = 1; dx <= 4; dx++) {
        setLocal(x0 + dx, baseY, z0 + 7, BlockId.Farmland);
        setLocal(x0 + dx, baseY + 1, z0 + 7, BlockId.WheatStage2);
      }
      // Short starter railway spur beside Trading Post for immediate minecart rides
      for (let dz = 0; dz <= 6; dz++) {
        for (let fy = Math.max(2, baseY - 3); fy <= baseY; fy++) {
          setLocal(x0 + 7, fy, z0 + dz, BlockId.Cobblestone);
        }
        setLocal(x0 + 7, baseY + 1, z0 + dz, dz === 1 || dz === 5 ? BlockId.PoweredRail : BlockId.Rail);
        setLocal(x0 + 7, baseY + 2, z0 + dz, BlockId.Air);
        setLocal(x0 + 7, baseY + 3, z0 + dz, BlockId.Air);
      }
      return;
    }

    // 1c. Ruined Nether Portal landmark in chunk (-2, -4) — discoverable north of spawn
    if (cx === -2 && cz === -4) {
      const baseY = Math.max(SEA_LEVEL + 2, heights[8 * CHUNK_SIZE + 8]);
      // Netherrack corruption pad
      for (let dz = 5; dz <= 11; dz++) {
        for (let dx = 4; dx <= 11; dx++) {
          for (let y = Math.max(2, baseY - 3); y <= baseY; y++) {
            const isCenter = dx >= 6 && dx <= 9 && dz >= 7 && dz <= 9;
            setLocal(dx, y, dz, isCenter ? BlockId.Netherrack : BlockId.MossyCobble);
          }
          for (let y = baseY + 1; y < CHUNK_HEIGHT - 1; y++) {
            setLocal(dx, y, dz, BlockId.Air);
          }
        }
      }
      // Ready-to-light 4x5 Obsidian Portal Frame (player can ignite immediately with Flint & Steel from chest!)
      for (let dx = 6; dx <= 9; dx++) {
        setLocal(dx, baseY + 1, 8, BlockId.Obsidian);
        setLocal(dx, baseY + 5, 8, BlockId.Obsidian);
      }
      for (let dy = 2; dy <= 4; dy++) {
        setLocal(6, baseY + dy, 8, BlockId.Obsidian);
        setLocal(9, baseY + dy, 8, BlockId.Obsidian);
      }
      setLocal(5, baseY + 1, 9, BlockId.Glowstone);
      setLocal(10, baseY + 1, 9, BlockId.Lantern);
      setLocal(8, baseY + 1, 10, BlockId.Chest);
      return;
    }

    // 1d. Grand Desert Pyramid Dungeon in deterministic chunk (2, 2) — Sandstone Temple + Hidden TNT Trap + 4 Chests!
    if (cx === 2 && cz === 2) {
      const baseY = Math.max(SEA_LEVEL + 3, Math.min(CHUNK_HEIGHT - 16, heights[8 * CHUNK_SIZE + 8]));
      this.buildDesertPyramid(blocks, baseY);
      return;
    }

    // 1e. Overworld Stronghold End Portal Sanctuary in chunk (2, 1) — Locate via thrown Eyes of Ender!
    const shCx = worldToChunk(STRONGHOLD_PORTAL_X);
    const shCz = worldToChunk(STRONGHOLD_PORTAL_Z);
    if (cx === shCx && cz === shCz) {
      const lcX = worldToLocal(STRONGHOLD_PORTAL_X);
      const lcZ = worldToLocal(STRONGHOLD_PORTAL_Z);
      const baseY = Math.max(SEA_LEVEL + 2, Math.min(CHUNK_HEIGHT - 12, heights[lcZ * CHUNK_SIZE + lcX]));
      // Stone-brick sanctuary foundation & vaulted chamber around End Portal
      for (let dz = -4; dz <= 4; dz++) {
        for (let dx = -4; dx <= 4; dx++) {
          const lx = lcX + dx;
          const lz = lcZ + dz;
          for (let fy = Math.max(2, baseY - 5); fy <= baseY; fy++) {
            const isRim = Math.abs(dx) === 4 || Math.abs(dz) === 4;
            setLocal(lx, fy, lz, isRim ? BlockId.MossyCobble : BlockId.Cobblestone);
          }
          for (let y = baseY + 1; y < CHUNK_HEIGHT - 1; y++) {
            setLocal(lx, y, lz, BlockId.Air);
          }
          // Corner stone pillars with Purpur & Lantern beacons
          if (Math.abs(dx) === 4 && Math.abs(dz) === 4) {
            for (let dy = 1; dy <= 5; dy++) {
              setLocal(lx, baseY + dy, lz, dy === 5 ? BlockId.PurpurBlock : BlockId.MossyCobble);
            }
            setLocal(lx, baseY + 6, lz, BlockId.Lantern);
          }
        }
      }
      // Lava moat pit beneath the 3x3 End Portal center
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          setLocal(lcX + dx, baseY - 1, lcZ + dz, BlockId.Obsidian);
          setLocal(lcX + dx, baseY, lcZ + dz, BlockId.Lava);
          setLocal(lcX + dx, baseY + 1, lcZ + dz, BlockId.Air);
        }
      }
      // 12-frame End Portal ring at baseY + 1 (9 pre-slotted Eyes + 3 open frames on the front side!)
      for (let d = -1; d <= 1; d++) {
        setLocal(lcX + d, baseY + 1, lcZ - 2, BlockId.EndPortalFrameEye);
        setLocal(lcX - 2, baseY + 1, lcZ + d, BlockId.EndPortalFrameEye);
        setLocal(lcX + 2, baseY + 1, lcZ + d, BlockId.EndPortalFrameEye);
        // Front south edge awaits 3 Eyes of Ender from the player!
        setLocal(lcX + d, baseY + 1, lcZ + 2, BlockId.EndPortalFrame);
      }
      // Stronghold supply chest + glowing floor accents
      setLocal(lcX - 3, baseY + 1, lcZ + 3, BlockId.Chest);
      setLocal(lcX + 3, baseY + 1, lcZ + 3, BlockId.Bookshelf);
      setLocal(lcX + 3, baseY + 2, lcZ + 3, BlockId.Lantern);
      return;
    }

    // 1f. Pillager Outpost Watchtower in chunk (2, -3) at world (~38, surface, -34)
    if (cx === 2 && cz === -3) {
      const baseY = Math.max(SEA_LEVEL + 2, Math.min(CHUNK_HEIGHT - 14, heights[14 * CHUNK_SIZE + 6]));
      const x0 = 4;
      const z0 = 9;
      for (let dz = 0; dz < 6; dz++) {
        for (let dx = 0; dx < 6; dx++) {
          for (let fy = Math.max(2, baseY - 5); fy <= baseY; fy++) {
            setLocal(x0 + dx, fy, z0 + dz, BlockId.Cobblestone);
          }
          for (let y = baseY + 1; y < CHUNK_HEIGHT - 1; y++) {
            setLocal(x0 + dx, y, z0 + dz, BlockId.Air);
          }
        }
      }
      // Tall Dark Spruce Watchtower with lookout balcony & Outpost loot chest
      for (let dy = 1; dy <= 8; dy++) {
        for (let dz = 0; dz < 6; dz++) {
          for (let dx = 0; dx < 6; dx++) {
            const onEdge = dx === 0 || dx === 5 || dz === 0 || dz === 5;
            const isCorner = (dx === 0 || dx === 5) && (dz === 0 || dz === 5);
            const isDoor = dz === 5 && (dx === 2 || dx === 3) && dy <= 2;
            if (isDoor) continue;
            if (dy === 4 || dy === 8) {
              setLocal(x0 + dx, baseY + dy, z0 + dz, BlockId.OakPlanks);
            } else if (isCorner) {
              setLocal(x0 + dx, baseY + dy, z0 + dz, BlockId.SpruceLog);
            } else if (onEdge && dy < 8) {
              const isWindow = (dy === 2 || dy === 6) && (dx === 2 || dx === 3 || dz === 2 || dz === 3);
              setLocal(x0 + dx, baseY + dy, z0 + dz, isWindow ? BlockId.Air : BlockId.Cobblestone);
            }
          }
        }
      }
      for (let dx = 0; dx < 6; dx++) {
        setLocal(x0 + dx, baseY + 9, z0, BlockId.OakFence);
        setLocal(x0 + dx, baseY + 9, z0 + 5, BlockId.OakFence);
      }
      setLocal(x0 + 2, baseY + 9, z0 + 2, BlockId.Chest);
      setLocal(x0 + 3, baseY + 9, z0 + 2, BlockId.SmithingTable);
      setLocal(x0 + 1, baseY + 9, z0 + 1, BlockId.Lantern);
      setLocal(x0 + 4, baseY + 9, z0 + 4, BlockId.Lantern);
      for (let dy = 1; dy <= 8; dy++) {
        setLocal(x0 + 1, baseY + dy, z0 + 4, BlockId.Ladder);
      }
      return;
    }

    // 1g. Sunken Shipwreck in chunk (1, 1) at world (~24, 15, 28) — Submerged Oak Hull + Heart of the Sea Chest!
    if (cx === 1 && cz === 1) {
      const hullY = 14;
      for (let dz = 9; dz <= 14; dz++) {
        for (let dx = 4; dx <= 12; dx++) {
          for (let y = hullY; y <= SEA_LEVEL; y++) {
            setLocal(dx, y, dz, BlockId.Water);
          }
          const isRim = dx === 4 || dx === 12 || dz === 9 || dz === 14;
          setLocal(dx, hullY, dz, BlockId.SpruceLog);
          if (isRim) {
            setLocal(dx, hullY + 1, dz, BlockId.OakPlanks);
            setLocal(dx, hullY + 2, dz, BlockId.OakPlanks);
          }
        }
      }
      // Broken mast & treasure chest with Heart of the Sea + Trident
      for (let my = hullY + 1; my <= SEA_LEVEL - 1; my++) {
        setLocal(8, my, 11, BlockId.OakLog);
      }
      setLocal(6, hullY + 1, 11, BlockId.Chest);
      setLocal(10, hullY + 1, 11, BlockId.SeaLantern);
      return;
    }

    // 1h. Ocean Monument Temple in chunk (-3, -3) at world (~-38, 12, -36) — Prismarine + Sea Lanterns!
    if (cx === -3 && cz === -3) {
      const floorY = 11;
      for (let dz = 3; dz <= 13; dz++) {
        for (let dx = 3; dx <= 13; dx++) {
          for (let y = floorY; y <= SEA_LEVEL; y++) {
            setLocal(dx, y, dz, BlockId.Water);
          }
          setLocal(dx, floorY, dz, BlockId.Prismarine);
          const onWall = dx === 3 || dx === 13 || dz === 3 || dz === 13;
          if (onWall) {
            for (let dy = 1; dy <= 5; dy++) {
              const isEntrance = dz === 13 && dx >= 7 && dx <= 9 && dy <= 3;
              if (!isEntrance) {
                setLocal(dx, floorY + dy, dz, dy === 3 && (dx === 8 || dz === 8) ? BlockId.SeaLantern : BlockId.Prismarine);
              }
            }
          }
          // Stepped temple roof
          if (dx >= 4 && dx <= 12 && dz >= 4 && dz <= 12) {
            setLocal(dx, floorY + 6, dz, BlockId.Prismarine);
          }
          if (dx >= 6 && dx <= 10 && dz >= 6 && dz <= 10) {
            setLocal(dx, floorY + 7, dz, BlockId.Prismarine);
          }
        }
      }
      // Sea Lantern sanctum & Gold Block core + Prismarine Conduit Shrine!
      setLocal(8, floorY + 1, 8, BlockId.GoldBlock);
      setLocal(8, floorY + 2, 8, BlockId.SeaLantern);
      setLocal(6, floorY + 1, 8, BlockId.Chest);
      setLocal(10, floorY + 1, 8, BlockId.Conduit);
      setLocal(8, floorY + 8, 8, BlockId.SeaLantern);
      return;
    }

    // 2. Procedural Outer Landmarks (Desert Sandstone Pyramid / Stone Watchtower Ruins — naturally sparse)
    if (Math.abs(cx) <= 2 && Math.abs(cz) <= 2) return;
    const structHash = this.detailNoise.coordHash(cx * 17 + 3, 91, cz * 19 - 7);
    if (structHash < 0.94) return;

    const centerIdx = 8 * CHUNK_SIZE + 8;
    const baseY = heights[centerIdx];
    const biome = biomes[centerIdx];
    if (baseY <= SEA_LEVEL + 1 || baseY >= CHUNK_HEIGHT - 15) return;

    if (biome === 'Desert') {
      this.buildDesertPyramid(blocks, baseY);
    } else if (biome === 'Plains' || biome === 'Oak Forest' || biome === 'Birch Forest' || biome === 'Taiga') {
      // Cobblestone Watchtower Ruin with lantern light & treasure chest
      for (let lz = 6; lz <= 10; lz++) {
        for (let lx = 6; lx <= 10; lx++) {
          for (let fy = Math.max(2, baseY - 3); fy <= baseY; fy++) {
            setLocal(lx, fy, lz, BlockId.MossyCobble);
          }
          for (let dy = 1; dy <= 6; dy++) {
            const onWall = lx === 6 || lx === 10 || lz === 6 || lz === 10;
            const isDoor = lz === 10 && lx === 8 && dy <= 2;
            const isBattlement = dy === 6 && (lx + lz) % 2 === 0;
            if (isDoor) {
              setLocal(lx, baseY + dy, lz, BlockId.Air);
            } else if (onWall && (dy < 6 || isBattlement)) {
              const wallId = (lx + dy + lz) % 4 === 0 ? BlockId.MossyCobble : BlockId.Cobblestone;
              setLocal(lx, baseY + dy, lz, dy === 3 && (lx === 8 || lz === 8) ? BlockId.Air : wallId);
            } else {
              setLocal(lx, baseY + dy, lz, BlockId.Air);
            }
          }
        }
      }
      setLocal(8, baseY + 1, 7, BlockId.Chest);
      setLocal(7, baseY + 2, 7, BlockId.Lantern);
      setLocal(9, baseY + 2, 7, BlockId.Lantern);
    }
  }

  /**
   * Builds a grand Desert Pyramid with stepped sandstone roof, twin carved front towers,
   * vaulted sanctum, and an underground treasure shaft guarded by a Pressure Plate + 3x3 TNT trap
   * and 4 treasure chests.
   */
  private buildDesertPyramid(blocks: Uint8Array, baseY: number): void {
    const setLocal = (lx: number, y: number, lz: number, id: BlockId) => {
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 2 || y >= CHUNK_HEIGHT - 1) return;
      blocks[blockIndex(lx, y, lz)] = id;
    };

    // Level foundation & outer courtyard sand apron
    for (let lz = 1; lz <= 14; lz++) {
      for (let lx = 1; lx <= 14; lx++) {
        for (let fy = Math.max(2, baseY - 8); fy <= baseY; fy++) {
          setLocal(lx, fy, lz, BlockId.Sandstone);
        }
        for (let cy = baseY + 1; cy <= Math.min(CHUNK_HEIGHT - 2, baseY + 9); cy++) {
          setLocal(lx, cy, lz, BlockId.Air);
        }
      }
    }

    // Stepped pyramid body (6 tiers from 2..13 up to 7..8)
    for (let layer = 0; layer < 6; layer++) {
      const min = 2 + layer;
      const max = 13 - layer;
      for (let lz = min; lz <= max; lz++) {
        for (let lx = min; lx <= max; lx++) {
          const onBorder = lx === min || lx === max || lz === min || lz === max;
          if (onBorder || layer === 5) {
            const isTrim = layer === 2 && (lx === 7 || lx === 8 || lz === 7 || lz === 8);
            setLocal(lx, baseY + 1 + layer, lz, isTrim ? BlockId.ChiseledSandstone : BlockId.Sandstone);
          } else {
            setLocal(lx, baseY + 1 + layer, lz, BlockId.Air);
          }
        }
      }
    }
    // Glowing pyramid apex capstone
    setLocal(7, baseY + 7, 7, BlockId.ChiseledSandstone);
    setLocal(8, baseY + 7, 7, BlockId.ChiseledSandstone);
    setLocal(7, baseY + 7, 8, BlockId.ChiseledSandstone);
    setLocal(8, baseY + 7, 8, BlockId.ChiseledSandstone);

    // Twin iconic front towers flanking the South entrance
    for (const tx of [1, 11]) {
      for (let dy = 1; dy <= 7; dy++) {
        for (let dz = 0; dz < 4; dz++) {
          for (let dx = 0; dx < 4; dx++) {
            const onWall = dx === 0 || dx === 3 || dz === 0 || dz === 3;
            if (!onWall && dy < 7) continue;
            const isGlyph = dy === 4 && (dx === 1 || dx === 2) && dz === 3;
            const isSlit = dy === 5 && dx === 1 && dz === 3;
            setLocal(
              tx + dx,
              baseY + dy,
              11 + dz,
              isSlit ? BlockId.Air : isGlyph ? BlockId.ChiseledSandstone : BlockId.Sandstone,
            );
          }
        }
      }
      setLocal(tx + 1, baseY + 8, 12, BlockId.Lantern);
    }

    // Grand entrance doorway (facing South +Z)
    for (let dy = 1; dy <= 3; dy++) {
      setLocal(7, baseY + dy, 13, BlockId.Air);
      setLocal(8, baseY + dy, 13, BlockId.Air);
      setLocal(7, baseY + dy, 12, BlockId.Air);
      setLocal(8, baseY + dy, 12, BlockId.Air);
    }
    setLocal(6, baseY + 3, 13, BlockId.ChiseledSandstone);
    setLocal(9, baseY + 3, 13, BlockId.ChiseledSandstone);

    // Decorative sanctum floor mosaic + central blue wool seal over hidden treasure shaft
    setLocal(7, baseY, 7, BlockId.WoolBlue);
    setLocal(8, baseY, 7, BlockId.ChiseledSandstone);
    setLocal(7, baseY, 8, BlockId.ChiseledSandstone);
    setLocal(6, baseY, 7, BlockId.ChiseledSandstone);
    setLocal(7, baseY, 6, BlockId.ChiseledSandstone);
    setLocal(5, baseY + 2, 5, BlockId.Torch);
    setLocal(10, baseY + 2, 5, BlockId.Torch);
    setLocal(5, baseY + 2, 10, BlockId.Torch);
    setLocal(10, baseY + 2, 10, BlockId.Torch);

    // Underground Treasure Shaft (baseY - 5 .. baseY - 1) with Stone Pressure Plate + 3x3 TNT Trap + 4 Chests
    const vaultY = Math.max(5, baseY - 5);
    for (let y = vaultY; y < baseY; y++) {
      for (let lz = 6; lz <= 8; lz++) {
        for (let lx = 6; lx <= 8; lx++) {
          setLocal(lx, y, lz, BlockId.Air);
        }
      }
    }
    // 4 Treasure Chest alcoves at vault floor level
    const alcoves: Array<[number, number]> = [
      [5, 7],
      [9, 7],
      [7, 5],
      [7, 9],
    ];
    for (const [ax, az] of alcoves) {
      setLocal(ax, vaultY, az, BlockId.Chest);
      setLocal(ax, vaultY + 1, az, BlockId.Air);
    }
    // 3x3 TNT Trap beneath vault floor + Pressure Plate directly in the center!
    for (let lz = 6; lz <= 8; lz++) {
      for (let lx = 6; lx <= 8; lx++) {
        setLocal(lx, vaultY - 1, lz, BlockId.TNT);
      }
    }
    setLocal(7, vaultY, 7, BlockId.PressurePlate);
  }

  /**
   * Carves underground Abandoned Mineshafts (chunks 0,1 & 1,1 with surface entrance shaft)
   * and Lush Caves (chunks -1,1 & 2,-1 plus procedural outer grottoes).
   */
  private placeUndergroundDungeonsInChunk(
    blocks: Uint8Array,
    cx: number,
    cz: number,
    heights: Int16Array,
  ): void {
    const setLocal = (lx: number, y: number, lz: number, id: BlockId) => {
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 2 || y >= CHUNK_HEIGHT - 2) return;
      blocks[blockIndex(lx, y, lz)] = id;
    };

    // 1. Abandoned Mineshaft spanning chunks (0, 1) and (1, 1) at y = 12..15
    if ((cx === 0 || cx === 1) && cz === 1) {
      const floorY = 11;
      // Main East-West Mineshaft Gallery along lz = 7..9
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        for (let lz = 7; lz <= 9; lz++) {
          setLocal(lx, floorY, lz, BlockId.OakPlanks);
          for (let dy = 1; dy <= 3; dy++) {
            setLocal(lx, floorY + dy, lz, BlockId.Air);
          }
        }
        // Continuous Railway track with Powered Rail boosters
        setLocal(lx, floorY + 1, 8, lx % 5 === 0 ? BlockId.PoweredRail : BlockId.Rail);

        // Timber support arches + hanging lanterns every 4 blocks
        if (lx % 4 === 2) {
          setLocal(lx, floorY + 1, 7, BlockId.OakFence);
          setLocal(lx, floorY + 2, 7, BlockId.OakFence);
          setLocal(lx, floorY + 1, 9, BlockId.OakFence);
          setLocal(lx, floorY + 2, 9, BlockId.OakFence);
          setLocal(lx, floorY + 3, 7, BlockId.OakPlanks);
          setLocal(lx, floorY + 3, 8, BlockId.OakPlanks);
          setLocal(lx, floorY + 3, 9, BlockId.OakPlanks);
          if (lx % 8 === 2) {
            setLocal(lx, floorY + 2, 8, BlockId.Lantern);
          }
        }

        // Cobwebs clinging to upper corners & exposed ore veins along walls
        if (lx % 5 === 3) {
          setLocal(lx, floorY + 3, 7, BlockId.Cobweb);
        }
        if (lx % 7 === 4) {
          setLocal(lx, floorY + 2, 6, BlockId.IronOre);
          setLocal(lx, floorY + 1, 10, cx === 1 ? BlockId.DiamondOre : BlockId.GoldOre);
        }
      }

      if (cx === 0) {
        // Cross-corridor North-South along lx = 7..9, lz = 2..14
        for (let lz = 2; lz <= 14; lz++) {
          for (let lx = 7; lx <= 9; lx++) {
            setLocal(lx, floorY, lz, BlockId.OakPlanks);
            for (let dy = 1; dy <= 3; dy++) {
              setLocal(lx, floorY + dy, lz, BlockId.Air);
            }
          }
          setLocal(8, floorY + 1, lz, BlockId.Rail);
        }
        setLocal(7, floorY + 3, 4, BlockId.Cobweb);
        setLocal(9, floorY + 3, 12, BlockId.Cobweb);
        setLocal(4, floorY + 1, 7, BlockId.Chest);

        // Surface Mine Entrance Shaft at (8, surfaceY -> floorY, 3) with Ladder + Wooden Headframe!
        const surfY = Math.max(SEA_LEVEL + 2, heights[3 * CHUNK_SIZE + 8]);
        for (let y = floorY + 1; y <= surfY + 3; y++) {
          setLocal(8, y, 3, BlockId.Air);
          setLocal(8, y, 4, BlockId.Air);
          if (y <= surfY) {
            setLocal(8, y, 2, BlockId.Cobblestone);
            setLocal(8, y, 3, BlockId.Ladder);
          }
        }
        // Timber headframe arch above ground so player can easily find the Mineshaft!
        for (let dy = 1; dy <= 3; dy++) {
          setLocal(7, surfY + dy, 3, BlockId.OakFence);
          setLocal(9, surfY + dy, 3, BlockId.OakFence);
        }
        setLocal(7, surfY + 4, 3, BlockId.OakPlanks);
        setLocal(8, surfY + 4, 3, BlockId.OakPlanks);
        setLocal(9, surfY + 4, 3, BlockId.OakPlanks);
        setLocal(8, surfY + 3, 3, BlockId.Lantern);
      } else {
        // End of East Mineshaft treasure alcove
        setLocal(13, floorY + 1, 7, BlockId.Chest);
        setLocal(13, floorY + 2, 9, BlockId.Cobweb);
      }
    }

    // 2. Lush Caves — underground verdant Moss & Glow Vines grottoes
    const isFixedLush = (cx === -1 && cz === 1) || (cx === 2 && cz === -1);
    const lushHash = this.detailNoise.coordHash(cx * 23 + 7, 53, cz * 29 - 11);
    if (isFixedLush || (Math.abs(cx) >= 2 && lushHash > 0.78)) {
      const centerX = 8;
      const centerZ = 8;
      const centerY = 13;
      const radX = 5.6;
      const radY = 3.8;
      for (let dz = -6; dz <= 6; dz++) {
        for (let dx = -6; dx <= 6; dx++) {
          const lx = centerX + dx;
          const lz = centerZ + dz;
          if (lx < 1 || lx >= CHUNK_SIZE - 1 || lz < 1 || lz >= CHUNK_SIZE - 1) continue;
          const surfY = heights[lz * CHUNK_SIZE + lx];
          if (surfY < 20) continue;

          for (let dy = -4; dy <= 4; dy++) {
            const y = centerY + dy;
            if (y < 4 || y >= surfY - 3) continue;
            const normDist = (dx * dx + dz * dz) / (radX * radX) + (dy * dy) / (radY * radY);
            if (normDist < 0.85) {
              setLocal(lx, y, lz, y <= 10 ? BlockId.Water : BlockId.Air);
            } else if (normDist < 1.18) {
              // Line shell floor & ceiling with lush MossBlock
              setLocal(lx, y, lz, BlockId.MossBlock);
            }
          }
        }
      }
      // Hang glowing GlowVines from mossy cave ceiling + sprout cave flora on moss shelves
      for (let lz = 3; lz <= 13; lz++) {
        for (let lx = 3; lx <= 13; lx++) {
          const h = this.detailNoise.coordHash(cx * 16 + lx, 303, cz * 16 + lz);
          for (let y = 15; y >= 13; y--) {
            if (
              blocks[blockIndex(lx, y + 1, lz)] === BlockId.MossBlock &&
              blocks[blockIndex(lx, y, lz)] === BlockId.Air &&
              h > 0.76
            ) {
              setLocal(lx, y, lz, BlockId.GlowVines);
              if (h > 0.88 && blocks[blockIndex(lx, y - 1, lz)] === BlockId.Air) {
                setLocal(lx, y - 1, lz, h > 0.93 ? BlockId.GlowBerries : BlockId.GlowVines);
              }
              break;
            }
          }
          // Floor grass / golden flowers on dry moss ledges
          for (let y = 10; y <= 12; y++) {
            if (
              blocks[blockIndex(lx, y, lz)] === BlockId.MossBlock &&
              blocks[blockIndex(lx, y + 1, lz)] === BlockId.Air &&
              h < 0.24
            ) {
              setLocal(lx, y + 1, lz, h < 0.08 ? BlockId.FlowerYellow : BlockId.TallGrass);
              break;
            }
          }
        }
      }
    }

    // 3. Hollow Amethyst Geodes (deterministic near spawn in chunk (0, -1) + procedural deep chunks!)
    const isFixedGeode = (cx === 0 && cz === -1) || (cx === -2 && cz === 0);
    const geoHash = this.detailNoise.coordHash(cx * 37 + 11, 89, cz * 41 - 17);
    if (isFixedGeode || geoHash > 0.84) {
      const gx = 8;
      const gy = 10;
      const gz = 8;
      const outerR = 4.2;
      const midR = 3.2;
      const innerR = 2.2;
      for (let dy = -4; dy <= 4; dy++) {
        for (let dz = -4; dz <= 4; dz++) {
          for (let dx = -4; dx <= 4; dx++) {
            const dist = Math.hypot(dx, dy, dz);
            if (dist > outerR) continue;
            const lx = gx + dx;
            const ly = gy + dy;
            const lz = gz + dz;
            if (dist > midR) {
              setLocal(lx, ly, lz, BlockId.Obsidian);
            } else if (dist > innerR) {
              setLocal(lx, ly, lz, BlockId.AmethystBlock);
            } else {
              setLocal(lx, ly, lz, BlockId.Air);
            }
          }
        }
      }
      // Sparkling Amethyst Clusters inside the hollow geode chamber
      setLocal(gx, gy - 1, gz, BlockId.AmethystCluster);
      setLocal(gx + 1, gy, gz, BlockId.AmethystCluster);
      setLocal(gx - 1, gy, gz, BlockId.AmethystCluster);
      setLocal(gx, gy, gz + 1, BlockId.AmethystCluster);
      setLocal(gx, gy + 1, gz, BlockId.AmethystCluster);
    }

    // 4. Deep Dark Ancient City Sanctuary in chunk (-3, 1) at world (~-36, 9, 28) — Sculk, Sculk Sensors & Warden Arena!
    if (cx === -3 && cz === 1) {
      const floorY = 6;
      for (let dz = 2; dz <= 14; dz++) {
        for (let dx = 2; dx <= 14; dx++) {
          for (let y = floorY + 1; y <= floorY + 7; y++) {
            setLocal(dx, y, dz, BlockId.Air);
          }
          const isSculk = (dx + dz) % 2 === 0 || (dx >= 5 && dx <= 11 && dz >= 5 && dz <= 11);
          setLocal(dx, floorY, dz, isSculk ? BlockId.SculkBlock : BlockId.Deepslate);
          setLocal(dx, floorY + 8, dz, BlockId.Deepslate);
        }
      }
      // Deepslate Ancient Arch Portal Frame + Acoustic Sculk Sensors + Ancient Loot Chests
      for (let dx = 6; dx <= 10; dx++) {
        setLocal(dx, floorY + 1, 4, BlockId.Deepslate);
        setLocal(dx, floorY + 6, 4, BlockId.Deepslate);
      }
      for (let dy = 2; dy <= 5; dy++) {
        setLocal(6, floorY + dy, 4, BlockId.Deepslate);
        setLocal(10, floorY + dy, 4, BlockId.Deepslate);
      }
      setLocal(5, floorY + 1, 8, BlockId.SculkSensor);
      setLocal(11, floorY + 1, 8, BlockId.SculkSensor);
      setLocal(8, floorY + 1, 11, BlockId.SculkSensor);
      setLocal(8, floorY + 1, 6, BlockId.Chest);
      setLocal(4, floorY + 1, 12, BlockId.Chest);
      setLocal(4, floorY + 3, 4, BlockId.Lantern);
      setLocal(12, floorY + 3, 4, BlockId.Lantern);
      setLocal(4, floorY + 3, 12, BlockId.Lantern);
      setLocal(12, floorY + 3, 12, BlockId.Lantern);
    }
  }

  private generateNetherChunk(cx: number, cz: number): ChunkData {
    const blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = startX + lx;
        const wz = startZ + lz;
        const biome = this.getBiomeAt(wx, wz);
        const floorY = this.getSurfaceHeightAt(wx, wz);
        const ceilNoise = this.noise.fbm2D(wx * 0.03 + 90, wz * 0.03 - 45, 2);
        const ceilY = Math.max(44, Math.min(56, Math.floor(51 + ceilNoise * 6)));

        for (let y = 0; y < CHUNK_HEIGHT; y++) {
          let id = BlockId.Air;
          if (y === 0 || y === CHUNK_HEIGHT - 1) {
            id = BlockId.Bedrock;
          } else if ((y === 1 || y === CHUNK_HEIGHT - 2) && this.detailNoise.coordHash(wx, y, wz) < 0.55) {
            id = BlockId.Bedrock;
          } else if (y <= floorY || y >= ceilY) {
            const oreH = this.detailNoise.coordHash(wx * 3 + 5, y * 5 + 13, wz * 3 - 7);
            if (y === floorY && biome === 'Soul Valley' && floorY <= NETHER_LAVA_LEVEL + 6) {
              id = BlockId.SoulSand;
            } else if (y === floorY && floorY <= NETHER_LAVA_LEVEL + 2 && oreH < 0.45) {
              id = BlockId.SoulSand;
            } else if (y >= 5 && y <= 18 && oreH > 0.986) {
              id = BlockId.AncientDebris;
            } else if (oreH > 0.955) {
              id = BlockId.QuartzOre;
            } else if (oreH > 0.946 && y < 38) {
              id = BlockId.Glowstone;
            } else if (y <= 14 && oreH < 0.16) {
              id = BlockId.Blackstone;
            } else {
              id = BlockId.Netherrack;
            }
            // Carve dramatic Nether cavern tunnels through mid-rock
            if (y > NETHER_LAVA_LEVEL + 1 && y < ceilY - 2 && y < floorY - 1) {
              const cav = this.caveNoise.noise3D(wx * 0.06, y * 0.08, wz * 0.06);
              if (cav > 0.34) id = BlockId.Air;
            }
          } else if (y <= NETHER_LAVA_LEVEL) {
            id = BlockId.Lava;
          }
          blocks[blockIndex(lx, y, lz)] = id;
        }

        // Glowstone ceiling clusters hanging into caverns
        const glowH = this.detailNoise.coordHash(wx, 31, wz);
        if (glowH > 0.975 && ceilY > 44 && ceilY < 56) {
          const drop = 2 + Math.floor((glowH - 0.975) * 120);
          for (let dy = 1; dy <= Math.min(4, drop); dy++) {
            const gy = ceilY - dy;
            if (gy > floorY + 4) {
              blocks[blockIndex(lx, gy, lz)] = BlockId.Glowstone;
            }
          }
        }
      }
    }

    // Nether Fortress Citadel in chunk (1, 0) — Boss Courtyard & Blaze Spires!
    if (cx === 1 && cz === 0) {
      const setLocal = (lx: number, y: number, lz: number, id: BlockId) => {
        if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 1 || y >= CHUNK_HEIGHT - 2) return;
        blocks[blockIndex(lx, y, lz)] = id;
      };
      const deckY = 23;
      // Carve dramatic Lava ocean beneath the Citadel deck + clear boss courtyard above
      for (let lz = 2; lz <= 13; lz++) {
        for (let lx = 2; lx <= 13; lx++) {
          for (let y = 9; y <= deckY - 1; y++) {
            setLocal(lx, y, lz, y <= NETHER_LAVA_LEVEL ? BlockId.Lava : BlockId.Air);
          }
          for (let y = deckY + 1; y <= deckY + 12; y++) {
            setLocal(lx, y, lz, BlockId.Air);
          }
          setLocal(lx, deckY, lz, BlockId.NetherBricks);
          const isCorner = (lx === 2 || lx === 13) && (lz === 2 || lz === 13);
          const isEdge = lx === 2 || lx === 13 || lz === 2 || lz === 13;
          if (isCorner) {
            for (let y = 6; y <= deckY + 5; y++) {
              setLocal(lx, y, lz, BlockId.NetherBricks);
            }
            setLocal(lx, deckY + 6, lz, BlockId.Glowstone);
          } else if (isEdge && (lx + lz) % 2 === 0 && !(lx === 2 && lz >= 6 && lz <= 9)) {
            setLocal(lx, deckY + 1, lz, BlockId.NetherBricks);
          }
        }
      }
      // Bridge walkway extending toward Nether Spawn (-X)
      for (let lx = 0; lx <= 2; lx++) {
        for (let lz = 6; lz <= 9; lz++) {
          setLocal(lx, deckY, lz, BlockId.NetherBricks);
          for (let y = deckY + 1; y <= deckY + 5; y++) {
            setLocal(lx, y, lz, BlockId.Air);
          }
        }
      }
      setLocal(8, deckY + 1, 8, BlockId.Chest);
      setLocal(6, deckY + 1, 6, BlockId.Lantern);
      setLocal(10, deckY + 1, 6, BlockId.Lantern);
      setLocal(6, deckY + 1, 10, BlockId.Lantern);
      setLocal(10, deckY + 1, 10, BlockId.Lantern);
    }

    // Nether Bastion Remnant in chunk (1, 1) — Blackstone Walls, Gilded Blackstone & Piglin Gold Vault!
    if (cx === 1 && cz === 1) {
      const setLocal = (lx: number, y: number, lz: number, id: BlockId) => {
        if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 1 || y >= CHUNK_HEIGHT - 2) return;
        blocks[blockIndex(lx, y, lz)] = id;
      };
      const deckY = 21;
      for (let lz = 2; lz <= 13; lz++) {
        for (let lx = 2; lx <= 13; lx++) {
          for (let y = deckY + 1; y <= deckY + 9; y++) {
            setLocal(lx, y, lz, BlockId.Air);
          }
          setLocal(lx, deckY, lz, (lx + lz) % 5 === 0 ? BlockId.GildedBlackstone : BlockId.Blackstone);
          const onWall = lx === 2 || lx === 13 || lz === 2 || lz === 13;
          if (onWall) {
            for (let dy = 1; dy <= 6; dy++) {
              const isGate = lz === 2 && lx >= 6 && lx <= 9 && dy <= 3;
              if (!isGate) {
                setLocal(lx, deckY + dy, lz, (lx + dy + lz) % 7 === 0 ? BlockId.GildedBlackstone : BlockId.Blackstone);
              }
            }
          }
        }
      }
      // Central Gold Vault + Ancient Debris trophy + Smithing Table + Bastion Chest
      setLocal(7, deckY + 1, 8, BlockId.GoldBlock);
      setLocal(8, deckY + 1, 8, BlockId.GoldBlock);
      setLocal(7, deckY + 2, 8, BlockId.AncientDebris);
      setLocal(9, deckY + 1, 8, BlockId.Chest);
      setLocal(6, deckY + 1, 8, BlockId.SmithingTable);
      setLocal(4, deckY + 2, 4, BlockId.Lantern);
      setLocal(11, deckY + 2, 11, BlockId.Lantern);
    }

    // Apply persisted Nether modifications in O(k)
    const hasMods = this.applyChunkModifications(cx, cz, blocks);
    return this.finalizeChunk(cx, cz, blocks, hasMods);
  }

  /**
   * Generates a floating End Stone island hovering above the cosmic void, ringed by
   * 6 towering Obsidian Pillars (for End Crystals), a central Bedrock Exit Fountain,
   * and a guaranteed-safe Obsidian Arrival Platform at (0, END_ISLAND_BASE_Y, 24).
   */
  private generateEndChunk(cx: number, cz: number): ChunkData {
    const blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;
    const setLocal = (lx: number, y: number, lz: number, id: BlockId) => {
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 0 || y >= CHUNK_HEIGHT) return;
      blocks[blockIndex(lx, y, lz)] = id;
    };

    let maxNonAirY = 1;
    const pillars = computeEndPillarPositions(END_ISLAND_BASE_Y);

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = startX + lx;
        const wz = startZ + lz;
        const dist = Math.hypot(wx, wz);
        const edgeWarp = this.noise.fbm2D(wx * 0.05, wz * 0.05, 2) * 4.5;
        const effectiveRadius = END_ISLAND_RADIUS + edgeWarp;

        if (dist <= effectiveRadius) {
          const topY = this.getSurfaceHeightAt(wx, wz);
          const norm = Math.max(0, 1 - dist / Math.max(1, effectiveRadius));
          const underNoise = this.detailNoise.fbm2D(wx * 0.09, wz * 0.09, 2) * 3.5;
          const thickness = Math.max(2, Math.floor(3 + Math.pow(norm, 0.72) * 14 + underNoise));
          const bottomY = Math.max(4, topY - thickness);

          for (let y = bottomY; y <= topY; y++) {
            setLocal(lx, y, lz, BlockId.EndStone);
          }
          if (topY > maxNonAirY) maxNonAirY = topY;
        }

        // Outer Purpur chorus-ruin stepping stones in distance
        if (dist > END_ISLAND_RADIUS + 14 && dist < END_ISLAND_RADIUS + 26) {
          const islandH = this.detailNoise.fbm2D(wx * 0.06 + 41, wz * 0.06 - 29, 2);
          if (islandH > 0.34) {
            const topY = END_ISLAND_BASE_Y + Math.floor((islandH - 0.34) * 18);
            for (let y = Math.max(14, topY - 4); y <= topY; y++) {
              setLocal(lx, y, lz, y === topY && (wx + wz) % 3 === 0 ? BlockId.PurpurBlock : BlockId.EndStone);
            }
            if (topY > maxNonAirY) maxNonAirY = topY;
          }
        }
      }
    }

    // Stamp the 6 towering Obsidian Pillars + Bedrock Crystal pedestals
    for (const p of pillars) {
      const r = p.radius;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (r >= 2 && Math.abs(dx) === r && Math.abs(dz) === r) continue;
          const wx = p.x + dx;
          const wz = p.z + dz;
          if (worldToChunk(wx) !== cx || worldToChunk(wz) !== cz) continue;
          const lx = worldToLocal(wx);
          const lz = worldToLocal(wz);
          const floorY = Math.max(12, this.getSurfaceHeightAt(wx, wz) - 2);
          for (let y = floorY; y <= p.topY; y++) {
            setLocal(lx, y, lz, BlockId.Obsidian);
          }
          if (dx === 0 && dz === 0) {
            setLocal(lx, p.topY + 1, lz, BlockId.Bedrock);
          }
          // Subtle Purpur crown corners on caged spires
          if (p.caged && Math.abs(dx) === r && Math.abs(dz) === 0) {
            setLocal(lx, p.topY + 1, lz, BlockId.PurpurBlock);
            setLocal(lx, p.topY + 2, lz, BlockId.PurpurBlock);
          }
          if (p.topY + 3 > maxNonAirY) maxNonAirY = Math.min(CHUNK_HEIGHT - 1, p.topY + 3);
        }
      }
    }

    // Central Bedrock Exit Fountain at (0, END_ISLAND_BASE_Y, 0)
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
        if (worldToChunk(dx) !== cx || worldToChunk(dz) !== cz) continue;
        const lx = worldToLocal(dx);
        const lz = worldToLocal(dz);
        const isRim = Math.abs(dx) === 2 || Math.abs(dz) === 2;
        setLocal(lx, END_ISLAND_BASE_Y, lz, BlockId.Bedrock);
        setLocal(lx, END_ISLAND_BASE_Y + 1, lz, isRim ? BlockId.Bedrock : BlockId.Air);
        for (let y = END_ISLAND_BASE_Y + 2; y <= END_ISLAND_BASE_Y + 6; y++) {
          setLocal(lx, y, lz, BlockId.Air);
        }
        if (dx === 0 && dz === 0) {
          for (let dy = 1; dy <= 3; dy++) {
            setLocal(lx, END_ISLAND_BASE_Y + dy, lz, BlockId.Bedrock);
          }
        }
        if ((Math.abs(dx) === 1 && dz === 0) || (dx === 0 && Math.abs(dz) === 1)) {
          setLocal(lx, END_ISLAND_BASE_Y + 3, lz, BlockId.Torch);
        }
        if (END_ISLAND_BASE_Y + 6 > maxNonAirY) maxNonAirY = END_ISLAND_BASE_Y + 6;
      }
    }

    // Guaranteed-safe Obsidian Arrival Platform at (0, END_ISLAND_BASE_Y, END_ARRIVAL_Z)
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const wx = dx;
        const wz = END_ARRIVAL_Z + dz;
        if (worldToChunk(wx) !== cx || worldToChunk(wz) !== cz) continue;
        const lx = worldToLocal(wx);
        const lz = worldToLocal(wz);
        setLocal(lx, END_ISLAND_BASE_Y, lz, BlockId.Obsidian);
        for (let dy = 1; dy <= 4; dy++) {
          setLocal(lx, END_ISLAND_BASE_Y + dy, lz, BlockId.Air);
        }
        if (Math.abs(dx) === 2 && Math.abs(dz) === 2) {
          setLocal(lx, END_ISLAND_BASE_Y + 1, lz, BlockId.PurpurBlock);
          setLocal(lx, END_ISLAND_BASE_Y + 2, lz, BlockId.Lantern);
        }
        if (END_ISLAND_BASE_Y + 4 > maxNonAirY) maxNonAirY = END_ISLAND_BASE_Y + 4;
      }
    }

    // Apply persisted End modifications in O(k)
    const hasMods = this.applyChunkModifications(cx, cz, blocks);
    return this.finalizeChunk(cx, cz, blocks, hasMods);
  }

  private pickUndergroundBlock(wx: number, y: number, wz: number): BlockId {
    const oreVal = this.detailNoise.coordHash(wx * 3 + 7, y * 5 + 11, wz * 3 - 13);
    if (y <= 10 && oreVal > 0.988) return BlockId.DiamondOre;
    if (y <= 14 && oreVal > 0.982 && oreVal <= 0.988) return BlockId.EmeraldOre;
    if (y <= 15 && oreVal > 0.972 && oreVal <= 0.982) return BlockId.GoldOre;
    if (y <= 16 && oreVal > 0.960 && oreVal <= 0.972) return BlockId.RedstoneOre;
    if (y <= 24 && oreVal > 0.942 && oreVal <= 0.960) return BlockId.IronOre;
    if (y <= 34 && oreVal > 0.916 && oreVal <= 0.942) return BlockId.CoalOre;
    if (y <= 18 && oreVal < 0.03) return BlockId.Gravel;
    if (y <= 14) return BlockId.Deepslate;
    return BlockId.Stone;
  }

  private placeSpruceTreeInChunk(
    blocks: Uint8Array,
    lx: number,
    baseY: number,
    lz: number,
    wx: number,
    wz: number,
  ): void {
    const trunkH = 6 + Math.floor(this.detailNoise.coordHash(wx, 129, wz) * 3);
    // Conical pine tiers
    for (let dy = 2; dy <= trunkH + 1; dy++) {
      const y = baseY + dy;
      if (y < 0 || y >= CHUNK_HEIGHT) continue;
      const radius = dy >= trunkH + 1 ? 0 : dy >= trunkH - 1 ? 1 : dy % 2 === 0 ? 2 : 1;
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (radius === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
          const nx = lx + dx;
          const nz = lz + dz;
          if (nx < 0 || nx >= CHUNK_SIZE || nz < 0 || nz >= CHUNK_SIZE) continue;
          if (blocks[blockIndex(nx, y, nz)] === BlockId.Air) {
            blocks[blockIndex(nx, y, nz)] = BlockId.SpruceLeaves;
          }
        }
      }
    }
    for (let dy = 0; dy < trunkH; dy++) {
      const y = baseY + dy;
      if (y < CHUNK_HEIGHT) {
        blocks[blockIndex(lx, y, lz)] = BlockId.SpruceLog;
      }
    }
  }

  private placeTreeInChunk(
    blocks: Uint8Array,
    lx: number,
    baseY: number,
    lz: number,
    wx: number,
    wz: number,
    isBirch: boolean,
  ): void {
    const trunkH = 4 + Math.floor(this.detailNoise.coordHash(wx, 123, wz) * 3);
    const logId = isBirch ? BlockId.BirchLog : BlockId.OakLog;
    const leafId = isBirch ? BlockId.BirchLeaves : BlockId.OakLeaves;

    // Leaves crown
    for (let dy = trunkH - 2; dy <= trunkH + 1; dy++) {
      const radius = dy >= trunkH ? 1 : 2;
      const y = baseY + dy;
      if (y < 0 || y >= CHUNK_HEIGHT) continue;
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.abs(dx) === radius && Math.abs(dz) === radius && (dy === trunkH + 1 || (dx + dz) % 2 === 0)) {
            continue;
          }
          const nx = lx + dx;
          const nz = lz + dz;
          if (nx < 0 || nx >= CHUNK_SIZE || nz < 0 || nz >= CHUNK_SIZE) continue;
          if (blocks[blockIndex(nx, y, nz)] === BlockId.Air) {
            blocks[blockIndex(nx, y, nz)] = leafId;
          }
        }
      }
    }

    // Trunk
    for (let dy = 0; dy < trunkH; dy++) {
      const y = baseY + dy;
      if (y < CHUNK_HEIGHT) {
        blocks[blockIndex(lx, y, lz)] = logId;
      }
    }
  }

  getBlock(x: number, y: number, z: number): BlockId {
    if (y < 0 || y >= CHUNK_HEIGHT) return BlockId.Air;
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const chunk = this.getChunkIfLoaded(ix >> 4, iz >> 4);
    if (!chunk) return BlockId.Air;
    return chunk.blocks[((y | 0) << 8) | ((iz & 15) << 4) | (ix & 15)] as BlockId;
  }

  /** Safe lookup that also generates the chunk if needed (used for spawn/tests) */
  getBlockOrGenerate(x: number, y: number, z: number): BlockId {
    if (y < 0 || y >= CHUNK_HEIGHT) return BlockId.Air;
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const chunk = this.getChunk(ix >> 4, iz >> 4);
    return chunk.blocks[((y | 0) << 8) | ((iz & 15) << 4) | (ix & 15)] as BlockId;
  }

  /** O(1) top-visible minimap block lookup from per-chunk cached column table. */
  getMinimapTopBlock(wx: number, wz: number): BlockId {
    const ix = Math.floor(wx);
    const iz = Math.floor(wz);
    const chunk = this.getChunkIfLoaded(ix >> 4, iz >> 4);
    if (!chunk) return BlockId.Air;
    return chunk.minimapBlockId[((iz & 15) << 4) | (ix & 15)] as BlockId;
  }

  setBlock(x: number, y: number, z: number, id: BlockId, recordMod = true): boolean {
    if (y < 0 || y >= CHUNK_HEIGHT) return false;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const cx = ix >> 4;
    const cz = iz >> 4;
    const chunk = this.getChunk(cx, cz);
    const lx = ix & 15;
    const lz = iz & 15;
    const col = (lz << 4) | lx;
    const idx = (iy << 8) | col;
    if (chunk.blocks[idx] === id) return false;

    chunk.blocks[idx] = id;
    if (id !== BlockId.Air) {
      if (iy > chunk.maxNonAirY) chunk.maxNonAirY = iy;
      if (iy < 32) chunk.nonEmptySliceLo |= 1 << iy;
      else chunk.nonEmptySliceHi |= 1 << (iy - 32);
      if (BLOCK_EMISSION_LUT[id] > 0) {
        if (iy < chunk.minEmissiveY) chunk.minEmissiveY = iy;
        if (iy > chunk.maxEmissiveY) chunk.maxEmissiveY = iy;
      }
    }

    // Incrementally update O(1) column heightMap
    const prevTop = chunk.heightMap[col];
    if (BLOCK_SOLID_LUT[id] === 1) {
      if (iy > prevTop) chunk.heightMap[col] = iy;
    } else if (iy === prevTop) {
      let newTop = 0;
      for (let sy = iy - 1; sy >= 0; sy--) {
        if (BLOCK_SOLID_LUT[chunk.blocks[(sy << 8) | col]] === 1) {
          newTop = sy;
          break;
        }
      }
      chunk.heightMap[col] = newTop;
    }

    // Incrementally update O(1) minimap column top visible block
    if (iy >= 14 && iy <= 60) {
      let topMapId = 0;
      for (let sy = 60; sy >= 14; sy--) {
        const bid = chunk.blocks[(sy << 8) | col];
        if ((BLOCK_FLAGS_LUT[bid] & BFLAG_MINIMAP_SKIP) === 0) {
          topMapId = bid;
          break;
        }
      }
      chunk.minimapBlockId[col] = topMapId;
    }

    chunk.dirty = true;
    this.terrainVersion++;

    // Mark neighbor chunks dirty when editing on a chunk boundary
    if (lx === 0) this.markDirty(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.markDirty(cx + 1, cz);
    if (lz === 0) this.markDirty(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.markDirty(cx, cz + 1);

    if (recordMod) {
      chunk.hasPlayerMods = true;
      const pKey = packBlockKey(ix, iy, iz);
      this.modifications.set(pKey, id);
      const cKey = fastChunkKey(cx, cz);
      let perChunk = this.modsByChunk.get(cKey);
      if (!perChunk) {
        perChunk = new Map();
        this.modsByChunk.set(cKey, perChunk);
      }
      perChunk.set(pKey, id);
    }
    return true;
  }

  private markDirty(cx: number, cz: number): void {
    const neighbor = this.chunks.get(fastChunkKey(cx, cz));
    if (neighbor) neighbor.dirty = true;
  }

  /**
   * Finds a guaranteed safe, open daylight spawn position on solid ground
   * facing toward the scenic valley lake and mountain landmark.
   */
  findSafeSpawn(): { x: number; y: number; z: number; yaw: number } {
    if (this.geoProfile) {
      const sx = 0;
      const sz = 0;
      const topY = Math.max(SEA_LEVEL + 1, this.findHighestSolidY(sx, sz));
      const primary = this.geoProfile.places[0];
      const yaw = primary ? Math.atan2(-(primary.x - sx), -(primary.z - sz)) : 0;
      return { x: sx + 0.5, y: topY + 1.05, z: sz + 0.5, yaw };
    }
    for (let r = 0; r <= 12; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
          const x = dx;
          const z = dz;
          const topY = this.findHighestSolidY(x, z);
          if (topY > SEA_LEVEL && topY < CHUNK_HEIGHT - 4) {
            const topBlock = this.getBlockOrGenerate(x, topY, z);
            const above1 = this.getBlockOrGenerate(x, topY + 1, z);
            const above2 = this.getBlockOrGenerate(x, topY + 2, z);
            if (
              topBlock !== BlockId.Water &&
              topBlock !== BlockId.Cactus &&
              !isBlockSolid(above1) &&
              !isBlockSolid(above2)
            ) {
              // Face toward north-west scenic ridge & lake (-Z / slightly +X)
              return { x: x + 0.5, y: topY + 1.05, z: z + 0.5, yaw: 0.38 };
            }
          }
        }
      }
    }
    const fallbackY = this.getSurfaceHeightAt(0, 0);
    return { x: 0.5, y: fallbackY + 2, z: 0.5, yaw: 0.38 };
  }

  /** O(1) highest solid Y query backed by per-chunk cached heightMap. */
  findHighestSolidY(x: number, z: number): number {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const chunk = this.getChunk(ix >> 4, iz >> 4);
    return chunk.heightMap[((iz & 15) << 4) | (ix & 15)];
  }

  /** O(1) precipitation roof height check for loaded chunks (returns 0 if chunk unloaded). */
  findHighestSolidYIfLoaded(x: number, z: number): number {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const chunk = this.getChunkIfLoaded(ix >> 4, iz >> 4);
    if (!chunk) return 0;
    return chunk.heightMap[((iz & 15) << 4) | (ix & 15)];
  }

  exportModifications(): WorldModification[] {
    const list: WorldModification[] = [];
    for (const [k, id] of this.modifications.entries()) {
      unpackBlockKey(k, UNPACK_SCRATCH);
      list.push({ x: UNPACK_SCRATCH.x, y: UNPACK_SCRATCH.y, z: UNPACK_SCRATCH.z, id });
    }
    return list;
  }

  importModifications(mods: WorldModification[]): void {
    for (const m of mods) {
      const pKey = packBlockKey(m.x, m.y, m.z);
      this.modifications.set(pKey, m.id);
      const cx = worldToChunk(m.x);
      const cz = worldToChunk(m.z);
      const cKey = fastChunkKey(cx, cz);
      let perChunk = this.modsByChunk.get(cKey);
      if (!perChunk) {
        perChunk = new Map();
        this.modsByChunk.set(cKey, perChunk);
      }
      perChunk.set(pKey, m.id);
      if (this.hasChunk(cx, cz)) {
        this.setBlock(m.x, m.y, m.z, m.id, false);
        const ch = this.getChunkIfLoaded(cx, cz);
        if (ch) ch.hasPlayerMods = true;
      }
    }
  }
}
