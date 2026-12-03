export type MobAnimKind =
  | 'pig'
  | 'sheep'
  | 'cow'
  | 'chicken'
  | 'wolf'
  | 'horse'
  | 'villager'
  | 'zombie'
  | 'skeleton'
  | 'creeper'
  | 'spider'
  | 'blaze'
  | 'wither_boss'
  | 'enderman'
  | 'warden'
  | 'dolphin'
  | 'guardian'
  | 'piglin'
  | 'pillager'
  | 'evoker'
  | 'ravager';

export interface MobAnimState {
  walkPhase: number;
  idleTime: number;
  gaitBlend: number;
  visualYaw: number;
  headYaw: number;
  headPitch: number;
  targetHeadYaw: number;
  targetHeadPitch: number;
  glanceTimer: number;
  grazing: boolean;
}

export interface MobAnimInput {
  horizSpeed: number;
  targetYaw: number;
  distToPlayer: number;
  angleToPlayer: number;
  telegraphTimer: number;
}

export interface MobAnimPose {
  legAngles: [number, number, number, number];
  armAngles: [number, number];
  bodyBobY: number;
  bodyBreathScaleY: number;
  bodyRollZ: number;
  headYaw: number;
  headPitch: number;
  visualYaw: number;
}

/**
 * Wraps an angular difference into [-PI, PI] so mobs always turn along the shortest arc.
 */
export function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function createMobAnimState(initialYaw: number, rng: () => number = Math.random): MobAnimState {
  return {
    walkPhase: rng() * Math.PI * 2,
    idleTime: rng() * Math.PI * 2,
    gaitBlend: 0,
    visualYaw: initialYaw,
    headYaw: 0,
    headPitch: 0,
    targetHeadYaw: 0,
    targetHeadPitch: 0,
    glanceTimer: 1.0 + rng() * 2.8,
    grazing: false,
  };
}

/**
 * Advances procedural walking and idle animations for any mob species:
 * - Smooth shortest-arc body turning
 * - Diagonal quadruped trot / bipedal stride that smoothly damps to rest when idle
 * - Walking body bounce & gentle lateral waddle roll
 * - Idle breathing expansion, curious look-around glances, player eye-contact, and passive grazing dips
 */
