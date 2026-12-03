import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parsePositiveIntId,
  parseSaveWorldBody,
  parseStatsBody,
  parseWaypointBody,
} from './cloudSavesValidation';

test('parsePositiveIntId validates positive integer route IDs and rejects invalid values', () => {
  assert.equal(parsePositiveIntId('42'), 42);
  assert.equal(parsePositiveIntId(7), 7);
  assert.equal(parsePositiveIntId('0'), null);
  assert.equal(parsePositiveIntId('-5'), null);
  assert.equal(parsePositiveIntId('12abc'), null);
  assert.equal(parsePositiveIntId(''), null);
});

test('parseSaveWorldBody validates, normalizes, and rejects malformed world save payloads', () => {
  const valid = parseSaveWorldBody({
    name: '  База в горах  ',
    seed: 'MINECRAFT-42',
    mode: 'creative',
    dimension: 'nether',
    dayCount: 12,
    blocksMined: 340,
    blocksPlaced: 125,
    mobsDefeated: 19,
    xpLevel: 8,
    snapshotJson: JSON.stringify({ version: 1, seed: 'MINECRAFT-42' }),
  });

  assert.ok(valid);
  assert.equal(valid.name, 'База в горах');
  assert.equal(valid.mode, 'creative');
  assert.equal(valid.dimension, 'nether');
  assert.equal(valid.dayCount, 12);
  assert.equal(valid.blocksMined, 340);

  // Invalid mode/dimension fallback cleanly and negative numbers clamp to 0
  const clamped = parseSaveWorldBody({
    seed: 'SEED-1',
    mode: 'invalid',
    dimension: 'mars',
    dayCount: -3,
    blocksMined: -99,
    snapshot: { ok: true },
  });
  assert.ok(clamped);
  assert.equal(clamped.mode, 'survival');
  assert.equal(clamped.dimension, 'overworld');
  assert.equal(clamped.dayCount, 1);
  assert.equal(clamped.blocksMined, 0);

  // Rejects missing seed or invalid JSON snapshot
  assert.equal(parseSaveWorldBody({ seed: '', snapshotJson: '{}' }), null);
  assert.equal(parseSaveWorldBody({ seed: 'SEED-1', snapshotJson: '{broken' }), null);
  assert.equal(parseSaveWorldBody(null), null);
});

test('parseWaypointBody validates coordinates, dimensions, and hex colors', () => {
  const wp = parseWaypointBody({
    seed: 'MINECRAFT-42',
    dimension: 'end',
    name: 'Портал Энда',
    x: 120.7,
    y: 64,
    z: -45.2,
    color: '#22c55e',
  });
  assert.ok(wp);
  assert.equal(wp.dimension, 'end');
  assert.equal(wp.x, 120);
  assert.equal(wp.z, -45);
  assert.equal(wp.color, '#22c55e');

  const badColor = parseWaypointBody({
    seed: 'MINECRAFT-42',
    name: 'Дом',
    x: 0,
    y: 26,
    z: 0,
    color: 'javascript:alert(1)',
  });
  assert.ok(badColor);
  assert.equal(badColor.color, '#ef4444');

  assert.equal(parseWaypointBody({ seed: 'MINECRAFT-42', name: '', x: 0, y: 0, z: 0 }), null);
  assert.equal(parseWaypointBody({ seed: 'MINECRAFT-42', name: 'Дом', x: 'NaN', y: 0, z: 0 }), null);
});

test('parseStatsBody clamps lifetime stats to safe non-negative integers', () => {
  const stats = parseStatsBody({
    blocksMined: 512.9,
    blocksPlaced: -10,
    mobsDefeated: 44,
    dayCount: 0,
    xpLevel: 30,
    advancementsUnlocked: 15,
  });
  assert.ok(stats);
  assert.equal(stats.blocksMined, 512);
  assert.equal(stats.blocksPlaced, 0);
  assert.equal(stats.dayCount, 1);
  assert.equal(stats.advancementsUnlocked, 15);
});

test('isTransientIdleDisconnect identifies scale-to-zero idle disconnects without masking real errors', async () => {
  const { isTransientIdleDisconnect } = await import('../db/index.ts');
  assert.equal(isTransientIdleDisconnect(new Error('Connection terminated unexpectedly')), true);
  assert.equal(isTransientIdleDisconnect({ code: '57P01', message: 'admin shutdown' }), true);
  assert.equal(isTransientIdleDisconnect({ code: 'ECONNRESET', message: 'socket hang up' }), true);
  assert.equal(isTransientIdleDisconnect({ code: '28P01', message: 'password authentication failed' }), false);
  assert.equal(isTransientIdleDisconnect(null), false);
});
