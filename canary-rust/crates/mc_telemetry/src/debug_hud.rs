//! Port of `src/game/debugHud.ts`.
//!
//! Chunk-coordinate math, timestamped screenshot naming, 30-entry slash command
//! catalog with Tab-autocomplete, non-mutating command history navigation, and
//! advancement category mapping.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChunkCoords {
    pub cx: i32,
    pub cz: i32,
    pub local_x: u8,
    pub local_z: u8,
}

/// Converts world `(x, z)` into 16×16 chunk indices and local `[0..=15]` offsets.
#[must_use]
#[inline(always)]
pub fn compute_chunk_coords(x: f64, z: f64) -> ChunkCoords {
    let bx = x.floor() as i32;
    let bz = z.floor() as i32;
    ChunkCoords {
        cx: bx.div_euclid(16),
        cz: bz.div_euclid(16),
        local_x: bx.rem_euclid(16) as u8,
        local_z: bz.rem_euclid(16) as u8,
    }
}

/// Formats a timestamped PNG filename for F2 local screenshots.
#[must_use]
pub fn format_screenshot_filename(
    year: u16,
    month: u8,
    day: u8,
    hour: u8,
    minute: u8,
    second: u8,
) -> String {
    format!("minecraft-neon-{year:04}{month:02}{day:02}-{hour:02}{minute:02}{second:02}.png")
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ChatCommandSuggestion {
    pub command: &'static str,
    pub usage: &'static str,
    pub description: &'static str,
}

pub const SLASH_COMMAND_CATALOG: [ChatCommandSuggestion; 30] = [
    ChatCommandSuggestion { command: "/help", usage: "/help", description: "Список всех команд" },
    ChatCommandSuggestion { command: "/seed", usage: "/seed", description: "Показать сид мира" },
    ChatCommandSuggestion { command: "/heal", usage: "/heal", description: "Восстановить здоровье и сытость" },
    ChatCommandSuggestion { command: "/spawn", usage: "/spawn", description: "Вернуться на точку спавна" },
    ChatCommandSuggestion { command: "/day", usage: "/day", description: "Включить день" },
    ChatCommandSuggestion { command: "/night", usage: "/night", description: "Включить ночь" },
    ChatCommandSuggestion { command: "/clear", usage: "/clear", description: "Очистить ленту чата" },
    ChatCommandSuggestion { command: "/tp", usage: "/tp <x> <y> <z>", description: "Телепортация по координатам" },
    ChatCommandSuggestion { command: "/give", usage: "/give <предмет> [кол-во]", description: "Выдать предмет или блок" },
    ChatCommandSuggestion { command: "/time", usage: "/time <dawn|day|sunset|night>", description: "Сменить время суток" },
    ChatCommandSuggestion { command: "/weather", usage: "/weather <clear|rain|snow>", description: "Сменить погоду" },
    ChatCommandSuggestion { command: "/gamemode", usage: "/gamemode <survival|creative>", description: "Переключить режим игры" },
    ChatCommandSuggestion { command: "/difficulty", usage: "/difficulty <peaceful|easy|normal|hard>", description: "Изменить сложность мира" },
    ChatCommandSuggestion { command: "/gamerule", usage: "/gamerule <правило> [true|false]", description: "Настроить правила мира" },
    ChatCommandSuggestion { command: "/effect", usage: "/effect <speed|regen|fireres|nightvision|jump|clear> [сек]", description: "Выдать или снять эффект статуса" },
    ChatCommandSuggestion { command: "/build", usage: "/build <house|tower|bridge|portal|farm|castle|lighthouse|mansion|pagoda|observatory>", description: "Построить готовую 3D-структуру перед собой" },
    ChatCommandSuggestion { command: "/fill", usage: "/fill <блок> [радиус]", description: "Залить площадку или расчистить (air) вокруг игрока" },
    ChatCommandSuggestion { command: "/sphere", usage: "/sphere <блок> [радиус] [hollow]", description: "Создать сплошную или полую воксельную сферу/купол" },
    ChatCommandSuggestion { command: "/pyramid", usage: "/pyramid <блок> [радиус] [hollow]", description: "Возвести ступенчатую пирамиду перед игроком" },
    ChatCommandSuggestion { command: "/shader", usage: "/shader <off|standard|vibrant|neo>", description: "Переключить шейдерный профиль в реальном времени" },
    ChatCommandSuggestion { command: "/grade", usage: "/grade <neo|golden|nordic|retro>", description: "Переключить кинематографический LUT-фильтр мира" },
    ChatCommandSuggestion { command: "/kit", usage: "/kit <miner|builder|knight|redstone>", description: "Выдать готовый набор предметов" },
    ChatCommandSuggestion { command: "/worldinfo", usage: "/worldinfo", description: "Показать сводку мира (сид, тип, сложность, правила)" },
    ChatCommandSuggestion { command: "/undo", usage: "/undo", description: "Отменить последнюю постройку / терраформинг" },
    ChatCommandSuggestion { command: "/xp", usage: "/xp <уровни>", description: "Добавить уровни опыта (XP)" },
    ChatCommandSuggestion { command: "/summon", usage: "/summon <моб>", description: "Призвать моба перед собой" },
    ChatCommandSuggestion { command: "/raid", usage: "/raid", description: "Начать рейд разбойников" },
    ChatCommandSuggestion { command: "/dim", usage: "/dim <overworld|nether|end>", description: "Перейти в измерение" },
    ChatCommandSuggestion { command: "/waypoint", usage: "/waypoint <название>", description: "Сохранить метку на карте" },
    ChatCommandSuggestion { command: "/locate", usage: "/locate", description: "Координаты ближайших структур" },
];

#[must_use]
pub fn get_chat_autocomplete_suggestions(
    input: &str,
    limit: usize,
) -> Vec<&'static ChatCommandSuggestion> {
    let trimmed = input.trim_start();
    if !trimmed.starts_with('/') {
        return Vec::new();
    }
    let token = trimmed.split_whitespace().next().unwrap_or("").to_lowercase();
    if token == "/" {
        return SLASH_COMMAND_CATALOG.iter().take(limit).collect();
    }
    let prefix: Vec<_> = SLASH_COMMAND_CATALOG
        .iter()
        .filter(|item| item.command.starts_with(&token))
        .take(limit)
        .collect();
    if !prefix.is_empty() {
        return prefix;
    }
    let needle = &token[1..];
    SLASH_COMMAND_CATALOG
        .iter()
        .filter(|item| {
            item.command.contains(needle) || item.description.to_lowercase().contains(needle)
        })
        .take(limit)
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HistoryDirection {
    Up,
    Down,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HistoryNavigationResult {
    pub cursor: i32,
    pub value: String,
}

#[must_use]
pub fn navigate_command_history(
    history: &[String],
    cursor: i32,
    direction: HistoryDirection,
    draft: &str,
) -> HistoryNavigationResult {
    if history.is_empty() {
        return HistoryNavigationResult {
            cursor: -1,
            value: draft.to_owned(),
        };
    }
    match direction {
        HistoryDirection::Up => {
            let next_cursor = (cursor + 1).min((history.len() - 1) as i32);
            HistoryNavigationResult {
                cursor: next_cursor,
                value: history[history.len() - 1 - (next_cursor as usize)].clone(),
            }
        }
        HistoryDirection::Down => {
            if cursor <= 0 {
                return HistoryNavigationResult {
                    cursor: -1,
                    value: draft.to_owned(),
                };
            }
            let next_cursor = cursor - 1;
            HistoryNavigationResult {
                cursor: next_cursor,
                value: history[history.len() - 1 - (next_cursor as usize)].clone(),
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AdvancementCategoryId {
    All,
    Basics,
    Adventure,
    Dimensions,
    Engineering,
}

#[must_use]
pub fn get_advancement_category(id: &str) -> AdvancementCategoryId {
    match id {
        "getting_wood" | "stone_age" | "benchmarking" | "hot_topic" | "sweet_dreams"
        | "diamonds" | "master_builder" | "netherite_age" => AdvancementCategoryId::Basics,
        "enter_nether" | "nether_slayer" | "beaconator" | "enter_end" | "free_the_end"
        | "sky_is_the_limit" => AdvancementCategoryId::Dimensions,
        "demolitionist" | "iron_rails" | "redstone_engineer" | "hydrodynamics"
        | "redstone_master" => AdvancementCategoryId::Engineering,
        _ => AdvancementCategoryId::Adventure,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunk_coords_autocomplete_and_history_work() {
        assert_eq!(
            compute_chunk_coords(-1.2, 16.5),
            ChunkCoords { cx: -1, cz: 1, local_x: 14, local_z: 0 }
        );
        assert_eq!(format_screenshot_filename(2026, 12, 15, 9, 5, 3), "minecraft-neon-20261215-090503.png");
        let sugg = get_chat_autocomplete_suggestions("/sh", 5);
        assert_eq!(sugg[0].command, "/shader");
        let h = vec!["/day".into(), "/heal".into()];
        let nav = navigate_command_history(&h, -1, HistoryDirection::Up, "");
        assert_eq!(nav.value, "/heal");
        assert_eq!(get_advancement_category("redstone_master"), AdvancementCategoryId::Engineering);
    }
}
