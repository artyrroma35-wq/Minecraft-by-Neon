//! Pure Rust procedural mob skeletal gait, head tracking, grazing, and breathing solver.
//! Ported 1:1 from `src/game/mobAnimation.ts`.

use std::f64::consts::{PI, TAU};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MobBodyPlan {
    Quadruped,
    Biped,
    Hovering,
    Chicken,
    Villager,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MobAnimState {
    pub walk_phase: f64,
    pub walk_blend: f64,
    pub breath_phase: f64,
    pub head_yaw: f64,
    pub head_pitch: f64,
    pub graze_timer: f64,
    pub is_grazing: bool,
    pub attack_swing: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MobAnimInput {
    pub body_plan: MobBodyPlan,
    pub dt: f64,
    pub horizontal_speed: f64,
    pub max_speed: f64,
    pub body_yaw: f64,
    pub dx_to_player: f64,
    pub dy_to_player: f64,
    pub dz_to_player: f64,
    pub airborne: bool,
    pub passive_grazer: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MobAnimPose {
    pub leg_front_left: f64,
    pub leg_front_right: f64,
    pub leg_back_left: f64,
    pub leg_back_right: f64,
    pub arm_left: f64,
    pub arm_right: f64,
    pub head_yaw: f64,
    pub head_pitch: f64,
    pub body_bob_y: f64,
    pub body_roll: f64,
    pub wing_flap: f64,
}

#[inline]
#[must_use]
pub fn shortest_angle_delta(from: f64, to: f64) -> f64 {
    let mut diff = (to - from) % TAU;
    if diff > PI {
        diff -= TAU;
    } else if diff < -PI {
        diff += TAU;
    }
    diff
}

#[must_use]
pub const fn create_mob_anim_state(seed_phase: f64) -> MobAnimState {
    MobAnimState {
        walk_phase: seed_phase,
        walk_blend: 0.0,
        breath_phase: seed_phase * 1.7,
        head_yaw: 0.0,
        head_pitch: 0.0,
        graze_timer: 4.0,
        is_grazing: false,
        attack_swing: 0.0,
    }
}

#[must_use]
pub fn step_mob_animation(state: &mut MobAnimState, input: MobAnimInput) -> MobAnimPose {
    let dt = input.dt.clamp(0.0, 0.1);
    let speed_norm = (input.horizontal_speed / input.max_speed.max(0.5)).clamp(0.0, 1.5);
    let target_blend = if speed_norm > 0.06 {
        speed_norm.min(1.0)
    } else {
        0.0
    };
    state.walk_blend += (target_blend - state.walk_blend) * (1.0 - (-10.0 * dt).exp());
    state.walk_phase = (state.walk_phase + dt * (2.6 + input.horizontal_speed * 2.35)) % TAU;
    state.breath_phase = (state.breath_phase + dt * 2.1) % TAU;

    if state.attack_swing > 0.0 {
        state.attack_swing = (state.attack_swing - dt * 3.4).max(0.0);
    }

    // Grazing toggle for idle passive herbivores
    if input.passive_grazer && target_blend < 0.05 {
        state.graze_timer -= dt;
        if state.graze_timer <= 0.0 {
            state.is_grazing = !state.is_grazing;
            state.graze_timer = if state.is_grazing { 2.8 } else { 5.2 };
        }
    } else {
        state.is_grazing = false;
    }

    // Player eye contact within 8.5m cone
    let dist_sq = input.dx_to_player * input.dx_to_player + input.dz_to_player * input.dz_to_player;
    let mut desired_head_yaw = 0.0;
    let mut desired_head_pitch = if state.is_grazing {
        0.65 + (state.breath_phase * 3.0).sin() * 0.08
    } else {
        0.0
    };
    if dist_sq > 0.25 && dist_sq < 8.5 * 8.5 && !state.is_grazing {
        let target_yaw = (-input.dx_to_player).atan2(-input.dz_to_player);
        let rel = shortest_angle_delta(input.body_yaw, target_yaw);
        if rel.abs() < 1.15 {
            desired_head_yaw = rel.clamp(-0.78, 0.78);
            desired_head_pitch = (-input.dy_to_player)
                .atan2(dist_sq.sqrt())
                .clamp(-0.45, 0.45);
        }
    }
    let head_blend = 1.0 - (-7.5 * dt).exp();
    state.head_yaw += (desired_head_yaw - state.head_yaw) * head_blend;
    state.head_pitch += (desired_head_pitch - state.head_pitch) * head_blend;

    let swing = state.walk_phase.sin() * 0.68 * state.walk_blend;
    let (leg_fl, leg_fr, leg_bl, leg_br) = match input.body_plan {
        MobBodyPlan::Hovering => (0.0, 0.0, 0.0, 0.0),
        MobBodyPlan::Quadruped => (swing, -swing, -swing, swing),
        MobBodyPlan::Biped | MobBodyPlan::Chicken | MobBodyPlan::Villager => (swing, -swing, 0.0, 0.0),
    };

    let attack_arc = (state.attack_swing * PI).sin() * 1.15;
    let (arm_left, arm_right) = match input.body_plan {
        MobBodyPlan::Biped => (-swing * 0.75 + attack_arc, swing * 0.75 + attack_arc),
        MobBodyPlan::Villager => (-0.55, -0.55),
        _ => (0.0, 0.0),
    };

    let wing_flap = if input.body_plan == MobBodyPlan::Chicken && input.airborne {
        0.85 + (state.breath_phase * 9.0).sin() * 0.45
    } else if input.body_plan == MobBodyPlan::Hovering {
        (state.breath_phase * 2.5).sin() * 0.35
    } else {
        0.0
    };

    let body_bob_y = match input.body_plan {
        MobBodyPlan::Hovering => state.breath_phase.sin() * 0.16,
        _ => (state.walk_phase * 2.0).sin().abs() * 0.055 * state.walk_blend + state.breath_phase.sin() * 0.012,
    };
    let body_roll = state.walk_phase.sin() * 0.04 * state.walk_blend;

    MobAnimPose {
        leg_front_left: leg_fl,
        leg_front_right: leg_fr,
        leg_back_left: leg_bl,
        leg_back_right: leg_br,
        arm_left,
        arm_right,
        head_yaw: state.head_yaw,
        head_pitch: state.head_pitch,
        body_bob_y,
        body_roll,
        wing_flap,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn walking_quadruped_swings_diagonal_legs_in_phase() {
        let mut st = create_mob_anim_state(0.0);
        let pose = step_mob_animation(
            &mut st,
            MobAnimInput {
                body_plan: MobBodyPlan::Quadruped,
                dt: 0.05,
                horizontal_speed: 3.0,
                max_speed: 3.5,
                body_yaw: 0.0,
                dx_to_player: 10.0,
                dy_to_player: 0.0,
                dz_to_player: 0.0,
                airborne: false,
                passive_grazer: true,
            },
        );
        assert!((pose.leg_front_left - pose.leg_back_right).abs() < 1e-9);
        assert!((pose.leg_front_left + pose.leg_front_right).abs() < 1e-9);
    }
}
