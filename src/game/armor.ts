import { BlockId } from './blocks';

export type ArmorSlot = 'helmet' | 'chestplate' | 'leggings' | 'boots';
export type ArmorTier = 'leather' | 'iron' | 'gold' | 'diamond' | 'netherite';

export const ARMOR_SLOTS: readonly ArmorSlot[] = [
  'helmet',
  'chestplate',
  'leggings',
  'boots',
] as const;

export const MAX_ARMOR_DEFENSE = 20;
export const MAX_ARMOR_TOUGHNESS = 12;
export const MAX_NETHERITE_TOUGHNESS = 16;

export interface ArmorStats {
  slot: ArmorSlot;
  tier: ArmorTier;
  defense: number;
  toughness: number;
}

export type ArmorLoadout = Record<ArmorSlot, BlockId | null>;

export interface ArmorTotals {
  defense: number;
  toughness: number;
  /** Approximate percentage reduction against a standard 6-damage melee hit */
  reductionPct: number;
  equippedCount: number;
}

const ARMOR_TABLE: Partial<Record<BlockId, ArmorStats>> = {
  // Leather set: 7 defense, 0 toughness
  [BlockId.LeatherHelmet]: { slot: 'helmet', tier: 'leather', defense: 1, toughness: 0 },
  [BlockId.LeatherChestplate]: { slot: 'chestplate', tier: 'leather', defense: 3, toughness: 0 },
  [BlockId.LeatherLeggings]: { slot: 'leggings', tier: 'leather', defense: 2, toughness: 0 },
  [BlockId.LeatherBoots]: { slot: 'boots', tier: 'leather', defense: 1, toughness: 0 },

  // Gold set: 11 defense, 4 toughness
  [BlockId.GoldHelmet]: { slot: 'helmet', tier: 'gold', defense: 2, toughness: 1 },
  [BlockId.GoldChestplate]: { slot: 'chestplate', tier: 'gold', defense: 5, toughness: 1 },
  [BlockId.GoldLeggings]: { slot: 'leggings', tier: 'gold', defense: 3, toughness: 1 },
  [BlockId.GoldBoots]: { slot: 'boots', tier: 'gold', defense: 1, toughness: 1 },

  // Iron set: 15 defense, 5 toughness
  [BlockId.IronHelmet]: { slot: 'helmet', tier: 'iron', defense: 2, toughness: 1 },
  [BlockId.IronChestplate]: { slot: 'chestplate', tier: 'iron', defense: 6, toughness: 2 },
  [BlockId.IronLeggings]: { slot: 'leggings', tier: 'iron', defense: 5, toughness: 1 },
  [BlockId.IronBoots]: { slot: 'boots', tier: 'iron', defense: 2, toughness: 1 },

  // Diamond set: 20 defense, 12 toughness
  [BlockId.DiamondHelmet]: { slot: 'helmet', tier: 'diamond', defense: 3, toughness: 3 },
  [BlockId.DiamondChestplate]: { slot: 'chestplate', tier: 'diamond', defense: 8, toughness: 3 },
  [BlockId.DiamondLeggings]: { slot: 'leggings', tier: 'diamond', defense: 6, toughness: 3 },
  [BlockId.DiamondBoots]: { slot: 'boots', tier: 'diamond', defense: 3, toughness: 3 },

  // Netherite set: 20 defense, 16 toughness (knockback & lava resistant!)
  [BlockId.NetheriteHelmet]: { slot: 'helmet', tier: 'netherite', defense: 3, toughness: 4 },
  [BlockId.NetheriteChestplate]: { slot: 'chestplate', tier: 'netherite', defense: 8, toughness: 4 },
  [BlockId.NetheriteLeggings]: { slot: 'leggings', tier: 'netherite', defense: 6, toughness: 4 },
  [BlockId.NetheriteBoots]: { slot: 'boots', tier: 'netherite', defense: 3, toughness: 4 },

  // Elytra: glides in Chestplate slot with light protection
  [BlockId.Elytra]: { slot: 'chestplate', tier: 'leather', defense: 2, toughness: 0 },
};

export function createEmptyArmorLoadout(): ArmorLoadout {
  return {
    helmet: null,
    chestplate: null,
    leggings: null,
    boots: null,
  };
}

