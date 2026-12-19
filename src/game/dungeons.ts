import { BlockId } from './blocks';
import type { InventorySlot } from './crafting';
import { CHUNK_HEIGHT, CHUNK_SIZE, SEA_LEVEL, blockIndex } from './world';

export type DungeonTier = 'crypt' | 'catacomb' | 'citadel';

export interface UndergroundDungeon {
  id: string;
  nameRu: string;
  tier: DungeonTier;
  cx: number;
  cz: number;
  entranceX: number;
  entranceZ: number;
  floorY: number;
  altarX: number;
  altarY: number;
  altarZ: number;
  chestPositions: Array<{ x: number; y: number; z: number }>;
}

export interface DungeonRegistryState {
  discoveredIds: string[];
  clearedIds: string[];
  lootedVaultIds: string[];
}

const CRYPT_NAMES: Record<DungeonTier, readonly string[]> = {
  crypt: ['Склеп Забытых Алхимиков', 'Сырой Склеп Новичка', 'Каменный Склеп Эха'],
  catacomb: ['Катакомбы Огненного Порошка', 'Катакомбы Чёрного Базальта', 'Подземный Архив Зелий'],
  citadel: ['Цитадель Иссушения', 'Алтарь Пепла и Костей', 'Глубокое Святилище Визера'],
};

