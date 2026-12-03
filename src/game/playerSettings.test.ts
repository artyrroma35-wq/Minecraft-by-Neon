import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEffectiveBaseFov,
  computeMouseLookStep,
  DEFAULT_PLAYER_SETTINGS,
  loadPlayerSettings,
  MAX_FOV,
  MAX_MOUSE_SENSITIVITY,
  MIN_FOV,
  MIN_MOUSE_SENSITIVITY,
  PLAYER_SETTINGS_STORAGE_KEY,
  sanitizePlayerSettings,
  savePlayerSettings,
  shouldTriggerAutoJump,
} from './playerSettings';

test('sanitizePlayerSettings clamps out-of-range values and handles malformed payloads', () => {
  assert.deepEqual(sanitizePlayerSettings(null), DEFAULT_PLAYER_SETTINGS);
  assert.deepEqual(sanitizePlayerSettings(undefined), DEFAULT_PLAYER_SETTINGS);

  const high = sanitizePlayerSettings({ fov: 999, mouseSensitivity: 8.5, invertY: true, autoJump: true });
  assert.equal(high.fov, MAX_FOV);
  assert.equal(high.mouseSensitivity, MAX_MOUSE_SENSITIVITY);
  assert.equal(high.invertY, true);
  assert.equal(high.autoJump, true);

  const low = sanitizePlayerSettings({ fov: 10, mouseSensitivity: -3, invertY: false, autoJump: false });
  assert.equal(low.fov, MIN_FOV);
  assert.equal(low.mouseSensitivity, MIN_MOUSE_SENSITIVITY);

  const nanInput = sanitizePlayerSettings({ fov: Number.NaN, mouseSensitivity: Number.POSITIVE_INFINITY });
  assert.equal(nanInput.fov, DEFAULT_PLAYER_SETTINGS.fov);
  assert.equal(nanInput.mouseSensitivity, DEFAULT_PLAYER_SETTINGS.mouseSensitivity);
});

test('loadPlayerSettings and savePlayerSettings round-trip cleanly and ignore corrupt JSON', () => {
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  const saved = savePlayerSettings(
    { fov: 92, mouseSensitivity: 1.45, invertY: true, autoJump: true },
    mockStorage,
  );
  assert.equal(saved.fov, 92);
  assert.equal(saved.mouseSensitivity, 1.45);
  assert.deepEqual(loadPlayerSettings(mockStorage), saved);

  mem.set(PLAYER_SETTINGS_STORAGE_KEY, '{corrupt json');
  assert.deepEqual(loadPlayerSettings(mockStorage), DEFAULT_PLAYER_SETTINGS);
});

test('computeEffectiveBaseFov adapts cleanly to landscape and portrait viewports', () => {
  assert.equal(computeEffectiveBaseFov(80, 16 / 9), 80);
  assert.equal(computeEffectiveBaseFov(72, 0.5), 82);
  assert.equal(computeEffectiveBaseFov(110, 0.5), 115);
});

test('computeMouseLookStep applies sensitivity, zoom damping, and invert-Y sign', () => {
  const normal = computeMouseLookStep({ ...DEFAULT_PLAYER_SETTINGS, mouseSensitivity: 1.0, invertY: false }, 'none');
  const fastInv = computeMouseLookStep({ ...DEFAULT_PLAYER_SETTINGS, mouseSensitivity: 2.0, invertY: true }, 'none');
  const spyglass = computeMouseLookStep({ ...DEFAULT_PLAYER_SETTINGS, mouseSensitivity: 1.0, invertY: false }, 'spyglass');

  assert.ok(Math.abs(fastInv.yawRadPerPx - normal.yawRadPerPx * 2) < 1e-9);
  assert.equal(fastInv.pitchRadPerPx, -fastInv.yawRadPerPx);
  assert.ok(spyglass.yawRadPerPx < normal.yawRadPerPx * 0.35);
});

test('shouldTriggerAutoJump triggers only for climbable 1-block ledges when walking forward', () => {
  // Facing north (-Z, yaw = 0), player at (0.5, 10, 0.5), ledge at (0, 10, -1)
  const solidLedge = (bx: number, by: number, bz: number) => bx === 0 && by === 10 && bz === -1;
  assert.equal(
    shouldTriggerAutoJump({
      enabled: true,
      onGround: true,
      flying: false,
      sneaking: false,
      inWater: false,
      forwardInput: 1,
      x: 0.5,
      y: 10,
      z: 0.5,
      yaw: 0,
      isSolidAt: solidLedge,
    }),
    true,
  );

  // Disabled or sneaking or 2-block wall must NOT auto-jump
  assert.equal(
    shouldTriggerAutoJump({
      enabled: false,
      onGround: true,
      flying: false,
      sneaking: false,
      inWater: false,
      forwardInput: 1,
      x: 0.5,
      y: 10,
      z: 0.5,
      yaw: 0,
      isSolidAt: solidLedge,
    }),
    false,
  );
  assert.equal(
    shouldTriggerAutoJump({
      enabled: true,
      onGround: true,
      flying: false,
      sneaking: true,
      inWater: false,
      forwardInput: 1,
      x: 0.5,
      y: 10,
      z: 0.5,
      yaw: 0,
      isSolidAt: solidLedge,
    }),
    false,
  );
  const twoBlockWall = (bx: number, by: number, bz: number) => bx === 0 && (by === 10 || by === 11) && bz === -1;
  assert.equal(
    shouldTriggerAutoJump({
      enabled: true,
      onGround: true,
      flying: false,
      sneaking: false,
      inWater: false,
      forwardInput: 1,
      x: 0.5,
      y: 10,
      z: 0.5,
      yaw: 0,
      isSolidAt: twoBlockWall,
    }),
    false,
  );
});
