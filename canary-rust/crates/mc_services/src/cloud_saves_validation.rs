//! Pure Rust port of `src/services/cloudSavesValidation.ts` — strict server-side
//! payload validation & clamping for cloud worlds, waypoints, and player stats.

use crate::safe_url::{json_text_has_dangerous_keys_or_depth, strip_control_chars};

pub const MAX_SNAPSHOT_BYTES: usize = 4 * 1024 * 1024;
const MAX_SAFE_INT_U64: u64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum GameMode {
    Survival,
    Creative,
}

impl GameMode {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Survival => "survival",
            Self::Creative => "creative",
        }
    }

    #[must_use]
    pub fn parse_or_default(raw: Option<&str>) -> Self {
        match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
            Some("creative") => Self::Creative,
            _ => Self::Survival,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum WorldDimension {
    Overworld,
    Nether,
    End,
}

impl WorldDimension {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Overworld => "overworld",
            Self::Nether => "nether",
            Self::End => "end",
        }
    }

    #[must_use]
    pub fn parse_or_default(raw: Option<&str>) -> Self {
        match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
            Some("nether") => Self::Nether,
            Some("end") => Self::End,
            _ => Self::Overworld,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedSaveWorldPayload {
    pub name: String,
    pub seed: String,
    pub mode: GameMode,
    pub dimension: WorldDimension,
    pub day_count: u32,
    pub blocks_mined: u64,
    pub blocks_placed: u64,
    pub mobs_defeated: u64,
    pub xp_level: u32,
    pub snapshot_json: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedWaypointPayload {
    pub seed: String,
    pub dimension: WorldDimension,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub color: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedStatsPayload {
    pub blocks_mined: u64,
    pub blocks_placed: u64,
    pub mobs_defeated: u64,
    pub day_count: u32,
    pub xp_level: u32,
    pub advancements_unlocked: u32,
}

#[derive(Debug, Clone, Default)]
pub struct RawSaveWorldInput<'a> {
    pub name: Option<&'a str>,
    pub seed: Option<&'a str>,
    pub mode: Option<&'a str>,
    pub dimension: Option<&'a str>,
    pub day_count: Option<f64>,
    pub blocks_mined: Option<f64>,
    pub blocks_placed: Option<f64>,
    pub mobs_defeated: Option<f64>,
    pub xp_level: Option<f64>,
    pub snapshot_json: Option<&'a str>,
}

#[derive(Debug, Clone, Default)]
pub struct RawWaypointInput<'a> {
    pub seed: Option<&'a str>,
    pub dimension: Option<&'a str>,
    pub name: Option<&'a str>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub z: Option<f64>,
    pub color: Option<&'a str>,
}

#[derive(Debug, Clone, Default)]
pub struct RawStatsInput {
    pub blocks_mined: Option<f64>,
    pub blocks_placed: Option<f64>,
    pub mobs_defeated: Option<f64>,
    pub day_count: Option<f64>,
    pub xp_level: Option<f64>,
    pub advancements_unlocked: Option<f64>,
}

#[must_use]
pub fn is_valid_hex_color(s: &str) -> bool {
    let bytes = s.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(u8::is_ascii_hexdigit)
}

#[inline]
#[must_use]
pub fn clamp_non_negative_int(val: Option<f64>, fallback: u64, max: u64) -> u64 {
    match val {
        Some(n) if n.is_finite() => {
            if n <= 0.0 {
                0
            } else {
                (n.trunc() as u64).min(max)
            }
        }
        _ => fallback,
    }
}

#[inline]
#[must_use]
pub fn clamp_coord_int(val: Option<f64>) -> Option<i32> {
    let n = val?;
    if !n.is_finite() {
        return None;
    }
    Some((n.trunc() as i64).clamp(-100_000, 100_000) as i32)
}

/// Parses a strictly positive safe integer ID from an untrusted string.
#[must_use]
pub fn parse_positive_int_id(raw: &str) -> Option<u64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || !trimmed.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let num = trimmed.parse::<u64>().ok()?;
    if num == 0 || num > MAX_SAFE_INT_U64 {
        return None;
    }
    Some(num)
}

fn looks_like_json_object(raw: &str) -> bool {
    let t = raw.trim();
    t.starts_with('{') && t.ends_with('}')
}

