import { BlockId } from './blocks';
import { hash2i, hashStringToSeed, SeededNoise } from './noise';

export const CHUNK_SIZE = 16;
export const CHUNK_HEIGHT = 64;
export const SEA_LEVEL = 16;

export type WorldArchetypeId =
  | 'aether_archipelago'
  | 'crystal_canyons'
  | 'alpine_peaks'
  | 'sky_citadels'
  | 'flat_architect';

export type BiomeId =
  | 'aether_meadow'
  | 'crystal_spire'
  | 'amber_mesa'
  | 'alpine_ridge'
  | 'emerald_lagoon'
  | 'sky_sanctuary';

export interface WorldArchetypeConfig {
  id: WorldArchetypeId;
  labelRu: string;
  shortRu: string;
  descriptionRu: string;
  accentColor: string;
}

export const WORLD_ARCHETYPES: Record<WorldArchetypeId, WorldArchetypeConfig> = {
  aether_archipelago: {
    id: 'aether_archipelago',
    labelRu: 'Эфирный архипелаг',
    shortRu: 'Архипелаг',
    descriptionRu: 'Изумрудные острова, кристальные обелиски, лазурные лагуны и шпиль Эфира',
    accentColor: '#22d3ee',
  },
  crystal_canyons: {
    id: 'crystal_canyons',
    labelRu: 'Кристальные каньоны',
    shortRu: 'Каньоны',
    descriptionRu: 'Террасные скалы терракоты и базальта, речные ущелья и аметистовые жилы',
    accentColor: '#f472b6',
  },
  alpine_peaks: {
    id: 'alpine_peaks',
    labelRu: 'Альпийские пики',
    shortRu: 'Альпы',
    descriptionRu: 'Заснеженные хребты, еловые леса, глубокие пещеры и алмазные шахты',
    accentColor: '#60a5fa',
  },
  sky_citadels: {
    id: 'sky_citadels',
    labelRu: 'Небесные цитадели',
    shortRu: 'Небеса',
    descriptionRu: 'Парящие острова над облаками, кристальные мосты и спутники ресурсов',
    accentColor: '#a855f7',
  },
  flat_architect: {
    id: 'flat_architect',
    labelRu: 'Площадка Зодчего',
    shortRu: 'Плоский',
    descriptionRu: 'Идеально ровная строительная равнина со шпилем-ориентиром для мегапроектов',
    accentColor: '#f59e0b',
  },
};

export const WORLD_ARCHETYPE_ORDER: readonly WorldArchetypeId[] = [
  'aether_archipelago',
  'crystal_canyons',
  'alpine_peaks',
  'sky_citadels',
  'flat_architect',
];

export const BIOME_LABELS_RU: Record<BiomeId, string> = {
  aether_meadow: 'Эфирный луг',
  crystal_spire: 'Кристальные шпили',
  amber_mesa: 'Янтарный каньон',
  alpine_ridge: 'Альпийский хребет',
  emerald_lagoon: 'Лазурная лагуна',
  sky_sanctuary: 'Небесное святилище',
};

export function normalizeArchetype(raw: unknown): WorldArchetypeId {
  if (typeof raw === 'string' && raw in WORLD_ARCHETYPES) {
    return raw as WorldArchetypeId;
  }
  return 'aether_archipelago';
}

