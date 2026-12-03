import { BlockId, getItemDef } from './blocks';
import type { ItemStack } from './crafting';
import type { EnchantmentId } from './enchanting';

export interface AnvilPreview {
  valid: boolean;
  result: ItemStack | null;
  xpCost: number;
  consumeSecondaryCount: number;
  summary: string;
}

const MAX_ENCHANT_LEVEL = 4;

/**
 * Returns the raw crafting material used to repair a tool, weapon, shield, or armor piece on an Anvil.
 */
export function getRepairMaterial(id: BlockId): BlockId | null {
  switch (id) {
    case BlockId.WoodPickaxe:
    case BlockId.WoodAxe:
    case BlockId.WoodShovel:
    case BlockId.WoodSword:
    case BlockId.WoodHoe:
    case BlockId.Shield:
      return BlockId.OakPlanks;
    case BlockId.StonePickaxe:
    case BlockId.StoneAxe:
    case BlockId.StoneShovel:
    case BlockId.StoneSword:
    case BlockId.StoneHoe:
      return BlockId.Cobblestone;
    case BlockId.IronPickaxe:
    case BlockId.IronAxe:
    case BlockId.IronShovel:
    case BlockId.IronSword:
    case BlockId.IronHoe:
    case BlockId.IronHelmet:
    case BlockId.IronChestplate:
    case BlockId.IronLeggings:
    case BlockId.IronBoots:
    case BlockId.FlintAndSteel:
      return BlockId.IronIngot;
    case BlockId.GoldHelmet:
    case BlockId.GoldChestplate:
    case BlockId.GoldLeggings:
    case BlockId.GoldBoots:
      return BlockId.GoldIngot;
    case BlockId.DiamondPickaxe:
    case BlockId.DiamondAxe:
    case BlockId.DiamondShovel:
    case BlockId.DiamondSword:
    case BlockId.DiamondHelmet:
    case BlockId.DiamondChestplate:
    case BlockId.DiamondLeggings:
    case BlockId.DiamondBoots:
      return BlockId.Diamond;
    case BlockId.LeatherHelmet:
    case BlockId.LeatherChestplate:
    case BlockId.LeatherLeggings:
    case BlockId.LeatherBoots:
      return BlockId.Leather;
    case BlockId.Bow:
    case BlockId.FishingRod:
      return BlockId.SpiderString;
    default:
      return null;
  }
}

export function getDisplayItemName(stack: ItemStack | null | undefined): string {
  if (!stack) return '';
  if (stack.customName && stack.customName.trim().length > 0) {
    return stack.customName.trim();
  }
  return getItemDef(stack.id).name;
}

/**
 * Pure solver for Minecraft-style Anvil operations:
 * 1. Material repair (primary damaged item + repair ingot/gem/planks/leather)
 * 2. Identical-item merge (combines durability + 12% bonus, merges & upgrades enchantments up to IV)
 * 3. Custom renaming (any item with a new trimmed customName)
 */
export function computeAnvilPreview(
  primary: ItemStack | null,
  secondary: ItemStack | null,
  customNameInput: string,
): AnvilPreview {
  if (!primary) {
    return { valid: false, result: null, xpCost: 0, consumeSecondaryCount: 0, summary: 'Select an item to forge' };
  }

  const def = getItemDef(primary.id);
  const maxDur = def.maxDurability ?? 0;
  const curDur = primary.durability ?? maxDur;
  const trimmedName = customNameInput.trim().slice(0, 28);
  const currentName = getDisplayItemName(primary);
  const isRenaming = trimmedName.length > 0 && trimmedName !== currentName && trimmedName !== def.name;
  const isClearingCustomName = trimmedName === def.name && Boolean(primary.customName);

  let nextDur = primary.durability;
  const mergedEnchants: Partial<Record<EnchantmentId, number>> = primary.enchants ? { ...primary.enchants } : {};
  let xpCost = 0;
  let consumeSecondaryCount = 0;
  const notes: string[] = [];

  if (secondary) {
    const repairMat = getRepairMaterial(primary.id);
    if (repairMat !== null && secondary.id === repairMat && maxDur > 0 && curDur < maxDur) {
      // Repair with raw material (35% max durability per unit)
      const perUnit = Math.max(1, Math.ceil(maxDur * 0.35));
      const missing = maxDur - curDur;
      const unitsNeeded = Math.min(secondary.count, Math.ceil(missing / perUnit));
      if (unitsNeeded > 0) {
        nextDur = Math.min(maxDur, curDur + unitsNeeded * perUnit);
        consumeSecondaryCount = unitsNeeded;
        xpCost += Math.max(1, unitsNeeded);
        notes.push(`Repaired +${Math.round(((nextDur - curDur) / maxDur) * 100)}%`);
      }
    } else if (secondary.id === primary.id && def.stackSize === 1) {
      let didMerge = false;
      // Merge durability
      if (maxDur > 0 && curDur < maxDur) {
        const secDur = secondary.durability ?? maxDur;
        const bonus = Math.ceil(maxDur * 0.12);
        nextDur = Math.min(maxDur, curDur + secDur + bonus);
        xpCost += 2;
        didMerge = true;
        notes.push('Combined durability');
      }
      // Merge & upgrade enchantments
      if (secondary.enchants) {
        for (const [k, rawLvl] of Object.entries(secondary.enchants)) {
          const eid = k as EnchantmentId;
          const secLvl = rawLvl ?? 0;
          if (secLvl <= 0) continue;
          const curLvl = mergedEnchants[eid] ?? 0;
          let targetLvl = curLvl;
          if (curLvl === 0) {
            targetLvl = secLvl;
          } else if (curLvl === secLvl) {
            targetLvl = Math.min(MAX_ENCHANT_LEVEL, curLvl + 1);
          } else {
            targetLvl = Math.max(curLvl, secLvl);
          }
          if (targetLvl > curLvl) {
            mergedEnchants[eid] = targetLvl;
            xpCost += targetLvl;
            didMerge = true;
            notes.push(`Upgraded ${eid} ${targetLvl}`);
          }
        }
      }
      if (didMerge) {
        consumeSecondaryCount = 1;
      } else if (!isRenaming && !isClearingCustomName) {
        return {
          valid: false,
          result: null,
          xpCost: 0,
          consumeSecondaryCount: 0,
          summary: 'Nothing to repair or combine',
        };
      }
    } else if (!isRenaming && !isClearingCustomName) {
      return {
        valid: false,
        result: null,
        xpCost: 0,
        consumeSecondaryCount: 0,
        summary: repairMat
          ? `Use ${getItemDef(repairMat).name} or matching ${def.name}`
          : 'Incompatible anvil ingredients',
      };
    }
  }

  if (isRenaming || isClearingCustomName) {
    xpCost += 1;
    notes.push(isRenaming ? `Renamed to "${trimmedName}"` : 'Restored default name');
  }

  if (notes.length === 0) {
    return {
      valid: false,
      result: null,
      xpCost: 0,
      consumeSecondaryCount: 0,
      summary: 'Add material, matching item, or new name',
    };
  }

  const hasEnchants = Object.keys(mergedEnchants).length > 0;
  const result: ItemStack = {
    id: primary.id,
    count: primary.count,
    durability: nextDur,
    enchants: hasEnchants ? mergedEnchants : undefined,
    customName: isRenaming ? trimmedName : isClearingCustomName ? undefined : primary.customName,
  };

  return {
    valid: true,
    result,
    xpCost: Math.min(12, Math.max(1, xpCost)),
    consumeSecondaryCount,
    summary: notes.join(' · '),
  };
}
