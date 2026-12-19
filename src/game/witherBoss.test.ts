import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from './blocks';
import {
  WITHER_MAX_HP,
  computeWitherIncomingDamage,
  detectWitherSummonStructure,
  evaluateWitherPhase,
  getWitherVolleySpec,
} from './witherBoss';

test('Wither Boss transitions to Phase 2 armor at <=50% HP and resists projectiles', () => {
  assert.equal(evaluateWitherPhase(300, WITHER_MAX_HP), 1);
  assert.equal(evaluateWitherPhase(151, WITHER_MAX_HP), 1);
  assert.equal(evaluateWitherPhase(150, WITHER_MAX_HP), 2);

  // Crossing threshold triggers Phase 2 transition
  const cross = computeWitherIncomingDamage(20, 'melee', 160, WITHER_MAX_HP);
  assert.equal(cross.enteredPhase2, true);
  assert.equal(cross.phaseAfter, 2);
  assert.equal(cross.nextHp, 140);

  // In Phase 2 projectiles are reduced by Wither Armor Shield
  const arrowHit = computeWitherIncomingDamage(20, 'projectile', 140, WITHER_MAX_HP);
  assert.equal(arrowHit.blockedByArmor, true);
  assert.ok(arrowHit.finalDamage < 10);

  // Splash Healing smites undead Wither for 1.5x damage
  const splashHit = computeWitherIncomingDamage(12, 'splash_healing', 140, WITHER_MAX_HP);
  assert.equal(splashHit.blockedByArmor, false);
  assert.equal(splashHit.finalDamage, 18);
});

test('Wither Phase 2 volley escalates to 3-skull burst with faster telegraph', () => {
  const p1 = getWitherVolleySpec(1);
  const p2 = getWitherVolleySpec(2);
  assert.equal(p1.skullCount, 1);
  assert.equal(p2.skullCount, 3);
  assert.ok(p2.cooldownSec < p1.cooldownSec);
});

test('detectWitherSummonStructure detects T-shape Soul Sand + 3 Wither Skeleton Skulls on X and Z axes', () => {
  const grid = new Map<string, BlockId>();
  const set = (x: number, y: number, z: number, id: BlockId) => grid.set(`${x},${y},${z}`, id);
  const get = (x: number, y: number, z: number) => grid.get(`${x},${y},${z}`) ?? BlockId.Air;

  // Build T-shape along X axis centered at (10, 26, 5)
  set(10, 25, 5, BlockId.SoulSand);
  set(9, 26, 5, BlockId.SoulSand);
  set(10, 26, 5, BlockId.SoulSand);
  set(11, 26, 5, BlockId.SoulSand);
  set(9, 27, 5, BlockId.WitherSkeletonSkull);
  set(10, 27, 5, BlockId.WitherSkeletonSkull);
  set(11, 27, 5, BlockId.WitherSkeletonSkull);

  // Trigger from placing the right-side skull
  const match = detectWitherSummonStructure(get, 11, 27, 5);
  assert.ok(match);
  assert.equal(match.blocksToClear.length, 7);
  assert.equal(match.spawnX, 10.5);
  assert.equal(match.spawnZ, 5.5);

  // Removing one soul sand arm breaks the ritual
  set(9, 26, 5, BlockId.Air);
  assert.equal(detectWitherSummonStructure(get, 11, 27, 5), null);
});
