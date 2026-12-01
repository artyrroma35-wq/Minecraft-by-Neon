import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampEffectDuration,
  computeEffectModifiers,
  getStatusEffectAccent,
  parseStatusEffectToken,
} from './statusEffects';

test('parseStatusEffectToken resolves English, shorthand, and Russian aliases', () => {
  assert.equal(parseStatusEffectToken('speed'), 'swiftness');
  assert.equal(parseStatusEffectToken('скорость'), 'swiftness');
  assert.equal(parseStatusEffectToken('nv'), 'night_vision');
  assert.equal(parseStatusEffectToken('ночное_зрение'), 'night_vision');
  assert.equal(parseStatusEffectToken('jump'), 'jump_boost');
  assert.equal(parseStatusEffectToken('прыгучесть'), 'jump_boost');
  assert.equal(parseStatusEffectToken('fireres'), 'fire_resistance');
  assert.equal(parseStatusEffectToken('clear'), 'clear');
  assert.equal(parseStatusEffectToken('очистить'), 'clear');
  assert.equal(parseStatusEffectToken('unknown_buff'), null);
});

test('clampEffectDuration enforces [5..600] bounds and falls back on invalid inputs', () => {
  assert.equal(clampEffectDuration(undefined, 60), 60);
  assert.equal(clampEffectDuration(NaN, 45), 45);
  assert.equal(clampEffectDuration(1, 60), 5);
  assert.equal(clampEffectDuration(9999, 60), 600);
  assert.equal(clampEffectDuration(120.4, 60), 120);
});

test('computeEffectModifiers aggregates active buffs and ignores expired ones', () => {
  const mods = computeEffectModifiers([
    { id: 'swiftness', label: 'Скорость', remainingSec: 20, durationSec: 60 },
    { id: 'jump_boost', label: 'Прыгучесть', remainingSec: 15, durationSec: 60 },
    { id: 'night_vision', label: 'Ночное зрение', remainingSec: 40, durationSec: 120 },
    { id: 'fire_resistance', label: 'Огнестойкость', remainingSec: 0, durationSec: 60 },
  ]);
  assert.equal(mods.speedMultiplier, 1.38);
  assert.equal(mods.jumpMultiplier, 1.36);
  assert.equal(mods.nightVisionBoost, 1);
  assert.equal(mods.fireImmune, false);
  assert.equal(mods.regenerating, false);
  assert.equal(getStatusEffectAccent('night_vision'), '#818cf8');
});
