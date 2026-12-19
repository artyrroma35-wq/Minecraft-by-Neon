import { BlockId, getItemDef } from './blocks';
import { getArmorStats } from './armor';
import { ItemStack } from './crafting';

export type EnchantmentId =
  | 'efficiency'
  | 'sharpness'
  | 'unbreaking'
  | 'protection'
  | 'fortune';

export interface EnchantmentEntry {
  id: EnchantmentId;
  level: number;
}

export interface EnchantOption {
  id: EnchantmentId;
  name: string;
  level: number;
  xpCost: number;
  description: string;
}

export type StatusEffectId =
  | 'swiftness'
  | 'regeneration'
  | 'fire_resistance'
  | 'night_vision'
  | 'jump_boost'
  | 'conduit_power'
  | 'hero_of_village'
  | 'darkness'
  | 'strength'
  | 'wither';

export interface ActiveStatusEffect {
  id: StatusEffectId;
  label: string;
  remainingSec: number;
  durationSec: number;
}

export const ENCHANT_LABELS: Record<EnchantmentId, string> = {
  efficiency: 'Efficiency',
  sharpness: 'Sharpness',
  unbreaking: 'Unbreaking',
  protection: 'Protection',
  fortune: 'Fortune',
};

export function toRoman(level: number): string {
  if (level <= 1) return 'I';
  if (level === 2) return 'II';
  if (level === 3) return 'III';
  if (level === 4) return 'IV';
  return 'V';
}

export function formatEnchantment(id: EnchantmentId, level: number): string {
  return `${ENCHANT_LABELS[id]} ${toRoman(level)}`;
}

/**
 * Returns max durability for tools, weapons, bows, rods, shields, and armor, or 0 for non-durable items.
 */
export function getMaxDurability(id: BlockId): number {
  const def = getItemDef(id);
  return def.maxDurability ?? 0;
}

/**
 * Returns whether an item can be enchanted at an Enchanting Table.
 */
export function isEnchantableItem(id: BlockId): boolean {
  const def = getItemDef(id);
  if (getArmorStats(id)) return true;
  if (def.toolKind && def.toolKind !== 'none') return true;
  if (
    id === BlockId.Bow ||
    id === BlockId.Crossbow ||
    id === BlockId.Trident ||
    id === BlockId.Shield ||
    id === BlockId.FishingRod
  ) return true;
  return false;
}

/**
 * Computes enchanting power tier (1..3) based on nearby Bookshelf blocks (0..15).
 */
export function computeBookshelfTier(nearbyBookshelves: number): 1 | 2 | 3 {
  if (nearbyBookshelves >= 6) return 3;
  if (nearbyBookshelves >= 2) return 2;
  return 1;
}

/**
 * Returns the 3 enchantment offers available at an Enchanting Table for a given item & bookshelf count.
 */
export function getEnchantmentOffers(id: BlockId, nearbyBookshelves: number): EnchantOption[] {
  if (!isEnchantableItem(id)) return [];
  const tier = computeBookshelfTier(nearbyBookshelves);
  const def = getItemDef(id);
  const isArmor = Boolean(getArmorStats(id));
  const isWeapon =
    def.toolKind === 'sword' ||
    id === BlockId.Bow ||
    id === BlockId.Crossbow ||
    id === BlockId.Trident;
  const isMiningTool =
    def.toolKind === 'pickaxe' ||
    def.toolKind === 'axe' ||
    def.toolKind === 'shovel' ||
    def.toolKind === 'hoe';

  if (isArmor) {
    return [
      {
        id: 'protection',
        name: formatEnchantment('protection', 1),
        level: 1,
        xpCost: 1,
        description: '+8% extra damage mitigation',
      },
      {
        id: 'unbreaking',
        name: formatEnchantment('unbreaking', Math.min(2, tier)),
        level: Math.min(2, tier),
        xpCost: 2,
        description: 'Greatly slows equipment wear',
      },
      {
        id: 'protection',
        name: formatEnchantment('protection', tier),
        level: tier,
        xpCost: tier === 3 ? 4 : 3,
        description: `+${tier * 8}% arcane damage ward`,
      },
    ];
  }

  if (isWeapon) {
    return [
      {
        id: 'sharpness',
        name: formatEnchantment('sharpness', 1),
        level: 1,
        xpCost: 1,
        description: '+2 bonus attack damage',
      },
      {
        id: 'unbreaking',
        name: formatEnchantment('unbreaking', Math.min(2, tier)),
        level: Math.min(2, tier),
        xpCost: 2,
        description: 'Extends weapon durability',
      },
      {
        id: 'sharpness',
        name: formatEnchantment('sharpness', tier),
        level: tier,
        xpCost: tier === 3 ? 4 : 3,
        description: `+${tier * 2} bonus attack damage`,
      },
    ];
  }

  if (isMiningTool) {
    return [
      {
        id: 'efficiency',
        name: formatEnchantment('efficiency', Math.min(2, tier)),
        level: Math.min(2, tier),
        xpCost: 1,
        description: `+${Math.min(2, tier) * 28}% faster harvesting`,
      },
      {
        id: 'unbreaking',
        name: formatEnchantment('unbreaking', Math.min(2, tier)),
        level: Math.min(2, tier),
        xpCost: 2,
        description: 'Reduces tool wear per use',
      },
      {
        id: tier >= 2 ? 'fortune' : 'efficiency',
        name: formatEnchantment(tier >= 2 ? 'fortune' : 'efficiency', tier >= 2 ? tier - 1 : 2),
        level: tier >= 2 ? tier - 1 : 2,
        xpCost: tier === 3 ? 4 : 3,
        description:
          tier >= 2
            ? 'Chance for bonus ore & crop drops'
            : '+56% faster harvesting',
      },
    ];
  }

  // Shield / Fishing Rod
  return [
    {
      id: 'unbreaking',
      name: formatEnchantment('unbreaking', 1),
      level: 1,
      xpCost: 1,
      description: 'Extends gear durability',
    },
    {
      id: 'unbreaking',
      name: formatEnchantment('unbreaking', Math.min(2, tier)),
      level: Math.min(2, tier),
      xpCost: 2,
      description: 'Greatly slows wear per use',
    },
    {
      id: 'unbreaking',
      name: formatEnchantment('unbreaking', tier),
      level: tier,
      xpCost: tier === 3 ? 4 : 3,
      description: 'Maximum durability reinforcement',
    },
  ];
}

