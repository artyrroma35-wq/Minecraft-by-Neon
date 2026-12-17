//! Pure Rust Neo Journal challenges and 5-tier rank evaluator.
//! Ported 1:1 from `src/game/neoQuests.ts`.

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct NeoJournalInput {
    pub blocks_mined: u32,
    pub blocks_placed: u32,
    pub mobs_defeated: u32,
    pub distance_meters: f64,
    pub biomes_visited_count: u32,
    pub structures_built: u32,
    pub best_combo_streak: u32,
    pub advancements_unlocked: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NeoChallengeStatus {
    pub id: &'static str,
    pub title_ru: &'static str,
    pub description_ru: &'static str,
    pub current: u32,
    pub target: u32,
    pub completed: bool,
    pub progress_pct: u8,
    pub reward_xp_levels: u32,
    pub accent_color: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NeoRankSummary {
    pub rank_title_ru: &'static str,
    pub tier_index: u8,
    pub completed_count: u8,
    pub total_count: u8,
    pub overall_pct: u8,
    pub challenges: [NeoChallengeStatus; 8],
}

const NEO_RANKS: [&str; 5] = [
    "Новичок",
    "Следопыт",
    "Архитектор",
    "Хранитель мира",
    "Легенда Вокселей",
];

#[must_use]
pub fn evaluate_neo_journal(input: &NeoJournalInput) -> NeoRankSummary {
    let specs: [(&str, &str, &str, u32, u32, u32, &str); 8] = [
        ("first_harvest", "Первые ресурсы", "Добыть 15 любых блоков в мире", input.blocks_mined, 15, 1, "#4ade80"),
        ("neo_architect", "Зодчий", "Установить 25 строительных блоков", input.blocks_placed, 25, 2, "#fbbf24"),
        ("blueprint_master", "Мастер чертежей", "Возвести хотя бы 1 постройку через /build или Палитру K", input.structures_built, 1, 2, "#f59e0b"),
        ("horizon_walker", "Следопыт горизонтов", "Пройти пешком или по морю 150 метров", input.distance_meters.max(0.0).floor() as u32, 150, 2, "#38bdf8"),
        ("biome_cartographer", "Картограф биомов", "Открыть 3 различных биома мира", input.biomes_visited_count, 3, 3, "#34d399"),
        ("dusk_hunter", "Охотник сумерек", "Победить 5 существ в бою", input.mobs_defeated, 5, 3, "#f87171"),
        ("blade_combo", "Мастер серии ударов", "Достичь боевой серии 3× подряд", input.best_combo_streak, 3, 3, "#fb923c"),
        ("world_chronicle", "Хранитель достижений", "Открыть 5 игровых достижений (L)", input.advancements_unlocked, 5, 5, "#c084fc"),
    ];

    let mut completed_count = 0u8;
    let challenges = specs.map(|(id, title_ru, description_ru, raw, target, reward_xp_levels, accent_color)| {
        let current = raw.min(target);
        let completed = raw >= target;
        if completed {
            completed_count += 1;
        }
        let progress_pct = ((f64::from(current) / f64::from(target.max(1))) * 100.0).round() as u8;
        NeoChallengeStatus {
            id,
            title_ru,
            description_ru,
            current,
            target,
            completed,
            progress_pct,
            reward_xp_levels,
            accent_color,
        }
    });

    let tier_index = match completed_count {
        8.. => 4,
        6..=7 => 3,
        4..=5 => 2,
        2..=3 => 1,
        _ => 0,
    };

    NeoRankSummary {
        rank_title_ru: NEO_RANKS[tier_index as usize],
        tier_index,
        completed_count,
        total_count: 8,
        overall_pct: ((f64::from(completed_count) / 8.0) * 100.0).round() as u8,
        challenges,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn max_stats_reaches_legend_rank() {
        let summary = evaluate_neo_journal(&NeoJournalInput {
            blocks_mined: 20,
            blocks_placed: 30,
            mobs_defeated: 6,
            distance_meters: 200.0,
            biomes_visited_count: 4,
            structures_built: 2,
            best_combo_streak: 4,
            advancements_unlocked: 6,
        });
        assert_eq!(summary.completed_count, 8);
        assert_eq!(summary.rank_title_ru, "Легенда Вокселей");
    }
}
