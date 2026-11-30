import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDefaultGameRules,
  listNonDefaultGameRules,
  normalizeGameRules,
  parseGameRuleBool,
  parseGameRuleName,
} from './gamerules';

test('createDefaultGameRules returns standard Minecraft defaults', () => {
  const rules = createDefaultGameRules();
  assert.deepEqual(rules, {
    keepInventory: false,
    doDaylightCycle: true,
    doWeatherCycle: true,
    doMobSpawning: true,
  });
});

test('normalizeGameRules safely merges partial/malformed saved objects', () => {
  assert.deepEqual(normalizeGameRules(null), createDefaultGameRules());
  assert.deepEqual(
    normalizeGameRules({ keepInventory: true, doDaylightCycle: 'bad', doMobSpawning: false }),
    {
      keepInventory: true,
      doDaylightCycle: true,
      doWeatherCycle: true,
      doMobSpawning: false,
    },
  );
});

test('parseGameRuleName resolves English camelCase and Russian aliases', () => {
  assert.equal(parseGameRuleName('keepInventory'), 'keepInventory');
  assert.equal(parseGameRuleName('keep_inventory'), 'keepInventory');
  assert.equal(parseGameRuleName('инвентарь'), 'keepInventory');
  assert.equal(parseGameRuleName('doDaylightCycle'), 'doDaylightCycle');
  assert.equal(parseGameRuleName('время'), 'doDaylightCycle');
  assert.equal(parseGameRuleName('doWeatherCycle'), 'doWeatherCycle');
  assert.equal(parseGameRuleName('погода'), 'doWeatherCycle');
  assert.equal(parseGameRuleName('doMobSpawning'), 'doMobSpawning');
  assert.equal(parseGameRuleName('мобы'), 'doMobSpawning');
  assert.equal(parseGameRuleName('unknownRule'), null);
});

test('parseGameRuleBool parses English and Russian boolean tokens', () => {
  assert.equal(parseGameRuleBool('true'), true);
  assert.equal(parseGameRuleBool('вкл'), true);
  assert.equal(parseGameRuleBool('1'), true);
  assert.equal(parseGameRuleBool('false'), false);
  assert.equal(parseGameRuleBool('выкл'), false);
  assert.equal(parseGameRuleBool('0'), false);
  assert.equal(parseGameRuleBool('maybe'), null);
});

test('listNonDefaultGameRules only lists customized rules', () => {
  assert.deepEqual(listNonDefaultGameRules(createDefaultGameRules()), []);
  assert.deepEqual(
    listNonDefaultGameRules({
      keepInventory: true,
      doDaylightCycle: false,
      doWeatherCycle: true,
      doMobSpawning: true,
    }),
    ['Инвентарь: ВКЛ', 'Цикл дня: ВЫКЛ'],
  );
});
