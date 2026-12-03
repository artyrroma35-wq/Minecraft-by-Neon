import test from 'node:test';
import assert from 'node:assert/strict';
import type { SavedWorldData } from './savePersistence';
import {
  buildExportedWorldFile,
  formatWorldExportFilename,
  MultiWorldStorage,
  parseImportedWorldFile,
  sanitizeWorldSlotName,
} from './worldStorage';

function makeSampleWorld(seed: string, mode: 'survival' | 'creative' = 'survival'): SavedWorldData {
  return {
    seed,
    mode,
    player: { x: 4, y: 26, z: -2, yaw: 0.5, pitch: 0 },
    hp: 20,
    hunger: 20,
    xpLevel: 3,
    xpProgress: 0.4,
    timeOfDay: 0.3,
    dayCount: 4,
    inventory: [],
    selectedSlot: 0,
    blocksMined: 42,
    blocksPlaced: 18,
    mobsDefeated: 5,
    modifications: [{ x: 1, y: 25, z: 1, id: 1 }],
  };
}

test('MultiWorldStorage creates, lists (newest first), updates, loads, and deletes multiple world slots', async () => {
  const storage = new MultiWorldStorage({ useIndexedDb: false });

  const first = await storage.saveWorldSlot({
    name: '  Изумрудная Долина  ',
    data: makeSampleWorld('EMERALD-1', 'survival'),
  });
  assert.equal(first.name, 'Изумрудная Долина');
  assert.equal(first.seed, 'EMERALD-1');

  await new Promise((r) => setTimeout(r, 12));

  const second = await storage.saveWorldSlot({
    name: 'Творческий Замок',
    data: makeSampleWorld('CASTLE-99', 'creative'),
  });

  const list = await storage.listWorlds();
  assert.equal(list.length, 2);
  assert.equal(list[0].id, second.id);
  assert.equal(list[1].id, first.id);

  // Update existing slot preserves id & createdAt
  const updated = await storage.saveWorldSlot({
    id: first.id,
    name: 'Изумрудная Долина v2',
    data: { ...makeSampleWorld('EMERALD-1', 'survival'), dayCount: 9 },
  });
  assert.equal(updated.id, first.id);
  assert.equal(updated.createdAt, first.createdAt);
  assert.equal(updated.dayCount, 9);

  const loaded = await storage.loadWorldSlot(first.id);
  assert.ok(loaded);
  assert.equal(loaded.data.dayCount, 9);

  const removed = await storage.deleteWorldSlot(second.id);
  assert.equal(removed, true);
  assert.equal((await storage.listWorlds()).length, 1);
});

test('world export/import round-trips wrapped and raw SavedWorldData and rejects malformed files', () => {
  const data = makeSampleWorld('NEON-EXPORT', 'creative');
  const wrapped = buildExportedWorldFile(
    {
      id: 'w_1',
      name: 'Мой Замок!',
      seed: data.seed,
      mode: data.mode,
      dayCount: data.dayCount,
      blocksMined: data.blocksMined,
      blocksPlaced: data.blocksPlaced,
      mobsDefeated: data.mobsDefeated,
      createdAt: 1000,
      updatedAt: 2000,
    },
    data,
  );

  assert.equal(formatWorldExportFilename('Мой Замок!'), 'мой-замок.mcworld.json');
  assert.equal(sanitizeWorldSlotName('   ', 'SEED-7'), 'Мир SEED-7');

  const parsedWrapped = parseImportedWorldFile(JSON.stringify(wrapped));
  assert.equal(parsedWrapped.name, 'Мой Замок!');
  assert.equal(parsedWrapped.data.seed, 'NEON-EXPORT');

  const parsedRaw = parseImportedWorldFile(JSON.stringify(data));
  assert.equal(parsedRaw.data.seed, 'NEON-EXPORT');

  assert.throws(() => parseImportedWorldFile('not json'), /корректным JSON/);
  assert.throws(() => parseImportedWorldFile(JSON.stringify({ hello: 'world' })), /Неподдерживаемый формат/);
});
