//! Port of `src/game/playerSettings.ts`.
//!
//! Bounded player camera/input preferences (FOV, mouse sensitivity, invert-Y,
//! auto-jump), portrait aspect compensation, zoom-scaled mouse step math, and
//! 1-block auto-jump ledge probing.

pub const PLAYER_SETTINGS_STORAGE_KEY: &str = "minecraft_by_neon_player_settings_v1";
pub const MIN_FOV: f64 = 60.0;
pub const MAX_FOV: f64 = 110.0;
pub const DEFAULT_FOV: f64 = 72.0;
pub const MIN_MOUSE_SENSITIVITY: f64 = 0.25;
pub const MAX_MOUSE_SENSITIVITY: f64 = 2.0;
pub const DEFAULT_MOUSE_SENSITIVITY: f64 = 1.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PlayerSettings {
    pub fov: f64,
    pub mouse_sensitivity: f64,
    pub invert_y: bool,
    pub auto_jump: bool,
}

pub const DEFAULT_PLAYER_SETTINGS: PlayerSettings = PlayerSettings {
    fov: DEFAULT_FOV,
    mouse_sensitivity: DEFAULT_MOUSE_SENSITIVITY,
    invert_y: false,
    auto_jump: false,
};

impl Default for PlayerSettings {
    fn default() -> Self {
        DEFAULT_PLAYER_SETTINGS
    }
}

#[derive(Debug, Clone, Copy, Default)]
pub struct PartialPlayerSettings {
    pub fov: Option<f64>,
    pub mouse_sensitivity: Option<f64>,
    pub invert_y: Option<bool>,
    pub auto_jump: Option<bool>,
}

#[inline(always)]
fn clamp_num(v: Option<f64>, min: f64, max: f64, fallback: f64) -> f64 {
    match v {
        Some(n) if n.is_finite() => n.clamp(min, max),
        _ => fallback,
    }
}

#[must_use]
pub fn sanitize_player_settings(raw: Option<PartialPlayerSettings>) -> PlayerSettings {
    let Some(r) = raw else {
        return DEFAULT_PLAYER_SETTINGS;
    };
    PlayerSettings {
        fov: clamp_num(r.fov, MIN_FOV, MAX_FOV, DEFAULT_FOV).round(),
        mouse_sensitivity: (clamp_num(
            r.mouse_sensitivity,
            MIN_MOUSE_SENSITIVITY,
            MAX_MOUSE_SENSITIVITY,
            DEFAULT_MOUSE_SENSITIVITY,
        ) * 20.0)
            .round()
            / 20.0,
        invert_y: r.invert_y.unwrap_or(false),
        auto_jump: r.auto_jump.unwrap_or(false),
    }
}

#[must_use]
#[inline]
pub fn compute_effective_base_fov(fov_deg: f64, aspect: f64) -> f64 {
    let clean = clamp_num(Some(fov_deg), MIN_FOV, MAX_FOV, DEFAULT_FOV);
    if aspect.is_finite() && aspect > 0.0 && aspect < 1.0 {
        (clean + 10.0).min(MAX_FOV + 5.0)
    } else {
        clean
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ZoomMode {
    None,
    Quick,
    Spyglass,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MouseLookStep {
    pub yaw_rad_per_px: f64,
    pub pitch_rad_per_px: f64,
}

#[must_use]
#[inline]
pub fn compute_mouse_look_step(settings: PlayerSettings, zoom_mode: ZoomMode) -> MouseLookStep {
    let zoom_scale = match zoom_mode {
        ZoomMode::Spyglass => 0.28,
        ZoomMode::Quick => 0.48,
        ZoomMode::None => 1.0,
    };
    let sens = clamp_num(
        Some(settings.mouse_sensitivity),
        MIN_MOUSE_SENSITIVITY,
        MAX_MOUSE_SENSITIVITY,
        1.0,
    );
    let base_rad = 0.0022 * sens * zoom_scale;
    MouseLookStep {
        yaw_rad_per_px: base_rad,
        pitch_rad_per_px: if settings.invert_y { -base_rad } else { base_rad },
    }
}

#[derive(Debug, Clone, Copy)]
pub struct AutoJumpState {
    pub enabled: bool,
    pub on_ground: bool,
    pub flying: bool,
    pub sneaking: bool,
    pub in_water: bool,
    pub forward_input: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
}

/// Evaluates whether Minecraft-style auto-jump should trigger for a 1-block climbable ledge.
#[must_use]
pub fn should_trigger_auto_jump<F: FnMut(i32, i32, i32) -> bool>(
    input: AutoJumpState,
    mut is_solid_at: F,
) -> bool {
    if !input.enabled
        || !input.on_ground
        || input.flying
        || input.sneaking
        || input.in_water
        || input.forward_input <= 0.25
    {
        return false;
    }
    let dir_x = -input.yaw.sin();
    let dir_z = -input.yaw.cos();
    let probe_dist = 0.68;
    let px = (input.x + dir_x * probe_dist).floor() as i32;
    let pz = (input.z + dir_z * probe_dist).floor() as i32;
    let feet_y = (input.y + 0.05).floor() as i32;

    if !is_solid_at(px, feet_y, pz) {
        return false;
    }
    !is_solid_at(px, feet_y + 1, pz)
        && !is_solid_at(px, feet_y + 2, pz)
        && !is_solid_at(input.x.floor() as i32, feet_y + 2, input.z.floor() as i32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_settings_and_detects_climbable_ledge() {
        let s = sanitize_player_settings(Some(PartialPlayerSettings {
            fov: Some(999.0),
            mouse_sensitivity: Some(0.33),
            invert_y: Some(true),
            auto_jump: Some(true),
        }));
        assert_eq!(s.fov, MAX_FOV);
        assert_eq!(s.mouse_sensitivity, 0.35);
        assert!(compute_mouse_look_step(s, ZoomMode::Spyglass).pitch_rad_per_px < 0.0);

        let triggered = should_trigger_auto_jump(
            AutoJumpState {
                enabled: true,
                on_ground: true,
                flying: false,
                sneaking: false,
                in_water: false,
                forward_input: 1.0,
                x: 0.5,
                y: 10.0,
                z: 0.5,
                yaw: 0.0,
            },
            |bx, by, bz| bx == 0 && by == 10 && bz == -1,
        );
        assert!(triggered);
    }
}
