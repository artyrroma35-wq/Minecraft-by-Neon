import { BlockId, getBlockDef } from './blocks';

export interface InventorySlot {
  id: BlockId;
  count: number;
}

export type InventoryArray = (InventorySlot | null)[];

export const HOTBAR_SIZE = 9;
export const INVENTORY_SIZE = 36;

export type CraftCategory = 'tools' | 'combat' | 'building' | 'vneon';

export interface CraftRecipe {
  id: string;
  category: CraftCategory;
  output: { id: BlockId; count: number };
  ingredients: readonly { id: BlockId; count: number }[];
}

export const CRAFT_RECIPES: readonly CraftRecipe[] = [
  // Building & Basics
  { id: 'planks', category: 'building', output: { id: BlockId.OakPlanks, count: 4 }, ingredients: [{ id: BlockId.OakLog, count: 1 }] },
  { id: 'planks_spruce', category: 'building', output: { id: BlockId.OakPlanks, count: 4 }, ingredients: [{ id: BlockId.SpruceLog, count: 1 }] },
  { id: 'sticks', category: 'building', output: { id: BlockId.Stick, count: 4 }, ingredients: [{ id: BlockId.OakPlanks, count: 2 }] },
  { id: 'crafting_table', category: 'building', output: { id: BlockId.CraftingTable, count: 1 }, ingredients: [{ id: BlockId.OakPlanks, count: 4 }] },
  { id: 'stone_bricks', category: 'building', output: { id: BlockId.StoneBricks, count: 4 }, ingredients: [{ id: BlockId.Cobblestone, count: 4 }] },
  { id: 'glass', category: 'building', output: { id: BlockId.Glass, count: 4 }, ingredients: [{ id: BlockId.Sand, count: 4 }] },
  { id: 'sandstone', category: 'building', output: { id: BlockId.Sandstone, count: 2 }, ingredients: [{ id: BlockId.Sand, count: 4 }] },
  { id: 'lantern', category: 'building', output: { id: BlockId.Lantern, count: 4 }, ingredients: [{ id: BlockId.Coal, count: 1 }, { id: BlockId.IronIngot, count: 1 }] },
  { id: 'glowstone', category: 'building', output: { id: BlockId.Glowstone, count: 2 }, ingredients: [{ id: BlockId.GoldIngot, count: 2 }, { id: BlockId.Glass, count: 2 }] },
  { id: 'tnt', category: 'building', output: { id: BlockId.TNT, count: 2 }, ingredients: [{ id: BlockId.Sand, count: 4 }, { id: BlockId.Coal, count: 4 }] },

  // Tools
  { id: 'wood_pick', category: 'tools', output: { id: BlockId.WoodPickaxe, count: 1 }, ingredients: [{ id: BlockId.OakPlanks, count: 3 }, { id: BlockId.Stick, count: 2 }] },
  { id: 'stone_pick', category: 'tools', output: { id: BlockId.StonePickaxe, count: 1 }, ingredients: [{ id: BlockId.Cobblestone, count: 3 }, { id: BlockId.Stick, count: 2 }] },
  { id: 'iron_pick', category: 'tools', output: { id: BlockId.IronPickaxe, count: 1 }, ingredients: [{ id: BlockId.IronIngot, count: 3 }, { id: BlockId.Stick, count: 2 }] },
  { id: 'diamond_pick', category: 'tools', output: { id: BlockId.DiamondPickaxe, count: 1 }, ingredients: [{ id: BlockId.Diamond, count: 3 }, { id: BlockId.Stick, count: 2 }] },
  { id: 'wood_axe', category: 'tools', output: { id: BlockId.WoodAxe, count: 1 }, ingredients: [{ id: BlockId.OakPlanks, count: 3 }, { id: BlockId.Stick, count: 2 }] },
  { id: 'iron_axe', category: 'tools', output: { id: BlockId.IronAxe, count: 1 }, ingredients: [{ id: BlockId.IronIngot, count: 3 }, { id: BlockId.Stick, count: 2 }] },

  // Combat & Food
  { id: 'wood_sword', category: 'combat', output: { id: BlockId.WoodSword, count: 1 }, ingredients: [{ id: BlockId.OakPlanks, count: 2 }, { id: BlockId.Stick, count: 1 }] },
  { id: 'iron_sword', category: 'combat', output: { id: BlockId.IronSword, count: 1 }, ingredients: [{ id: BlockId.IronIngot, count: 2 }, { id: BlockId.Stick, count: 1 }] },
  { id: 'diamond_sword', category: 'combat', output: { id: BlockId.DiamondSword, count: 1 }, ingredients: [{ id: BlockId.Diamond, count: 2 }, { id: BlockId.Stick, count: 1 }] },
  { id: 'aether_bow', category: 'combat', output: { id: BlockId.AetherBow, count: 1 }, ingredients: [{ id: BlockId.Stick, count: 3 }, { id: BlockId.AetherShard, count: 2 }] },
  { id: 'neon_shield', category: 'combat', output: { id: BlockId.NeonShield, count: 1 }, ingredients: [{ id: BlockId.IronIngot, count: 3 }, { id: BlockId.OakPlanks, count: 4 }] },
  { id: 'golden_apple', category: 'combat', output: { id: BlockId.GoldenApple, count: 1 }, ingredients: [{ id: BlockId.Apple, count: 1 }, { id: BlockId.GoldIngot, count: 4 }] },

  // vNeon Crystal Tier
  { id: 'prismarine_core', category: 'vneon', output: { id: BlockId.PrismarineCore, count: 4 }, ingredients: [{ id: BlockId.AetherShard, count: 2 }, { id: BlockId.Glass, count: 2 }] },
  { id: 'amethyst_monolith', category: 'vneon', output: { id: BlockId.AmethystCrystal, count: 4 }, ingredients: [{ id: BlockId.AetherShard, count: 3 }, { id: BlockId.Obsidian, count: 1 }] },
  { id: 'neon_beacon', category: 'vneon', output: { id: BlockId.NeonBeacon, count: 1 }, ingredients: [{ id: BlockId.Diamond, count: 2 }, { id: BlockId.AetherShard, count: 4 }, { id: BlockId.Obsidian, count: 3 }] },
  { id: 'neon_pickaxe', category: 'vneon', output: { id: BlockId.NeonPickaxe, count: 1 }, ingredients: [{ id: BlockId.Diamond, count: 2 }, { id: BlockId.AetherShard, count: 3 }, { id: BlockId.Stick, count: 2 }] },
  { id: 'neon_blade', category: 'vneon', output: { id: BlockId.NeonBlade, count: 1 }, ingredients: [{ id: BlockId.Diamond, count: 2 }, { id: BlockId.AetherShard, count: 4 }, { id: BlockId.Stick, count: 1 }] },
];

