import assert from 'node:assert/strict';
import test from 'node:test';
import { COMMAND_PALETTE_ACTIONS, filterPaletteActions } from './commandPalette';

test('filterPaletteActions filters by category and Russian/English multi-token queries', () => {
  const all = filterPaletteActions('', 'all');
  assert.equal(all.length, COMMAND_PALETTE_ACTIONS.length);
  assert.ok(all.length >= 40);

  const castles = filterPaletteActions('замок', 'build');
  assert.equal(castles.length, 1);
  assert.equal(castles[0].id, 'build-castle');

  const pagoda = filterPaletteActions('пагода', 'build');
  assert.equal(pagoda.length, 1);
  assert.equal(pagoda[0].id, 'build-pagoda');

  const dome = filterPaletteActions('glass dome', 'all');
  assert.ok(dome.some((a) => a.id === 'terraform-dome'));

  const photo = filterPaletteActions('f4', 'studio');
  assert.equal(photo.length, 1);
  assert.equal(photo[0].uiAction, 'photo_mode');

  const journal = filterPaletteActions('дневник', 'studio');
  assert.ok(journal.some((a) => a.uiAction === 'neo_journal'));
});
