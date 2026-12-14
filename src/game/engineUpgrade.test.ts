import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from './blocks';
import {
  createInitialPlayerState,
  stepPlayerPhysics,
  type MovementInput,
} from './physics';
import {
  applyBlockLightTint,
  applyBlockLightTintInto,
  computeSmoothCornerLight,
  shouldFlipQuadDiagonal,
} from './lighting';
import {
  accumulateMobSeparation,
  computeEyeContactPitch,
  computePanicFleeYaw,
  computeRangedStrafeVelocityInto,
  isStepSafeForMob,
} from './mobAi';
import {
  createCameraFeelState,
  stepCameraFeel,
  triggerDamageTilt,
} from './gameplayPolish';

const IDLE_INPUT: MovementInput = {
  forward: 0,
  strafe: 0,
  jumpHeld: false,
  jumpJustPressed: false,
  sprint: false,
  sneak: false,
  creative: false,
};

test('Physics: Ice preserves glide momentum while Soul Sand slows walking', () => {
  const flatSurface = (surface: BlockId) => (_bx: number, by: number, _bz: number) =>
    by <= 9 ? surface : BlockId.Air;

  const icePlayer = createInitialPlayerState(0.5, 10, 0.5, 0);
  icePlayer.onGround = true;
  icePlayer.vz = -5.0;
  // Release input on Ice vs Stone
  stepPlayerPhysics(icePlayer, IDLE_INPUT, 0.05, flatSurface(BlockId.Ice));

  const stonePlayer = createInitialPlayerState(0.5, 10, 0.5, 0);
  stonePlayer.onGround = true;
  stonePlayer.vz = -5.0;
  stepPlayerPhysics(stonePlayer, IDLE_INPUT, 0.05, flatSurface(BlockId.Stone));

  assert.ok(
    Math.abs(icePlayer.vz) > Math.abs(stonePlayer.vz) * 1.8,
    `Ice should retain much more slide velocity (${icePlayer.vz}) than Stone (${stonePlayer.vz})`,
  );

  // Soul Sand slows forward walking speed to ~42%
  const soulPlayer = createInitialPlayerState(0.5, 10, 0.5, 0);
  soulPlayer.onGround = true;
  const normalPlayer = createInitialPlayerState(0.5, 10, 0.5, 0);
  normalPlayer.onGround = true;
  const walkInput: MovementInput = { ...IDLE_INPUT, forward: 1 };
  for (let i = 0; i < 12; i++) {
    stepPlayerPhysics(soulPlayer, walkInput, 0.05, flatSurface(BlockId.SoulSand));
    stepPlayerPhysics(normalPlayer, walkInput, 0.05, flatSurface(BlockId.Stone));
  }
  assert.ok(
    Math.abs(soulPlayer.vz) < Math.abs(normalPlayer.vz) * 0.5,
    `Soul Sand speed (${Math.abs(soulPlayer.vz)}) should be less than half of Stone (${Math.abs(normalPlayer.vz)})`,
  );
});

test('Physics: Hay Bale cushions 80% fall damage, Bed cushions 50% + bounces, Cobweb negates fall', () => {
  const dropOnto = (block: BlockId) => {
    const p = createInitialPlayerState(0.5, 22, 0.5, 0);
    p.fallStartY = 22;
    p.y = 10.1;
    p.vy = -16;
    p.onGround = false;
    return stepPlayerPhysics(p, IDLE_INPUT, 0.05, (_bx, by, _bz) => (by <= 9 ? block : BlockId.Air));
  };

  const stoneDrop = dropOnto(BlockId.Stone);
  const hayDrop = dropOnto(BlockId.HayBale);
  const bedDrop = dropOnto(BlockId.Bed);

  assert.equal(stoneDrop.lastFallDamage, 9);
  assert.equal(hayDrop.lastFallDamage, 1); // floor(9 * 0.2) = 1
  assert.equal(bedDrop.lastFallDamage, 4); // floor(9 * 0.5) = 4
  assert.ok(bedDrop.vy > 4, 'Landing on Bed should produce a gentle upward bounce');

  // Cobweb MLG save: resets fallStartY and clamps fall velocity
  const cobwebPlayer = createInitialPlayerState(0.5, 10.2, 0.5, 0);
  cobwebPlayer.fallStartY = 28;
  cobwebPlayer.vy = -18;
  stepPlayerPhysics(cobwebPlayer, IDLE_INPUT, 0.05, (_bx, by, _bz) => (by === 10 ? BlockId.Cobweb : BlockId.Air));
  assert.equal(cobwebPlayer.inCobweb, true);
  assert.ok(cobwebPlayer.fallStartY < 11, 'Cobweb should reset fallStartY to negate fall damage');
});

