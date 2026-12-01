import assert from 'node:assert/strict';
import test from 'node:test';
import { parseStarterKitId, STARTER_KIT_LIST, STARTER_KITS } from './kits';

test('parseStarterKitId resolves English and Russian kit aliases', () => {
  assert.equal(parseStarterKitId('miner'), 'miner');
  assert.equal(parseStarterKitId('шахтёр'), 'miner');
  assert.equal(parseStarterKitId('строитель'), 'builder');
  assert.equal(parseStarterKitId('рыцарь'), 'knight');
  assert.equal(parseStarterKitId('инженер'), 'redstone');
  assert.equal(parseStarterKitId('unknown'), null);
});

test('all starter kits contain positive stack grants', () => {
  assert.equal(STARTER_KIT_LIST.length, 4);
  for (const kit of STARTER_KIT_LIST) {
    assert.ok(kit.items.length >= 5);
    for (const grant of kit.items) {
      assert.ok(grant.count > 0);
    }
  }
  assert.ok(STARTER_KITS.knight.items.some((g) => g.count === 1));
});
