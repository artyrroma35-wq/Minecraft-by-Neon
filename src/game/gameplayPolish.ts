import { BlockId } from './blocks';

export interface TargetMobInfo {
  id: number;
  kind: string;
  name: string;
  hp: number;
  maxHp: number;
  hostile: boolean;
  tamed: boolean;
  isBaby: boolean;
  distance: number;
}

export interface CameraFeelState {
  /** Vertical spring offset (meters) on landing cushion (<= 0). */
  landingDip: number;
  /** Vertical spring velocity for landing cushion. */
  landingDipVel: number;
  /** First-person held-item equip dip (0 = ready, 1 = fully dipped down during slot switch). */
  equipDip: number;
  /** Subtle camera roll angle (radians) when strafing. */
  strafeRoll: number;
  /** Smoothly interpolated crouch eye offset (meters, 0 standing -> -0.24 sneaking). */
  crouchOffset: number;
  /** Smoothly decaying negative offset absorbing slab/stair step-up height. */
  stepUpOffset: number;
  /** Decaying Minecraft Java hurt camera roll kick (radians). */
  damageTilt: number;
  /** Subtle first-person viewmodel horizontal/vertical inertia sway when looking around. */
  viewmodelSwayX: number;
  viewmodelSwayY: number;
  lastYaw: number;
  lastPitch: number;
  hasLookHistory: boolean;
}

export interface CameraFeelInput {
  dt: number;
  justLanded: boolean;
  impactSpeed: number;
  strafe: number;
  sprinting: boolean;
  gliding: boolean;
  underwater: boolean;
  spyglassZooming: boolean;
  quickZooming: boolean;
  baseFov: number;
  sneaking?: boolean;
  stepUpDelta?: number;
  yaw?: number;
  pitch?: number;
}

export interface CameraFeelOutput {
  targetFov: number;
  fovDampRate: number;
  eyeDipOffset: number;
  viewmodelEquipYOffset: number;
  cameraRollRad: number;
  viewmodelSwayX: number;
  viewmodelSwayY: number;
}

export interface DoubleTapState {
  lastTapMs: number;
  active: boolean;
}

export const DOUBLE_TAP_WINDOW_MS = 280;

export const TITLE_SPLASHES_RU: readonly string[] = [
  'Классическое выживание и строительство',
  'Пещеры, биомы, Незер и Край',
  'Динамическая смена дня и погоды',
  'Одиночная и сетевая игра',
  'Режим выживания и творчества',
  'Незерит, элитры и древние крепости',
];

export function pickTitleSplash(seedIndex = 0): string {
  const safe = Math.abs(Math.floor(seedIndex)) % TITLE_SPLASHES_RU.length;
  return TITLE_SPLASHES_RU[safe];
}

/**
 * Checks whether an item is any melee sword tier (including Netherite Sword for sweep cleave!).
 */
export function isSwordItem(id: BlockId | null | undefined): boolean {
  return (
    id === BlockId.WoodSword ||
    id === BlockId.StoneSword ||
    id === BlockId.IronSword ||
    id === BlockId.DiamondSword ||
    id === BlockId.NetheriteSword
  );
}

/**
 * Pure classic Minecraft double-tap W sprint detector.
 * Pressing W twice within 280ms latches sprint ON until W is released.
 */
export function registerForwardTap(
  state: DoubleTapState,
  nowMs: number,
  windowMs = DOUBLE_TAP_WINDOW_MS,
): DoubleTapState {
  if (state.lastTapMs > 0 && nowMs - state.lastTapMs <= windowMs) {
    return { lastTapMs: 0, active: true };
  }
  return { lastTapMs: nowMs, active: state.active };
}

export function releaseForwardKey(state: DoubleTapState): DoubleTapState {
  if (!state.active) return state;
  return { lastTapMs: state.lastTapMs, active: false };
}

export function createCameraFeelState(): CameraFeelState {
  return {
    landingDip: 0,
    landingDipVel: 0,
    equipDip: 0,
    strafeRoll: 0,
    crouchOffset: 0,
    stepUpOffset: 0,
    damageTilt: 0,
    viewmodelSwayX: 0,
    viewmodelSwayY: 0,
    lastYaw: 0,
    lastPitch: 0,
    hasLookHistory: false,
  };
}

/**
 * Triggers a crisp first-person item equip animation when switching hotbar slots or swapping offhand.
 */
export function triggerEquipDip(state: CameraFeelState): void {
  state.equipDip = 1.0;
}

/**
 * Triggers Minecraft Java Edition's iconic directional damage camera roll kick (~6.5°).
 */
export function triggerDamageTilt(state: CameraFeelState, directionSign = 1): void {
  const sign = directionSign >= 0 ? 1 : -1;
  state.damageTilt = sign * 0.115;
}

/**
 * Steps smooth spring-damped landing cushion, crouch & slab step-up eye glide, item equip pop-up,
 * subtle strafe roll + damage tilt, viewmodel turn inertia sway, and context-aware dynamic FOV.
 */