test('Physics: Sprint-jump adds forward impulse and underwater sprint-swim engages', () => {
  const flatStone = (_bx: number, by: number, _bz: number) => (by <= 9 ? BlockId.Stone : BlockId.Air);
  const sprinting = createInitialPlayerState(0.5, 10, 0.5, 0);
  sprinting.onGround = true;
  sprinting.vz = -6.7;
  stepPlayerPhysics(
    sprinting,
    { ...IDLE_INPUT, forward: 1, sprint: true, jumpJustPressed: true, jumpHeld: true },
    0.05,
    flatStone,
  );
  assert.ok(sprinting.vz < -7.5, `Sprint-jump should boost forward speed, got vz=${sprinting.vz}`);

  // Underwater directional swim-sprint
  const swimmer = createInitialPlayerState(0.5, 10, 0.5, 0);
  swimmer.pitch = 0.5; // looking upward while sprint swimming
  stepPlayerPhysics(
    swimmer,
    { ...IDLE_INPUT, forward: 1, sprint: true },
    0.05,
    () => BlockId.Water,
  );
  assert.equal(swimmer.swimmingSprint, true);
  assert.equal(swimmer.sprinting, true);
  assert.ok(swimmer.vy > 0, 'Looking upward while sprint-swimming should pitch-thrust upward');
});

test('Smooth Lighting: 4-neighbor corner light averaging, opaque corner blocking, and diagonal flip', () => {
  // Open 4-neighbor average: (15 + 13 + 13 + 11) / 4 = 13
  assert.equal(computeSmoothCornerLight(15, 13, 13, 11, 0, 0, 0), 13);

  // If BOTH adjacent sides are opaque, diagonal light must NOT bleed through the corner!
  assert.equal(computeSmoothCornerLight(4, 15, 15, 15, 1, 1, 0), 4);

  // If one side is opaque and the other is open, average center + open side + diagonal
  assert.equal(computeSmoothCornerLight(6, 15, 12, 12, 1, 0, 0), 10);

  // Anisotropy-free diagonal flip
  assert.equal(shouldFlipQuadDiagonal(0.4, 1.0, 0.4, 1.0), true);
  assert.equal(shouldFlipQuadDiagonal(1.0, 0.4, 1.0, 0.4), false);

  // Zero-GC applyBlockLightTintInto matches applyBlockLightTint bit-for-bit
  const scratch = new Float32Array([0.45, 0.5, 0.52]);
  applyBlockLightTintInto(scratch, 13);
  const tuple = applyBlockLightTint(0.45, 0.5, 0.52, 13);
  assert.ok(Math.abs(scratch[0] - tuple[0]) < 1e-6);
  assert.ok(Math.abs(scratch[1] - tuple[1]) < 1e-6);
  assert.ok(Math.abs(scratch[2] - tuple[2]) < 1e-6);
});

