import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from './blocks';
import {
  computeLowHealthUrgency,
  createCameraFeelState,
  isSwordItem,
  pickTitleSplash,
  registerForwardTap,
  releaseForwardKey,
  stepCameraFeel,
  TITLE_SPLASHES_RU,
  triggerEquipDip,
} from './gameplayPolish';

test('double-tap W sprint latches within 280ms window and resets cleanly on release', () => {
  let state = { lastTapMs: 0, active: false };
  state = registerForwardTap(state, 1000);
  assert.equal(state.active, false);

  // Too slow (> 280ms) does not activate sprint
  state = registerForwardTap(state, 1400);
  assert.equal(state.active, false);

  // Fast second tap (160ms later) activates sprint
  state = registerForwardTap(state, 1560);
  assert.equal(state.active, true);

  // Releasing W cancels double-tap sprint
  state = releaseForwardKey(state);
  assert.equal(state.active, false);
});

test('camera feel computes spring landing dip, equip raise, strafe banking, and context-aware FOV', () => {
  const cam = createCameraFeelState();

  // Trigger heavy landing -> negative eye dip offset that recovers back toward 0
  const onLand = stepCameraFeel(cam, {
    dt: 0.016,
    justLanded: true,
    impactSpeed: 12,
    strafe: 1,
    sprinting: true,
    gliding: false,
    underwater: false,
    spyglassZooming: false,
    quickZooming: false,
    baseFov: 72,
  });
  assert.ok(onLand.eyeDipOffset < -0.02, `Expected landing cushion dip, got ${onLand.eyeDipOffset}`);
  assert.equal(onLand.targetFov, 80);
  assert.ok(onLand.cameraRollRad < 0, 'Strafing right should gently bank camera roll');

  // Settle spring over 1.2s -> returns smoothly to 0
  let settled = onLand;
  for (let i = 0; i < 75; i++) {
    settled = stepCameraFeel(cam, {
      dt: 0.016,
      justLanded: false,
      impactSpeed: 0,
      strafe: 0,
      sprinting: false,
      gliding: false,
      underwater: false,
      spyglassZooming: false,
      quickZooming: false,
      baseFov: 72,
    });
  }
  assert.ok(Math.abs(settled.eyeDipOffset) < 0.005, 'Landing spring should settle cleanly to 0');

  // Equip dip starts low and smoothly rises back to 0
  triggerEquipDip(cam);
  const justEquipped = stepCameraFeel(cam, {
    dt: 0.016,
    justLanded: false,
    impactSpeed: 0,
    strafe: 0,
    sprinting: false,
    gliding: true,
    underwater: false,
    spyglassZooming: false,
    quickZooming: false,
    baseFov: 72,
  });
  assert.ok(justEquipped.viewmodelEquipYOffset < -0.15);
  assert.equal(justEquipped.targetFov, 84); // Elytra +12 FOV

  // Quick-zoom (Z without Spyglass) narrows to 34°, Spyglass narrows to 18°
  const quickZoom = stepCameraFeel(cam, {
    dt: 0.016,
    justLanded: false,
    impactSpeed: 0,
    strafe: 0,
    sprinting: false,
    gliding: false,
    underwater: false,
    spyglassZooming: false,
    quickZooming: true,
    baseFov: 72,
  });
  assert.equal(quickZoom.targetFov, 34);

  const spyglass = stepCameraFeel(cam, {
    dt: 0.016,
    justLanded: false,
    impactSpeed: 0,
    strafe: 0,
    sprinting: false,
    gliding: false,
    underwater: false,
    spyglassZooming: true,
    quickZooming: true,
    baseFov: 72,
  });
  assert.equal(spyglass.targetFov, 18);
});

test('sword helper includes Netherite Sword and low-HP urgency gates on survival <= 30% HP', () => {
  assert.equal(isSwordItem(BlockId.WoodSword), true);
  assert.equal(isSwordItem(BlockId.DiamondSword), true);
  assert.equal(isSwordItem(BlockId.NetheriteSword), true);
  assert.equal(isSwordItem(BlockId.DiamondPickaxe), false);
  assert.equal(isSwordItem(null), false);

  assert.equal(computeLowHealthUrgency(20, 20, 'survival'), 0);
  assert.equal(computeLowHealthUrgency(7, 20, 'survival'), 0);
  assert.ok(computeLowHealthUrgency(4, 20, 'survival') > 0.3);
  assert.ok(Math.abs(computeLowHealthUrgency(2, 20, 'survival') - 0.8) < 1e-6);
  assert.equal(computeLowHealthUrgency(2, 20, 'creative'), 0);

  assert.ok(TITLE_SPLASHES_RU.length >= 5);
  assert.equal(pickTitleSplash(0), TITLE_SPLASHES_RU[0]);
  assert.equal(pickTitleSplash(TITLE_SPLASHES_RU.length + 1), TITLE_SPLASHES_RU[1]);
});
