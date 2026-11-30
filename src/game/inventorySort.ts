import { getArmorStats } from './armor';
import { BlockId, getItemDef, type ItemCategory } from './blocks';
import {
  addItemToInventory,
  canQuickCraft,
  countItemInInventory,
  getRecipeIngredients,
  HOTBAR_SIZE,
  INVENTORY_SIZE,
  type CraftingRecipe,
  type InventorySlot,
  type ItemStack,
  removeItemsFromInventory,
} from './crafting';
import { getMaxDurability, toRoman, type EnchantmentId } from './enchanting';
import { tEnchant, tItemName } from './i18n';

const CATEGORY_SORT_ORDER: Record<ItemCategory, number> = {
  tools: 0,
  armor: 1,
  ores: 2,
  materials: 3,
  functional: 4,
  building: 5,
  nature: 6,
};

export const RU_CATEGORY_LABELS: Record<ItemCategory, string> = {
  tools: 'Инструменты и оружие',
  armor: 'Броня',
  ores: 'Руды и самоцветы',
  materials: 'Материалы и еда',
  functional: 'Механизмы и блоки',
  building: 'Строительство',
  nature: 'Природа',
};

function canMergeItemStacks(a: ItemStack, b: ItemStack): boolean {
  if (a.id !== b.id) return false;
  if (a.durability !== undefined || b.durability !== undefined) return false;
  if (a.customName || b.customName) return false;
  const aEnch = a.enchants && Object.keys(a.enchants).length > 0;
  const bEnch = b.enchants && Object.keys(b.enchants).length > 0;
  if (aEnch || bEnch) return false;
  return getItemDef(a.id).stackSize > 1;
}

function cloneStack(stack: ItemStack): ItemStack {
  return {
    ...stack,
    enchants: stack.enchants ? { ...stack.enchants } : undefined,
  };
}

/**
 * Consolidates mergeable stacks and sorts backpack slots (indices 9..35) deterministically
 * by category, item name, and count without disturbing the player's hotbar (0..8).
 */
export function sortAndConsolidateBackpack(slots: readonly InventorySlot[]): InventorySlot[] {
  const result: InventorySlot[] = Array.from({ length: Math.max(INVENTORY_SIZE, slots.length) }, (_, idx) => {
    const s = slots[idx];
    return s ? cloneStack(s) : null;
  });

  const merged: ItemStack[] = [];
  for (let i = HOTBAR_SIZE; i < result.length; i++) {
    const raw = result[i];
    if (!raw || raw.count <= 0) continue;
    let remaining = raw.count;
    const maxStack = Math.max(1, getItemDef(raw.id).stackSize);

    for (const existing of merged) {
      if (remaining <= 0) break;
      if (canMergeItemStacks(existing, raw) && existing.count < maxStack) {
        const space = maxStack - existing.count;
        const add = Math.min(space, remaining);
        existing.count += add;
        remaining -= add;
      }
    }

    while (remaining > 0) {
      const chunk = Math.min(maxStack, remaining);
      merged.push({
        ...cloneStack(raw),
        count: chunk,
      });
      remaining -= chunk;
    }
  }

  merged.sort((a, b) => {
    const defA = getItemDef(a.id);
    const defB = getItemDef(b.id);
    const catDiff = (CATEGORY_SORT_ORDER[defA.category] ?? 99) - (CATEGORY_SORT_ORDER[defB.category] ?? 99);
    if (catDiff !== 0) return catDiff;
    const nameDiff = tItemName(a.id).localeCompare(tItemName(b.id), 'ru');
    if (nameDiff !== 0) return nameDiff;
    if (b.count !== a.count) return b.count - a.count;
    const durA = a.durability ?? Number.POSITIVE_INFINITY;
    const durB = b.durability ?? Number.POSITIVE_INFINITY;
    return durB - durA;
  });

  for (let i = HOTBAR_SIZE; i < result.length; i++) {
    result[i] = merged[i - HOTBAR_SIZE] ?? null;
  }

  return result;
}

/**
 * Computes how many times a crafting recipe can be executed with the current inventory
 * (capped so a single click creates at most one full output stack or `maxBatches` iterations).
 */