export function getEnchantLevel(stack: ItemStack | null | undefined, id: EnchantmentId): number {
  if (!stack?.enchants) return 0;
  return stack.enchants[id] ?? 0;
}

export function applyEnchantmentToStack(
  stack: ItemStack,
  enchantId: EnchantmentId,
  level: number,
): ItemStack {
  const prevEnchants = stack.enchants ? { ...stack.enchants } : {};
  prevEnchants[enchantId] = Math.max(prevEnchants[enchantId] ?? 0, level);
  return {
    ...stack,
    enchants: prevEnchants,
  };
}

/**
 * Mining speed multiplier from Efficiency enchantment (1.0 when unenchanted).
 */
export function getEfficiencySpeedMultiplier(stack: ItemStack | null | undefined): number {
  const lvl = getEnchantLevel(stack, 'efficiency');
  return lvl > 0 ? 1 + lvl * 0.28 : 1;
}

/**
 * Bonus attack damage from Sharpness enchantment.
 */
export function getSharpnessBonusDamage(stack: ItemStack | null | undefined): number {
  const lvl = getEnchantLevel(stack, 'sharpness');
  return lvl * 2;
}

/**
 * Extra bonus drops from Fortune enchantment on ores and ripe crops.
 */
export function rollFortuneBonusCount(
  stack: ItemStack | null | undefined,
  rng: () => number = Math.random,
): number {
  const lvl = getEnchantLevel(stack, 'fortune');
  if (lvl <= 0) return 0;
  const chance = lvl === 1 ? 0.45 : 0.72;
  if (rng() >= chance) return 0;
  return lvl >= 2 && rng() < 0.4 ? 2 : 1;
}

/**
 * Consumes 1 point of durability from a durable item stack (respecting Unbreaking).
 * Returns `{ nextStack, broke }` where `nextStack` is `null` if the item shattered.
 */
export function consumeItemDurability(
  stack: ItemStack | null,
  amount = 1,
  rng: () => number = Math.random,
): { nextStack: ItemStack | null; broke: boolean } {
  if (!stack) return { nextStack: null, broke: false };
  const maxDur = getMaxDurability(stack.id);
  if (maxDur <= 0 || amount <= 0) return { nextStack: stack, broke: false };

  const unbreaking = getEnchantLevel(stack, 'unbreaking');
  // Authentic Minecraft Unbreaking formula: chance to lose durability = 1 / (level + 1)
  if (unbreaking > 0 && rng() >= 1 / (unbreaking + 1)) {
    return { nextStack: stack, broke: false };
  }

  const current = stack.durability ?? maxDur;
  const nextDur = current - amount;
  if (nextDur <= 0) {
    return { nextStack: null, broke: true };
  }
  return {
    nextStack: { ...stack, durability: nextDur },
    broke: false,
  };
}

/**
 * Ticks active status effects forward by `dt` seconds and returns updated list + regen heal ticks.
 */
export function tickStatusEffects(
  effects: readonly ActiveStatusEffect[],
  dt: number,
): ActiveStatusEffect[] {
  const next: ActiveStatusEffect[] = [];
  for (const eff of effects) {
    const rem = eff.remainingSec - dt;
    if (rem > 0) {
      next.push({ ...eff, remainingSec: rem });
    }
  }
  return next;
}

export function upsertStatusEffect(
  effects: readonly ActiveStatusEffect[],
  id: StatusEffectId,
  durationSec: number,
): ActiveStatusEffect[] {
  const labels: Record<StatusEffectId, string> = {
    swiftness: 'Скорость',
    regeneration: 'Регенерация',
    fire_resistance: 'Огнестойкость',
    night_vision: 'Ночное зрение',
    jump_boost: 'Прыгучесть',
    conduit_power: 'Сила источника',
    hero_of_village: 'Герой деревни',
    darkness: 'Тьма Вардена',
    strength: 'Сила',
    wither: 'Иссушение',
  };
  const next = effects.filter((e) => e.id !== id).map((e) => ({ ...e }));
  next.push({
    id,
    label: labels[id],
    remainingSec: durationSec,
    durationSec,
  });
  return next;
}

export function hasStatusEffect(
  effects: readonly ActiveStatusEffect[],
  id: StatusEffectId,
): boolean {
  return effects.some((e) => e.id === id && e.remainingSec > 0);
}
