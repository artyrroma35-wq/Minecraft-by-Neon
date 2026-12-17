//! Port of `src/game/difficulty.ts`.
//!
//! Difficulty configuration table (`Peaceful`, `Easy`, `Normal`, `Hard`), Russian/English
//! command token parsing, cyclic switching, and combat/hunger scaling.

pub const DIFFICULTY_STORAGE_KEY: &str = "blockcraft_difficulty_v1";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum DifficultyId {
    Peaceful,
    Easy,
    Normal,
    Hard,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DifficultyConfig {
    pub id: DifficultyId,
    pub label_ru: &'static str,
    pub short_ru: &'static str,
    pub description_ru: &'static str,
    pub hostiles_allowed: bool,
    pub hostile_damage_multiplier: f64,
    pub hunger_drain_multiplier: f64,
    pub peaceful_regen_interval_sec: f64,
    pub accent_color: &'static str,
}

pub const DIFFICULTY_ORDER: [DifficultyId; 4] = [
    DifficultyId::Peaceful,
    DifficultyId::Easy,
    DifficultyId::Normal,
    DifficultyId::Hard,
];

pub const DIFFICULTY_PEACEFUL: DifficultyConfig = DifficultyConfig {
    id: DifficultyId::Peaceful,
    label_ru: "Мирная",
    short_ru: "Мирн.",
    description_ru: "Враждебные мобы не появляются, голод не тратится, здоровье быстро восстанавливается.",
    hostiles_allowed: false,
    hostile_damage_multiplier: 0.0,
    hunger_drain_multiplier: 0.0,
    peaceful_regen_interval_sec: 1.0,
    accent_color: "#4ade80",
};

pub const DIFFICULTY_EASY: DifficultyConfig = DifficultyConfig {
    id: DifficultyId::Easy,
    label_ru: "Лёгкая",
    short_ru: "Лёгк.",
    description_ru: "Враждебные мобы наносят меньше урона, голод расходуется медленнее.",
    hostiles_allowed: true,
    hostile_damage_multiplier: 0.65,
    hunger_drain_multiplier: 0.75,
    peaceful_regen_interval_sec: 0.0,
    accent_color: "#38bdf8",
};

pub const DIFFICULTY_NORMAL: DifficultyConfig = DifficultyConfig {
    id: DifficultyId::Normal,
    label_ru: "Нормальная",
    short_ru: "Норм.",
    description_ru: "Классический баланс Minecraft: стандартный урон мобов и расход сытости.",
    hostiles_allowed: true,
    hostile_damage_multiplier: 1.0,
    hunger_drain_multiplier: 1.0,
    peaceful_regen_interval_sec: 0.0,
    accent_color: "#facc15",
};

pub const DIFFICULTY_HARD: DifficultyConfig = DifficultyConfig {
    id: DifficultyId::Hard,
    label_ru: "Сложная",
    short_ru: "Сложн.",
    description_ru: "Враждебные мобы наносят 150% урона, а голод тратится заметно быстрее.",
    hostiles_allowed: true,
    hostile_damage_multiplier: 1.5,
    hunger_drain_multiplier: 1.35,
    peaceful_regen_interval_sec: 0.0,
    accent_color: "#f87171",
};

#[must_use]
#[inline(always)]
pub const fn get_difficulty_config(id: DifficultyId) -> &'static DifficultyConfig {
    match id {
        DifficultyId::Peaceful => &DIFFICULTY_PEACEFUL,
        DifficultyId::Easy => &DIFFICULTY_EASY,
        DifficultyId::Normal => &DIFFICULTY_NORMAL,
        DifficultyId::Hard => &DIFFICULTY_HARD,
    }
}

#[must_use]
pub fn parse_difficulty_token(raw: Option<&str>) -> Option<DifficultyId> {
    let norm = raw?.trim().to_lowercase();
    match norm.as_str() {
        "peaceful" | "p" | "0" | "мирная" | "мирный" => Some(DifficultyId::Peaceful),
        "easy" | "e" | "1" | "лёгкая" | "легкая" => Some(DifficultyId::Easy),
        "normal" | "n" | "2" | "нормальная" | "обычная" => Some(DifficultyId::Normal),
        "hard" | "h" | "3" | "сложная" | "тяжёлая" | "тяжелая" => Some(DifficultyId::Hard),
        _ => None,
    }
}

#[must_use]
pub fn parse_stored_difficulty(raw: Option<&str>, fallback: DifficultyId) -> DifficultyId {
    match raw {
        Some("peaceful") => DifficultyId::Peaceful,
        Some("easy") => DifficultyId::Easy,
        Some("normal") => DifficultyId::Normal,
        Some("hard") => DifficultyId::Hard,
        _ => fallback,
    }
}

#[must_use]
#[inline(always)]
pub const fn cycle_difficulty(current: DifficultyId) -> DifficultyId {
    match current {
        DifficultyId::Peaceful => DifficultyId::Easy,
        DifficultyId::Easy => DifficultyId::Normal,
        DifficultyId::Normal => DifficultyId::Hard,
        DifficultyId::Hard => DifficultyId::Peaceful,
    }
}

/// Scales incoming combat damage according to difficulty (environmental damage passes `is_hostile_source = false`).
#[must_use]
#[inline]
pub fn scale_incoming_damage(
    raw_damage: f64,
    difficulty: DifficultyId,
    is_hostile_source: bool,
) -> f64 {
    if raw_damage <= 0.0 {
        return 0.0;
    }
    if !is_hostile_source {
        return raw_damage;
    }
    let cfg = get_difficulty_config(difficulty);
    if !cfg.hostiles_allowed || cfg.hostile_damage_multiplier <= 0.0 {
        return 0.0;
    }
    (raw_damage * cfg.hostile_damage_multiplier).round().max(1.0)
}

/// Scales hunger distance drain by difficulty (`0.0` in Peaceful).
#[must_use]
#[inline(always)]
pub fn scale_hunger_drain(raw_drain: f64, difficulty: DifficultyId) -> f64 {
    if raw_drain <= 0.0 {
        return 0.0;
    }
    raw_drain * get_difficulty_config(difficulty).hunger_drain_multiplier
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ru_en_tokens_and_scales_damage() {
        assert_eq!(parse_difficulty_token(Some("Мирная")), Some(DifficultyId::Peaceful));
        assert_eq!(parse_difficulty_token(Some("3")), Some(DifficultyId::Hard));
        assert_eq!(cycle_difficulty(DifficultyId::Hard), DifficultyId::Peaceful);

        assert_eq!(scale_incoming_damage(6.0, DifficultyId::Peaceful, true), 0.0);
        assert_eq!(scale_incoming_damage(6.0, DifficultyId::Peaceful, false), 6.0);
        assert_eq!(scale_incoming_damage(6.0, DifficultyId::Hard, true), 9.0);
        assert_eq!(scale_hunger_drain(2.0, DifficultyId::Peaceful), 0.0);
        assert!((scale_hunger_drain(2.0, DifficultyId::Hard) - 2.7).abs() < 1e-9);
    }
}