test('Mob AI: Cliff/lava hazard avoidance, hurt panic flee, ranged strafe, separation, and eye pitch', () => {
  // Safe flat stone step
  assert.equal(
    isStepSafeForMob(1.5, 10, 1.5, (_bx, by) => (by <= 9 ? BlockId.Stone : BlockId.Air), 3),
    true,
  );
  // Deep 6-block cliff drop rejected
  assert.equal(
    isStepSafeForMob(1.5, 10, 1.5, (_bx, by) => (by <= 2 ? BlockId.Stone : BlockId.Air), 3),
    false,
  );
  // Lava pit 1 block down rejected
  assert.equal(
    isStepSafeForMob(1.5, 10, 1.5, (_bx, by) => (by === 8 ? BlockId.Lava : BlockId.Air), 3),
    false,
  );

  // Panic flee points away from attacker
  const fleeYaw = computePanicFleeYaw(10, 10, 10, 8, 0);
  assert.ok(Math.abs(fleeYaw) < 0.01, `Should flee toward +Z (yaw ~0), got ${fleeYaw}`);

  // Ranged mob strafe flips perpendicular direction based on strafeSign
  const leftStrafe = { x: 0, z: 0 };
  const rightStrafe = { x: 0, z: 0 };
  computeRangedStrafeVelocityInto(leftStrafe, 0, 7, 7, 5, 9, 2.6, 2.0, 1.9, 1);
  computeRangedStrafeVelocityInto(rightStrafe, 0, 7, 7, 5, 9, 2.6, 2.0, 1.9, -1);
  assert.ok(leftStrafe.x < -1.5 && rightStrafe.x > 1.5);

  // Herd separation pushes overlapping mobs apart
  const sep = { x: 0, z: 0 };
  accumulateMobSeparation(sep, 5.2, 5.0, 5.0, 5.0, 1.05, 2.0);
  assert.ok(sep.x > 0.5, 'Mob at +X should be pushed further +X away from neighbor');

  // Eye-contact pitch looks upward when player is above mob
  const pitchUp = computeEyeContactPitch(10.9, 13.6, 3.0, 8.5);
  assert.ok(pitchUp < -0.2, `Looking up should yield negative X pitch, got ${pitchUp}`);
  assert.equal(computeEyeContactPitch(10.9, 13.6, 12.0, 8.5), 0);
});

test('Camera Feel: Smooth crouch interpolation, slab step-up glide, damage tilt, and viewmodel sway', () => {
  const state = createCameraFeelState();
  const baseInput = {
    dt: 0.016,
    justLanded: false,
    impactSpeed: 0,
    strafe: 0,
    sprinting: false,
    gliding: false,
    underwater: false,
    spyglassZooming: false,
    quickZooming: false,
    baseFov: 70,
  };

  // Smooth crouch transition (not a 1-frame snap to -0.24!)
  const firstCrouch = stepCameraFeel(state, { ...baseInput, sneaking: true });
  assert.ok(
    firstCrouch.eyeDipOffset < -0.02 && firstCrouch.eyeDipOffset > -0.15,
    `Crouch should smoothly ease rather than snapping immediately, got ${firstCrouch.eyeDipOffset}`,
  );
  for (let i = 0; i < 35; i++) {
    stepCameraFeel(state, { ...baseInput, sneaking: true });
  }
  assert.ok(Math.abs(state.crouchOffset - -0.24) < 0.005);

  // Step-up absorbs 0.5m slab climb and glides back to 0
  const afterStep = stepCameraFeel(state, { ...baseInput, sneaking: false, stepUpDelta: 0.5 });
  assert.ok(state.stepUpOffset < -0.3, `Step-up offset should smoothly absorb slab climb, got ${afterStep.eyeDipOffset}`);

  // Damage tilt kicks camera roll and decays smoothly
  triggerDamageTilt(state, 1);
  const hurtFrame = stepCameraFeel(state, baseInput);
  assert.ok(hurtFrame.cameraRollRad > 0.06, `Damage tilt should roll camera, got ${hurtFrame.cameraRollRad}`);

  // Viewmodel sway responds to yaw turn
  stepCameraFeel(state, { ...baseInput, yaw: 0, pitch: 0 });
  const turned = stepCameraFeel(state, { ...baseInput, yaw: 0.25, pitch: 0.1 });
  assert.ok(Math.abs(turned.viewmodelSwayX) > 0.005, 'Viewmodel should sway horizontally on camera turn');
  assert.ok(Math.abs(turned.viewmodelSwayY) > 0.003, 'Viewmodel should sway vertically on camera pitch');
});
