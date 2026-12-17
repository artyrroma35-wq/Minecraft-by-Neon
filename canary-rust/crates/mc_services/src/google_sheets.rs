//! Pure Rust port of `src/services/googleSheets.ts` — Google Sheets A1 range quoting,
//! spreadsheet ID parsing, stats/inventory/waypoint row serialization & import parsing.

use std::collections::BTreeMap;

use crate::cloud_saves_validation::{is_valid_hex_color, GameMode, WorldDimension};
use mc_telemetry::i18n::{t_biome, t_dimension, t_item_name};

pub const SHEETS_API_BASE: &str = "https://sheets.googleapis.com/v4/spreadsheets";
pub const DRIVE_API_BASE: &str = "https://www.googleapis.com/drive/v3";

pub const STATS_SHEET_TITLE: &str = "Статистика";
pub const INVENTORY_SHEET_TITLE: &str = "Инвентарь";
pub const WAYPOINTS_SHEET_TITLE: &str = "Метки";

pub const STATS_HEADERS: [&str; 12] = [
    "Дата",
    "Сид",
    "Режим",
    "Измерение",
    "День",
    "Биом",
    "Координаты (X, Y, Z)",
    "Добыто блоков",
    "Поставлено блоков",
    "Побеждено мобов",
    "Уровень XP",
    "Достижения",
];

pub const INVENTORY_HEADERS: [&str; 6] = [
    "Слот",
    "Предмет",
    "ID блока",
    "Количество",
    "Прочность",
    "Зачарования",
];

