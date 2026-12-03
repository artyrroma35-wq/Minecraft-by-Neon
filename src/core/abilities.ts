export interface AbilityState {
  energy: number;
  maxEnergy: number;
  dashCooldown: number;
  blinkCooldown: number;
  shockwaveCooldown: number;
  overdriveCharge: number;
  overdriveRemaining: number;
  comboStreak: number;
  comboTimer: number;
  bestCombo: number;
  dashesUsed: number;
  blinksUsed: number;
  shockwavesUsed: number;
  overdrivesUsed: number;
}

export const ABILITY_COSTS = {
  dash: 30,
  blink: 38,
  shockwave: 52,
} as const;

export const ABILITY_COOLDOWNS = {
  dash: 1.35,
  blink: 3.4,
  shockwave: 5.5,
  overdriveDuration: 10.0,
} as const;

export function createAbilityState(): AbilityState {
  return {
    energy: 100,
    maxEnergy: 100,
    dashCooldown: 0,
    blinkCooldown: 0,
    shockwaveCooldown: 0,
    overdriveCharge: 45,
    overdriveRemaining: 0,
    comboStreak: 0,
    comboTimer: 0,
    bestCombo: 0,
    dashesUsed: 0,
    blinksUsed: 0,
    shockwavesUsed: 0,
    overdrivesUsed: 0,
  };
}

export function stepAbilityState(
  state: AbilityState,
  dt: number,
  regenMult = 1,
): void {
  const overdriveActive = state.overdriveRemaining > 0;
  const effectiveRegen = 19 * regenMult * (overdriveActive ? 2.1 : 1.0);
  state.energy = Math.min(state.maxEnergy, state.energy + effectiveRegen * dt);
  state.dashCooldown = Math.max(0, state.dashCooldown - dt);
  state.blinkCooldown = Math.max(0, state.blinkCooldown - dt);
  state.shockwaveCooldown = Math.max(0, state.shockwaveCooldown - dt);

  if (overdriveActive) {
    state.overdriveRemaining = Math.max(0, state.overdriveRemaining - dt);
  } else {
    state.overdriveCharge = Math.min(100, state.overdriveCharge + 3.2 * dt);
  }

  if (state.comboTimer > 0) {
    state.comboTimer = Math.max(0, state.comboTimer - dt);
    if (state.comboTimer === 0) {
      state.comboStreak = 0;
    }
  }
}

export function tryCastDash(state: AbilityState, free = false): boolean {
  if (!free && (state.dashCooldown > 0 || state.energy < ABILITY_COSTS.dash)) {
    return false;
  }
  if (!free) state.energy -= ABILITY_COSTS.dash;
  state.dashCooldown = ABILITY_COOLDOWNS.dash;
  state.overdriveCharge = Math.min(100, state.overdriveCharge + 7);
  state.dashesUsed++;
  return true;
}

export function tryCastBlink(state: AbilityState, free = false): boolean {
  if (!free && (state.blinkCooldown > 0 || state.energy < ABILITY_COSTS.blink)) {
    return false;
  }
  if (!free) state.energy -= ABILITY_COSTS.blink;
  state.blinkCooldown = ABILITY_COOLDOWNS.blink;
  state.overdriveCharge = Math.min(100, state.overdriveCharge + 10);
  state.blinksUsed++;
  return true;
}

export function tryCastShockwave(state: AbilityState, free = false): boolean {
  if (!free && (state.shockwaveCooldown > 0 || state.energy < ABILITY_COSTS.shockwave)) {
    return false;
  }
  if (!free) state.energy -= ABILITY_COSTS.shockwave;
  state.shockwaveCooldown = ABILITY_COOLDOWNS.shockwave;
  state.overdriveCharge = Math.min(100, state.overdriveCharge + 15);
  state.shockwavesUsed++;
  return true;
}

export function tryActivateOverdrive(state: AbilityState, force = false): boolean {
  if (!force && (state.overdriveRemaining > 0 || state.overdriveCharge < 100)) {
    return false;
  }
  state.overdriveCharge = 0;
  state.overdriveRemaining = ABILITY_COOLDOWNS.overdriveDuration;
  state.energy = state.maxEnergy;
  state.dashCooldown = 0;
  state.blinkCooldown = 0;
  state.overdrivesUsed++;
  return true;
}

export function registerCombatHit(
  state: AbilityState,
  baseDamage: number,
  isAirCrit: boolean,
  classDamageMult = 1,
): { finalDamage: number; combo: number; isCrit: boolean } {
  state.comboStreak += 1;
  state.comboTimer = 4.2;
  if (state.comboStreak > state.bestCombo) {
    state.bestCombo = state.comboStreak;
  }
  const comboMult = 1 + Math.min(0.6, (state.comboStreak - 1) * 0.1);
  const overdriveMult = state.overdriveRemaining > 0 ? 1.45 : 1.0;
  const critMult = isAirCrit ? 1.5 : 1.0;
  const finalDamage = Math.max(
    1,
    Math.round(baseDamage * classDamageMult * comboMult * overdriveMult * critMult),
  );
  if (state.overdriveRemaining <= 0) {
    state.overdriveCharge = Math.min(100, state.overdriveCharge + (isAirCrit ? 14 : 9));
  }
  return { finalDamage, combo: state.comboStreak, isCrit: isAirCrit };
}