export function stepCameraFeel(state: CameraFeelState, input: CameraFeelInput): CameraFeelOutput {
  const dt = Math.min(Math.max(input.dt, 0), 0.05);

  // 1. Critically damped landing cushion spring
  if (input.justLanded && input.impactSpeed > 4.2) {
    const impulse = Math.min(0.28, (input.impactSpeed - 4.0) * 0.024);
    state.landingDipVel -= impulse * 11.5;
  }
  const stiffness = 135;
  const damping = 18.5;
  const springAccel = -stiffness * state.landingDip - damping * state.landingDipVel;
  state.landingDipVel += springAccel * dt;
  state.landingDip += state.landingDipVel * dt;
  if (state.landingDip < -0.26) {
    state.landingDip = -0.26;
    state.landingDipVel = Math.max(0, state.landingDipVel);
  } else if (Math.abs(state.landingDip) < 0.0008 && Math.abs(state.landingDipVel) < 0.004) {
    state.landingDip = 0;
    state.landingDipVel = 0;
  }

  // 1b. Smooth crouch/sneak eye interpolation & slab/stair step-up camera glide
  const targetCrouch = input.sneaking ? -0.24 : 0;
  const crouchBlend = 1 - Math.exp(-16.5 * dt);
  state.crouchOffset += (targetCrouch - state.crouchOffset) * crouchBlend;
  if (Math.abs(state.crouchOffset - targetCrouch) < 0.0005) {
    state.crouchOffset = targetCrouch;
  }

  if (input.stepUpDelta && input.stepUpDelta > 0.001) {
    state.stepUpOffset = Math.max(-0.58, state.stepUpOffset - input.stepUpDelta);
  }
  if (Math.abs(state.stepUpOffset) > 0.0005) {
    state.stepUpOffset *= Math.exp(-18.0 * dt);
    if (Math.abs(state.stepUpOffset) < 0.0006) state.stepUpOffset = 0;
  }

  // 2. Smooth exponential decay for first-person hotbar equip raise & damage tilt
  if (state.equipDip > 0.001) {
    state.equipDip *= Math.exp(-13.5 * dt);
    if (state.equipDip < 0.002) state.equipDip = 0;
  }
  if (Math.abs(state.damageTilt) > 0.0005) {
    state.damageTilt *= Math.exp(-11.5 * dt);
    if (Math.abs(state.damageTilt) < 0.0006) state.damageTilt = 0;
  }

  // 3. Subtle tactile camera roll when strafing or banking on Elytra
  const maxRoll = input.gliding ? 0.042 : input.sprinting ? 0.017 : 0.011;
  const targetRoll = -Math.max(-1, Math.min(1, input.strafe)) * maxRoll;
  const rollBlend = 1 - Math.exp(-10.5 * dt);
  state.strafeRoll += (targetRoll - state.strafeRoll) * rollBlend;
  if (Math.abs(state.strafeRoll) < 0.0002) state.strafeRoll = 0;

  // 3b. Subtle weighted first-person viewmodel look inertia sway
  if (input.yaw !== undefined && input.pitch !== undefined) {
    if (state.hasLookHistory) {
      let dYaw = input.yaw - state.lastYaw;
      if (dYaw > Math.PI) dYaw -= Math.PI * 2;
      else if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const dPitch = input.pitch - state.lastPitch;
      state.viewmodelSwayX = Math.max(-0.045, Math.min(0.045, state.viewmodelSwayX - dYaw * 0.095));
      state.viewmodelSwayY = Math.max(-0.036, Math.min(0.036, state.viewmodelSwayY - dPitch * 0.085));
    }
    state.lastYaw = input.yaw;
    state.lastPitch = input.pitch;
    state.hasLookHistory = true;
  }
  const swayDecay = Math.exp(-13.0 * dt);
  state.viewmodelSwayX *= swayDecay;
  state.viewmodelSwayY *= swayDecay;
  if (Math.abs(state.viewmodelSwayX) < 0.0002) state.viewmodelSwayX = 0;
  if (Math.abs(state.viewmodelSwayY) < 0.0002) state.viewmodelSwayY = 0;

  // 4. Context-aware dynamic FOV
  let targetFov = input.baseFov;
  let fovDampRate = 10;
  if (input.spyglassZooming) {
    targetFov = 18;
    fovDampRate = 15;
  } else if (input.quickZooming) {
    targetFov = 34;
    fovDampRate = 14;
  } else if (input.gliding) {
    targetFov = input.baseFov + 12;
    fovDampRate = 7;
  } else if (input.sprinting) {
    targetFov = input.baseFov + 8;
    fovDampRate = 10;
  } else if (input.underwater) {
    targetFov = input.baseFov - 4;
    fovDampRate = 6;
  }

  return {
    targetFov,
    fovDampRate,
    eyeDipOffset: state.landingDip + state.crouchOffset + state.stepUpOffset,
    viewmodelEquipYOffset: -state.equipDip * 0.24,
    cameraRollRad: state.strafeRoll + state.damageTilt,
    viewmodelSwayX: state.viewmodelSwayX,
    viewmodelSwayY: state.viewmodelSwayY,
  };
}

/**
 * Computes critical low-HP pulse intensity in [0, 1] for Survival mode tension vignette.
 */
export function computeLowHealthUrgency(hp: number, maxHp: number, mode: 'survival' | 'creative'): number {
  if (mode !== 'survival' || maxHp <= 0 || hp <= 0) return 0;
  const ratio = hp / maxHp;
  if (ratio > 0.3) return 0; // Active at <= 6 HP (3 hearts out of 10)
  return Math.max(0, Math.min(1, (0.3 - ratio) / 0.25));
}
