import test from 'node:test';
import assert from 'node:assert/strict';
import {
  coordsToMinecraftSeed,
  formatDistanceMeters,
  formatDurationSeconds,
  formatLatLngRu,
  isMapsQuotaError,
  parseRouteDurationSeconds,
  sanitizeMapsWaypointName,
} from './googleMapsHelpers';

test('isMapsQuotaError detects quota exhaustion without false positives', () => {
  assert.equal(isMapsQuotaError({ status: 429 }), true);
  assert.equal(isMapsQuotaError({ status: 'RESOURCE_EXHAUSTED' }), true);
  assert.equal(isMapsQuotaError({ status: 'OVER_QUERY_LIMIT' }), true);
  assert.equal(isMapsQuotaError(new Error('OverQuotaMapError: quota exceeded')), true);
  assert.equal(isMapsQuotaError(new Error('HTTP 429 Too Many Requests')), true);

  assert.equal(isMapsQuotaError(new Error('ZERO_RESULTS')), false);
  assert.equal(isMapsQuotaError(new Error('Network offline')), false);
  assert.equal(isMapsQuotaError(null), false);
});

test('coordsToMinecraftSeed generates deterministic sanitized seeds from coordinates', () => {
  const s1 = coordsToMinecraftSeed(35.6762, 139.6503, 'Tokyo Tower');
  const s2 = coordsToMinecraftSeed(35.6762, 139.6503, 'Tokyo Tower');
  assert.equal(s1, s2);
  assert.equal(s1, 'GEO-TOKYOTOWER-3568N-13965E');

  const southWest = coordsToMinecraftSeed(-33.8688, -70.6693);
  assert.equal(southWest, 'GEO-3387S-7067W');
  assert.ok(southWest.length <= 32);
});

test('formatLatLngRu, formatDistanceMeters, formatDurationSeconds, and parseRouteDurationSeconds format cleanly', () => {
  assert.equal(formatLatLngRu(55.7558, 37.6173), '55.7558° с.ш., 37.6173° в.д.');
  assert.equal(formatLatLngRu(-22.9068, -43.1729), '22.9068° ю.ш., 43.1729° з.д.');

  assert.equal(formatDistanceMeters(450), '450 м');
  assert.equal(formatDistanceMeters(12450), '12.4 км');
  assert.equal(formatDistanceMeters(154000), '154 км');
  assert.equal(formatDistanceMeters(null), '—');

  assert.equal(formatDurationSeconds(840), '14 мин');
  assert.equal(formatDurationSeconds(7500), '2 ч 5 мин');
  assert.equal(formatDurationSeconds(3600), '1 ч');

  assert.equal(parseRouteDurationSeconds('1234s'), 1234);
  assert.equal(parseRouteDurationSeconds({ seconds: 900 }), 900);
  assert.equal(parseRouteDurationSeconds(600), 600);
  assert.equal(parseRouteDurationSeconds('invalid'), null);
});

test('sanitizeMapsWaypointName trims long labels and falls back to coordinates', () => {
  assert.equal(sanitizeMapsWaypointName('  Красная площадь  ', 55.75, 37.62), 'Красная площадь');
  assert.equal(sanitizeMapsWaypointName('   ', 48.8566, 2.3522), 'Точка 48.86, 2.35');
});
