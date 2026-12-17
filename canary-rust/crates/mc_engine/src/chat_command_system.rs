//! Pure Rust slash-command dispatcher and localized Russian feedback generator
//! for chat commands (`/help`, `/seed`, `/heal`, `/spawn`, `/tp`, `/give`, `/time`,
//! `/weather`, `/gamemode`, `/difficulty`, `/gamerule`, `/effect`, `/shader`, `/grade`,
//! `/kit`, `/xp`, `/summon`, `/raid`, `/dim`, `/waypoint`, `/clear`, `/undo`).
//! Ported 1:1 from `src/engine/systems/chatCommandSystem.ts`.

use mc_gameplay::block_id::{BlockId, item_name_ru};
use mc_gameplay::difficulty::{DifficultyId, get_difficulty_config};
use mc_gameplay::gamerules::{GameRuleId, get_game_rule_meta, parse_game_rule_name};
use mc_gameplay::kits::{StarterKitId, get_starter_kit, parse_starter_kit_id};
use mc_gameplay::status_effects::{
    EffectCommandTarget, StatusEffectId, get_status_effect_meta, parse_status_effect_token,
};
use mc_math::shader_pack::ShaderMode;
use mc_math::waypoint_nav::DimensionId;
use mc_simulation::neo_remaster::{ColorGradeId, get_color_grade_config, parse_color_grade_token};
use mc_simulation::weather_sim::WeatherType;
use mc_telemetry::i18n::{t_item_name, t_mob};

