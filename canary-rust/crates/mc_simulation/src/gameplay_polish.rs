//! Pure Rust camera feel spring physics, double-tap W sprint detector, title splashes,
//! and low-health urgency vignette math. Ported 1:1 from `src/game/gameplayPolish.ts`.

use std::f64::consts::{PI, TAU};

use mc_gameplay::block_id::BlockId;

pub const DOUBLE_TAP_WINDOW_MS: u64 = 280;

pub const TITLE_SPLASHES_RU: [&str; 6] = [
    "Классическое выживание и строительство",
    "Пещеры, биомы, Незер и Край",
    "Динамическая смена дня и погоды",
    "Одиночная и сетевая игра",
    "Режим выживания и творчества",
    "Незерит, элитры и древние крепости",
];

#[must_use]
pub const fn pick_title_splash(seed_index: usize) -> &'static str {
    TITLE_SPLASHES_RU[seed_index % TITLE_SPLASHES_RU.len()]
}

#[inline]
#[must_use]
pub const fn is_sword_item(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::WOOD_SWORD
            | BlockId::STONE_SWORD
            | BlockId::IRON_SWORD
            | BlockId::DIAMOND_SWORD
            | BlockId::NETHERITE_SWORD
    )
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct DoubleTapState {
    pub last_tap_ms: u64,
    pub active: bool,
}

#[must_use]
pub const fn register_forward_tap(state: DoubleTapState, now_ms: u64, window_ms: u64) -> DoubleTapState {
    if state.last_tap_ms > 0 && now_ms.saturating_sub(state.last_tap_ms) <= window_ms {
        DoubleTapState {
            last_tap_ms: 0,
            active: true,
        }
    } else {
        DoubleTapState {
            last_tap_ms: now_ms,
            active: state.active,
        }
    }
}

