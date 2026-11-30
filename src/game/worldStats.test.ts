import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExplorerRank,
  formatDistanceWalkedRu,
  formatPlayTimeRu,
  normalizePersistedStats,
} from './worldStats';

test('normalizePersistedStats guards malformed and negative values', () => {
  assert.deepEqual(normalizePersistedStats(undefined), {
    playTimeSeconds: 0,
    distanceWalked: 0,
    jumps: 0,
    deaths: 0,
  });
  assert.deepEqual(
    normalizePersistedStats({ playTimeSeconds: 125.4, distanceWalked: -5, jumps: 12.9, deaths: 'bad' }),
    {
      playTimeSeconds: 125.4,
      distanceWalked: 0,
      jumps: 12,
      deaths: 0,
    },
  );
});

test('formatPlayTimeRu and formatDistanceWalkedRu format cleanly', () => {
  assert.equal(formatPlayTimeRu(42), '42с');
  assert.equal(formatPlayTimeRu(185), '3м 05с');
  assert.equal(formatPlayTimeRu(3725), '1ч 02м');
  assert.equal(formatDistanceWalkedRu(248.4), '248 м');
  assert.equal(formatDistanceWalkedRu(1540), '1.54 км');
});

test('computeExplorerRank scales deterministically with real gameplay progress', () => {
  const rookie = computeExplorerRank({
    playTimeSeconds: 10,
    distanceWalked: 12,
    jumps: 1,
    deaths: 0,
    blocksMined: 2,
    blocksPlaced: 0,
    mobsDefeated: 0,
    advancementsUnlocked: 0,
    advancementsTotal: 29,
  });
  assert.equal(rookie.tier, 1);

  const legend = computeExplorerRank({
    playTimeSeconds: 4200,
    distanceWalked: 3200,
    jumps: 400,
    deaths: 2,
    blocksMined: 900,
    blocksPlaced: 450,
    mobsDefeated: 30,
    advancementsUnlocked: 22,
    advancementsTotal: 29,
  });
  assert.equal(legend.tier, 5);
  assert.equal(legend.title, 'Легенда измерений');
});