function hashSeedCoords(seed: string, cx: number, cz: number): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= Math.imul(cx, 374761393);
  h ^= Math.imul(cz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Deterministic grid of Underground Crypts & Catacombs across the Overworld.
 * Always guarantees a Starter Crypt near spawn at chunk (1, -2) for immediate discovery,
 * plus procedural crypts on a 6x6 chunk cell grid.
 */
export function getDungeonForChunk(seed: string, cx: number, cz: number): UndergroundDungeon | null {
  // Guaranteed starter crypt close to spawn (world ~x=24, z=-24)
  if (cx === 1 && cz === -2) {
    return buildDungeonDescriptor(seed, cx, cz, 'crypt', 0);
  }
  // Avoid overlapping fixed surface landmarks near origin
  if (Math.abs(cx) <= 3 && Math.abs(cz) <= 4) {
    return null;
  }

  const cellX = Math.floor(cx / 6);
  const cellZ = Math.floor(cz / 6);
  const cellHash = hashSeedCoords(seed, cellX, cellZ);
  const targetCx = cellX * 6 + ((cellHash % 4) + 1);
  const targetCz = cellZ * 6 + ((((cellHash >>> 8) % 4) + 1));
  if (cx !== targetCx || cz !== targetCz) return null;

  const distChunks = Math.hypot(cx, cz);
  const tier: DungeonTier = distChunks >= 12 ? 'citadel' : distChunks >= 6 ? 'catacomb' : 'crypt';
  return buildDungeonDescriptor(seed, cx, cz, tier, cellHash);
}

function buildDungeonDescriptor(
  seed: string,
  cx: number,
  cz: number,
  tier: DungeonTier,
  hash: number,
): UndergroundDungeon {
  const names = CRYPT_NAMES[tier];
  const nameRu = names[hash % names.length];
  const baseX = cx * CHUNK_SIZE;
  const baseZ = cz * CHUNK_SIZE;
  const floorY = tier === 'citadel' ? 7 : tier === 'catacomb' ? 9 : 11;
  return {
    id: `crypt_${cx}_${cz}`,
    nameRu,
    tier,
    cx,
    cz,
    entranceX: baseX + 3,
    entranceZ: baseZ + 3,
    floorY,
    altarX: baseX + 11,
    altarY: floorY + 1,
    altarZ: baseZ + 11,
    chestPositions: [
      { x: baseX + 12, y: floorY + 1, z: baseZ + 3 },
      { x: baseX + 4, y: floorY + 1, z: baseZ + 12 },
    ],
  };
}

/**
 * Lists deterministic underground crypts around (playerX, playerZ) sorted by distance.
 */
export function listNearbyDungeons(
  seed: string,
  playerX: number,
  playerZ: number,
  radiusChunks = 14,
): Array<UndergroundDungeon & { distance: number }> {
  const pcx = Math.floor(playerX / CHUNK_SIZE);
  const pcz = Math.floor(playerZ / CHUNK_SIZE);
  const results: Array<UndergroundDungeon & { distance: number }> = [];

  for (let cz = pcz - radiusChunks; cz <= pcz + radiusChunks; cz++) {
    for (let cx = pcx - radiusChunks; cx <= pcx + radiusChunks; cx++) {
      const d = getDungeonForChunk(seed, cx, cz);
      if (!d) continue;
      const distance = Math.hypot(d.entranceX - playerX, d.entranceZ - playerZ);
      results.push({ ...d, distance });
    }
  }

  results.sort((a, b) => a.distance - b.distance);
  return results;
}

export function findNearestDungeonCrypt(
  seed: string,
  playerX: number,
  playerZ: number,
  clearedIds: readonly string[] = [],
): (UndergroundDungeon & { distance: number }) | null {
  const clearedSet = new Set(clearedIds);
  const nearby = listNearbyDungeons(seed, playerX, playerZ, 18);
  const uncleared = nearby.find((d) => !clearedSet.has(d.id));
  return uncleared ?? nearby[0] ?? null;
}

/**
 * Carves a self-contained multi-room Underground Crypt inside the chunk:
 * - Surface stone-brick entrance arch with open 3-wide ladder/stair shaft down to floorY
 * - Main pillar hall (3+ blocks wide open navigation)
 * - Treasure Vault alcove with 2 loot chests & Brewing Stand
 * - Boss Awakening Sanctuary with Soul Sand floor & glowing DungeonAltar
 */
export function carveUndergroundCryptInChunk(
  blocks: Uint8Array,
  cx: number,
  cz: number,
  heights: Int16Array,
  seed: string,
): UndergroundDungeon | null {
  const dungeon = getDungeonForChunk(seed, cx, cz);
  if (!dungeon) return null;

  const setLocal = (lx: number, y: number, lz: number, id: BlockId) => {
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || y < 1 || y >= CHUNK_HEIGHT - 1) return;
    blocks[blockIndex(lx, y, lz)] = id;
  };

  const floorY = dungeon.floorY;
  const ceilY = floorY + 5;
  const wallMat =
    dungeon.tier === 'citadel'
      ? BlockId.Blackstone
      : dungeon.tier === 'catacomb'
        ? BlockId.Deepslate
        : BlockId.MossyCobble;
  const trimMat = dungeon.tier === 'citadel' ? BlockId.NetherBricks : BlockId.Cobblestone;

  // 1. Hollow out the subterranean chamber (lx 1..14, lz 1..14) with solid floor & ceiling
  for (let lz = 1; lz <= 14; lz++) {
    for (let lx = 1; lx <= 14; lx++) {
      const isOuterWall = lx === 1 || lx === 14 || lz === 1 || lz === 14;
      setLocal(lx, floorY, lz, isOuterWall ? wallMat : (lx + lz) % 3 === 0 ? BlockId.Deepslate : trimMat);
      setLocal(lx, ceilY, lz, wallMat);
      for (let y = floorY + 1; y < ceilY; y++) {
        setLocal(lx, y, lz, isOuterWall ? wallMat : BlockId.Air);
      }
    }
  }

  // 2. Interior room partition with wide 3-block doorways (verifiably >= 2 tiles wide)
  for (let lz = 2; lz <= 13; lz++) {
    if (lz >= 6 && lz <= 9) continue; // 4-wide central archway
    for (let y = floorY + 1; y < ceilY; y++) {
      setLocal(7, y, lz, y === ceilY - 1 ? trimMat : wallMat);
    }
  }
  for (let lx = 8; lx <= 13; lx++) {
    if (lx >= 9 && lx <= 12) continue; // wide north-south passage into Boss Sanctuary
    for (let y = floorY + 1; y < ceilY; y++) {
      setLocal(lx, y, 7, wallMat);
    }
  }

  // 3. Pillars + lighting (Lanterns & Glowstone for clear underground visibility)
  const pillars: Array<[number, number]> = [
    [4, 5],
    [4, 10],
    [9, 4],
    [12, 9],
  ];
  for (const [px, pz] of pillars) {
    for (let y = floorY + 1; y < ceilY; y++) {
      setLocal(px, y, pz, trimMat);
    }
    setLocal(px, ceilY - 1, pz, BlockId.Lantern);
  }
  setLocal(5, ceilY, 7, BlockId.Glowstone);
  setLocal(11, ceilY, 5, BlockId.Glowstone);
  setLocal(11, ceilY, 11, BlockId.Glowstone);

  // 4. Treasure Vault chests & Alchemy Brewing Stand in the northeast & southwest alcoves
  setLocal(12, floorY + 1, 3, BlockId.Chest);
  setLocal(11, floorY + 1, 3, BlockId.BrewingStand);
  setLocal(4, floorY + 1, 12, BlockId.Chest);
  setLocal(3, floorY + 1, 12, BlockId.Bookshelf);
  setLocal(3, floorY + 2, 12, BlockId.Lantern);

  // 5. Boss Awakening Sanctuary (southeast chamber around lx=11, lz=11)
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      setLocal(11 + dx, floorY, 11 + dz, dx === 0 && dz === 0 ? BlockId.Obsidian : BlockId.SoulSand);
    }
  }
  setLocal(11, floorY + 1, 11, BlockId.DungeonAltar);
  setLocal(9, floorY + 1, 9, BlockId.Lantern);
  setLocal(13, floorY + 1, 13, BlockId.Lantern);

  // 6. Surface Entrance Ruin + Walkable Ladder Shaft at (lx=2..4, lz=2..4)
  const surfY = Math.max(SEA_LEVEL + 1, Math.min(CHUNK_HEIGHT - 8, heights[3 * CHUNK_SIZE + 3]));
  for (let lz = 2; lz <= 4; lz++) {
    for (let lx = 2; lx <= 4; lx++) {
      for (let y = floorY + 1; y <= surfY + 4; y++) {
        const isWall = (lx === 2 || lx === 4 || lz === 2 || lz === 4) && y <= surfY + 3;
        const isDoor = lz === 4 && lx === 3 && y >= surfY + 1 && y <= surfY + 3;
        if (y > surfY) {
          if (isDoor) {
            setLocal(lx, y, lz, BlockId.Air);
          } else if (isWall) {
            setLocal(lx, y, lz, y === surfY + 3 ? trimMat : wallMat);
          } else {
            setLocal(lx, y, lz, BlockId.Air);
          }
        } else {
          // Shaft down to chamber
          if (lx === 3 && lz === 3) {
            setLocal(lx, y, lz, BlockId.Air);
          } else if (lx === 3 && lz === 2) {
            setLocal(lx, y, lz, BlockId.Ladder);
          } else if (lx === 2 || lx === 4 || lz === 2 || lz === 4) {
            setLocal(lx, y, lz, wallMat);
          } else {
            setLocal(lx, y, lz, BlockId.Air);
          }
        }
      }
      // Roof cap over entrance shrine
      setLocal(lx, surfY + 4, lz, trimMat);
    }
  }
  // Clear landing pad right in front of entrance door and place beacon lantern
  setLocal(3, surfY + 1, 5, BlockId.Air);
  setLocal(3, surfY + 2, 5, BlockId.Air);
  setLocal(2, surfY + 3, 4, BlockId.Lantern);
  setLocal(4, surfY + 3, 4, BlockId.Lantern);
  setLocal(3, surfY + 5, 3, BlockId.Glowstone);

  return dungeon;
}

