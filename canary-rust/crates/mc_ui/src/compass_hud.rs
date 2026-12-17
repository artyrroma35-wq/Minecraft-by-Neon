//! Pure Rust ViewModel port of `src/components/CompassHud.tsx`.

use mc_telemetry::hud_prefs::{get_primary_cardinal, PrimaryCardinal};
use mc_telemetry::i18n::t_cardinal;

pub const COMPASS_CARDINALS: [PrimaryCardinal; 4] = [
    PrimaryCardinal::N,
    PrimaryCardinal::E,
    PrimaryCardinal::S,
    PrimaryCardinal::W,
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompassHudView {
    pub primary: PrimaryCardinal,
    pub normalized_deg: u16,
    pub ru_facing: String,
    pub aria_label: String,
    pub active_cardinal_index: usize,
}

#[must_use]
pub fn build_compass_hud_view(heading_deg: f64, facing: &str) -> CompassHudView {
    let primary = get_primary_cardinal(heading_deg);
    let normalized_deg = ((heading_deg.round() as i32).rem_euclid(360)) as u16;
    let ru_facing = match t_cardinal(facing) {
        "" => "С".to_string(),
        label => label.to_string(),
    };
    let active_cardinal_index = match primary {
        PrimaryCardinal::N => 0,
        PrimaryCardinal::E => 1,
        PrimaryCardinal::S => 2,
        PrimaryCardinal::W => 3,
    };
    CompassHudView {
        primary,
        normalized_deg,
        aria_label: format!("Компас: {ru_facing} ({normalized_deg}°)"),
        ru_facing,
        active_cardinal_index,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_compass_heading_and_russian_cardinal() {
        let view = build_compass_hud_view(-90.0, "W");
        assert_eq!(view.normalized_deg, 270);
        assert_eq!(view.primary, PrimaryCardinal::W);
        assert_eq!(view.active_cardinal_index, 3);
    }
}
