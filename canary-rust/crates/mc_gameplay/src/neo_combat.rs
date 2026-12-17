//! Port of `src/game/neoCombat.ts`.
//!
//! Aerial critical hit detection, live combo streaks with mastery bonus scaling,
//! tactile micro-hitstop simulation freezing, and Russian combo banners.

pub const COMBO_DECAY_SECONDS: f64 = 4.5;
pub const CRIT_HITSTOP_SECONDS: f64 = 0.045;
pub const KILL_HITSTOP_SECONDS: f64 = 0.055;

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct NeoCombatState {
    pub streak: u32,
    pub best_streak: u32,
    pub decay_timer: f64,
    pub last_crit: bool,
    pub last_damage: u32,
    pub hitstop_timer: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AerialCritResult {
    pub is_crit: bool,
    pub multiplier: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CombatHitOutcome {
    pub final_damage: u32,
    pub streak: u32,
    pub hitstop: f64,
}

#[must_use]
pub const fn create_neo_combat_state() -> NeoCombatState {
    NeoCombatState {
        streak: 0,
        best_streak: 0,
        decay_timer: 0.0,
        last_crit: false,
        last_damage: 0,
        hitstop_timer: 0.0,
    }
}

/// Evaluates classic Minecraft aerial critical hit condition: falling downward while airborne,
/// not swimming in water, and not climbing a ladder.
#[must_use]
#[inline(always)]
pub fn evaluate_aerial_crit(
    vy: f64,
    on_ground: bool,
    in_water: bool,
    on_ladder: bool,
) -> AerialCritResult {
    if !on_ground && !in_water && !on_ladder && vy < -0.6 {
        AerialCritResult {
            is_crit: true,
            multiplier: 1.5,
        }
    } else {
        AerialCritResult {
            is_crit: false,
            multiplier: 1.0,
        }
    }
}

/// Registers a hit against an entity, updating streak, mastery bonus, and hitstop.
pub fn register_combat_hit(
    state: &mut NeoCombatState,
    base_damage: f64,
    is_crit: bool,
    was_kill: bool,
) -> CombatHitOutcome {
    state.streak = (state.streak + 1).min(99);
    if state.streak > state.best_streak {
        state.best_streak = state.streak;
    }
    state.decay_timer = COMBO_DECAY_SECONDS;
    state.last_crit = is_crit;

    let combo_bonus = if state.streak >= 5 {
        1.15
    } else if state.streak >= 3 {
        1.08
    } else {
        1.0
    };
    let crit_mult = if is_crit { 1.5 } else { 1.0 };
    let final_damage = ((base_damage * crit_mult * combo_bonus).round() as i64).max(1) as u32;
    state.last_damage = final_damage;

    let hitstop = if was_kill {
        KILL_HITSTOP_SECONDS
    } else if is_crit {
        CRIT_HITSTOP_SECONDS
    } else {
        0.0
    };
    if hitstop > state.hitstop_timer {
        state.hitstop_timer = hitstop;
    }

    CombatHitOutcome {
        final_damage,
        streak: state.streak,
        hitstop,
    }
}

/// Steps combo decay timer & hitstop freeze timer in real `dt`, returning effective sim `dt`.
pub fn step_neo_combat(state: &mut NeoCombatState, raw_dt: f64) -> f64 {
    let dt = raw_dt.clamp(0.0, 0.05);

    if state.decay_timer > 0.0 {
        state.decay_timer = (state.decay_timer - dt).max(0.0);
        if state.decay_timer == 0.0 {
            state.streak = 0;
            state.last_crit = false;
        }
    }

    if state.hitstop_timer > 0.0 {
        state.hitstop_timer = (state.hitstop_timer - dt).max(0.0);
        return 0.0;
    }

    dt
}

#[must_use]
pub fn format_combo_label_ru(streak: u32, last_crit: bool) -> Option<String> {
    if streak < 2 {
        return None;
    }
    let crit_suffix = if last_crit { " · КРИТ!" } else { "" };
    if streak >= 8 {
        Some(format!("ЛЕГЕНДАРНАЯ СЕРИЯ {streak}×{crit_suffix}"))
    } else if streak >= 5 {
        Some(format!("Удар мастера {streak}×{crit_suffix}"))
    } else {
        Some(format!("Серия {streak}×{crit_suffix}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn combo_builds_triggers_hitstop_and_decays() {
        let mut st = create_neo_combat_state();
        let crit = evaluate_aerial_crit(-2.0, false, false, false);
        assert!(crit.is_crit);

        let hit = register_combat_hit(&mut st, 6.0, crit.is_crit, false);
        assert_eq!(hit.final_damage, 9);
        assert_eq!(hit.hitstop, CRIT_HITSTOP_SECONDS);
        assert_eq!(step_neo_combat(&mut st, 0.016), 0.0);

        for _ in 0..7 {
            register_combat_hit(&mut st, 6.0, true, false);
        }
        assert_eq!(
            format_combo_label_ru(st.streak, st.last_crit).as_deref(),
            Some("ЛЕГЕНДАРНАЯ СЕРИЯ 8× · КРИТ!")
        );

        for _ in 0..100 {
            step_neo_combat(&mut st, 0.05);
        }
        assert_eq!(st.streak, 0);
        assert_eq!(st.best_streak, 8);
    }
}
