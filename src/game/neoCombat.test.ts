import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMBO_DECAY_SECONDS,
  createNeoCombatState,
  evaluateAerialCrit,
  formatComboLabelRu,
  registerCombatHit,
  stepNeoCombat,
} from './neoCombat';

test('evaluateAerialCrit detects falling airborne attacks and ignores grounded or swimming hits', () => {
  assert.deepEqual(evaluateAerialCrit(-2.4, false, false, false), { isCrit: true, multiplier: 1.5 });
  assert.deepEqual(evaluateAerialCrit(-2.4, true, false, false), { isCrit: false, multiplier: 1.0 });
  assert.deepEqual(evaluateAerialCrit(-2.4, false, true, false), { isCrit: false, multiplier: 1.0 });
  assert.deepEqual(evaluateAerialCrit(1.2, false, false, false), { isCrit: false, multiplier: 1.0 });
});

test('registerCombatHit increments combo streak, applies crit/combo damage, and triggers hitstop', () => {
  const combat = createNeoCombatState();
  const h1 = registerCombatHit(combat, 6, false, false);
  assert.equal(h1.streak, 1);
  assert.equal(h1.finalDamage, 6);
  assert.equal(h1.hitstop, 0);
  assert.equal(formatComboLabelRu(combat.streak, false), null);

  registerCombatHit(combat, 6, false, false);
  const h3 = registerCombatHit(combat, 6, true, false);
  assert.equal(h3.streak, 3);
  assert.ok(h3.finalDamage >= 9, 'Crit + 3x combo should amplify damage');
  assert.ok(h3.hitstop > 0, 'Crit must trigger micro-hitstop');
  assert.equal(formatComboLabelRu(combat.streak, true), 'Серия 3× · КРИТ!');

  // While hitstop active, simDt freezes to 0
  assert.equal(stepNeoCombat(combat, 0.02), 0);
  // Once hitstop expires, normal simDt resumes
  stepNeoCombat(combat, 0.05);
  assert.equal(stepNeoCombat(combat, 0.016), 0.016);

  // Combo decays cleanly after COMBO_DECAY_SECONDS
  for (let i = 0; i < 100; i++) {
    stepNeoCombat(combat, 0.05);
  }
  assert.equal(combat.streak, 0);
  assert.equal(combat.bestStreak, 3);
  assert.ok(COMBO_DECAY_SECONDS > 0);
});
