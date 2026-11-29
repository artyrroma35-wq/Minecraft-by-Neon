import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSpatialAudioParams } from './spatialAudio';

test('computeSpatialAudioParams attenuates distance smoothly and culls beyond maxDistance', () => {
  const listener = { x: 0, y: 20, z: 0, yaw: 0 };

  const close = computeSpatialAudioParams(listener, { x: 0, y: 20, z: -1 }, 24);
  const mid = computeSpatialAudioParams(listener, { x: 0, y: 20, z: -12 }, 24);
  const far = computeSpatialAudioParams(listener, { x: 0, y: 20, z: -30 }, 24);

  assert.equal(close.audible, true);
  assert.ok(close.gainScale > mid.gainScale);
  assert.ok(mid.gainScale > 0.25 && mid.gainScale < 0.6);
  assert.equal(far.audible, false);
  assert.equal(far.gainScale, 0);
});

test('computeSpatialAudioParams pans right (+X) and left (-X) when facing -Z (yaw = 0)', () => {
  const listener = { x: 0, y: 20, z: 0, yaw: 0 };

  const right = computeSpatialAudioParams(listener, { x: 8, y: 20, z: 0 }, 24);
  const left = computeSpatialAudioParams(listener, { x: -8, y: 20, z: 0 }, 24);
  const ahead = computeSpatialAudioParams(listener, { x: 0, y: 20, z: -8 }, 24);

  assert.ok(right.pan > 0.8);
  assert.ok(left.pan < -0.8);
  assert.ok(Math.abs(ahead.pan) < 0.001);
});

test('computeSpatialAudioParams rotates pan vector cleanly when yaw turns 90 degrees left', () => {
  // yaw = +PI/2 -> camera faces -X, so -Z is to the right and +Z is to the left
  const listener = { x: 0, y: 20, z: 0, yaw: Math.PI / 2 };

  const northSource = computeSpatialAudioParams(listener, { x: 0, y: 20, z: -10 }, 24);
  const southSource = computeSpatialAudioParams(listener, { x: 0, y: 20, z: 10 }, 24);

  assert.ok(northSource.pan > 0.8);
  assert.ok(southSource.pan < -0.8);
});
