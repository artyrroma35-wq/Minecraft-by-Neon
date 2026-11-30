import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cycleDifficulty,
  DIFFICULTY_ORDER,
  getDifficultyConfig,
  parseDifficultyToken,
  parseStoredDifficulty,
  scaleHungerDrain,
  scaleIncomingDamage,
} from './difficulty';

test('DIFFICULTY_ORDER cycles cleanly across all 4 tiers', () => {
  assert.deepEqual(DIFFICULTY_ORDER, ['peaceful', 'easy', 'normal', 'hard']);
  assert.equal(cycleDifficulty('peaceful'), 'easy');
  assert.equal(cycleDifficulty('easy'), 'normal');
  assert.equal(cycleDifficulty('normal'), 'hard');
  assert.equal(cycleDifficulty('hard'), 'peaceful');
});

test('parseDifficultyToken parses English, Russian, numeric, and shorthand tokens', () => {
  assert.equal(parseDifficultyToken('peaceful'), 'peaceful');
  assert.equal(parseDifficultyToken('Мирная'), 'peaceful');
  assert.equal(parseDifficultyToken('0'), 'peaceful');
  assert.equal(parseDifficultyToken('easy'), 'easy');
  assert.equal(parseDifficultyToken('легкая'), 'easy');
  assert.equal(parseDifficultyToken('normal'), 'normal');
  assert.equal(parseDifficultyToken('2'), 'normal');
  assert.equal(parseDifficultyToken('hard'), 'hard');
  assert.equal(parseDifficultyToken('Сложная'), 'hard');
  assert.equal(parseDifficultyToken('unknown'), null);
  assert.equal(parseDifficultyToken(''), null);
});

test('parseStoredDifficulty falls back safely on corrupt storage values', () => {
  assert.equal(parseStoredDifficulty('hard'), 'hard');
  assert.equal(parseStoredDifficulty('peaceful'), 'peaceful');
  assert.equal(parseStoredDifficulty('invalid', 'normal'), 'normal');
  assert.equal(parseStoredDifficulty(null, 'easy'), 'easy');
});

test('scaleIncomingDamage scales hostile damage and preserves environmental damage', () => {
  assert.equal(scaleIncomingDamage(4, 'peaceful', true), 0);
  assert.equal(scaleIncomingDamage(4, 'peaceful', false), 4);
  assert.equal(scaleIncomingDamage(4, 'easy', true), 3); // Math.round(2.6) = 3
  assert.equal(scaleIncomingDamage(4, 'normal', true), 4);
  assert.equal(scaleIncomingDamage(4, 'hard', true), 6);
  assert.equal(scaleIncomingDamage(1, 'easy', true), 1); // min 1 damage on non-peaceful
  assert.equal(scaleIncomingDamage(0, 'hard', true), 0);
});

test('scaleHungerDrain zeroes hunger drain on peaceful and amplifies on hard', () => {
  assert.equal(scaleHungerDrain(10, 'peaceful'), 0);
  assert.equal(scaleHungerDrain(10, 'easy'), 7.5);
  assert.equal(scaleHungerDrain(10, 'normal'), 10);
  assert.equal(scaleHungerDrain(10, 'hard'), 13.5);
  assert.equal(getDifficultyConfig('peaceful').hostilesAllowed, false);
  assert.equal(getDifficultyConfig('peaceful').peacefulRegenIntervalSec > 0, true);
});
