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
  type GeoWorldProfile,
} from './geoWorld';
import { placeGeoWorldFeaturesInChunk } from './worldGeoStructures';
import { placeStructuresInChunk, placeUndergroundDungeonsInChunk } from './worldStructures';
import { carveUndergroundCryptInChunk } from './dungeons';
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
import {
  clearRustLiveWorld,
  evictChunkFromRustLive,
  syncBlockEditToRustLive,
  syncChunkToRustLive,
} from '../services/rustLiveLogic';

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

export interface WorldWorkerConfig {
  seed: string;
  dimension: DimensionId;
  worldPreset: WorldPresetId;
  geoProfile?: GeoWorldProfile;
}

export interface SerializableWorkerChunkData {
  cx: number;
  cz: number;
  blocks: Uint8Array;
  heightMap: Uint8Array;
  minimapBlockId: Uint8Array;
  maxNonAirY: number;
  nonEmptySliceLo: number;
  nonEmptySliceHi: number;
  minEmissiveY: number;
  maxEmissiveY: number;
  hasPlayerMods: boolean;
}

// Reusable zero-GC scratch buffers for Overworld chunk generation & key unpacking
const GEN_HEIGHTS = new Int16Array(CHUNK_SIZE * CHUNK_SIZE);
const GEN_BIOMES: BiomeType[] = new Array(CHUNK_SIZE * CHUNK_SIZE);
// 2x2x2 seamless cave-noise lattice: gx=0..8 (lx=0..16), gy=0..10 (y=2..22), gz=0..8 (lz=0..16)
const CAVE_LATTICE = new Float32Array(9 * 11 * 9);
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
  /** True only for the currently active dimension so Rust WASM LiveVoxelStore mirrors it in O(1). */
  private activeRustWorld = false;

  setActiveRustWorld(active: boolean): void {
    this.activeRustWorld = active;
    if (active) {
      this.syncAllChunksToRust();
    }
  }

  syncAllChunksToRust(): void {
    if (!this.activeRustWorld) return;
    clearRustLiveWorld();
    for (const chunk of this.chunks.values()) {
      syncChunkToRustLive(chunk.cx, chunk.cz, chunk.blocks);
    }
  }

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
      if (this.activeRustWorld) {
        syncChunkToRustLive(cx, cz, chunk.blocks);
      }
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
   * Returns a lightweight serializable descriptor so Web Workers can reconstruct the identical
   * deterministic generator off the main thread without blocking frame rendering.
   */
  getWorkerConfig(): WorldWorkerConfig {
    return {
      seed: this.seed,
      dimension: this.dimension,
      worldPreset: this.worldPreset,
      geoProfile: this.geoProfile,
    };
  }

  /**
   * O(1) check (at most 9 map lookups, 0 allocations) for whether any chunk in the 3x3
   * neighborhood of (cx, cz) contains player block modifications.
   */
  hasNeighborhoodMods(cx: number, cz: number): boolean {
    if (this.modsByChunk.size === 0) return false;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const perChunk = this.modsByChunk.get(fastChunkKey(cx + dx, cz + dz));
        if (perChunk && perChunk.size > 0) return true;
      }
    }
    return false;
  }

  /**
   * Inserts a chunk generated off-thread by a Web Worker in O(1) without running main-thread
   * terrain generation, preserving any main-thread chunk or player edits made in the meantime.
   */
  injectWorkerChunk(data: SerializableWorkerChunkData): ChunkData {
    const key = fastChunkKey(data.cx, data.cz);
    const existing = this.chunks.get(key);
    if (existing) {
      return existing;
    }

    const blocks = data.blocks;
    let chunk: ChunkData;
    const hasPendingMods = this.applyChunkModifications(data.cx, data.cz, blocks);
    if (hasPendingMods) {
      chunk = this.finalizeChunk(data.cx, data.cz, blocks, true);
    } else {
      chunk = {
        cx: data.cx,
        cz: data.cz,
        blocks,
        dirty: false,
        maxNonAirY: data.maxNonAirY,
        heightMap: data.heightMap,
        minimapBlockId: data.minimapBlockId,
        nonEmptySliceLo: data.nonEmptySliceLo,
        nonEmptySliceHi: data.nonEmptySliceHi,
        hasPlayerMods: data.hasPlayerMods,
        lastAccessTick: ++this.accessClock,
        minEmissiveY: data.minEmissiveY,
        maxEmissiveY: data.maxEmissiveY,
      };
    }

    this.chunks.set(key, chunk);
    const slot = ((data.cx & 3) << 2) | (data.cz & 3);
    this.cacheKeys[slot] = key;
    this.cacheChunks[slot] = chunk;
    if (this.activeRustWorld) {
      syncChunkToRustLive(data.cx, data.cz, chunk.blocks);
    }
    return chunk;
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
        if (this.activeRustWorld) {
          evictChunkFromRustLive(ch.cx, ch.cz);
        }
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

    const emissionLut = BLOCK_EMISSION_LUT;
    const solidLut = BLOCK_SOLID_LUT;
    const flagsLut = BLOCK_FLAGS_LUT;
    const minimapSkipBit = BFLAG_MINIMAP_SKIP;

    for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
      const base = y << 8;
      let sliceHasBlock = false;
      const inMinimapY = y <= 60 && y >= 14;
      for (let col = 0; col < 256; col++) {
        const id = blocks[base | col];
        if (id === 0) continue;
        sliceHasBlock = true;
        if (emissionLut[id] > 0) {
          if (y > maxEmissiveY) maxEmissiveY = y;
          if (y < minEmissiveY) minEmissiveY = y;
        }
        if (heightMap[col] === 0 && solidLut[id] === 1) {
          heightMap[col] = y;
        }
        if (
          inMinimapY &&
          minimapBlockId[col] === 0 &&
          (flagsLut[id] & minimapSkipBit) === 0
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
    const detailNoise = this.detailNoise;
    const caveNoise = this.caveNoise;
    const airId = BlockId.Air;
    const bedrockId = BlockId.Bedrock;
    const sandId = BlockId.Sand;
    const sandstoneId = BlockId.Sandstone;
    const snowId = BlockId.Snow;
    const mossyCobbleId = BlockId.MossyCobble;
    const dirtId = BlockId.Dirt;
    const stoneId = BlockId.Stone;
    const grassId = BlockId.Grass;
    const lavaId = BlockId.Lava;
    const iceId = BlockId.Ice;
    const waterId = BlockId.Water;
    const gravelId = BlockId.Gravel;
    const deepslateId = BlockId.Deepslate;
    const diamondOreId = BlockId.DiamondOre;
    const emeraldOreId = BlockId.EmeraldOre;
    const goldOreId = BlockId.GoldOre;
    const redstoneOreId = BlockId.RedstoneOre;
    const ironOreId = BlockId.IronOre;
    const coalOreId = BlockId.CoalOre;

    // Pre-sample 3D cave noise on a seamless 2x2x2 lattice (891 samples instead of ~4,608)
    const caveLat = CAVE_LATTICE;
    let latIdx = 0;
    for (let gy = 0; gy <= 10; gy++) {
      const ny = (2 + (gy << 1)) * 0.095;
      for (let gz = 0; gz <= 8; gz++) {
        const nz = (startZ + (gz << 1)) * 0.075;
        for (let gx = 0; gx <= 8; gx++) {
          caveLat[latIdx++] = caveNoise.noise3D((startX + (gx << 1)) * 0.075, ny, nz);
        }
      }
    }

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const gz = lz >> 1;
      const fz = lz & 1;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const gx = lx >> 1;
        const fx = lx & 1;
        const caveXZBase = gz * 9 + gx;
        const wx = startX + lx;
        const wz = startZ + lz;
        const biome = this.getBiomeAt(wx, wz);
        // Pass already-computed biome to avoid redundant triple-FBM getBiomeAt() call per column!
        const surfaceY = this.getSurfaceHeightAt(wx, wz, biome);
        const colOffset = (lz << 4) | lx;
        heights[colOffset] = surfaceY;
        biomes[colOffset] = biome;

        const fillTop = surfaceY > SEA_LEVEL ? surfaceY : SEA_LEVEL;
        const isDesert = biome === 'Desert';
        const isSnowy = biome === 'Snowy Peaks';
        const isSwamp = biome === 'Swamp';

        for (let y = 0; y <= fillTop; y++) {
          let id: BlockId = airId;

          if (y === 0) {
            id = bedrockId;
          } else if (y === 1 && detailNoise.coordHash(wx, y, wz) < 0.5) {
            id = bedrockId;
          } else if (y <= surfaceY) {
            const depth = surfaceY - y;
            if (depth === 0) {
              if (surfaceY <= SEA_LEVEL + 1 && !isSnowy && !isSwamp) {
                id = sandId;
              } else if (isDesert) {
                id = sandId;
              } else if (isSnowy && surfaceY >= SEA_LEVEL + 13) {
                id = snowId;
              } else if (isSwamp && surfaceY <= SEA_LEVEL) {
                id = detailNoise.coordHash(wx, 4, wz) > 0.72 ? mossyCobbleId : dirtId;
              } else if (surfaceY >= SEA_LEVEL + 18) {
                id = stoneId;
              } else {
                id = grassId;
              }
            } else if (depth <= 3) {
              if (isDesert) {
                id = depth <= 2 ? sandId : sandstoneId;
              } else if (surfaceY <= SEA_LEVEL + 1 && !isSwamp) {
                id = sandId;
              } else if (surfaceY >= SEA_LEVEL + 18) {
                id = stoneId;
              } else {
                id = dirtId;
              }
            } else {
              // Check cave carving using seamless 2x2x2 trilinearly interpolated lattice before ore hashing
              let isCave = false;
              if (y > 2 && y < SEA_LEVEL - 1) {
                const gy = (y - 2) >> 1;
                const fy = (y - 2) & 1;
                const b0 = gy * 81 + caveXZBase;
                const v00 = fx ? 0.5 * (caveLat[b0] + caveLat[b0 + 1]) : caveLat[b0];
                const c0 = fz
                  ? 0.5 * (v00 + (fx ? 0.5 * (caveLat[b0 + 9] + caveLat[b0 + 10]) : caveLat[b0 + 9]))
                  : v00;
                let caveVal = c0;
                if (fy) {
                  const b1 = b0 + 81;
                  const v10 = fx ? 0.5 * (caveLat[b1] + caveLat[b1 + 1]) : caveLat[b1];
                  const c1 = fz
                    ? 0.5 * (v10 + (fx ? 0.5 * (caveLat[b1 + 9] + caveLat[b1 + 10]) : caveLat[b1 + 9]))
                    : v10;
                  caveVal = 0.5 * (c0 + c1);
                }
                isCave = caveVal > 0.36;
              }
              if (isCave) {
                id = y <= 5 ? lavaId : airId;
              } else if (y > 34) {
                id = stoneId;
              } else {
                const oreVal = detailNoise.coordHash(wx * 3 + 7, y * 5 + 11, wz * 3 - 13);
                if (oreVal <= 0.916) {
                  id = y <= 18 && oreVal < 0.03 ? gravelId : y <= 14 ? deepslateId : stoneId;
                } else if (y <= 10 && oreVal > 0.988) {
                  id = diamondOreId;
                } else if (y <= 14 && oreVal > 0.982 && oreVal <= 0.988) {
                  id = emeraldOreId;
                } else if (y <= 15 && oreVal > 0.972 && oreVal <= 0.982) {
                  id = goldOreId;
                } else if (y <= 16 && oreVal > 0.960 && oreVal <= 0.972) {
                  id = redstoneOreId;
                } else if (y <= 24 && oreVal > 0.942 && oreVal <= 0.960) {
                  id = ironOreId;
                } else {
                  id = coalOreId;
                }
              }
            }
          } else {
            id = isSnowy && y === SEA_LEVEL ? iceId : waterId;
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

    // Carve underground Lush Caves, Abandoned Mineshafts, Amethyst Geodes & Deep Dark
    placeUndergroundDungeonsInChunk(blocks, cx, cz, heights, this.detailNoise);

    if (this.geoProfile) {
      // Build real-world Google Maps features: Arrival Plaza, Routes API roads/bridges, and Places API 3D buildings
      placeGeoWorldFeaturesInChunk(blocks, cx, cz, {
        profile: this.geoProfile,
        geoRoadSet: this.geoRoadSet,
        geoLampSet: this.geoLampSet,
        getSurfaceHeightAt: (x, z) => this.getSurfaceHeightAt(x, z),
      });
    } else {
      // Place procedural landmarks (Explorer Cabin, Village Trading Post, Ruined Portal, Desert Pyramid, Stronghold, Outpost)
      placeStructuresInChunk(blocks, cx, cz, heights, biomes, this.detailNoise);
      // Carve v4.1 Underground Crypts & Boss Sanctuaries (with surface entrance shaft, Alchemy Stand & Dungeon Altar)
      carveUndergroundCryptInChunk(blocks, cx, cz, heights, this.seed);
    }

    // Apply any persisted player modifications inside this chunk in O(k)
    const hasMods = this.applyChunkModifications(cx, cz, blocks);
    return this.finalizeChunk(cx, cz, blocks, hasMods);
  }

  private generateNetherChunk(cx: number, cz: number): ChunkData {
    const blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;

    const detailNoise = this.detailNoise;
    const caveNoise = this.caveNoise;
    const airId = BlockId.Air;
    const bedrockId = BlockId.Bedrock;
    const soulSandId = BlockId.SoulSand;
    const ancientDebrisId = BlockId.AncientDebris;
    const quartzOreId = BlockId.QuartzOre;
    const glowstoneId = BlockId.Glowstone;
    const blackstoneId = BlockId.Blackstone;
    const netherrackId = BlockId.Netherrack;
    const lavaId = BlockId.Lava;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = startX + lx;
        const wz = startZ + lz;
        const biome = this.getBiomeAt(wx, wz);
        const floorY = this.getSurfaceHeightAt(wx, wz, biome);
        const ceilNoise = this.noise.fbm2D(wx * 0.03 + 90, wz * 0.03 - 45, 2);
        const ceilY = Math.max(44, Math.min(56, Math.floor(51 + ceilNoise * 6)));
        const colOffset = (lz << 4) | lx;

        for (let y = 0; y < CHUNK_HEIGHT; y++) {
          let id: BlockId = airId;
          if (y === 0 || y === CHUNK_HEIGHT - 1) {
            id = bedrockId;
          } else if ((y === 1 || y === CHUNK_HEIGHT - 2) && detailNoise.coordHash(wx, y, wz) < 0.55) {
            id = bedrockId;
          } else if (y <= floorY || y >= ceilY) {
            // Carve dramatic Nether cavern tunnels before ore hashing
            if (y > NETHER_LAVA_LEVEL + 1 && y < ceilY - 2 && y < floorY - 1 && caveNoise.noise3D(wx * 0.06, y * 0.08, wz * 0.06) > 0.34) {
              id = airId;
            } else {
              const oreH = detailNoise.coordHash(wx * 3 + 5, y * 5 + 13, wz * 3 - 7);
              if (y === floorY && biome === 'Soul Valley' && floorY <= NETHER_LAVA_LEVEL + 6) {
                id = soulSandId;
              } else if (y === floorY && floorY <= NETHER_LAVA_LEVEL + 2 && oreH < 0.45) {
                id = soulSandId;
              } else if (y >= 5 && y <= 18 && oreH > 0.986) {
                id = ancientDebrisId;
              } else if (oreH > 0.955) {
                id = quartzOreId;
              } else if (oreH > 0.946 && y < 38) {
                id = glowstoneId;
              } else if (y <= 14 && oreH < 0.16) {
                id = blackstoneId;
              } else {
                id = netherrackId;
              }
            }
          } else if (y <= NETHER_LAVA_LEVEL) {
            id = lavaId;
          }
          if (id !== 0) {
            blocks[(y << 8) | colOffset] = id;
          }
        }

        // Glowstone ceiling clusters hanging into caverns
        const glowH = detailNoise.coordHash(wx, 31, wz);
        if (glowH > 0.975 && ceilY > 44 && ceilY < 56) {
          const drop = 2 + Math.floor((glowH - 0.975) * 120);
          for (let dy = 1; dy <= Math.min(4, drop); dy++) {
            const gy = ceilY - dy;
            if (gy > floorY + 4) {
              blocks[(gy << 8) | colOffset] = glowstoneId;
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
    if (this.activeRustWorld) {
      syncBlockEditToRustLive(ix, iy, iz, id);
    }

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