export function stepMobAnimation(
  state: MobAnimState,
  kind: MobAnimKind,
  input: MobAnimInput,
  dt: number,
  rng: () => number = Math.random,
): MobAnimPose {
  const safeDt = Math.max(0, Math.min(0.1, dt));
  const isQuadruped =
    kind === 'pig' ||
    kind === 'sheep' ||
    kind === 'cow' ||
    kind === 'wolf' ||
    kind === 'horse' ||
    kind === 'ravager';
  const isHorse = kind === 'horse';
  const isChicken = kind === 'chicken';
  const isSpider = kind === 'spider';
  const isVillager = kind === 'villager';
  const isHovering = kind === 'blaze' || kind === 'wither_boss' || kind === 'dolphin' || kind === 'guardian';
  const isPassive = isQuadruped && kind !== 'ravager' || isChicken || isVillager || kind === 'dolphin';
  const isCreeper = kind === 'creeper';
  const isEnderman = kind === 'enderman';
  const isBiped =
    kind === 'zombie' ||
    kind === 'skeleton' ||
    isVillager ||
    isEnderman ||
    kind === 'warden' ||
    kind === 'piglin' ||
    kind === 'pillager' ||
    kind === 'evoker';

  // 1. Smooth body heading interpolation along shortest arc
  const yawBlend = 1 - Math.exp(-7.5 * safeDt);
  state.visualYaw += shortestAngleDelta(state.visualYaw, input.targetYaw) * yawBlend;

  // 2. Continuous idle clock & smooth walk/idle gait blend
  state.idleTime += safeDt;
  const refSpeed = isHorse ? 4.8 : isEnderman ? 4.2 : isSpider ? 3.0 : isPassive ? 1.25 : 2.3;
  const rawGait = input.horizSpeed > 0.12 ? Math.min(1, input.horizSpeed / refSpeed) : 0;
  const gaitDamp = 1 - Math.exp(-9.5 * safeDt);
  state.gaitBlend += (rawGait - state.gaitBlend) * gaitDamp;

  // 3. Advance stride phase proportional to ground speed
  const strideFreq = isHorse ? 2.85 : isSpider ? 7.2 : isChicken ? 5.6 : kind === 'pig' ? 4.8 : isCreeper ? 4.5 : isPassive ? 4.0 : 3.6;
  if (input.horizSpeed > 0.08) {
    state.walkPhase += input.horizSpeed * safeDt * strideFreq;
  }

  // 4. Leg angles: hovering mobs don't walk with legs; bipeds alternate; horses gallop cleanly; quadrupeds trot
  const maxSwing = isHorse ? 0.72 : isSpider ? 0.45 : isChicken ? 0.62 : isVillager ? 0.42 : isPassive ? 0.58 : isCreeper ? 0.52 : 0.64;
  const swing = isHovering ? 0 : Math.sin(state.walkPhase) * maxSwing * state.gaitBlend;
  const legAngles: [number, number, number, number] = isHovering
    ? [Math.sin(state.idleTime * 3.4) * 0.18, -Math.sin(state.idleTime * 3.4) * 0.18, 0, 0]
    : isBiped || isChicken
      ? [swing, -swing, 0, 0]
      : [swing, -swing, -swing, swing];

  // 5. Arm/Wing/Orbit sway
  let armAngles: [number, number] = [0, 0];
  if (isHovering) {
    // Blaze & Wither Boss continuously swirl appendages / flare when telegraphing fireballs
    const spinSpeed = kind === 'blaze' ? 3.2 : 1.9;
    const flare = input.telegraphTimer > 0 ? Math.sin(state.idleTime * 16) * 0.35 : 0;
    armAngles = [
      state.idleTime * spinSpeed + flare,
      -state.idleTime * spinSpeed * 0.85 - flare,
    ];
  } else if (isVillager) {
    // Folded trader arms with subtle breathing bob
    const fold = -0.68 + Math.sin(state.idleTime * 1.8) * 0.04;
    armAngles = [fold, fold];
  } else if (isBiped) {
    const baseArm = isEnderman ? -0.16 : kind === 'skeleton' ? -Math.PI * 0.32 : -Math.PI * 0.44;
    const idleSway = Math.sin(state.idleTime * 2.1) * 0.07;
    const walkSway = Math.sin(state.walkPhase) * (isEnderman ? 0.38 : 0.22) * state.gaitBlend;
    const telegraphLift = input.telegraphTimer > 0 ? -Math.min(0.55, input.telegraphTimer * 1.1) : 0;
    armAngles = [
      baseArm + idleSway + walkSway + telegraphLift,
      baseArm - idleSway - walkSway + telegraphLift,
    ];
  } else if (isChicken) {
    const flap = Math.abs(Math.sin(state.walkPhase * 1.6)) * 0.55 * state.gaitBlend + Math.sin(state.idleTime * 3) * 0.05;
    armAngles = [flap, -flap];
  }

  // 6. Idle look-around glances, player eye-contact, and passive grazing dips
  const isIdle = state.gaitBlend < 0.22;
  if (isIdle) {
    const relToPlayer = shortestAngleDelta(state.visualYaw, input.angleToPlayer);
    const lookAtPlayer = input.distToPlayer < 6.5 && Math.abs(relToPlayer) < 1.15;

    if (lookAtPlayer) {
      state.grazing = false;
      state.targetHeadYaw = Math.max(-0.65, Math.min(0.65, relToPlayer));
      state.targetHeadPitch = isPassive ? -0.14 : -0.05;
    } else {
      state.glanceTimer -= safeDt;
      if (state.glanceTimer <= 0) {
        state.glanceTimer = 1.6 + rng() * 3.0;
        if (isPassive && rng() < 0.36) {
          // Grazing dip down toward grass
          state.grazing = true;
          state.targetHeadYaw = (rng() - 0.5) * 0.35;
          state.targetHeadPitch = 0.54;
        } else {
          state.grazing = false;
          state.targetHeadYaw = (rng() - 0.5) * 1.15;
          state.targetHeadPitch = (rng() - 0.5) * 0.22;
        }
      }
    }
  } else {
    // Look forward naturally while walking
    state.grazing = false;
    state.targetHeadYaw = 0;
    state.targetHeadPitch = 0;
  }

  const headDamp = 1 - Math.exp(-6.5 * safeDt);
  state.headYaw += (state.targetHeadYaw - state.headYaw) * headDamp;
  state.headPitch += (state.targetHeadPitch - state.headPitch) * headDamp;

  // Add subtle munching oscillation during grazing, or gentle walking head nod
  const munchNod = state.grazing ? Math.sin(state.idleTime * 9.5) * 0.085 : 0;
  const walkHeadNod = Math.sin(state.walkPhase * 2) * 0.045 * state.gaitBlend;
  const idleHeadBreath = Math.sin(state.idleTime * 1.8) * 0.028 * (1 - state.gaitBlend);
  const headPitch = state.headPitch + munchNod + walkHeadNod + idleHeadBreath;

  // 7. Body bounce, hover bob, subtle waddle roll, and idle breathing chest rise
  const breathWave = Math.sin(state.idleTime * 2.2);
  const idleWeight = 1 - state.gaitBlend;
  const walkBobAmp = isPassive ? 0.042 : isCreeper ? 0.036 : 0.05;
  const walkBob = Math.abs(Math.sin(state.walkPhase)) * walkBobAmp * state.gaitBlend;
  const idleBob = isHovering
    ? 0.22 + Math.sin(state.idleTime * 2.8) * 0.14
    : (breathWave * 0.5 + 0.5) * 0.016 * idleWeight;
  const bodyBobY = isHovering ? idleBob : walkBob + idleBob;

  const bodyBreathScaleY = 1 + breathWave * 0.026 * idleWeight;
  const rollAmp = isHovering ? 0.06 : isPassive ? 0.055 : isCreeper ? 0.045 : 0.032;
  const bodyRollZ = isHovering
    ? Math.sin(state.idleTime * 1.7) * rollAmp
    : Math.sin(state.walkPhase) * rollAmp * state.gaitBlend;

  return {
    legAngles,
    armAngles,
    bodyBobY,
    bodyBreathScaleY,
    bodyRollZ,
    headYaw: state.headYaw,
    headPitch,
    visualYaw: state.visualYaw,
  };
}
