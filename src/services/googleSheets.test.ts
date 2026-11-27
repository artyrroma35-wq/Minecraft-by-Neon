import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from '../game/blocks';
import {
  quoteSheetTitle,
  buildA1Range,
  parseSpreadsheetIdFromInput,
  buildWorldStatsRow,
  buildInventoryRows,
  buildWaypointsRows,
  parseWaypointsFromSheetRows,
  SheetsAuthError,
} from './googleSheets';

test('quoteSheetTitle escapes single quotes and buildA1Range composes dynamic tab ranges', () => {
  assert.equal(quoteSheetTitle('Статистика'), "'Статистика'");
  assert.equal(quoteSheetTitle("Alex's World"), "'Alex''s World'");
  assert.equal(buildA1Range('Метки', 'A1:F50'), "'Метки'!A1:F50");
});

test('parseSpreadsheetIdFromInput extracts spreadsheet IDs from full URLs and raw IDs', () => {
  assert.equal(
    parseSpreadsheetIdFromInput('https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0'),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
  );
  assert.equal(
    parseSpreadsheetIdFromInput('  1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms  '),
    '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
  );
  assert.equal(parseSpreadsheetIdFromInput('not a valid id'), null);
  assert.equal(parseSpreadsheetIdFromInput(''), null);
});

test('buildWorldStatsRow formats Minecraft world metrics accurately', () => {
  const row = buildWorldStatsRow(
    {
      seed: 'MINECRAFT-42',
      mode: 'survival',
      dimension: 'overworld',
      dayCount: 5,
      biome: 'Plains',
      x: 12.6,
      y: 25.2,
      z: -8.9,
      blocksMined: 120,
      blocksPlaced: 45,
      mobsDefeated: 7,
      xpLevel: 4,
      advancementsUnlocked: 3,
      advancementsTotal: 15,
    },
    '2026-11-26T18:30:00.000Z',
  );
  assert.equal(row[0], '2026-11-26 18:30:00');
  assert.equal(row[1], 'MINECRAFT-42');
  assert.equal(row[2], 'Выживание');
  assert.equal(row[4], 5);
  assert.equal(row[6], '13, 25, -9');
  assert.equal(row[7], 120);
  assert.equal(row[11], '3/15');
});

test('buildInventoryRows includes headers, offhand, hotbar, and backpack items while skipping empty slots', () => {
  const rows = buildInventoryRows(
    [
      { id: BlockId.Cobblestone, count: 32 },
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      { id: BlockId.DiamondPickaxe, count: 1, durability: 1200, maxDurability: 1561, enchantments: { efficiency: 3 } },
    ],
    { id: BlockId.Torch, count: 8 },
  );
  assert.equal(rows.length, 4); // header + offhand + 2 items
  assert.equal(rows[1][0], 'Левая рука');
  assert.equal(rows[2][0], 'Хотбар #1');
  assert.equal(rows[2][3], 32);
  assert.equal(rows[3][0], 'Рюкзак #1');
  assert.equal(rows[3][4], '1200/1561');
  assert.equal(rows[3][5], 'efficiency 3');
});

test('buildWaypointsRows and parseWaypointsFromSheetRows round-trip cleanly and filter malformed rows', () => {
  const rows = buildWaypointsRows([
    { id: 'w1', name: 'База', x: 10, y: 24, z: -15, dimension: 'overworld', color: '#22c55e' },
    { id: 'w2', name: 'Крепость', x: -50, y: 30, z: 40, dimension: 'nether', color: '#ef4444' },
  ]);
  assert.equal(rows.length, 3);

  const imported = parseWaypointsFromSheetRows([
    ...rows,
    ['Плохая строка', 'abc', '20', '30', 'overworld', '#ffffff'],
    ['Портал Энда', '100', '42', '-200', 'Энд', 'invalid-color'],
  ]);
  assert.equal(imported.length, 3);
  assert.equal(imported[0].name, 'База');
  assert.equal(imported[0].color, '#22c55e');
  assert.equal(imported[1].dimension, 'nether');
  assert.equal(imported[2].dimension, 'end');
  assert.equal(imported[2].color, '#38bdf8'); // fallback color
});

test('SheetsAuthError exposes expected error name and Russian message', () => {
  const err = new SheetsAuthError();
  assert.equal(err.name, 'SheetsAuthError');
  assert.match(err.message, /Google Таблиц/);
});