pub const WAYPOINTS_HEADERS: [&str; 6] = [
    "Название",
    "X",
    "Y",
    "Z",
    "Измерение",
    "Цвет",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SheetCell {
    Text(String),
    Int(i64),
}

#[derive(Debug, Clone, PartialEq)]
pub struct SheetWorldStatsInput {
    pub seed: String,
    pub mode: GameMode,
    pub dimension: WorldDimension,
    pub day_count: u32,
    pub biome: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub blocks_mined: u64,
    pub blocks_placed: u64,
    pub mobs_defeated: u64,
    pub xp_level: u32,
    pub advancements_unlocked: u32,
    pub advancements_total: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SheetInventorySlotLike {
    pub id: u16,
    pub count: u32,
    pub durability: Option<u32>,
    pub max_durability: Option<u32>,
    pub custom_name: Option<String>,
    pub enchantments: BTreeMap<String, u32>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SheetWaypoint {
    pub id: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub dimension: WorldDimension,
    pub color: String,
}

/// Safely wraps any Google Sheets tab name in single quotes for A1 notation.
#[must_use]
pub fn quote_sheet_title(sheet_title: &str) -> String {
    format!("'{}'", sheet_title.replace('\'', "''"))
}

/// Builds a valid A1 range string without hardcoding `Sheet1`.
#[must_use]
pub fn build_a1_range(sheet_title: &str, cell_range: &str) -> String {
    format!("{}!{cell_range}", quote_sheet_title(sheet_title))
}

/// Extracts a Google Spreadsheet ID from either a full `docs.google.com` URL or a raw ID.
#[must_use]
pub fn parse_spreadsheet_id_from_input(raw_input: &str) -> Option<String> {
    let trimmed = raw_input.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(pos) = trimmed.find("/spreadsheets/d/") {
        let rest = &trimmed[pos + "/spreadsheets/d/".len()..];
        let id: String = rest
            .chars()
            .take_while(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .collect();
        if id.len() >= 10 {
            return Some(id);
        }
    }
    if trimmed.len() >= 16
        && trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Some(trimmed.to_string());
    }
    None
}

/// Serializes current Minecraft session statistics into a single Google Sheets row.
#[must_use]
pub fn build_world_stats_row(stats: &SheetWorldStatsInput, timestamp_iso: &str) -> Vec<SheetCell> {
    let date_str: String = timestamp_iso.replace('T', " ").chars().take(19).collect();
    let mode_label = match stats.mode {
        GameMode::Creative => "Творчество",
        GameMode::Survival => "Выживание",
    };
    let coords = format!(
        "{}, {}, {}",
        stats.x.round() as i64,
        stats.y.round() as i64,
        stats.z.round() as i64
    );
    vec![
        SheetCell::Text(date_str),
        SheetCell::Text(stats.seed.clone()),
        SheetCell::Text(mode_label.to_string()),
        SheetCell::Text(t_dimension(stats.dimension.as_str()).to_string()),
        SheetCell::Int(stats.day_count as i64),
        SheetCell::Text(t_biome(&stats.biome).to_string()),
        SheetCell::Text(coords),
        SheetCell::Int(stats.blocks_mined as i64),
        SheetCell::Int(stats.blocks_placed as i64),
        SheetCell::Int(stats.mobs_defeated as i64),
        SheetCell::Int(stats.xp_level as i64),
        SheetCell::Text(format!("{}/{}", stats.advancements_unlocked, stats.advancements_total)),
    ]
}

/// Serializes non-empty player inventory slots (plus optional offhand) into Google Sheets rows.
#[must_use]
pub fn build_inventory_rows(
    inventory: &[Option<SheetInventorySlotLike>],
    offhand: Option<&SheetInventorySlotLike>,
) -> Vec<Vec<SheetCell>> {
    let mut rows = vec![
        INVENTORY_HEADERS
            .iter()
            .map(|h| SheetCell::Text((*h).to_string()))
            .collect(),
    ];

    let push_slot = |rows: &mut Vec<Vec<SheetCell>>, label: String, slot: &SheetInventorySlotLike| {
        let base_name = t_item_name(slot.id)
            .unwrap_or_else(|| mc_gameplay::block_id::item_name_ru(mc_gameplay::block_id::BlockId(slot.id)));
        let name = match slot.custom_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(custom) => format!("{custom} ({base_name})"),
            None => base_name.to_string(),
        };
        let durability_text = match (slot.durability, slot.max_durability) {
            (Some(d), Some(m)) if m > 0 => format!("{d}/{m}"),
            _ => "—".to_string(),
        };
        let ench_list: Vec<String> = slot
            .enchantments
            .iter()
            .filter(|(_, lvl)| **lvl > 0)
            .map(|(k, v)| format!("{k} {v}"))
            .collect();
        let ench_text = if ench_list.is_empty() {
            "—".to_string()
        } else {
            ench_list.join(", ")
        };
        rows.push(vec![
            SheetCell::Text(label),
            SheetCell::Text(name),
            SheetCell::Int(slot.id as i64),
            SheetCell::Int(slot.count as i64),
            SheetCell::Text(durability_text),
            SheetCell::Text(ench_text),
        ]);
    };

    if let Some(oh) = offhand
        && oh.count > 0
    {
        push_slot(&mut rows, "Левая рука".to_string(), oh);
    }

    for (idx, maybe_slot) in inventory.iter().enumerate() {
        let Some(slot) = maybe_slot else { continue };
        if slot.count == 0 {
            continue;
        }
        let label = if idx < 9 {
            format!("Хотбар #{}", idx + 1)
        } else {
            format!("Рюкзак #{}", idx - 8)
        };
        push_slot(&mut rows, label, slot);
    }
    rows
}

/// Serializes world waypoints into Google Sheets rows with headers.
#[must_use]
pub fn build_waypoints_rows(waypoints: &[SheetWaypoint]) -> Vec<Vec<SheetCell>> {
    let mut rows = vec![
        WAYPOINTS_HEADERS
            .iter()
            .map(|h| SheetCell::Text((*h).to_string()))
            .collect(),
    ];
    for wp in waypoints {
        rows.push(vec![
            SheetCell::Text(wp.name.clone()),
            SheetCell::Int(wp.x as i64),
            SheetCell::Int(wp.y as i64),
            SheetCell::Int(wp.z as i64),
            SheetCell::Text(wp.dimension.as_str().to_string()),
            SheetCell::Text(wp.color.clone()),
        ]);
    }
    rows
}

fn normalize_dimension_ru(raw: &str) -> WorldDimension {
    match raw.trim().to_lowercase().as_str() {
        "nether" | "незер" | "ад" => WorldDimension::Nether,
        "end" | "энд" | "край" => WorldDimension::End,
        _ => WorldDimension::Overworld,
    }
}

/// Parses waypoint rows downloaded from a Google Sheet (tolerates header row & Russian dimension names).
#[must_use]
pub fn parse_waypoints_from_sheet_rows(rows: &[Vec<String>], now_ms: u64) -> Vec<SheetWaypoint> {
    let mut parsed = Vec::new();
    for (i, row) in rows.iter().enumerate() {
        if row.len() < 4 {
            continue;
        }
        let raw_name = row[0].trim();
        let Ok(x) = row[1].trim().parse::<f64>() else {
            continue;
        };
        let Ok(y) = row[2].trim().parse::<f64>() else {
            continue;
        };
        let Ok(z) = row[3].trim().parse::<f64>() else {
            continue;
        };
        if raw_name.is_empty() || !x.is_finite() || !y.is_finite() || !z.is_finite() {
            continue;
        }
        let clean_name: String = raw_name.chars().take(24).collect();
        let dimension = row
            .get(4)
            .map(|s| normalize_dimension_ru(s))
            .unwrap_or(WorldDimension::Overworld);
        let raw_color = row.get(5).map(|s| s.trim()).unwrap_or("");
        let color = if is_valid_hex_color(raw_color) {
            raw_color.to_string()
        } else {
            "#38bdf8".to_string()
        };
        let rx = (x.round() as i32).clamp(-10_000, 10_000);
        let ry = (y.round() as i32).clamp(1, 255);
        let rz = (z.round() as i32).clamp(-10_000, 10_000);
        parsed.push(SheetWaypoint {
            id: format!("sheet_{now_ms}_{i}_{rx}_{rz}"),
            name: clean_name,
            x: rx,
            y: ry,
            z: rz,
            dimension,
            color,
        });
    }
    parsed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_titles_and_parses_spreadsheet_ids() {
        assert_eq!(build_a1_range("Steve's Base", "A1:F10"), "'Steve''s Base'!A1:F10");
        assert_eq!(
            parse_spreadsheet_id_from_input("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQr/edit"),
            Some("1AbCdEfGhIjKlMnOpQr".to_string())
        );
        assert_eq!(parse_spreadsheet_id_from_input("short"), None);
    }

    #[test]
    fn parses_sheet_waypoints_skipping_header() {
        let rows = vec![
            vec!["Название".into(), "X".into(), "Y".into(), "Z".into()],
            vec!["Портал".into(), "120".into(), "70".into(), "-45".into(), "Незер".into(), "#ff0000".into()],
        ];
        let wps = parse_waypoints_from_sheet_rows(&rows, 1000);
        assert_eq!(wps.len(), 1);
        assert_eq!(wps[0].dimension, WorldDimension::Nether);
        assert_eq!(wps[0].color, "#ff0000");
    }
}
