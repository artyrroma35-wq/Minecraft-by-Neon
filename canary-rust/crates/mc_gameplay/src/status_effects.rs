//! Port of `src/game/statusEffects.ts`.
//!
//! Status effect metadata, Russian/English command aliases, duration clamping,
//! and active gameplay modifier aggregation.

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum StatusEffectId {
    Swiftness,
    Regeneration,
    FireResistance,
    NightVision,
    JumpBoost,
    ConduitPower,
    HeroOfVillage,
    Darkness,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ActiveStatusEffect {
    pub id: StatusEffectId,
    pub remaining_sec: f64,
    pub duration_sec: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StatusEffectMeta {
    pub id: StatusEffectId,
    pub label_ru: &'static str,
    pub accent: &'static str,
    pub default_duration_sec: u32,
}

pub const STATUS_EFFECT_TABLE: [StatusEffectMeta; 8] = [
    StatusEffectMeta {
        id: StatusEffectId::Swiftness,
        label_ru: "Скорость",
        accent: "#38bdf8",
        default_duration_sec: 60,
    },
    StatusEffectMeta {
        id: StatusEffectId::Regeneration,
        label_ru: "Регенерация",
        accent: "#f472b6",
        default_duration_sec: 30,
    },
    StatusEffectMeta {
        id: StatusEffectId::FireResistance,
        label_ru: "Огнестойкость",
        accent: "#fb923c",
        default_duration_sec: 90,
    },
    StatusEffectMeta {
        id: StatusEffectId::NightVision,
        label_ru: "Ночное зрение",
        accent: "#818cf8",
        default_duration_sec: 120,
    },
    StatusEffectMeta {
        id: StatusEffectId::JumpBoost,
        label_ru: "Прыгучесть",
        accent: "#86efac",
        default_duration_sec: 60,
    },
    StatusEffectMeta {
        id: StatusEffectId::ConduitPower,
        label_ru: "Сила источника",
        accent: "#22d3ee",
        default_duration_sec: 60,
    },
    StatusEffectMeta {
        id: StatusEffectId::HeroOfVillage,
        label_ru: "Герой деревни",
        accent: "#4ade80",
        default_duration_sec: 180,
    },
    StatusEffectMeta {
        id: StatusEffectId::Darkness,
        label_ru: "Тьма Хранителя",
        accent: "#2dd4bf",
        default_duration_sec: 15,
    },
];

#[must_use]
#[inline(always)]
pub const fn get_status_effect_meta(id: StatusEffectId) -> &'static StatusEffectMeta {
    match id {
        StatusEffectId::Swiftness => &STATUS_EFFECT_TABLE[0],
        StatusEffectId::Regeneration => &STATUS_EFFECT_TABLE[1],
        StatusEffectId::FireResistance => &STATUS_EFFECT_TABLE[2],
        StatusEffectId::NightVision => &STATUS_EFFECT_TABLE[3],
        StatusEffectId::JumpBoost => &STATUS_EFFECT_TABLE[4],
        StatusEffectId::ConduitPower => &STATUS_EFFECT_TABLE[5],
        StatusEffectId::HeroOfVillage => &STATUS_EFFECT_TABLE[6],
        StatusEffectId::Darkness => &STATUS_EFFECT_TABLE[7],
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EffectCommandTarget {
    Effect(StatusEffectId),
    Clear,
}

#[must_use]
pub fn parse_status_effect_token(raw: Option<&str>) -> Option<EffectCommandTarget> {
    let key = raw?.trim().to_lowercase();
    match key.as_str() {
        "clear" | "none" | "очистить" | "сброс" => Some(EffectCommandTarget::Clear),
        "speed" | "swiftness" | "скорость" | "стремительность" => {
            Some(EffectCommandTarget::Effect(StatusEffectId::Swiftness))
        }
        "regen" | "regeneration" | "регенерация" => {
            Some(EffectCommandTarget::Effect(StatusEffectId::Regeneration))
        }
        "fireres" | "fire_resistance" | "fire" | "огнестойкость" => {
            Some(EffectCommandTarget::Effect(StatusEffectId::FireResistance))
        }
        "nightvision" | "night_vision" | "nv" | "ночное_зрение" | "зрение" => {
            Some(EffectCommandTarget::Effect(StatusEffectId::NightVision))
        }
        "jump" | "jump_boost" | "jumpboost" | "прыгучесть" | "прыжок" => {
            Some(EffectCommandTarget::Effect(StatusEffectId::JumpBoost))
        }
        "conduit" | "conduit_power" | "источник" => {
            Some(EffectCommandTarget::Effect(StatusEffectId::ConduitPower))
        }
        "hero" | "hero_of_village" | "герой" => {
            Some(EffectCommandTarget::Effect(StatusEffectId::HeroOfVillage))
        }
        _ => None,
    }
}

#[must_use]
#[inline]
pub fn clamp_effect_duration(raw: Option<f64>, fallback_sec: u32) -> u32 {
    match raw {
        Some(v) if v.is_finite() => (v.round() as i64).clamp(5, 600) as u32,
        _ => fallback_sec,
    }
}

#[must_use]
#[inline(always)]
pub const fn get_status_effect_accent(id: StatusEffectId) -> &'static str {
    get_status_effect_meta(id).accent
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GameplayEffectModifiers {
    pub speed_multiplier: f64,
    pub jump_multiplier: f64,
    pub night_vision_boost: f64,
    pub fire_immune: bool,
    pub regenerating: bool,
}

#[must_use]
pub fn compute_effect_modifiers(effects: &[ActiveStatusEffect]) -> GameplayEffectModifiers {
    let mut speed_multiplier = 1.0;
    let mut jump_multiplier = 1.0;
    let mut night_vision_boost = 0.0;
    let mut fire_immune = false;
    let mut regenerating = false;

    for eff in effects {
        if eff.remaining_sec <= 0.0 {
            continue;
        }
        match eff.id {
            StatusEffectId::Swiftness => speed_multiplier = 1.38,
            StatusEffectId::JumpBoost => jump_multiplier = 1.36,
            StatusEffectId::NightVision => night_vision_boost = 1.0,
            StatusEffectId::FireResistance => fire_immune = true,
            StatusEffectId::Regeneration => regenerating = true,
            StatusEffectId::ConduitPower
            | StatusEffectId::HeroOfVillage
            | StatusEffectId::Darkness => {}
        }
    }

    GameplayEffectModifiers {
        speed_multiplier,
        jump_multiplier,
        night_vision_boost,
        fire_immune,
        regenerating,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_tokens_and_aggregates_active_modifiers() {
        assert_eq!(
            parse_status_effect_token(Some("Скорость")),
            Some(EffectCommandTarget::Effect(StatusEffectId::Swiftness))
        );
        assert_eq!(parse_status_effect_token(Some("очистить")), Some(EffectCommandTarget::Clear));
        assert_eq!(clamp_effect_duration(Some(9999.0), 60), 600);
        assert_eq!(clamp_effect_duration(Some(1.0), 60), 5);
        assert_eq!(clamp_effect_duration(None, 45), 45);

        let mods = compute_effect_modifiers(&[
            ActiveStatusEffect {
                id: StatusEffectId::Swiftness,
                remaining_sec: 12.0,
                duration_sec: 60.0,
            },
            ActiveStatusEffect {
                id: StatusEffectId::FireResistance,
                remaining_sec: 0.0,
                duration_sec: 90.0,
            },
            ActiveStatusEffect {
                id: StatusEffectId::Regeneration,
                remaining_sec: 5.0,
                duration_sec: 30.0,
            },
        ]);
        assert_eq!(mods.speed_multiplier, 1.38);
        assert!(!mods.fire_immune);
        assert!(mods.regenerating);
    }
}
