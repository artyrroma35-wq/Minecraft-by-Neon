import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDriveWorldFileName,
  stripWorldFileExtension,
  isMinecraftWorldFile,
  isScreenshotImageFile,
  formatDriveFileSize,
  validateWorldSnapshot,
  DriveAuthError,
} from './googleDrive';

test('formatDriveWorldFileName sanitizes invalid characters and appends .mcworld.json', () => {
  assert.equal(formatDriveWorldFileName('  Мой Мир: 1/2?  '), 'Мой Мир 12.mcworld.json');
  assert.equal(formatDriveWorldFileName('AlreadyNamed.mcworld.json'), 'AlreadyNamed.mcworld.json');
  assert.equal(formatDriveWorldFileName('   '), 'Мир Minecraft.mcworld.json');
  assert.equal(formatDriveWorldFileName('a'.repeat(100)).length, 64 + '.mcworld.json'.length);
});

test('stripWorldFileExtension removes .mcworld.json suffix case-insensitively', () => {
  assert.equal(stripWorldFileExtension('Castle.mcworld.json'), 'Castle');
  assert.equal(stripWorldFileExtension('CASTLE.MCWORLD.JSON'), 'CASTLE');
  assert.equal(stripWorldFileExtension('notes.txt'), 'notes.txt');
});

test('isMinecraftWorldFile detects world JSON files accurately', () => {
  assert.equal(isMinecraftWorldFile({ name: 'world.mcworld.json', mimeType: 'application/octet-stream' }), true);
  assert.equal(isMinecraftWorldFile({ name: 'backup.json', mimeType: 'application/json' }), true);
  assert.equal(isMinecraftWorldFile({ name: 'photo.png', mimeType: 'image/png' }), false);
  assert.equal(isMinecraftWorldFile({ name: 'readme.txt', mimeType: 'text/plain' }), false);
});

test('isScreenshotImageFile detects images by MIME type or extension', () => {
  assert.equal(isScreenshotImageFile({ name: 'shot.png', mimeType: 'image/png' }), true);
  assert.equal(isScreenshotImageFile({ name: 'shot.WEBP', mimeType: 'application/octet-stream' }), true);
  assert.equal(isScreenshotImageFile({ name: 'world.mcworld.json', mimeType: 'application/json' }), false);
});

test('formatDriveFileSize formats bytes, kilobytes, megabytes, and invalid values', () => {
  assert.equal(formatDriveFileSize(undefined), '—');
  assert.equal(formatDriveFileSize(-5), '—');
  assert.equal(formatDriveFileSize('NaN'), '—');
  assert.equal(formatDriveFileSize(512), '512 Б');
  assert.equal(formatDriveFileSize('2048'), '2.0 КБ');
  assert.equal(formatDriveFileSize(2 * 1024 * 1024), '2.00 МБ');
});

test('validateWorldSnapshot accepts valid snapshots and rejects malformed payloads', () => {
  const valid = {
    seed: '42-world',
    mode: 'survival',
    player: { x: 10, y: 70, z: -5, yaw: 0, pitch: 0 },
  };
  const parsed = validateWorldSnapshot(valid);
  assert.equal(parsed.seed, '42-world');

  assert.throws(() => validateWorldSnapshot(null), /корректных данных/);
  assert.throws(() => validateWorldSnapshot({ mode: 'creative' }), /seed/);
  assert.throws(
    () => validateWorldSnapshot({ seed: 'abc', player: { x: 'bad', y: 1, z: 2 } }),
    /координаты игрока/,
  );
});

test('DriveAuthError sets proper error name and default Russian message', () => {
  const err = new DriveAuthError();
  assert.equal(err.name, 'DriveAuthError');
  assert.match(err.message, /Google Диска/);
});