export function chunkIndex(lx: number, y: number, lz: number): number {
  return (y << 8) | (lz << 4) | lx;
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

interface SkyIslandDef {
  cx: number;
  cz: number;
  topY: number;
  radius: number;
  depth: number;
  topBlock: BlockId;
  subBlock: BlockId;
}

const SKY_ISLANDS: readonly SkyIslandDef[] = [
  { cx: 0, cz: 0, topY: 28, radius: 13, depth: 10, topBlock: BlockId.Grass, subBlock: BlockId.Stone },
  { cx: 0, cz: -26, topY: 31, radius: 9, depth: 9, topBlock: BlockId.StoneBricks, subBlock: BlockId.Obsidian },
  { cx: 24, cz: -10, topY: 30, radius: 8, depth: 8, topBlock: BlockId.Sand, subBlock: BlockId.Sandstone },
  { cx: -24, cz: -14, topY: 33, radius: 8, depth: 8, topBlock: BlockId.Snow, subBlock: BlockId.Basalt },
  { cx: 14, cz: 24, topY: 27, radius: 7, depth: 7, topBlock: BlockId.Grass, subBlock: BlockId.Cobblestone },
  { cx: -20, cz: 22, topY: 29, radius: 7, depth: 7, topBlock: BlockId.Terracotta, subBlock: BlockId.Basalt },
];

export class VoxelWorldGenerator {
  readonly seedStr: string;
  readonly seedNum: number;
  readonly archetype: WorldArchetypeId;
  private readonly noise: SeededNoise;
  private readonly detailNoise: SeededNoise;
  private readonly caveNoise: SeededNoise;

  constructor(seedStr: string, archetype: WorldArchetypeId = 'aether_archipelago') {
    this.seedStr = seedStr.trim() || 'VNEON-500';
    this.seedNum = hashStringToSeed(this.seedStr);
    this.archetype = archetype;
    this.noise = new SeededNoise(this.seedNum);
    this.detailNoise = new SeededNoise(this.seedNum ^ 0x9e3779b9);
    this.caveNoise = new SeededNoise(this.seedNum ^ 0x517cc1b7);
  }

  getBiomeAt(wx: number, wz: number): BiomeId {
    if (this.archetype === 'sky_citadels') return 'sky_sanctuary';
    if (this.archetype === 'flat_architect') return 'aether_meadow';
    if (this.archetype === 'crystal_canyons') {
      const n = this.detailNoise.noise2(wx * 0.015, wz * 0.015);
      return n > 0.25 ? 'crystal_spire' : 'amber_mesa';
    }
    if (this.archetype === 'alpine_peaks') {
      const n = this.detailNoise.noise2(wx * 0.012, wz * 0.012);
      return n > -0.15 ? 'alpine_ridge' : 'aether_meadow';
    }
    // Aether Archipelago
    const d0 = Math.hypot(wx, wz);
    if (d0 < 28) return 'aether_meadow';
    const temp = this.detailNoise.noise2(wx * 0.011, wz * 0.011);
    const crystal = this.noise.ridged2(wx * 0.018 + 31, wz * 0.018 - 17, 2);
    if (crystal > 0.68) return 'crystal_spire';
    if (temp > 0.35) return 'amber_mesa';
    if (temp < -0.35) return 'alpine_ridge';
    const h = this.getSurfaceHeightAt(wx, wz);
    if (h <= SEA_LEVEL) return 'emerald_lagoon';
    return 'aether_meadow';
  }

  getSurfaceHeightAt(wx: number, wz: number): number {
    if (this.archetype === 'flat_architect') {
      return 18;
    }

    if (this.archetype === 'sky_citadels') {
      for (const isl of SKY_ISLANDS) {
        const d = Math.hypot(wx - isl.cx, wz - isl.cz);
        if (d <= isl.radius) return isl.topY;
      }
      // Crystal bridge connecting spawn (0,0) to Spire Island (0,-26)
      if (Math.abs(wx) <= 1 && wz <= -10 && wz >= -20) return 28;
      return 0;
    }

    const dOrigin = Math.hypot(wx, wz);
    const dSpire = Math.hypot(wx, wz + 24);

    if (this.archetype === 'crystal_canyons') {
      const mesa = this.noise.fbm2(wx * 0.014, wz * 0.014, 4);
      const river = Math.abs(this.detailNoise.fbm2(wx * 0.011 + 12, wz * 0.011 - 7, 3));
      const spire = this.noise.ridged2(wx * 0.025 + 4, wz * 0.025, 3);
      let h = SEA_LEVEL + 6 + (mesa + 0.3) * 18;
      h = Math.round(h / 3) * 3;
      if (river < 0.095 && dOrigin > 16) {
        h = Math.max(8, SEA_LEVEL - 4);
      } else if (spire > 0.62 && dOrigin > 18) {
        h += Math.round((spire - 0.62) * 34);
      }
      const spawnBlend = Math.max(0, Math.min(1, (dOrigin - 10) / 10));
      h = (SEA_LEVEL + 6) * (1 - spawnBlend) + h * spawnBlend;
      return Math.max(6, Math.min(CHUNK_HEIGHT - 8, Math.round(h)));
    }

    if (this.archetype === 'alpine_peaks') {
      const ridge = this.noise.ridged2(wx * 0.015, wz * 0.015, 4);
      const base = this.detailNoise.fbm2(wx * 0.009, wz * 0.009, 3);
      let h = SEA_LEVEL + 3 + ridge * 30 + base * 8;
      const spawnBlend = Math.max(0, Math.min(1, (dOrigin - 10) / 12));
      h = (SEA_LEVEL + 5) * (1 - spawnBlend) + h * spawnBlend;
      return Math.max(6, Math.min(CHUNK_HEIGHT - 6, Math.round(h)));
    }

    // Default signature vNeon 5.0 world: Aether Archipelago
    const island = this.noise.fbm2(wx * 0.013, wz * 0.013, 4);
    const hills = this.detailNoise.ridged2(wx * 0.021 + 5, wz * 0.021 - 3, 3);
    let h = SEA_LEVEL - 2 + (island + 0.32) * 18 + (hills > 0.55 ? (hills - 0.55) * 26 : 0);

    // Scenic elevated starter island at (0, 0) + Landmark Spire peninsula at (0, -24)
    if (dOrigin < 16) {
      const t = Math.max(0, (dOrigin - 9) / 7);
      const smooth = t * t * (3 - 2 * t);
      h = (SEA_LEVEL + 5) * (1 - smooth) + h * smooth;
    } else if (dSpire < 12) {
      const t = Math.max(0, (dSpire - 6) / 6);
      const smooth = t * t * (3 - 2 * t);
      h = (SEA_LEVEL + 6) * (1 - smooth) + h * smooth;
    }

    return Math.max(6, Math.min(CHUNK_HEIGHT - 8, Math.round(h)));
  }

  /**
   * Generates a complete 16×64×16 chunk voxel array (Uint8Array) with terrain, caves, ores,
   * foliage, and iconic spawn landmarks (Aether Crystal Spire + Observatory Plaza).
   */
  generateChunk(cx: number, cz: number): Uint8Array {
    const blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    const worldX0 = cx * CHUNK_SIZE;
    const worldZ0 = cz * CHUNK_SIZE;

    const surfaceHeights = new Int16Array(CHUNK_SIZE * CHUNK_SIZE);

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const wz = worldZ0 + lz;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const wx = worldX0 + lx;

        if (this.archetype === 'sky_citadels') {
          this.fillSkyColumn(blocks, lx, lz, wx, wz, surfaceHeights);
          continue;
        }

        const topY = this.getSurfaceHeightAt(wx, wz);
        surfaceHeights[(lz << 4) | lx] = topY;
        const biome = this.getBiomeAt(wx, wz);

        // Bedrock base
        blocks[chunkIndex(lx, 0, lz)] = BlockId.Bedrock;

        for (let y = 1; y <= topY; y++) {
          // 3D Caves (keep spawn clearing and shallow surface intact)
          const nearSpawn = Math.hypot(wx, wz) < 16;
          if (
            this.archetype !== 'flat_architect' &&
            !nearSpawn &&
            y > 3 &&
            y < topY - 3 &&
            topY > SEA_LEVEL + 2
          ) {
            const c1 = this.caveNoise.noise3(wx * 0.065, y * 0.085, wz * 0.065);
            const c2 = this.detailNoise.noise3(wx * 0.055 + 19, y * 0.075, wz * 0.055 - 11);
            if (Math.abs(c1) < 0.085 && Math.abs(c2) < 0.095) {
              continue; // Carve 3D tunnel
            }
          }

          let block = BlockId.Stone;
          if (y === topY) {
            if (topY <= SEA_LEVEL + 1 && this.archetype !== 'flat_architect') {
              block = BlockId.Sand;
            } else if (biome === 'alpine_ridge' && topY >= 30) {
              block = BlockId.Snow;
            } else if (biome === 'amber_mesa') {
              block = (y & 3) === 0 ? BlockId.Sandstone : BlockId.Terracotta;
            } else if (biome === 'crystal_spire' && topY >= 26) {
              block = BlockId.Basalt;
            } else {
              block = BlockId.Grass;
            }
          } else if (y >= topY - 3) {
            if (biome === 'amber_mesa') {
              block = (y & 2) === 0 ? BlockId.Terracotta : BlockId.Sandstone;
            } else if (topY <= SEA_LEVEL + 1 && this.archetype !== 'flat_architect') {
              block = BlockId.Sandstone;
            } else if (biome === 'alpine_ridge' && topY >= 32) {
              block = BlockId.Stone;
            } else {
              block = BlockId.Dirt;
            }
          } else {
            // Deep stone & ore veins
            block = this.pickSubsurfaceBlock(wx, y, wz);
          }

          blocks[chunkIndex(lx, y, lz)] = block;
        }

        // Fill ocean/lagoon water up to SEA_LEVEL
        if (this.archetype !== 'flat_architect' && topY < SEA_LEVEL) {
          for (let y = topY + 1; y <= SEA_LEVEL; y++) {
            blocks[chunkIndex(lx, y, lz)] =
              biome === 'alpine_ridge' && y === SEA_LEVEL ? BlockId.Ice : BlockId.Water;
          }
        }
      }
    }

    // Add natural vegetation, crystal clusters & trees (safe 2-block margin inside chunk)
    if (this.archetype !== 'flat_architect') {
      this.populateChunkFeatures(blocks, worldX0, worldZ0, surfaceHeights);
    }

    // Stamp iconic spawn vista landmarks (Observatory Plaza at 0,0 + towering Aether Crystal Spire at 0,-24)
    this.stampSpawnLandmarks(blocks, worldX0, worldZ0);

    return blocks;
  }

  private fillSkyColumn(
    blocks: Uint8Array,
    lx: number,
    lz: number,
    wx: number,
    wz: number,
    surfaceHeights: Int16Array,
  ): void {
    // Glowing crystal bridge from spawn plaza to spire island
    if (Math.abs(wx) <= 1 && wz <= -11 && wz >= -19) {
      blocks[chunkIndex(lx, 28, lz)] = wx === 0 ? BlockId.PrismarineCore : BlockId.StoneBricks;
      surfaceHeights[(lz << 4) | lx] = 28;
      return;
    }

    for (const isl of SKY_ISLANDS) {
      const dist = Math.hypot(wx - isl.cx, wz - isl.cz);
      if (dist <= isl.radius) {
        const taper = Math.max(1, Math.round((1 - (dist / isl.radius) ** 1.7) * isl.depth));
        const bottomY = Math.max(4, isl.topY - taper);
        for (let y = bottomY; y <= isl.topY; y++) {
          blocks[chunkIndex(lx, y, lz)] =
            y === isl.topY ? isl.topBlock : y >= isl.topY - 2 ? BlockId.Dirt : isl.subBlock;
        }
        surfaceHeights[(lz << 4) | lx] = isl.topY;
        return;
      }
    }
    surfaceHeights[(lz << 4) | lx] = 0;
  }

  private pickSubsurfaceBlock(wx: number, y: number, wz: number): BlockId {
    const h = hash2i(wx * 31 + y * 17, wz * 29 - y * 13, this.seedNum);
    if (y <= 11 && h < 0.011) return BlockId.DiamondOre;
    if (y <= 16 && h >= 0.011 && h < 0.024) return BlockId.AmethystOre;
    if (y <= 18 && h >= 0.024 && h < 0.04) return BlockId.GoldOre;
    if (y <= 28 && h >= 0.04 && h < 0.075) return BlockId.IronOre;
    if (h >= 0.075 && h < 0.115) return BlockId.CoalOre;
    return y < 8 ? BlockId.Basalt : BlockId.Stone;
  }

  private populateChunkFeatures(
    blocks: Uint8Array,
    worldX0: number,
    worldZ0: number,
    surfaceHeights: Int16Array,
  ): void {
    for (let lz = 2; lz < CHUNK_SIZE - 2; lz++) {
      const wz = worldZ0 + lz;
      for (let lx = 2; lx < CHUNK_SIZE - 2; lx++) {
        const wx = worldX0 + lx;
        const topY = surfaceHeights[(lz << 4) | lx];
        if (topY <= SEA_LEVEL + 1 || topY >= CHUNK_HEIGHT - 12) continue;

        // Keep spawn clearing & sightline to Spire clear!
        if (Math.hypot(wx, wz) < 10) continue;
        if (Math.abs(wx) < 5 && wz < 2 && wz > -32) continue;

        const r = hash2i(wx, wz, this.seedNum ^ 0x45d9f3b);
        const topBlock = blocks[chunkIndex(lx, topY, lz)];
        const biome = this.getBiomeAt(wx, wz);

        if (topBlock === BlockId.Grass) {
          if (r < 0.016) {
            this.stampTree(blocks, lx, topY + 1, lz, biome, r);
          } else if (r > 0.88 && r < 0.96) {
            blocks[chunkIndex(lx, topY + 1, lz)] = BlockId.TallGrass;
          } else if (r >= 0.96 && r < 0.985) {
            blocks[chunkIndex(lx, topY + 1, lz)] = BlockId.CrystalFlower;
          }
        } else if (topBlock === BlockId.Basalt && r < 0.022) {
          // Small crystalline amethyst shards on basalt spires
          const spireH = 3 + Math.floor(r * 180) % 4;
          for (let dy = 1; dy <= spireH && topY + dy < CHUNK_HEIGHT - 2; dy++) {
            blocks[chunkIndex(lx, topY + dy, lz)] =
              dy === spireH ? BlockId.PrismarineCore : BlockId.AmethystCrystal;
          }
        } else if (topBlock === BlockId.Snow && r < 0.014) {
          this.stampTree(blocks, lx, topY + 1, lz, 'alpine_ridge', r);
        }
      }
    }
  }

  private stampTree(
    blocks: Uint8Array,
    lx: number,
    baseY: number,
    lz: number,
    biome: BiomeId,
    r: number,
  ): void {
    const isCrystal = biome === 'crystal_spire' || r < 0.0045;
    const isSpruce = biome === 'alpine_ridge';
    const trunkBlock = isCrystal
      ? BlockId.Obsidian
      : isSpruce
        ? BlockId.SpruceLog
        : BlockId.OakLog;
    const leafBlock = isCrystal
      ? BlockId.CrystalLeaves
      : isSpruce
        ? BlockId.SpruceLeaves
        : BlockId.OakLeaves;
    const trunkH = isSpruce ? 6 : 5;

    for (let dy = 0; dy < trunkH; dy++) {
      if (baseY + dy < CHUNK_HEIGHT - 2) {
        blocks[chunkIndex(lx, baseY + dy, lz)] = trunkBlock;
      }
    }

    const crownStart = baseY + trunkH - 2;
    for (let dy = 0; dy <= 2; dy++) {
      const rad = dy === 2 ? 1 : 2;
      const y = crownStart + dy;
      if (y >= CHUNK_HEIGHT - 1) continue;
      for (let dz = -rad; dz <= rad; dz++) {
        for (let dx = -rad; dx <= rad; dx++) {
          const nx = lx + dx;
          const nz = lz + dz;
          if (nx < 0 || nx >= CHUNK_SIZE || nz < 0 || nz >= CHUNK_SIZE) continue;
          if (Math.abs(dx) === rad && Math.abs(dz) === rad && dy > 0) continue;
          if (blocks[chunkIndex(nx, y, nz)] === BlockId.Air) {
            blocks[chunkIndex(nx, y, nz)] = leafBlock;
          }
        }
      }
    }
    if (crownStart + 3 < CHUNK_HEIGHT - 1) {
      blocks[chunkIndex(lx, crownStart + 3, lz)] = isCrystal ? BlockId.PrismarineCore : leafBlock;
    }
  }

  /**
   * Guarantees every world opens with an unforgettable architectural landmark vista:
   * - Clean stone-brick & prismarine Observatory Plaza at (0, 0)
   * - Soaring 24-block glowing Aether Crystal Spire at (0, -24) directly ahead of spawn
   * - Lantern-lit stone pathway guiding the eye toward the Spire
   */
  private stampSpawnLandmarks(blocks: Uint8Array, worldX0: number, worldZ0: number): void {
    const setWorld = (wx: number, y: number, wz: number, id: BlockId) => {
      const lx = wx - worldX0;
      const lz = wz - worldZ0;
      if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) return;
      if (y <= 0 || y >= CHUNK_HEIGHT) return;
      blocks[chunkIndex(lx, y, lz)] = id;
    };

    const plazaY = this.getSurfaceHeightAt(0, 0);
    const spireBaseY = this.getSurfaceHeightAt(0, -24);

    // 1. Starter Observatory Plaza (7x7 centered at 0,0)
    for (let dz = -3; dz <= 3; dz++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (Math.abs(dx) === 3 && Math.abs(dz) === 3) continue;
        const isRing = Math.abs(dx) === 3 || Math.abs(dz) === 3;
        const isCenter = dx === 0 && dz === 0;
        const mat = isCenter
          ? BlockId.PrismarineCore
          : isRing
            ? BlockId.StoneBricks
            : BlockId.Basalt;
        setWorld(dx, plazaY, dz, mat);
        // Clear air above plaza so player never spawns inside a block
        for (let cy = 1; cy <= 4; cy++) {
          setWorld(dx, plazaY + cy, dz, BlockId.Air);
        }
      }
    }
    // Corner vNeon lanterns & crafting table on the plaza rim
    setWorld(-3, plazaY + 1, -2, BlockId.Lantern);
    setWorld(3, plazaY + 1, -2, BlockId.Lantern);
    setWorld(3, plazaY + 1, 2, BlockId.CraftingTable);

    // 2. Stepping-stone path leading north toward the Spire (z = -4 .. -18)
    for (let z = -4; z >= -18; z--) {
      const py = this.getSurfaceHeightAt(0, z);
      if (py >= SEA_LEVEL) {
        setWorld(0, py, z, z % 4 === 0 ? BlockId.PrismarineCore : BlockId.StoneBricks);
        setWorld(-1, py, z, BlockId.StoneBricks);
        setWorld(1, py, z, BlockId.StoneBricks);
      }
    }

    // 3. Monumental Aether Crystal Spire at (0, -24) — visible straight ahead on spawn!
    if (spireBaseY > 0) {
      // Stepped Obsidian & StoneBrick pedestal
      for (let dz = -4; dz <= 4; dz++) {
        for (let dx = -4; dx <= 4; dx++) {
          const cheb = Math.max(Math.abs(dx), Math.abs(dz));
          if (cheb <= 4) {
            setWorld(dx, spireBaseY, -24 + dz, cheb === 4 ? BlockId.Obsidian : BlockId.StoneBricks);
          }
          if (cheb <= 3) {
            setWorld(dx, spireBaseY + 1, -24 + dz, cheb === 3 ? BlockId.Basalt : BlockId.Obsidian);
          }
        }
      }
      // Corner beacon pylons
      for (const sx of [-3, 3]) {
        for (const sz of [-3, 3]) {
          for (let h = 2; h <= 5; h++) {
            setWorld(sx, spireBaseY + h, -24 + sz, h === 5 ? BlockId.Lantern : BlockId.Obsidian);
          }
        }
      }
      // Soaring crystalline obelisk shaft (22 blocks tall!)
      for (let h = 2; h <= 22; h++) {
        const y = spireBaseY + h;
        if (y >= CHUNK_HEIGHT - 1) break;
        const rad = h <= 6 ? 2 : h <= 14 ? 1 : 0;
        for (let dz = -rad; dz <= rad; dz++) {
          for (let dx = -rad; dx <= rad; dx++) {
            const manhattan = Math.abs(dx) + Math.abs(dz);
            if (rad === 2 && manhattan > 2) continue;
            if (rad === 1 && manhattan > 1) continue;
            let mat = BlockId.Obsidian;
            if (dx === 0 && dz === 0) {
              mat = h % 3 === 0 ? BlockId.PrismarineCore : BlockId.AmethystCrystal;
            } else if (h % 4 === 0) {
              mat = BlockId.PrismarineCore;
            } else if (h % 2 === 0) {
              mat = BlockId.AmethystCrystal;
            }
            setWorld(dx, y, -24 + dz, mat);
          }
        }
      }
      // Crown vNeon Beacon at peak
      const crownY = Math.min(CHUNK_HEIGHT - 2, spireBaseY + 23);
      setWorld(0, crownY, -24, BlockId.NeonBeacon);
    }
  }
}