/// Validates and normalizes an incoming world save request body.
#[must_use]
pub fn parse_save_world_body(raw: &RawSaveWorldInput<'_>) -> Option<ValidatedSaveWorldPayload> {
    let raw_seed: String = strip_control_chars(raw.seed?, false)
        .trim()
        .chars()
        .take(64)
        .collect();
    if raw_seed.is_empty() {
        return None;
    }

    let raw_name: String = raw
        .name
        .map(|s| strip_control_chars(s, false).trim().chars().take(80).collect())
        .unwrap_or_default();
    let name = if raw_name.is_empty() {
        format!("Мир {raw_seed}")
    } else {
        raw_name
    };

    let mode = GameMode::parse_or_default(raw.mode);
    let dimension = WorldDimension::parse_or_default(raw.dimension);

    let snapshot_json = raw.snapshot_json?;
    if snapshot_json.is_empty() || snapshot_json.len() > MAX_SNAPSHOT_BYTES {
        return None;
    }
    if !looks_like_json_object(snapshot_json) {
        return None;
    }
    if json_text_has_dangerous_keys_or_depth(snapshot_json, 12) {
        return None;
    }

    Some(ValidatedSaveWorldPayload {
        name,
        seed: raw_seed,
        mode,
        dimension,
        day_count: clamp_non_negative_int(raw.day_count, 1, 100_000).max(1) as u32,
        blocks_mined: clamp_non_negative_int(raw.blocks_mined, 0, 1_000_000_000),
        blocks_placed: clamp_non_negative_int(raw.blocks_placed, 0, 1_000_000_000),
        mobs_defeated: clamp_non_negative_int(raw.mobs_defeated, 0, 1_000_000_000),
        xp_level: clamp_non_negative_int(raw.xp_level, 0, 10_000) as u32,
        snapshot_json: snapshot_json.to_string(),
    })
}

/// Validates and normalizes an incoming waypoint request body.
#[must_use]
pub fn parse_waypoint_body(raw: &RawWaypointInput<'_>) -> Option<ValidatedWaypointPayload> {
    let seed: String = strip_control_chars(raw.seed?, false)
        .trim()
        .chars()
        .take(64)
        .collect();
    let name: String = strip_control_chars(raw.name?, false)
        .trim()
        .chars()
        .take(64)
        .collect();
    if seed.is_empty() || name.is_empty() {
        return None;
    }

    let x = clamp_coord_int(raw.x)?;
    let y = clamp_coord_int(raw.y)?;
    let z = clamp_coord_int(raw.z)?;

    let raw_color = raw.color.map(str::trim).unwrap_or("#ef4444");
    let color = if is_valid_hex_color(raw_color) {
        raw_color.to_string()
    } else {
        "#ef4444".to_string()
    };

    Some(ValidatedWaypointPayload {
        seed,
        dimension: WorldDimension::parse_or_default(raw.dimension),
        name,
        x,
        y,
        z,
        color,
    })
}

/// Validates and clamps an incoming player stats update payload.
#[must_use]
pub fn parse_stats_body(raw: &RawStatsInput) -> ValidatedStatsPayload {
    ValidatedStatsPayload {
        blocks_mined: clamp_non_negative_int(raw.blocks_mined, 0, 1_000_000_000),
        blocks_placed: clamp_non_negative_int(raw.blocks_placed, 0, 1_000_000_000),
        mobs_defeated: clamp_non_negative_int(raw.mobs_defeated, 0, 1_000_000_000),
        day_count: clamp_non_negative_int(raw.day_count, 1, 100_000).max(1) as u32,
        xp_level: clamp_non_negative_int(raw.xp_level, 0, 10_000) as u32,
        advancements_unlocked: clamp_non_negative_int(raw.advancements_unlocked, 0, 1_000) as u32,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_ids_worlds_and_waypoints() {
        assert_eq!(parse_positive_int_id("42"), Some(42));
        assert_eq!(parse_positive_int_id("0"), None);
        assert_eq!(parse_positive_int_id("-5"), None);

        let valid = parse_save_world_body(&RawSaveWorldInput {
            seed: Some("WORLD-1"),
            mode: Some("creative"),
            dimension: Some("end"),
            day_count: Some(0.0),
            snapshot_json: Some(r#"{"seed":"WORLD-1"}"#),
            ..Default::default()
        })
        .expect("valid world");
        assert_eq!(valid.name, "Мир WORLD-1");
        assert_eq!(valid.mode, GameMode::Creative);
        assert_eq!(valid.dimension, WorldDimension::End);
        assert_eq!(valid.day_count, 1);

        // Rejects prototype pollution
        assert!(
            parse_save_world_body(&RawSaveWorldInput {
                seed: Some("S"),
                snapshot_json: Some(r#"{"__proto__":{}}"#),
                ..Default::default()
            })
            .is_none()
        );

        let wp = parse_waypoint_body(&RawWaypointInput {
            seed: Some("S"),
            name: Some("Дом"),
            x: Some(250_000.0),
            y: Some(64.0),
            z: Some(-10.0),
            color: Some("bad"),
            ..Default::default()
        })
        .expect("valid wp");
        assert_eq!(wp.x, 100_000);
        assert_eq!(wp.color, "#ef4444");
    }
}
