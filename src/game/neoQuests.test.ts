import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateNeoJournal } from './neoQuests';

test('evaluateNeoJournal starts at Новичок with 0% progress and advances through all 5 ranks', () => {
  const empty = evaluateNeoJournal({
    blocksMined: 0,
    blocksPlaced: 0,
    mobsDefeated: 0,
    distanceMeters: 0,
    biomesVisitedCount: 1,
    structuresBuilt: 0,
    bestComboStreak: 0,
    advancementsUnlocked: 0,
  });
  assert.equal(empty.rankTitleRu, 'Новичок');
  assert.equal(empty.completedCount, 0);
  assert.equal(empty.totalCount, 8);

  const mid = evaluateNeoJournal({
    blocksMined: 20,
    blocksPlaced: 30,
    mobsDefeated: 1,
    distanceMeters: 200,
    biomesVisitedCount: 3,
    structuresBuilt: 1,
    bestComboStreak: 1,
    advancementsUnlocked: 2,
  });
  assert.equal(mid.completedCount, 5);
  assert.equal(mid.rankTitleRu, 'Архитектор');

  const max = evaluateNeoJournal({
    blocksMined: 100,
    blocksPlaced: 200,
    mobsDefeated: 20,
    distanceMeters: 900,
    biomesVisitedCount: 6,
    structuresBuilt: 4,
    bestComboStreak: 7,
    advancementsUnlocked: 12,
  });
  assert.equal(max.completedCount, 8);
  assert.equal(max.overallPct, 100);
  assert.equal(max.rankTitleRu, 'Легенда Вокселей');
});