export function createEmptyInventory(): InventoryArray {
  return Array.from({ length: INVENTORY_SIZE }, () => null);
}

export function countItemInInventory(inv: InventoryArray, id: BlockId): number {
  let total = 0;
  for (const slot of inv) {
    if (slot && slot.id === id) total += slot.count;
  }
  return total;
}

export function addItemToInventory(inv: InventoryArray, id: BlockId, amount: number): number {
  const maxStack = getBlockDef(id).maxStack;
  let remaining = Math.max(0, Math.floor(amount));
  if (remaining === 0) return 0;

  // Stack into existing matching slots first
  for (let i = 0; i < inv.length && remaining > 0; i++) {
    const slot = inv[i];
    if (slot && slot.id === id && slot.count < maxStack) {
      const add = Math.min(remaining, maxStack - slot.count);
      slot.count += add;
      remaining -= add;
    }
  }

  // Place into empty slots
  for (let i = 0; i < inv.length && remaining > 0; i++) {
    if (!inv[i]) {
      const add = Math.min(remaining, maxStack);
      inv[i] = { id, count: add };
      remaining -= add;
    }
  }

  return amount - remaining;
}

export function consumeItemFromInventory(inv: InventoryArray, id: BlockId, amount: number): boolean {
  if (countItemInInventory(inv, id) < amount) return false;
  let remaining = amount;
  for (let i = inv.length - 1; i >= 0 && remaining > 0; i--) {
    const slot = inv[i];
    if (slot && slot.id === id) {
      const take = Math.min(remaining, slot.count);
      slot.count -= take;
      remaining -= take;
      if (slot.count <= 0) inv[i] = null;
    }
  }
  return true;
}

export function canCraftRecipe(inv: InventoryArray, recipe: CraftRecipe, times = 1): boolean {
  return recipe.ingredients.every((ing) => countItemInInventory(inv, ing.id) >= ing.count * times);
}

export function craftRecipe(inv: InventoryArray, recipe: CraftRecipe, times = 1): boolean {
  const count = Math.max(1, Math.floor(times));
  if (!canCraftRecipe(inv, recipe, count)) return false;
  for (const ing of recipe.ingredients) {
    consumeItemFromInventory(inv, ing.id, ing.count * count);
  }
  addItemToInventory(inv, recipe.output.id, recipe.output.count * count);
  return true;
}

/** Consolidates and sorts backpack slots (indices 9..35) without disturbing hotbar 0..8 */
export function sortBackpack(inv: InventoryArray): void {
  const counts = new Map<BlockId, number>();
  for (let i = HOTBAR_SIZE; i < inv.length; i++) {
    const slot = inv[i];
    if (slot) {
      counts.set(slot.id, (counts.get(slot.id) ?? 0) + slot.count);
      inv[i] = null;
    }
  }
  const sortedIds = [...counts.keys()].sort((a, b) => a - b);
  let cursor = HOTBAR_SIZE;
  for (const id of sortedIds) {
    let rem = counts.get(id) ?? 0;
    const maxStack = getBlockDef(id).maxStack;
    while (rem > 0 && cursor < inv.length) {
      const put = Math.min(rem, maxStack);
      inv[cursor++] = { id, count: put };
      rem -= put;
    }
  }
}