#[must_use]
pub const fn release_forward_key(state: DoubleTapState) -> DoubleTapState {
    DoubleTapState {
        last_tap_ms: state.last_tap_ms,
        active: false,
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct CameraFeelState {
    pub landing_dip: f64,
    pub landing_dip_vel: f64,
    pub equip_dip: f64,
    pub strafe_roll: f64,
    pub crouch_offset: f64,
    pub step_up_offset: f64,
    pub damage_tilt: f64,
    pub viewmodel_sway_x: f64,
    pub viewmodel_sway_y: f64,
    pub last_yaw: f64,
    pub last_pitch: f64,
    pub has_look_history: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct CameraFeelInput {
    pub dt: f64,
    pub just_landed: bool,
    pub impact_speed: f64,
    pub strafe: f64,
    pub sprinting: bool,
    pub gliding: bool,
    pub underwater: bool,
    pub spyglass_zooming: bool,
    pub quick_zooming: bool,
    pub base_fov: f64,
    pub sneaking: bool,
    pub step_up_delta: f64,
    pub look_angles: Option<(f64, f64)>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CameraFeelOutput {
    pub target_fov: f64,
    pub fov_damp_rate: f64,
    pub eye_dip_offset: f64,
    pub viewmodel_equip_y_offset: f64,
    pub camera_roll_rad: f64,
    pub viewmodel_sway_x: f64,
    pub viewmodel_sway_y: f64,
}

pub fn trigger_equip_dip(state: &mut CameraFeelState) {
    state.equip_dip = 1.0;
}

pub fn trigger_damage_tilt(state: &mut CameraFeelState, direction_sign: f64) {
    state.damage_tilt = if direction_sign >= 0.0 { 0.115 } else { -0.115 };
}

#[must_use]
pub fn step_camera_feel(state: &mut CameraFeelState, input: &CameraFeelInput) -> CameraFeelOutput {
    let dt = input.dt.clamp(0.0, 0.05);

    if input.just_landed && input.impact_speed > 4.2 {
        let impulse = ((input.impact_speed - 4.0) * 0.024).min(0.28);
        state.landing_dip_vel -= impulse * 11.5;
    }
    let spring_accel = -135.0 * state.landing_dip - 18.5 * state.landing_dip_vel;
    state.landing_dip_vel += spring_accel * dt;
    state.landing_dip += state.landing_dip_vel * dt;
    if state.landing_dip < -0.26 {
        state.landing_dip = -0.26;
        state.landing_dip_vel = state.landing_dip_vel.max(0.0);
    } else if state.landing_dip.abs() < 0.0008 && state.landing_dip_vel.abs() < 0.004 {
        state.landing_dip = 0.0;
        state.landing_dip_vel = 0.0;
    }

    let target_crouch = if input.sneaking { -0.24 } else { 0.0 };
    state.crouch_offset += (target_crouch - state.crouch_offset) * (1.0 - (-16.5 * dt).exp());
    if (state.crouch_offset - target_crouch).abs() < 0.0005 {
        state.crouch_offset = target_crouch;
    }

    if input.step_up_delta > 0.001 {
        state.step_up_offset = (state.step_up_offset - input.step_up_delta).max(-0.58);
    }
    if state.step_up_offset.abs() > 0.0005 {
        state.step_up_offset *= (-18.0 * dt).exp();
        if state.step_up_offset.abs() < 0.0006 {
            state.step_up_offset = 0.0;
        }
    }

    if state.equip_dip > 0.001 {
        state.equip_dip *= (-13.5 * dt).exp();
        if state.equip_dip < 0.002 {
            state.equip_dip = 0.0;
        }
    }
    if state.damage_tilt.abs() > 0.0005 {
        state.damage_tilt *= (-11.5 * dt).exp();
        if state.damage_tilt.abs() < 0.0006 {
            state.damage_tilt = 0.0;
        }
    }

    let max_roll = if input.gliding { 0.042 } else if input.sprinting { 0.017 } else { 0.011 };
    let target_roll = -input.strafe.clamp(-1.0, 1.0) * max_roll;
    state.strafe_roll += (target_roll - state.strafe_roll) * (1.0 - (-10.5 * dt).exp());
    if state.strafe_roll.abs() < 0.0002 {
        state.strafe_roll = 0.0;
    }

    if let Some((yaw, pitch)) = input.look_angles {
        if state.has_look_history {
            let mut dyaw = yaw - state.last_yaw;
            if dyaw > PI { dyaw -= TAU; } else if dyaw < -PI { dyaw += TAU; }
            let dpitch = pitch - state.last_pitch;
            state.viewmodel_sway_x = (state.viewmodel_sway_x - dyaw * 0.095).clamp(-0.045, 0.045);
            state.viewmodel_sway_y = (state.viewmodel_sway_y - dpitch * 0.085).clamp(-0.036, 0.036);
        }
        state.last_yaw = yaw;
        state.last_pitch = pitch;
        state.has_look_history = true;
    }
    let sway_decay = (-13.0 * dt).exp();
    state.viewmodel_sway_x *= sway_decay;
    state.viewmodel_sway_y *= sway_decay;

    let (target_fov, fov_damp_rate) = if input.spyglass_zooming {
        (18.0, 15.0)
    } else if input.quick_zooming {
        (34.0, 14.0)
    } else if input.gliding {
        (input.base_fov + 12.0, 7.0)
    } else if input.sprinting {
        (input.base_fov + 8.0, 10.0)
    } else if input.underwater {
        (input.base_fov - 4.0, 6.0)
    } else {
        (input.base_fov, 10.0)
    };

    CameraFeelOutput {
        target_fov,
        fov_damp_rate,
        eye_dip_offset: state.landing_dip + state.crouch_offset + state.step_up_offset,
        viewmodel_equip_y_offset: -state.equip_dip * 0.24,
        camera_roll_rad: state.strafe_roll + state.damage_tilt,
        viewmodel_sway_x: state.viewmodel_sway_x,
        viewmodel_sway_y: state.viewmodel_sway_y,
    }
}

#[inline]
#[must_use]
pub fn compute_low_health_urgency(hp: f64, max_hp: f64, survival: bool) -> f64 {
    if !survival || max_hp <= 0.0 || hp <= 0.0 {
        return 0.0;
    }
    let ratio = hp / max_hp;
    if ratio > 0.3 {
        return 0.0;
    }
    ((0.3 - ratio) / 0.25).clamp(0.0, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn double_tap_latches_sprint_within_window() {
        let s1 = register_forward_tap(DoubleTapState::default(), 1000, DOUBLE_TAP_WINDOW_MS);
        assert!(!s1.active);
        let s2 = register_forward_tap(s1, 1180, DOUBLE_TAP_WINDOW_MS);
        assert!(s2.active);
        assert!(!release_forward_key(s2).active);
    }
}