pub const SUMMONABLE_MOBS: [&str; 21] = [
    "pig",
    "sheep",
    "cow",
    "chicken",
    "wolf",
    "horse",
    "villager",
    "zombie",
    "skeleton",
    "creeper",
    "spider",
    "blaze",
    "wither_boss",
    "enderman",
    "warden",
    "dolphin",
    "guardian",
    "piglin",
    "pillager",
    "evoker",
    "ravager",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TimeOfDayPreset {
    Dawn,
    Day,
    Sunset,
    Night,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GameMode {
    Survival,
    Creative,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ChatCommandAction {
    BroadcastChat(String),
    SystemNotice(String),
    ClearChat,
    HealPlayer,
    TeleportSpawn,
    Teleport { x: i32, y: i32, z: i32 },
    GiveItem { item_id: BlockId, count: u16 },
    SetTime(TimeOfDayPreset),
    SetWeather(WeatherType),
    SetGameMode(GameMode),
    SetDifficulty(DifficultyId),
    SetGameRule { rule: GameRuleId, value: bool },
    ApplyEffect { effect: Option<StatusEffectId>, duration_sec: u32 },
    SetShaderMode(ShaderMode),
    SetColorGrade(ColorGradeId),
    GrantKit(StarterKitId),
    GrantXp(u32),
    SummonMob(&'static str),
    StartRaid,
    TravelDimension(DimensionId),
    AddWaypoint(String),
    UndoLastBuild,
}

#[derive(Debug, Clone, Default)]
pub struct ChatCommandSystem;

impl ChatCommandSystem {
    #[must_use]
    pub fn execute(&self, raw: &str, seed: &str) -> Vec<ChatCommandAction> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return Vec::new();
        }
        if !trimmed.starts_with('/') {
            return vec![ChatCommandAction::BroadcastChat(trimmed.to_string())];
        }

        let mut parts = trimmed[1..].split_whitespace();
        let cmd = parts.next().unwrap_or("").to_ascii_lowercase();
        let args: Vec<&str> = parts.collect();

        match cmd.as_str() {
            "help" => vec![ChatCommandAction::SystemNotice(
                "Команды: /build | /fill | /sphere | /pyramid | /shader | /grade | /undo | /kit | /worldinfo | /effect | /xp | /gamerule | /difficulty | /gamemode | /tp | /give | /time | /weather | /dim | /waypoint | /locate | /heal | /seed | /spawn | /clear".to_string(),
            )],
            "seed" => vec![ChatCommandAction::SystemNotice(format!("Сид мира: {seed}"))],
            "heal" => vec![
                ChatCommandAction::HealPlayer,
                ChatCommandAction::SystemNotice(
                    "Здоровье, сытость и кислород полностью восстановлены.".to_string(),
                ),
            ],
            "spawn" => vec![
                ChatCommandAction::TeleportSpawn,
                ChatCommandAction::SystemNotice("Телепортация на точку спавна.".to_string()),
            ],
            "clear" => vec![
                ChatCommandAction::ClearChat,
                ChatCommandAction::SystemNotice("Чат очищен.".to_string()),
            ],
            "day" => vec![
                ChatCommandAction::SetTime(TimeOfDayPreset::Day),
                ChatCommandAction::SystemNotice("Время изменено: День".to_string()),
            ],
            "night" => vec![
                ChatCommandAction::SetTime(TimeOfDayPreset::Night),
                ChatCommandAction::SystemNotice("Время изменено: Ночь".to_string()),
            ],
            "tp" => {
                if args.len() >= 3
                    && let (Ok(x), Ok(y), Ok(z)) = (
                        args[0].parse::<i32>(),
                        args[1].parse::<i32>(),
                        args[2].parse::<i32>(),
                    )
                {
                    vec![
                        ChatCommandAction::Teleport { x, y, z },
                        ChatCommandAction::SystemNotice(format!("Телепортация в {x}, {y}, {z}")),
                    ]
                } else {
                    vec![ChatCommandAction::SystemNotice(
                        "Ошибка: использование /tp <x> <y> <z>".to_string(),
                    )]
                }
            }
            "give" => {
                if let Some(raw_id) = args.first()
                    && let Ok(id_num) = raw_id.parse::<u16>()
                {
                    let count = args
                        .get(1)
                        .and_then(|s| s.parse::<u16>().ok())
                        .unwrap_or(1)
                        .clamp(1, 64);
                    let item_id = BlockId(id_num);
                    vec![
                        ChatCommandAction::GiveItem { item_id, count },
                        ChatCommandAction::SystemNotice(format!(
                            "Выдано: {count}× {}",
                            t_item_name(item_id.0).unwrap_or_else(|| item_name_ru(item_id))
                        )),
                    ]
                } else {
                    vec![ChatCommandAction::SystemNotice(
                        "Ошибка: использование /give <id> [кол-во]".to_string(),
                    )]
                }
            }
            "time" => {
                let preset = match args.first().map(|s| s.to_ascii_lowercase()).as_deref() {
                    Some("dawn") => TimeOfDayPreset::Dawn,
                    Some("sunset") => TimeOfDayPreset::Sunset,
                    Some("night") => TimeOfDayPreset::Night,
                    _ => TimeOfDayPreset::Day,
                };
                let ru = match preset {
                    TimeOfDayPreset::Dawn => "Рассвет",
                    TimeOfDayPreset::Day => "День",
                    TimeOfDayPreset::Sunset => "Закат",
                    TimeOfDayPreset::Night => "Ночь",
                };
                vec![
                    ChatCommandAction::SetTime(preset),
                    ChatCommandAction::SystemNotice(format!("Время изменено: {ru}")),
                ]
            }
            "weather" => {
                let weather = match args.first().map(|s| s.to_ascii_lowercase()).as_deref() {
                    Some("rain") => WeatherType::Rain,
                    Some("snow") => WeatherType::Snow,
                    _ => WeatherType::Clear,
                };
                let ru = match weather {
                    WeatherType::Rain => "Дождь",
                    WeatherType::Snow => "Снег",
                    WeatherType::Clear => "Ясно",
                };
                vec![
                    ChatCommandAction::SetWeather(weather),
                    ChatCommandAction::SystemNotice(format!("Погода изменена: {ru}")),
                ]
            }
            "gamemode" | "gm" => {
                let mode = match args.first().map(|s| s.to_ascii_lowercase()).as_deref() {
                    Some("creative" | "c" | "1") => GameMode::Creative,
                    _ => GameMode::Survival,
                };
                let ru = if mode == GameMode::Creative {
                    "Творческий"
                } else {
                    "Выживание"
                };
                vec![
                    ChatCommandAction::SetGameMode(mode),
                    ChatCommandAction::SystemNotice(format!("Режим игры: {ru}")),
                ]
            }
            "difficulty" => {
                let diff = match args.first().map(|s| s.to_ascii_lowercase()).as_deref() {
                    Some("peaceful" | "0") => DifficultyId::Peaceful,
                    Some("easy" | "1") => DifficultyId::Easy,
                    Some("hard" | "3") => DifficultyId::Hard,
                    _ => DifficultyId::Normal,
                };
                let cfg = get_difficulty_config(diff);
                vec![
                    ChatCommandAction::SetDifficulty(diff),
                    ChatCommandAction::SystemNotice(format!("Сложность мира: {}", cfg.label_ru)),
                ]
            }
            "gamerule" => {
                if let Some(r) = parse_game_rule_name(args.first().copied()) {
                    let meta = get_game_rule_meta(r);
                    let val = args
                        .get(1)
                        .map(|v| matches!(v.to_ascii_lowercase().as_str(), "true" | "1" | "on"))
                        .unwrap_or(meta.default_value);
                    vec![
                        ChatCommandAction::SetGameRule { rule: r, value: val },
                        ChatCommandAction::SystemNotice(format!(
                            "Правило {} ({}): {}",
                            meta.short_ru,
                            meta.label_ru,
                            if val { "ВКЛ" } else { "ВЫКЛ" }
                        )),
                    ]
                } else {
                    vec![ChatCommandAction::SystemNotice(
                        "Ошибка: неизвестное правило игры.".to_string(),
                    )]
                }
            }
            "effect" => match parse_status_effect_token(args.first().copied()) {
                Some(EffectCommandTarget::Clear) => vec![
                    ChatCommandAction::ApplyEffect {
                        effect: None,
                        duration_sec: 0,
                    },
                    ChatCommandAction::SystemNotice(
                        "Все активные эффекты статуса сняты.".to_string(),
                    ),
                ],
                Some(EffectCommandTarget::Effect(e)) => {
                    let meta = get_status_effect_meta(e);
                    let dur = args
                        .get(1)
                        .and_then(|s| s.parse::<u32>().ok())
                        .unwrap_or(meta.default_duration_sec)
                        .clamp(5, 600);
                    vec![
                        ChatCommandAction::ApplyEffect {
                            effect: Some(e),
                            duration_sec: dur,
                        },
                        ChatCommandAction::SystemNotice(format!(
                            "Эффект «{}» выдан на {dur}с.",
                            meta.label_ru
                        )),
                    ]
                }
                None => vec![ChatCommandAction::SystemNotice(
                    "Ошибка: неизвестный эффект статуса.".to_string(),
                )],
            },
            "shader" => {
                let mode = match args.first().map(|s| s.to_ascii_lowercase()).as_deref() {
                    Some("off") => ShaderMode::Off,
                    Some("standard" | "bsl") => ShaderMode::Standard,
                    Some("vibrant") => ShaderMode::Vibrant,
                    Some("v2") => ShaderMode::V2,
                    _ => ShaderMode::Neo,
                };
                let label = match mode {
                    ShaderMode::Neo => "Шейдеры Neo 2.0",
                    ShaderMode::Vibrant => "Шейдеры+ (Vibrant)",
                    ShaderMode::Standard => "BSL (Стандарт)",
                    ShaderMode::V2 => "Graphics V2 Ultra",
                    ShaderMode::Off => "Выключены",
                };
                vec![
                    ChatCommandAction::SetShaderMode(mode),
                    ChatCommandAction::SystemNotice(format!("Шейдерный движок: {label}")),
                ]
            }
            "grade" => {
                let grade = args
                    .first()
                    .and_then(|s| parse_color_grade_token(s))
                    .unwrap_or(ColorGradeId::Neo);
                let cfg = get_color_grade_config(grade);
                vec![
                    ChatCommandAction::SetColorGrade(grade),
                    ChatCommandAction::SystemNotice(format!(
                        "Кинематографический LUT-фильтр: {}",
                        cfg.label_ru
                    )),
                ]
            }
            "kit" => {
                let kit_id = args
                    .first()
                    .and_then(|s| parse_starter_kit_id(s))
                    .unwrap_or(StarterKitId::Miner);
                let kit = get_starter_kit(kit_id);
                vec![
                    ChatCommandAction::GrantKit(kit_id),
                    ChatCommandAction::SystemNotice(format!(
                        "Выдан {} ({} позиций добавлено в инвентарь).",
                        kit.label_ru,
                        kit.items.len()
                    )),
                ]
            }
            "xp" => {
                let levels = args
                    .first()
                    .and_then(|s| s.parse::<u32>().ok())
                    .unwrap_or(5)
                    .clamp(1, 100);
                vec![
                    ChatCommandAction::GrantXp(levels),
                    ChatCommandAction::SystemNotice(format!("Добавлено опыта: +{levels} ур.")),
                ]
            }
            "summon" => {
                let query = args.first().map(|s| s.to_ascii_lowercase()).unwrap_or_default();
                if let Some(&kind) = SUMMONABLE_MOBS
                    .iter()
                    .find(|&&k| k == query || (!query.is_empty() && k.contains(&query)))
                {
                    vec![
                        ChatCommandAction::SummonMob(kind),
                        ChatCommandAction::SystemNotice(format!("Призван моб: {}", t_mob(kind))),
                    ]
                } else {
                    vec![ChatCommandAction::SystemNotice(format!(
                        "Неизвестный моб: {query}"
                    ))]
                }
            }
            "raid" => vec![ChatCommandAction::StartRaid],
            "dim" => {
                let dim = match args.first().map(|s| s.to_ascii_lowercase()).as_deref() {
                    Some("nether") => DimensionId::Nether,
                    Some("end") => DimensionId::TheEnd,
                    _ => DimensionId::Overworld,
                };
                let ru = match dim {
                    DimensionId::Nether => "Незер",
                    DimensionId::TheEnd => "Энд",
                    DimensionId::Overworld => "Обычный мир",
                };
                vec![
                    ChatCommandAction::TravelDimension(dim),
                    ChatCommandAction::SystemNotice(format!("Переход в измерение: {ru}")),
                ]
            }
            "waypoint" => {
                let name = if args.is_empty() {
                    "Метка".to_string()
                } else {
                    args.join(" ")
                };
                vec![
                    ChatCommandAction::AddWaypoint(name.clone()),
                    ChatCommandAction::SystemNotice(format!("Сохранена метка «{name}»")),
                ]
            }
            "undo" => vec![ChatCommandAction::UndoLastBuild],
            _ => vec![ChatCommandAction::SystemNotice(format!(
                "Ошибка: неизвестная команда /{cmd}"
            ))],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_slash_commands_and_chat_messages() {
        let sys = ChatCommandSystem;
        let tp = sys.execute("/tp 10 25 -8", "SEED");
        assert!(matches!(
            tp[0],
            ChatCommandAction::Teleport { x: 10, y: 25, z: -8 }
        ));

        let chat = sys.execute("Привет мир!", "SEED");
        assert_eq!(
            chat,
            vec![ChatCommandAction::BroadcastChat("Привет мир!".to_string())]
        );
    }
}