/**
 * Generates deterministic high-value Alchemy & Wither summoning loot for a Crypt vault chest.
 */
export function generateCryptLootSlots(cryptId: string, chestIndex: number): InventorySlot[] {
  const slots: InventorySlot[] = Array(27).fill(null);
  const seedNum = hashSeedCoords(cryptId, chestIndex, 41);

  slots[0] = { id: BlockId.WaterBottle, count: 3 + (seedNum % 3) };
  slots[1] = { id: BlockId.BlazePowder, count: 2 + ((seedNum >>> 3) % 3) };
  slots[2] = { id: BlockId.WitherSkeletonSkull, count: chestIndex === 0 ? 2 : 1 };
  slots[3] = { id: BlockId.PotionHealing, count: 2 };
  slots[4] = { id: BlockId.PotionStrength, count: 1 };
  slots[5] = { id: BlockId.Gunpowder, count: 3 + ((seedNum >>> 6) % 4) };
  slots[6] = { id: BlockId.GoldenApple, count: 1 + ((seedNum >>> 9) % 2) };
  slots[7] = { id: BlockId.Diamond, count: 2 + ((seedNum >>> 12) % 3) };
  slots[8] = { id: BlockId.Emerald, count: 4 + ((seedNum >>> 15) % 4) };
  slots[9] = { id: BlockId.SoulSand, count: 4 };
  slots[10] = { id: BlockId.Glowstone, count: 2 };
  slots[11] = { id: BlockId.BrewingStand, count: 1 };
  return slots;
}

export function createDungeonRegistryState(): DungeonRegistryState {
  return {
    discoveredIds: [],
    clearedIds: [],
    lootedVaultIds: [],
  };
}

export function markDungeonDiscovered(
  reg: DungeonRegistryState,
  dungeonId: string,
): { state: DungeonRegistryState; isNew: boolean } {
  if (reg.discoveredIds.includes(dungeonId)) {
    return { state: reg, isNew: false };
  }
  return {
    state: { ...reg, discoveredIds: [...reg.discoveredIds, dungeonId] },
    isNew: true,
  };
}

export function markDungeonCleared(
  reg: DungeonRegistryState,
  dungeonId: string,
): { state: DungeonRegistryState; isNew: boolean } {
  const discoveredIds = reg.discoveredIds.includes(dungeonId)
    ? reg.discoveredIds
    : [...reg.discoveredIds, dungeonId];
  if (reg.clearedIds.includes(dungeonId)) {
    return { state: { ...reg, discoveredIds }, isNew: false };
  }
  return {
    state: { ...reg, discoveredIds, clearedIds: [...reg.clearedIds, dungeonId] },
    isNew: true,
  };
}

export function deserializeDungeonRegistry(raw: unknown): DungeonRegistryState {
  if (!raw || typeof raw !== 'object') return createDungeonRegistryState();
  const r = raw as Partial<DungeonRegistryState>;
  return {
    discoveredIds: Array.isArray(r.discoveredIds) ? r.discoveredIds.filter((s): s is string => typeof s === 'string') : [],
    clearedIds: Array.isArray(r.clearedIds) ? r.clearedIds.filter((s): s is string => typeof s === 'string') : [],
    lootedVaultIds: Array.isArray(r.lootedVaultIds) ? r.lootedVaultIds.filter((s): s is string => typeof s === 'string') : [],
  };
}
