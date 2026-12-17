//! Port of `src/game/hudPrefs.ts`.
//!
//! Compact HUD coordinate formatting (normalizing `-0.0` to `0`), compass heading
//! math, primary cardinal resolution, and preference serialization.

pub const COORDS_PREF_STORAGE_KEY: &str = "blockcraft_coords_visible_v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PrimaryCardinal {
    N,
    E,
    S,
    W,
}

impl PrimaryCardinal {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::N => "N",
            Self::E => "E",
            Self::S => "S",
            Self::W => "W",
        }
    }
}

#[inline(always)]
fn js_round_i64(v: f64) -> i64 {
    let r = (v + 0.5).floor() as i64;
    if r == 0 { 0 } else { r }
}

/// Formats integer voxel coordinates (`"X: 0  Y: 64  Z: -12"`), eliminating `-0`.
#[must_use]
pub fn format_coordinates(x: f64, y: f64, z: f64) -> String {
    let rx = js_round_i64(x);
    let ry = js_round_i64(y);
    let rz = js_round_i64(z);
    format!("X: {rx}  Y: {ry}  Z: {rz}")
}

/// Converts player camera yaw (radians, `yaw = 0` faces North `-Z`) into `[0, 359]`.
#[must_use]
#[inline]
pub fn compute_heading_degrees(yaw: f64) -> u16 {
    let fx = -yaw.sin();
    let fz = -yaw.cos();
    let deg = (fx.atan2(-fz).to_degrees() + 360.0).rem_euclid(360.0);
    ((deg + 0.5).floor() as u16) % 360
}

/// Resolves a compass heading in degrees `[0, 359]` to `N | E | S | W`.
#[must_use]
#[inline]
pub fn get_primary_cardinal(heading_deg: f64) -> PrimaryCardinal {
    let norm = heading_deg.rem_euclid(360.0);
    if (45.0..135.0).contains(&norm) {
        PrimaryCardinal::E
    } else if (135.0..225.0).contains(&norm) {
        PrimaryCardinal::S
    } else if (225.0..315.0).contains(&norm) {
        PrimaryCardinal::W
    } else {
        PrimaryCardinal::N
    }
}

#[must_use]
#[inline(always)]
pub const fn serialize_coords_visible_pref(visible: bool) -> &'static str {
    if visible { "1" } else { "0" }
}

#[must_use]
#[inline]
pub fn parse_coords_visible_pref(raw: Option<&str>, fallback: bool) -> bool {
    match raw {
        Some("1" | "true") => true,
        Some("0" | "false") => false,
        _ => fallback,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::FRAC_PI_2;

    #[test]
    fn formats_coords_and_computes_cardinals() {
        assert_eq!(format_coordinates(-0.0, 22.4, -15.6), "X: 0  Y: 22  Z: -16");
        assert_eq!(compute_heading_degrees(0.0), 0);
        assert_eq!(compute_heading_degrees(-FRAC_PI_2), 90);
        assert_eq!(get_primary_cardinal(90.0), PrimaryCardinal::E);
        assert_eq!(get_primary_cardinal(270.0), PrimaryCardinal::W);
        assert_eq!(get_primary_cardinal(-10.0), PrimaryCardinal::N);
        assert!(parse_coords_visible_pref(Some(serialize_coords_visible_pref(true)), false));
        assert!(!parse_coords_visible_pref(Some("0"), true));
    }
}