export function computeMaxCraftableBatches(
  slots: readonly InventorySlot[],
  recipe: CraftingRecipe,
  hasTable: boolean,
  maxItemsPerClick = 64,
): number {
  if (recipe.requiresTable && !hasTable) return 0;
  const req = getRecipeIngredients(recipe);
  if (req.size === 0) return 0;

  let maxBatches = Number.POSITIVE_INFINITY;
  for (const [id, needed] of req.entries()) {
    if (needed <= 0) continue;
    const have = countItemInInventory(slots as InventorySlot[], id);
    maxBatches = Math.min(maxBatches, Math.floor(have / needed));
  }
  if (!Number.isFinite(maxBatches) || maxBatches <= 0) return 0;

  const outputStackCap = Math.max(
    1,
    Math.min(maxItemsPerClick, getItemDef(recipe.output.id).stackSize),
  );
  const capByOutput = Math.max(1, Math.floor(outputStackCap / Math.max(1, recipe.output.count)));
  return Math.min(maxBatches, capByOutput);
}

/**
 * Executes a recipe up to `computeMaxCraftableBatches` times atomically in-place,
 * returning the total number of items produced.
 */
export function quickCraftMaxRecipe(
  slots: InventorySlot[],
  recipe: CraftingRecipe,
  hasTable: boolean,
): number {
  const batches = computeMaxCraftableBatches(slots, recipe, hasTable);
  if (batches <= 0 || !canQuickCraft(slots, recipe, hasTable)) return 0;
  const req = getRecipeIngredients(recipe);
  let craftedBatches = 0;

  for (let b = 0; b < batches; b++) {
    if (!canQuickCraft(slots, recipe, hasTable)) break;
    // Verify space before removing ingredients so inventory never loses items when full
    const preview = slots.map((s) => (s ? cloneStack(s) : null));
    for (const [id, count] of req.entries()) {
      removeItemsFromInventory(preview, id, count);
    }
    const added = addItemToInventory(preview, recipe.output.id, recipe.output.count);
    if (added < recipe.output.count) break;

    for (let i = 0; i < slots.length; i++) {
      slots[i] = preview[i];
    }
    craftedBatches++;
  }

  return craftedBatches * recipe.output.count;
}

export interface ItemTooltipInfo {
  title: string;
  categoryLabel: string;
  stats: string[];
  enchants: string[];
  durabilityText: string | null;
  durabilityPct: number | null;
}

/**
 * Builds rich Russian inspection metadata for any inventory slot (hover/focus tooltip bar).
 */
export function describeInventoryStack(stack: ItemStack | null | undefined): ItemTooltipInfo | null {
  if (!stack) return null;
  const def = getItemDef(stack.id);
  const title = stack.customName?.trim() ? stack.customName.trim() : tItemName(stack.id);
  const categoryLabel = RU_CATEGORY_LABELS[def.category] ?? 'Предмет';
  const stats: string[] = [];

  if (def.attackDamage && def.attackDamage > 0) {
    stats.push(`Урон: ${def.attackDamage}`);
  }
  if (def.toolSpeed && def.toolSpeed > 1) {
    stats.push(`Скорость: ${def.toolSpeed.toFixed(1)}×`);
  }
  const armor = getArmorStats(stack.id);
  if (armor) {
    stats.push(`Защита: +${armor.defense}`);
    if (armor.toughness > 0) stats.push(`Твёрдость: +${armor.toughness}`);
  }
  if (def.foodRestore && def.foodRestore > 0) {
    stats.push(`Сытость: +${def.foodRestore}`);
  }
  if (def.lightLevel && def.lightLevel > 0) {
    stats.push(`Свет: ${def.lightLevel}`);
  }
  if (def.isBlock && def.hardness < 0) {
    stats.push('Неразрушимый');
  }

  const enchants: string[] = [];
  if (stack.enchants) {
    for (const [enchId, lvl] of Object.entries(stack.enchants)) {
      if (lvl && lvl > 0) {
        enchants.push(`${tEnchant(enchId as EnchantmentId)} ${toRoman(lvl)}`);
      }
    }
  }

  const maxDur = getMaxDurability(stack.id);
  let durabilityText: string | null = null;
  let durabilityPct: number | null = null;
  if (maxDur > 0) {
    const cur = stack.durability !== undefined ? Math.max(0, Math.min(maxDur, stack.durability)) : maxDur;
    durabilityPct = Math.round((cur / maxDur) * 100);
    durabilityText = `Прочность: ${cur}/${maxDur} (${durabilityPct}%)`;
  }

  return {
    title,
    categoryLabel,
    stats,
    enchants,
    durabilityText,
    durabilityPct,
  };
}
