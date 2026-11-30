import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from './blocks';
import { HOTBAR_SIZE, INVENTORY_SIZE, RECIPES, type InventorySlot } from './crafting';
import {
  computeMaxCraftableBatches,
  describeInventoryStack,
  quickCraftMaxRecipe,
  sortAndConsolidateBackpack,
} from './inventorySort';

function emptyInv(): InventorySlot[] {
  return Array.from({ length: INVENTORY_SIZE }, () => null);
}

test('sortAndConsolidateBackpack preserves hotbar and merges + sorts backpack slots', () => {
  const inv = emptyInv();
  // Hotbar slots should remain untouched
  inv[0] = { id: BlockId.DiamondSword, count: 1 };
  inv[8] = { id: BlockId.Torch, count: 12 };

  // Scattered backpack items
  inv[9] = { id: BlockId.Dirt, count: 40 };
  inv[14] = { id: BlockId.Dirt, count: 30 };
  inv[18] = { id: BlockId.IronPickaxe, count: 1, durability: 120 };
  inv[22] = { id: BlockId.Diamond, count: 5 };
  inv[30] = { id: BlockId.Diamond, count: 4 };

  const sorted = sortAndConsolidateBackpack(inv);

  // Hotbar untouched
  assert.deepEqual(sorted[0], { id: BlockId.DiamondSword, count: 1, enchants: undefined });
  assert.deepEqual(sorted[8], { id: BlockId.Torch, count: 12, enchants: undefined });

  // Tools come first, then ores, then nature/building; dirt merged into 64 + 6, diamonds merged into 9
  assert.equal(sorted[HOTBAR_SIZE]?.id, BlockId.IronPickaxe);
  assert.equal(sorted[HOTBAR_SIZE + 1]?.id, BlockId.Diamond);
  assert.equal(sorted[HOTBAR_SIZE + 1]?.count, 9);
  const dirtStacks = sorted.slice(HOTBAR_SIZE).filter((s) => s?.id === BlockId.Dirt);
  assert.equal(dirtStacks.length, 2);
  assert.equal(dirtStacks[0]?.count, 64);
  assert.equal(dirtStacks[1]?.count, 6);
});

test('sortAndConsolidateBackpack never merges enchanted or custom-named stacks', () => {
  const inv = emptyInv();
  inv[9] = { id: BlockId.Diamond, count: 3, customName: 'Реликвия' };
  inv[10] = { id: BlockId.Diamond, count: 3 };
  const sorted = sortAndConsolidateBackpack(inv);
  const diamonds = sorted.slice(HOTBAR_SIZE).filter((s) => s?.id === BlockId.Diamond);
  assert.equal(diamonds.length, 2);
});

test('computeMaxCraftableBatches and quickCraftMaxRecipe craft up to stack limit safely', () => {
  const planksRecipe = RECIPES.find((r) => r.id === 'planks_from_oak');
  assert.ok(planksRecipe);

  const inv = emptyInv();
  inv[0] = { id: BlockId.OakLog, count: 20 };

  // 20 logs -> 80 planks, capped at 64 planks per click = 16 batches
  const batches = computeMaxCraftableBatches(inv, planksRecipe, false);
  assert.equal(batches, 16);

  const produced = quickCraftMaxRecipe(inv, planksRecipe, false);
  assert.equal(produced, 64);
  assert.equal(inv[0]?.count, 4); // 20 - 16 = 4 logs remaining
  assert.equal(inv[1]?.id, BlockId.OakPlanks);
  assert.equal(inv[1]?.count, 64);
});

test('describeInventoryStack returns stats, durability, and enchantments in Russian', () => {
  const info = describeInventoryStack({
    id: BlockId.DiamondPickaxe,
    count: 1,
    durability: 100,
    enchants: { efficiency: 3, unbreaking: 2 },
  });
  assert.ok(info);
  assert.ok(info.title.length > 0);
  assert.ok(info.stats.some((s) => s.includes('Скорость')));
  assert.ok(info.durabilityText?.includes('100/'));
  assert.equal(info.enchants.length, 2);
});
