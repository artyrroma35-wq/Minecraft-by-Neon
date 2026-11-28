import test from 'node:test';
import assert from 'node:assert/strict';
import { TOTAL_ADVANCEMENTS } from './advancements';
import {
  ADVANCEMENT_CATEGORIES,
  computeChunkCoords,
  formatScreenshotFilename,
  getChatAutocompleteSuggestions,
  listAdvancementsForCategory,
  navigateCommandHistory,
} from './debugHud';
import { parseChatCommand } from './expansions';

test('computeChunkCoords maps positive and negative world coordinates to chunk and local [0..15] offsets', () => {
  assert.deepEqual(computeChunkCoords(0, 0), { cx: 0, cz: 0, localX: 0, localZ: 0 });
  assert.deepEqual(computeChunkCoords(17.9, 31.2), { cx: 1, cz: 1, localX: 1, localZ: 15 });
  assert.deepEqual(computeChunkCoords(-1, -16), { cx: -1, cz: -1, localX: 15, localZ: 0 });
  assert.deepEqual(computeChunkCoords(-17.1, -0.2), { cx: -2, cz: -1, localX: 14, localZ: 15 });
});

test('formatScreenshotFilename generates deterministic timestamped PNG filename', () => {
  const dt = new Date(2026, 10, 28, 9, 5, 7);
  assert.equal(formatScreenshotFilename(dt), 'minecraft-neon-20261128-090507.png');
});

test('getChatAutocompleteSuggestions filters slash commands accurately', () => {
  assert.deepEqual(getChatAutocompleteSuggestions('hello world'), []);
  const root = getChatAutocompleteSuggestions('/', 5);
  assert.equal(root.length, 5);
  assert.equal(root[0].command, '/help');

  const seedMatches = getChatAutocompleteSuggestions('/se');
  assert.equal(seedMatches[0]?.command, '/seed');

  const healMatches = getChatAutocompleteSuggestions('/he');
  assert.ok(healMatches.some((s) => s.command === '/help'));
  assert.ok(healMatches.some((s) => s.command === '/heal'));
});

test('navigateCommandHistory cycles up/down cleanly and restores unsent draft', () => {
  const history = ['/seed', '/time day', '/heal'];
  const s1 = navigateCommandHistory(history, -1, 'up', '/g');
  assert.deepEqual(s1, { cursor: 0, value: '/heal' });

  const s2 = navigateCommandHistory(history, s1.cursor, 'up', '/g');
  assert.deepEqual(s2, { cursor: 1, value: '/time day' });

  const s3 = navigateCommandHistory(history, s2.cursor, 'up', '/g');
  assert.deepEqual(s3, { cursor: 2, value: '/seed' });

  const clamped = navigateCommandHistory(history, s3.cursor, 'up', '/g');
  assert.deepEqual(clamped, { cursor: 2, value: '/seed' });

  const back1 = navigateCommandHistory(history, 0, 'down', '/g');
  assert.deepEqual(back1, { cursor: -1, value: '/g' });
});

test('listAdvancementsForCategory covers all 29 advancements with zero missing entries', () => {
  const all = listAdvancementsForCategory('all');
  assert.equal(all.length, TOTAL_ADVANCEMENTS);

  const nonAllCategories = ADVANCEMENT_CATEGORIES.filter((c) => c.id !== 'all');
  const sumByCategory = nonAllCategories.reduce(
    (sum, cat) => sum + listAdvancementsForCategory(cat.id).length,
    0,
  );
  assert.equal(sumByCategory, TOTAL_ADVANCEMENTS);
});

test('parseChatCommand supports /seed, /heal, /spawn, /clear, /day, and /night', () => {
  assert.deepEqual(parseChatCommand('/seed'), { type: 'seed' });
  assert.deepEqual(parseChatCommand('/сид'), { type: 'seed' });
  assert.deepEqual(parseChatCommand('/heal'), { type: 'heal' });
  assert.deepEqual(parseChatCommand('/spawn'), { type: 'spawn' });
  assert.deepEqual(parseChatCommand('/clear'), { type: 'clear' });
  assert.deepEqual(parseChatCommand('/day'), { type: 'time', preset: 'day' });
  assert.deepEqual(parseChatCommand('/night'), { type: 'time', preset: 'night' });
});
