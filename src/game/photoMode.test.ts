import assert from 'node:assert/strict';
import test from 'node:test';
import { clampPhotoFov, formatPhotoClock, normalizePhotoTime } from './photoMode';

test('clampPhotoFov bounds FOV to 30..110', () => {
  assert.equal(clampPhotoFov(10), 30);
  assert.equal(clampPhotoFov(150), 110);
  assert.equal(clampPhotoFov(58.4), 58);
});

test('formatPhotoClock maps normalized time-of-day to 24h clock and phase', () => {
  assert.deepEqual(formatPhotoClock(0), { clock: '06:00', phaseRu: 'Рассвет' });
  assert.deepEqual(formatPhotoClock(0.25), { clock: '12:00', phaseRu: 'День' });
  assert.deepEqual(formatPhotoClock(0.5), { clock: '18:00', phaseRu: 'Закат' });
  assert.deepEqual(formatPhotoClock(0.75), { clock: '00:00', phaseRu: 'Ночь' });
  assert.equal(normalizePhotoTime(-0.25), 0.75);
});
