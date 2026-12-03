import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from './blocks';
import {
  inspectTargetBlock,
  parseBlockInspectorPref,
  serializeBlockInspectorPref,
} from './blockInspector';

test('inspectTargetBlock returns null for Air or missing target', () => {
  assert.equal(inspectTargetBlock(null, null, false), null);
  assert.equal(inspectTargetBlock(BlockId.Air, null, false), null);
});

test('inspectTargetBlock detects optimal tool match and faster break times', () => {
  const withHand = inspectTargetBlock(BlockId.Stone, null, false);
  const withPick = inspectTargetBlock(BlockId.Stone, BlockId.DiamondPickaxe, false);
  assert.ok(withHand && withPick);
  assert.equal(withHand.preferredTool, 'pickaxe');
  assert.equal(withHand.preferredToolLabel, 'Кирка');
  assert.equal(withHand.optimalHeld, false);
  assert.equal(withPick.optimalHeld, true);
  assert.ok(withPick.breakSeconds < withHand.breakSeconds);
});

test('inspectTargetBlock marks Bedrock as unbreakable in Survival and instant in Creative', () => {
  const surv = inspectTargetBlock(BlockId.Bedrock, BlockId.DiamondPickaxe, false);
  const crea = inspectTargetBlock(BlockId.Bedrock, null, true);
  assert.ok(surv && crea);
  assert.equal(surv.unbreakable, true);
  assert.equal(surv.breakLabel, 'Неразрушим');
  assert.equal(crea.unbreakable, false);
  assert.equal(crea.breakLabel, 'Мгновенно');
});

test('block inspector preference round-trips cleanly', () => {
  assert.equal(parseBlockInspectorPref(serializeBlockInspectorPref(true)), true);
  assert.equal(parseBlockInspectorPref(serializeBlockInspectorPref(false)), false);
  assert.equal(parseBlockInspectorPref(null, true), true);
});
