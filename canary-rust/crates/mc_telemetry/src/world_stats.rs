//! Port of `src/game/worldStats.ts`.
//!
//! Persisted gameplay telemetry sanitization, Russian playtime/distance formatters,
//! and deterministic 5-tier explorer rank computation.

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PersistedWorldStats {
    pub play_time_seconds: f64,
    pub distance_walked: f64,
    pub jumps: u64,
    pub deaths: u64,
}

pub const DEFAULT_PERSISTED_STATS: PersistedWorldStats = PersistedWorldStats {
    play_time_seconds: 0.0,
    distance_walked: 0.0,
    jumps: 0,
    deaths: 0,
};

impl Default for PersistedWorldStats {
    fn default() -> Self {
        DEFAULT_PERSISTED_STATS
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RawPersistedWorldStats {
    pub play_time_seconds: Option<f64>,
    pub distance_walked: Option<f64>,
    pub jumps: Option<f64>,
    pub deaths: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WorldStatsSummary {
    pub persisted: PersistedWorldStats,
    pub blocks_mined: u64,
    pub blocks_placed: u64,
    pub mobs_defeated: u64,
    pub advancements_unlocked: u32,
    pub advancements_total: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExplorerRankInfo {
    pub title: &'static str,
    pub tier: u8,
    pub next_milestone_hint: String,
}

#[must_use]
pub const fn create_default_persisted_stats() -> PersistedWorldStats {
    DEFAULT_PERSISTED_STATS
}

/// Sanitizes untrusted numeric stat fields, rejecting negatives, NaN, and infinities.
#[must_use]
pub fn normalize_persisted_stats(raw: Option<RawPersistedWorldStats>) -> PersistedWorldStats {
    let mut out = create_default_persisted_stats();
    let Some(r) = raw else {
        return out;
    };
    if let Some(v) = r.play_time_seconds.filter(|v| v.is_finite() && *v >= 0.0) {
        out.play_time_seconds = v;
    }
    if let Some(v) = r.distance_walked.filter(|v| v.is_finite() && *v >= 0.0) {
        out.distance_walked = v;
    }
    if let Some(v) = r.jumps.filter(|v| v.is_finite() && *v >= 0.0) {
        out.jumps = v.floor() as u64;
    }
    if let Some(v) = r.deaths.filter(|v| v.is_finite() && *v >= 0.0) {
        out.deaths = v.floor() as u64;
    }
    out
}

#[must_use]
pub fn format_play_time_ru(total_seconds: f64) -> String {
    let secs = if total_seconds.is_finite() {
        total_seconds.floor().max(0.0) as u64
    } else {
        0
    };
    let hours = secs / 3600;
    let mins = (secs % 3600) / 60;
    let rem = secs % 60;
    if hours > 0 {
        format!("{hours}ч {mins:02}м")
    } else if mins > 0 {
        format!("{mins}м {rem:02}с")
    } else {
        format!("{rem}с")
    }
}

#[must_use]
pub fn format_distance_walked_ru(blocks: f64) -> String {
    let meters = if blocks.is_finite() { blocks.max(0.0) } else { 0.0 };
    if meters >= 1000.0 {
        format!("{:.2} км", meters / 1000.0)
    } else {
        format!("{} м", meters.round() as u64)
    }
}

/// Computes a deterministic 5-tier explorer rank strictly from real in-world actions.
#[must_use]
pub fn compute_explorer_rank(stats: WorldStatsSummary) -> ExplorerRankInfo {
    let actions = stats
        .blocks_mined
        .saturating_add(stats.blocks_placed)
        .saturating_add(stats.mobs_defeated.saturating_mul(6));
    let adv = stats.advancements_unlocked;

    if adv >= 20 || actions >= 1200 {
        return ExplorerRankInfo {
            title: "Легенда измерений",
            tier: 5,
            next_milestone_hint: "Максимальный ранг исследователя достигнут!".to_owned(),
        };
    }
    if adv >= 12 || actions >= 500 {
        return ExplorerRankInfo {
            title: "Покоритель миров",
            tier: 4,
            next_milestone_hint: format!(
                "До следующего ранга: {} достиж. или {} действий",
                20u32.saturating_sub(adv),
                1200u64.saturating_sub(actions)
            ),
        };
    }
    if adv >= 6 || actions >= 180 {
        return ExplorerRankInfo {
            title: "Опытный строитель",
            tier: 3,
            next_milestone_hint: format!(
                "До следующего ранга: {} достиж. или {} действий",
                12u32.saturating_sub(adv),
                500u64.saturating_sub(actions)
            ),
        };
    }
    if adv >= 2 || actions >= 40 || stats.persisted.distance_walked >= 150.0 {
        return ExplorerRankInfo {
            title: "Следопыт",
            tier: 2,
            next_milestone_hint: format!(
                "До следующего ранга: {} достиж. или {} действий",
                6u32.saturating_sub(adv),
                180u64.saturating_sub(actions)
            ),
        };
    }
    ExplorerRankInfo {
        title: "Новичок",
        tier: 1,
        next_milestone_hint:
            "Добудьте первые блоки, исследуйте окрестности или откройте 2 достижения".to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_time_distance_and_ranks() {
        assert_eq!(format_play_time_ru(45.0), "45с");
        assert_eq!(format_play_time_ru(125.0), "2м 05с");
        assert_eq!(format_play_time_ru(3661.0), "1ч 01м");
        assert_eq!(format_distance_walked_ru(999.0), "999 м");
        assert_eq!(format_distance_walked_ru(2500.0), "2.50 км");

        let legend = compute_explorer_rank(WorldStatsSummary {
            persisted: DEFAULT_PERSISTED_STATS,
            blocks_mined: 700,
            blocks_placed: 500,
            mobs_defeated: 0,
            advancements_unlocked: 5,
            advancements_total: 24,
        });
        assert_eq!(legend.tier, 5);
        assert_eq!(legend.title, "Легенда измерений");
    }
}
