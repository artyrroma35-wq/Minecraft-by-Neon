export interface NeoCombatState {
  streak: number;
  bestStreak: number;
  decayTimer: number;
  lastCrit: boolean;
  lastDamage: number;
  hitstopTimer: number;
}

export const COMBO_DECAY_SECONDS = 4.5;
export const CRIT_HITSTOP_SECONDS = 0.045;
export const KILL_HITSTOP_SECONDS = 0.055;

export function createNeoCombatState(): NeoCombatState {
  return {
    streak: 0,
    bestStreak: 0,
    decayTimer: 0,
    lastCrit: false,
    lastDamage: 0,
    hitstopTimer: 0,
  };
}

/**
 * Evaluates classic Minecraft aerial critical hit condition:
 * falling downward while airborne, not swimming in water, and not climbing a ladder.
 */
export function evaluateAerialCrit(
  vy: number,
  onGround: boolean,
  inWater: boolean,
  onLadder = false,
): { isCrit: boolean; multiplier: number } {
  if (!onGround && !inWater && !onLadder && vy < -0.6) {
    return { isCrit: true, multiplier: 1.5 };
  }
  return { isCrit: false, multiplier: 1.0 };
}

/**
 * Registers a melee/ranged hit against an entity, advancing the live combo streak,
 * awarding small mastery bonus damage on 5x+ streaks, and triggering crisp sim-level hitstop.
 */
export function registerCombatHit(
  state: NeoCombatState,
  baseDamage: number,
  isCrit: boolean,
  wasKill: boolean,
): { finalDamage: number; streak: number; hitstop: number } {
  state.streak = Math.min(99, state.streak + 1);
  if (state.streak > state.bestStreak) {
    state.bestStreak = state.streak;
  }
  state.decayTimer = COMBO_DECAY_SECONDS;
  state.lastCrit = isCrit;

  const comboBonus = state.streak >= 5 ? 1.15 : state.streak >= 3 ? 1.08 : 1.0;
  const finalDamage = Math.max(1, Math.round(baseDamage * (isCrit ? 1.5 : 1.0) * comboBonus));
  state.lastDamage = finalDamage;

  const hitstop = wasKill ? KILL_HITSTOP_SECONDS : isCrit ? CRIT_HITSTOP_SECONDS : 0;
  if (hitstop > state.hitstopTimer) {
    state.hitstopTimer = hitstop;
  }

  return {
    finalDamage,
    streak: state.streak,
    hitstop,
  };
}

/**
 * Steps combo decay timer & hitstop freeze timer in real dt.
 * Returns effective simulation dt (0 during micro-hitstop freeze for crisp tactile impact).
 */
export function stepNeoCombat(state: NeoCombatState, rawDt: number): number {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);

  if (state.decayTimer > 0) {
    state.decayTimer = Math.max(0, state.decayTimer - dt);
    if (state.decayTimer === 0) {
      state.streak = 0;
      state.lastCrit = false;
    }
  }

  if (state.hitstopTimer > 0) {
    state.hitstopTimer = Math.max(0, state.hitstopTimer - dt);
    return 0;
  }

  return dt;
}

export function formatComboLabelRu(streak: number, lastCrit: boolean): string | null {
  if (streak < 2) return null;
  if (streak >= 8) return `ЛЕГЕНДАРНАЯ СЕРИЯ ${streak}×${lastCrit ? ' · КРИТ!' : ''}`;
  if (streak >= 5) return `Удар мастера ${streak}×${lastCrit ? ' · КРИТ!' : ''}`;
  return `Серия ${streak}×${lastCrit ? ' · КРИТ!' : ''}`;
}