export function getArmorStats(id: BlockId | null | undefined): ArmorStats | null {
  if (id === null || id === undefined) return null;
  return ARMOR_TABLE[id] ?? null;
}

export function isArmorItem(id: BlockId | null | undefined): boolean {
  return getArmorStats(id) !== null;
}

export function isWearingElytra(loadout: ArmorLoadout): boolean {
  return loadout.chestplate === BlockId.Elytra;
}

export function canEquipInArmorSlot(id: BlockId | null | undefined, slot: ArmorSlot): boolean {
  const stats = getArmorStats(id);
  return stats !== null && stats.slot === slot;
}

export function sanitizeArmorLoadout(raw: unknown): ArmorLoadout {
  const clean = createEmptyArmorLoadout();
  if (!raw || typeof raw !== 'object') return clean;
  const obj = raw as Record<string, unknown>;
  for (const slot of ARMOR_SLOTS) {
    const val = obj[slot];
    if (typeof val === 'number' && canEquipInArmorSlot(val as BlockId, slot)) {
      clean[slot] = val as BlockId;
    }
  }
  return clean;
}

/**
 * Computes exact unrounded mitigated damage using the Minecraft armor + toughness curve:
 *   effectiveDefense = min(20, max(defense / 5, defense - (4 * rawDamage) / (toughness + 8)))
 *   mitigated        = rawDamage * (1 - effectiveDefense / 25)
 */
export function computeMitigatedDamageExact(
  rawDamage: number,
  defense: number,
  toughness: number,
): number {
  if (!Number.isFinite(rawDamage) || rawDamage <= 0) return 0;
  const def = Math.max(0, Math.min(MAX_ARMOR_DEFENSE, defense));
  const tough = Math.max(0, Math.min(MAX_NETHERITE_TOUGHNESS, toughness));
  if (def <= 0) return rawDamage;

  const effectiveDefense = Math.min(
    MAX_ARMOR_DEFENSE,
    Math.max(def / 5, def - (4 * rawDamage) / (tough + 8)),
  );
  return rawDamage * (1 - effectiveDefense / 25);
}

/**
 * Computes final integer HP damage applied to the player's 20-HP health pool.
 * Guarantees any positive hit (>= 1) deals at least 1 half-heart so armor feels impactful
 * without making the player completely invulnerable.
 */
export function computeMitigatedDamage(
  rawDamage: number,
  defense: number,
  toughness: number,
): number {
  if (!Number.isFinite(rawDamage) || rawDamage <= 0) return 0;
  const exact = computeMitigatedDamageExact(rawDamage, defense, toughness);
  return Math.max(1, Math.round(exact));
}

export function computeArmorTotals(loadout: ArmorLoadout): ArmorTotals {
  let defense = 0;
  let toughness = 0;
  let equippedCount = 0;

  for (const slot of ARMOR_SLOTS) {
    const piece = loadout[slot];
    const stats = getArmorStats(piece);
    if (stats && stats.slot === slot) {
      defense += stats.defense;
      toughness += stats.toughness;
      equippedCount++;
    }
  }

  defense = Math.min(MAX_ARMOR_DEFENSE, defense);
  toughness = Math.min(MAX_NETHERITE_TOUGHNESS, toughness);

  const refHit = 6;
  const mitigatedRef = computeMitigatedDamageExact(refHit, defense, toughness);
  const reductionPct = defense > 0 ? Math.round((1 - mitigatedRef / refHit) * 100) : 0;

  return { defense, toughness, reductionPct, equippedCount };
}

/**
 * Equips an armor piece into its matching slot, returning the updated loadout and any
 * previously equipped piece in that slot. Returns null if the item is not armor.
 */
export function equipArmorPiece(
  loadout: ArmorLoadout,
  id: BlockId,
): { nextLoadout: ArmorLoadout; previousId: BlockId | null; slot: ArmorSlot } | null {
  const stats = getArmorStats(id);
  if (!stats) return null;
  const previousId = loadout[stats.slot];
  const nextLoadout: ArmorLoadout = {
    ...loadout,
    [stats.slot]: id,
  };
  return { nextLoadout, previousId, slot: stats.slot };
}
