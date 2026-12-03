import { BlockId } from './blocks';
import { VoxelWorld } from './world';

export type BreedableMobKind = 'cow' | 'sheep' | 'pig' | 'chicken';

export interface CropHarvestResult {
  wheatCount: number;
  seedCount: number;
}

export function isWheatCropBlock(id: BlockId): boolean {
  return (
    id === BlockId.WheatStage0 ||
    id === BlockId.WheatStage1 ||
    id === BlockId.WheatStage2
  );
}

export function isHoeItem(id: BlockId): boolean {
  return (
    id === BlockId.WoodHoe ||
    id === BlockId.StoneHoe ||
    id === BlockId.IronHoe
  );
}

/**
 * Returns true if the block can be tilled with a Hoe into Farmland.
 */
export function canTillBlock(id: BlockId, blockAbove: BlockId): boolean {
  return (id === BlockId.Grass || id === BlockId.Dirt) && blockAbove === BlockId.Air;
}

/**
 * Returns the next wheat crop growth stage, or null if already ripe.
 */
export function getNextWheatStage(id: BlockId): BlockId | null {
  if (id === BlockId.WheatStage0) return BlockId.WheatStage1;
  if (id === BlockId.WheatStage1) return BlockId.WheatStage2;
  return null;
}

/**
 * Checks whether a farmland coordinate is hydrated by a Water block within 4 blocks horizontally.
 */
export function isFarmlandHydrated(world: VoxelWorld, wx: number, wy: number, wz: number): boolean {
  for (let dz = -4; dz <= 4; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      for (let dy = 0; dy <= 1; dy++) {
        if (world.getBlock(wx + dx, wy + dy, wz + dz) === BlockId.Water) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Computes harvest drops when breaking a wheat crop block (with optional Fortune bonus).
 */
export function rollCropHarvest(
  cropId: BlockId,
  fortuneBonus = 0,
  rng: () => number = Math.random,
): CropHarvestResult {
  if (cropId === BlockId.WheatStage2) {
    const baseSeeds = 1 + Math.floor(rng() * 3); // 1..3 seeds
    return {
      wheatCount: 1 + fortuneBonus,
      seedCount: baseSeeds + fortuneBonus,
    };
  }
  // Immature wheat returns 1 seed
  return { wheatCount: 0, seedCount: 1 };
}

/**
 * Returns the preferred breeding food for passive farm mobs, or null if not breedable.
 */
export function getBreedingFoodForMob(kind: string): BlockId | null {
  switch (kind) {
    case 'cow':
    case 'sheep':
      return BlockId.Wheat;
    case 'pig':
      return BlockId.Apple;
    case 'chicken':
      return BlockId.WheatSeeds;
    default:
      return null;
  }
}

export function canBreedMobWithItem(kind: string, itemId: BlockId): boolean {
  const food = getBreedingFoodForMob(kind);
  return food !== null && food === itemId;
}

/**
 * Fishing catch loot table when casting a Fishing Rod into Water.
 */
export function rollFishingCatch(rng: () => number = Math.random): { id: BlockId; count: number; label: string } {
  const roll = rng();
  if (roll < 0.72) {
    return { id: BlockId.RawFish, count: 1, label: 'Raw Fish' };
  }
  if (roll < 0.85) {
    return { id: BlockId.Leather, count: 1, label: 'Old Leather' };
  }
  if (roll < 0.94) {
    return { id: BlockId.Bone, count: 2, label: 'Sunken Bones' };
  }
  return { id: BlockId.GoldIngot, count: 1, label: 'Sunken Gold Ingot' };
}

/**
 * Resolves liquid contact chemistry between Lava and Water:
 * - Water meeting Lava source -> Obsidian
 * - Lava flowing into Water -> Cobblestone
 */
export function resolveLiquidReaction(placed: BlockId, neighbor: BlockId): BlockId | null {
  if (placed === BlockId.Water && neighbor === BlockId.Lava) {
    return BlockId.Obsidian;
  }
  if (placed === BlockId.Lava && neighbor === BlockId.Water) {
    return BlockId.Cobblestone;
  }
  return null;
}
