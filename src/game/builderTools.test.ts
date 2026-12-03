import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from './blocks';
import { HOTBAR_SIZE, INVENTORY_SIZE, type InventorySlot } from './crafting';
import {
  BLUEPRINT_LIST,
  BuildUndoHistory,
  computeBlueprintWorldBlocks,
  computeFillPlatformBlocks,
  computePyramidBlocks,
  computeSphereBlocks,
  parseBlueprintId,
  parseTerraformingBlock,
  resolvePickBlockAction,
} from './builderTools';

function emptyInv(): InventorySlot[] {
  return Array.from({ length: INVENTORY_SIZE }, () => null);
}

test('resolvePickBlockAction selects hotbar match in both survival and creative', () => {
  const inv = emptyInv();
  inv[4] = { id: BlockId.OakPlanks, count: 12 };
  assert.deepEqual(resolvePickBlockAction(inv, 0, BlockId.OakPlanks, 'survival'), {
    action: 'select',
    slotIndex: 4,
  });
  assert.deepEqual(resolvePickBlockAction(inv, 0, BlockId.OakPlanks, 'creative'), {
    action: 'select',
    slotIndex: 4,
  });
});

test('resolvePickBlockAction swaps matching block from backpack into empty or active hotbar slot in survival', () => {
  const inv = emptyInv();
  inv[0] = { id: BlockId.WoodPickaxe, count: 1 };
  inv[15] = { id: BlockId.Cobblestone, count: 32 };
  assert.deepEqual(resolvePickBlockAction(inv, 0, BlockId.Cobblestone, 'survival'), {
    action: 'swap',
    fromBackpackIndex: 15,
    toHotbarIndex: 1,
  });

  // Fill entire hotbar so it swaps into active selectedSlot
  for (let i = 0; i < HOTBAR_SIZE; i++) {
    inv[i] = { id: BlockId.Dirt, count: 4 };
  }
  assert.deepEqual(resolvePickBlockAction(inv, 3, BlockId.Cobblestone, 'survival'), {
    action: 'swap',
    fromBackpackIndex: 15,
    toHotbarIndex: 3,
  });
});

test('resolvePickBlockAction gives stack in creative and ignores air or missing survival block', () => {
  const inv = emptyInv();
  assert.deepEqual(resolvePickBlockAction(inv, 0, BlockId.Air, 'creative'), { action: 'none' });
  assert.deepEqual(resolvePickBlockAction(inv, 0, BlockId.DiamondBlock, 'survival'), { action: 'none' });
  assert.deepEqual(resolvePickBlockAction(inv, 2, BlockId.DiamondBlock, 'creative'), {
    action: 'creative_give',
    toHotbarIndex: 0,
    blockId: BlockId.DiamondBlock,
    count: 64,
  });
});

test('parseBlueprintId resolves English and Russian aliases and rejects unknown names', () => {
  assert.equal(parseBlueprintId('house'), 'house');
  assert.equal(parseBlueprintId('ДОМ'), 'house');
  assert.equal(parseBlueprintId('башня'), 'tower');
  assert.equal(parseBlueprintId('мост'), 'bridge');
  assert.equal(parseBlueprintId('портал'), 'portal');
  assert.equal(parseBlueprintId('ферма'), 'farm');
  assert.equal(parseBlueprintId('замок'), 'castle');
  assert.equal(parseBlueprintId('маяк'), 'lighthouse');
  assert.equal(parseBlueprintId('особняк'), 'mansion');
  assert.equal(parseBlueprintId('пагода'), 'pagoda');
  assert.equal(parseBlueprintId('обсерватория'), 'observatory');
  assert.equal(parseBlueprintId('castle_unknown'), null);
  assert.equal(BLUEPRINT_LIST.length, 10);
});

test('computeBlueprintWorldBlocks places structures ahead of player within valid world height', () => {
  const northBlocks = computeBlueprintWorldBlocks('portal', 10, 25, 10, 0);
  assert.equal(northBlocks.length, 20);
  assert.ok(northBlocks.every((b) => b.z === 6));
  assert.ok(northBlocks.some((b) => b.blockId === BlockId.Obsidian));
  assert.ok(northBlocks.some((b) => b.blockId === BlockId.NetherPortal));

  const houseBlocks = computeBlueprintWorldBlocks('house', 0, 26, 0, Math.PI / 2);
  assert.ok(houseBlocks.length > 80);
  assert.ok(houseBlocks.every((b) => b.y >= 1 && b.y <= 62));
});

test('BuildUndoHistory enforces LIFO order and max capacity cap', () => {
  const hist = new BuildUndoHistory(2);
  hist.push({ label: 'a', dimension: 'overworld', previousBlocks: [{ x: 0, y: 1, z: 0, blockId: BlockId.Air }] });
  hist.push({ label: 'b', dimension: 'overworld', previousBlocks: [{ x: 1, y: 1, z: 0, blockId: BlockId.Dirt }] });
  hist.push({ label: 'c', dimension: 'overworld', previousBlocks: [{ x: 2, y: 1, z: 0, blockId: BlockId.Stone }] });
  assert.equal(hist.size, 2);
  assert.equal(hist.pop()?.label, 'c');
  assert.equal(hist.pop()?.label, 'b');
  assert.equal(hist.pop(), null);
});

test('v2.0 blueprints (castle, lighthouse, mansion) and WorldEdit /fill + /sphere generate valid edits', () => {
  const castle = computeBlueprintWorldBlocks('castle', 0, 26, 0, 0);
  const lighthouse = computeBlueprintWorldBlocks('lighthouse', 0, 26, 0, 0);
  const mansion = computeBlueprintWorldBlocks('mansion', 0, 26, 0, 0);
  assert.ok(castle.length > 200);
  assert.ok(lighthouse.some((b) => b.blockId === BlockId.Glowstone));
  assert.ok(mansion.some((b) => b.blockId === BlockId.Bookshelf));

  assert.equal(parseTerraformingBlock('стекло'), BlockId.Glass);
  assert.equal(parseTerraformingBlock('air'), BlockId.Air);
  assert.equal(parseTerraformingBlock('unknown_xyz'), null);

  const slab = computeFillPlatformBlocks(10, 26, 10, 2, BlockId.Stone);
  assert.equal(slab.length, 25); // 5x5 slab
  assert.ok(slab.every((e) => e.y === 25 && e.blockId === BlockId.Stone));

  const hollowSphere = computeSphereBlocks(0, 28, 0, 4, BlockId.Glass, true);
  const solidSphere = computeSphereBlocks(0, 28, 0, 4, BlockId.Glass, false);
  assert.ok(hollowSphere.length > 40 && hollowSphere.length < solidSphere.length);
  assert.ok(!hollowSphere.some((e) => e.x === 0 && e.y === 28 && e.z === 0));

  const pagoda = computeBlueprintWorldBlocks('pagoda', 0, 26, 0, 0);
  const observatory = computeBlueprintWorldBlocks('observatory', 0, 26, 0, 0);
  assert.ok(pagoda.length > 150);
  assert.ok(observatory.some((b) => b.blockId === BlockId.Glass));

  const solidPyr = computePyramidBlocks(0, 20, 0, 4, BlockId.Sandstone, false);
  const hollowPyr = computePyramidBlocks(0, 20, 0, 4, BlockId.Sandstone, true);
  assert.ok(hollowPyr.length > 40 && hollowPyr.length < solidPyr.length);
});
