import assert from 'node:assert/strict';
import test from 'node:test';
import { BlockId } from './blocks';
import {
  applyColorGradeToShaderParams,
  computeHandheldLightSpec,
  createShootingStarPool,
  cycleColorGrade,
  parseColorGradeToken,
  stepShootingStars,
} from './neoRemaster';
import { computeShaderPackParams } from './shaderPack';

test('Color grading profiles cycle, parse Russian aliases, and stay safely bounded', () => {
  assert.equal(cycleColorGrade('neo'), 'golden');
  assert.equal(cycleColorGrade('golden'), 'nordic');
  assert.equal(cycleColorGrade('nordic'), 'retro');
  assert.equal(cycleColorGrade('retro'), 'neo');

  assert.equal(parseColorGradeToken('золотой'), 'golden');
  assert.equal(parseColorGradeToken('нордик'), 'nordic');
  assert.equal(parseColorGradeToken('альфа'), 'retro');
  assert.equal(parseColorGradeToken('unknown'), null);

  const base = computeShaderPackParams({
    enabled: true,
    mode: 'vibrant',
    quality: 'high',
    dimension: 'overworld',
    daylight: 1,
    twilight: 0,
    weatherBlend: 0,
    underwater: false,
  });
  const golden = applyColorGradeToShaderParams(base, 'golden');
  const nordic = applyColorGradeToShaderParams(base, 'nordic');
  assert.ok(golden.warmthTint[0] > nordic.warmthTint[0], 'Golden grade must be warmer in red than Nordic');
  assert.ok(nordic.warmthTint[2] > golden.warmthTint[2], 'Nordic grade must be cooler in blue than Golden');
  assert.ok(golden.exposure <= 1.22 && golden.vibrance <= 0.55);
});

test('computeHandheldLightSpec picks strongest active light across main hand and offhand', () => {
  const none = computeHandheldLightSpec(BlockId.Dirt, BlockId.Stone, 1.0);
  assert.equal(none.active, false);
  assert.equal(none.intensity, 0);

  const torchOffhand = computeHandheldLightSpec(BlockId.IronPickaxe, BlockId.Torch, 2.5);
  assert.equal(torchOffhand.active, true);
  assert.ok(torchOffhand.intensity > 1.5);
  assert.equal(torchOffhand.labelRu, 'Факел');

  // Beacon in offhand should outshine Torch in main hand
  const beaconWins = computeHandheldLightSpec(BlockId.Torch, BlockId.Beacon, 3.0);
  assert.equal(beaconWins.labelRu, 'Маяк');
  assert.equal(beaconWins.colorHex, 0x74f2ff);
});

test('stepShootingStars spawns during clear night and expires cleanly in daytime', () => {
  const pool = createShootingStarPool(4);
  // Deterministic low rng guarantees immediate spawn on night step
  stepShootingStars(pool, 0.05, 0.9, () => 0.001);
  const spawned = pool.filter((s) => s.active);
  assert.ok(spawned.length >= 1, 'Shooting star should spawn during night');

  const first = spawned[0];
  const prevX = first.x;
  stepShootingStars(pool, 0.05, 0.9, () => 0.99);
  assert.notEqual(first.x, prevX, 'Active meteor must move across the sky');

  // Daytime clears active meteors
  stepShootingStars(pool, 0.05, 0.0, () => 0.001);
  assert.equal(pool.filter((s) => s.active).length, 0);
});
