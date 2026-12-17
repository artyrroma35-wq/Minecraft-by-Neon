//! Port of `src/game/gamerules.ts`.
//!
//! World gamerules state, Russian/English command aliases, boolean parsing,
//! and F3 non-default rule summaries.

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum GameRuleId {
    KeepInventory,
    DoDaylightCycle,
    DoWeatherCycle,
    DoMobSpawning,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GameRulesState {
    pub keep_inventory: bool,
    pub do_daylight_cycle: bool,
    pub do_weather_cycle: bool,
    pub do_mob_spawning: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GameRuleMeta {
    pub id: GameRuleId,
    pub label_ru: &'static str,
    pub short_ru: &'static str,
    pub description_ru: &'static str,
    pub default_value: bool,
}

pub const GAME_RULE_ORDER: [GameRuleId; 4] = [
    GameRuleId::KeepInventory,
    GameRuleId::DoDaylightCycle,
    GameRuleId::DoWeatherCycle,
    GameRuleId::DoMobSpawning,
];

pub const DEFAULT_GAME_RULES: GameRulesState = GameRulesState {
    keep_inventory: false,
    do_daylight_cycle: true,
    do_weather_cycle: true,
    do_mob_spawning: true,
};

impl Default for GameRulesState {
    fn default() -> Self {
        DEFAULT_GAME_RULES
    }
}

impl GameRulesState {
    #[must_use]
    pub const fn get(&self, id: GameRuleId) -> bool {
        match id {
            GameRuleId::KeepInventory => self.keep_inventory,
            GameRuleId::DoDaylightCycle => self.do_daylight_cycle,
            GameRuleId::DoWeatherCycle => self.do_weather_cycle,
            GameRuleId::DoMobSpawning => self.do_mob_spawning,
        }
    }

    pub const fn set(&mut self, id: GameRuleId, value: bool) {
        match id {
            GameRuleId::KeepInventory => self.keep_inventory = value,
            GameRuleId::DoDaylightCycle => self.do_daylight_cycle = value,
            GameRuleId::DoWeatherCycle => self.do_weather_cycle = value,
            GameRuleId::DoMobSpawning => self.do_mob_spawning = value,
        }
    }
}

pub const GAME_RULE_META_KEEP_INVENTORY: GameRuleMeta = GameRuleMeta {
    id: GameRuleId::KeepInventory,
    label_ru: "Сохранять инвентарь",
    short_ru: "Инвентарь",
    description_ru: "После смерти предметы, броня и опыт остаются у игрока.",
    default_value: false,
};

pub const GAME_RULE_META_DAYLIGHT: GameRuleMeta = GameRuleMeta {
    id: GameRuleId::DoDaylightCycle,
    label_ru: "Смена дня и ночи",
    short_ru: "Цикл дня",
    description_ru: "Автоматическое движение солнца, луны и счётчика дней.",
    default_value: true,
};

pub const GAME_RULE_META_WEATHER: GameRuleMeta = GameRuleMeta {
    id: GameRuleId::DoWeatherCycle,
    label_ru: "Смена погоды",
    short_ru: "Погода",
    description_ru: "Естественная смена ясной погоды, дождя и снегопада.",
    default_value: true,
};

pub const GAME_RULE_META_MOBS: GameRuleMeta = GameRuleMeta {
    id: GameRuleId::DoMobSpawning,
    label_ru: "Спавн мобов",
    short_ru: "Мобы",
    description_ru: "Естественное появление ночных монстров и эндерменов.",
    default_value: true,
};

#[must_use]
pub const fn get_game_rule_meta(id: GameRuleId) -> &'static GameRuleMeta {
    match id {
        GameRuleId::KeepInventory => &GAME_RULE_META_KEEP_INVENTORY,
        GameRuleId::DoDaylightCycle => &GAME_RULE_META_DAYLIGHT,
        GameRuleId::DoWeatherCycle => &GAME_RULE_META_WEATHER,
        GameRuleId::DoMobSpawning => &GAME_RULE_META_MOBS,
    }
}

#[derive(Debug, Clone, Copy, Default)]
pub struct PartialGameRules {
    pub keep_inventory: Option<bool>,
    pub do_daylight_cycle: Option<bool>,
    pub do_weather_cycle: Option<bool>,
    pub do_mob_spawning: Option<bool>,
}

#[must_use]
pub const fn create_default_game_rules() -> GameRulesState {
    DEFAULT_GAME_RULES
}

#[must_use]
pub fn normalize_game_rules(raw: Option<PartialGameRules>) -> GameRulesState {
    let mut base = create_default_game_rules();
    if let Some(r) = raw {
        if let Some(v) = r.keep_inventory {
            base.keep_inventory = v;
        }
        if let Some(v) = r.do_daylight_cycle {
            base.do_daylight_cycle = v;
        }
        if let Some(v) = r.do_weather_cycle {
            base.do_weather_cycle = v;
        }
        if let Some(v) = r.do_mob_spawning {
            base.do_mob_spawning = v;
        }
    }
    base
}

#[must_use]
pub fn parse_game_rule_name(token: Option<&str>) -> Option<GameRuleId> {
    let cleaned: String = token?
        .trim()
        .to_lowercase()
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .collect();
    match cleaned.as_str() {
        "keepinventory" | "keep_inventory" | "инвентарь" | "сохранениеинвентаря" => {
            Some(GameRuleId::KeepInventory)
        }
        "dodaylightcycle" | "daylightcycle" | "daylight" | "циклдня" | "время" => {
            Some(GameRuleId::DoDaylightCycle)
        }
        "doweathercycle" | "weathercycle" | "weather" | "погода" => {
            Some(GameRuleId::DoWeatherCycle)
        }
        "domobspawning" | "mobspawning" | "mobs" | "мобы" | "спавнмобов" => {
            Some(GameRuleId::DoMobSpawning)
        }
        _ => None,
    }
}

#[must_use]
pub fn parse_game_rule_bool(token: Option<&str>) -> Option<bool> {
    match token?.trim().to_lowercase().as_str() {
        "true" | "1" | "on" | "вкл" | "да" => Some(true),
        "false" | "0" | "off" | "выкл" | "нет" => Some(false),
        _ => None,
    }
}

/// Returns compact Russian labels for any gamerules modified from their defaults.
#[must_use]
pub fn list_non_default_game_rules(rules: GameRulesState) -> Vec<String> {
    let mut out = Vec::new();
    for id in GAME_RULE_ORDER {
        let meta = get_game_rule_meta(id);
        let val = rules.get(id);
        if val != meta.default_value {
            out.push(format!("{}: {}", meta.short_ru, if val { "ВКЛ" } else { "ВЫКЛ" }));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_aliases_and_lists_non_defaults() {
        assert_eq!(parse_game_rule_name(Some("keep-inventory")), Some(GameRuleId::KeepInventory));
        assert_eq!(parse_game_rule_name(Some("Погода")), Some(GameRuleId::DoWeatherCycle));
        assert_eq!(parse_game_rule_bool(Some("вкл")), Some(true));
        assert_eq!(parse_game_rule_bool(Some("нет")), Some(false));

        let mut rules = create_default_game_rules();
        assert!(list_non_default_game_rules(rules).is_empty());
        rules.keep_inventory = true;
        rules.do_mob_spawning = false;
        assert_eq!(
            list_non_default_game_rules(rules),
            vec!["Инвентарь: ВКЛ", "Мобы: ВЫКЛ"]
        );
    }
}
