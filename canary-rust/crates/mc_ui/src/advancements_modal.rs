//! Pure Rust ViewModel port of `src/components/AdvancementsModal.tsx`.

use std::collections::HashSet;

use mc_simulation::advancements::{
    get_advancement_def, AdvancementId, TOTAL_ADVANCEMENTS,
};
use mc_telemetry::debug_hud::{get_advancement_category, AdvancementCategoryId};
use mc_telemetry::world_stats::{
    compute_explorer_rank, format_distance_walked_ru, format_play_time_ru, ExplorerRankInfo,
    PersistedWorldStats, WorldStatsSummary,
};

const ALL_ADVANCEMENTS: [(AdvancementId, &str); 29] = [
    (AdvancementId::GettingWood, "getting_wood"),
    (AdvancementId::StoneAge, "stone_age"),
    (AdvancementId::Benchmarking, "benchmarking"),
    (AdvancementId::HotTopic, "hot_topic"),
    (AdvancementId::TreasureHunter, "treasure_hunter"),
    (AdvancementId::MonsterHunter, "monster_hunter"),
    (AdvancementId::SweetDreams, "sweet_dreams"),
    (AdvancementId::Diamonds, "diamonds"),
    (AdvancementId::Demolitionist, "demolitionist"),
    (AdvancementId::MasterBuilder, "master_builder"),
    (AdvancementId::EnterNether, "enter_nether"),
    (AdvancementId::VillagerTrader, "villager_trader"),
    (AdvancementId::NetherSlayer, "nether_slayer"),
    (AdvancementId::Beaconator, "beaconator"),
    (AdvancementId::IronRails, "iron_rails"),
    (AdvancementId::SaddleUp, "saddle_up"),
    (AdvancementId::MusicLover, "music_lover"),
    (AdvancementId::DungeonRaider, "dungeon_raider"),
    (AdvancementId::RedstoneEngineer, "redstone_engineer"),
    (AdvancementId::Hydrodynamics, "hydrodynamics"),
    (AdvancementId::EnterEnd, "enter_end"),
    (AdvancementId::FreeTheEnd, "free_the_end"),
    (AdvancementId::SkyIsTheLimit, "sky_is_the_limit"),
    (AdvancementId::DeepDark, "deep_dark"),
    (AdvancementId::AquaticExplorer, "aquatic_explorer"),
    (AdvancementId::NetheriteAge, "netherite_age"),
    (AdvancementId::RedstoneMaster, "redstone_master"),
    (AdvancementId::HeroOfTheVillage, "hero_of_the_village"),
    (AdvancementId::PostMortem, "post_mortem"),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdvancementsTab {
    Advancements,
    Stats,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StatTileView {
    pub label: &'static str,
    pub value: String,
    pub accent: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdvancementRowView {
    pub id: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    pub icon_block_id: u16,
    pub xp_reward_points: u32,
    pub unlocked: bool,
}

#[derive(Debug, Clone)]
pub struct AdvancementsModalState {
    pub active_tab: AdvancementsTab,
    pub category: AdvancementCategoryId,
    pub unlocked_ids: HashSet<String>,
    pub blocks_mined: u64,
    pub blocks_placed: u64,
    pub mobs_defeated: u64,
    pub day_count: u32,
    pub seed: String,
    pub stats: PersistedWorldStats,
}

impl AdvancementsModalState {
    #[must_use]
    pub fn new(
        unlocked_ids: impl IntoIterator<Item = String>,
        blocks_mined: u64,
        blocks_placed: u64,
        mobs_defeated: u64,
        day_count: u32,
        seed: String,
        stats: PersistedWorldStats,
    ) -> Self {
        Self {
            active_tab: AdvancementsTab::Advancements,
            category: AdvancementCategoryId::All,
            unlocked_ids: unlocked_ids.into_iter().collect(),
            blocks_mined,
            blocks_placed,
            mobs_defeated,
            day_count,
            seed,
            stats,
        }
    }

    #[must_use]
    pub fn unlocked_count(&self) -> usize {
        self.unlocked_ids.len()
    }

    #[must_use]
    pub fn progress_pct(&self) -> u32 {
        let total = TOTAL_ADVANCEMENTS.max(1);
        ((self.unlocked_count() as f64 / total as f64) * 100.0).round() as u32
    }

    #[must_use]
    pub fn header_title(&self) -> &'static str {
        match self.active_tab {
            AdvancementsTab::Advancements => "Достижения",
            AdvancementsTab::Stats => "Статистика мира",
        }
    }

    #[must_use]
    pub fn sorted_items(&self) -> Vec<AdvancementRowView> {
        let mut items: Vec<AdvancementRowView> = ALL_ADVANCEMENTS
            .iter()
            .filter(|(_, key)| {
                self.category == AdvancementCategoryId::All
                    || get_advancement_category(key) == self.category
            })
            .map(|&(id, key)| {
                let adv = get_advancement_def(id);
                AdvancementRowView {
                    id: key,
                    title: adv.title,
                    description: adv.description,
                    icon_block_id: adv.icon.0,
                    xp_reward_points: (adv.xp_reward * 100.0).round() as u32,
                    unlocked: self.unlocked_ids.contains(key),
                }
            })
            .collect();
        items.sort_by_key(|item| if item.unlocked { 0u8 } else { 1u8 });
        items
    }

    #[must_use]
    pub fn explorer_rank(&self) -> ExplorerRankInfo {
        compute_explorer_rank(WorldStatsSummary {
            persisted: self.stats,
            blocks_mined: self.blocks_mined,
            blocks_placed: self.blocks_placed,
            mobs_defeated: self.mobs_defeated,
            advancements_unlocked: self.unlocked_count() as u32,
            advancements_total: TOTAL_ADVANCEMENTS as u32,
        })
    }

    #[must_use]
    pub fn stat_tiles(&self) -> [StatTileView; 8] {
        [
            StatTileView {
                label: "Время в мире",
                value: format_play_time_ru(self.stats.play_time_seconds),
                accent: "#1e3a8a",
            },
            StatTileView {
                label: "Пройдено пути",
                value: format_distance_walked_ru(self.stats.distance_walked),
                accent: "#166534",
            },
            StatTileView {
                label: "Добыто блоков",
                value: self.blocks_mined.to_string(),
                accent: "#7c2d12",
            },
            StatTileView {
                label: "Построено блоков",
                value: self.blocks_placed.to_string(),
                accent: "#365314",
            },
            StatTileView {
                label: "Побеждено мобов",
                value: self.mobs_defeated.to_string(),
                accent: "#7f1d1d",
            },
            StatTileView {
                label: "Прыжков",
                value: self.stats.jumps.to_string(),
                accent: "#0f766e",
            },
            StatTileView {
                label: "Прожито дней",
                value: format!("День {}", self.day_count),
                accent: "#854d0e",
            },
            StatTileView {
                label: "Смертей",
                value: self.stats.deaths.to_string(),
                accent: "#581c87",
            },
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorts_unlocked_advancements_first_and_builds_stat_tiles() {
        let state = AdvancementsModalState::new(
            vec!["getting_wood".to_string()],
            120,
            45,
            8,
            5,
            "SEED-42".to_string(),
            PersistedWorldStats::default(),
        );
        assert_eq!(state.unlocked_count(), 1);
        assert_eq!(state.stat_tiles().len(), 8);
        let rows = state.sorted_items();
        if let Some(first) = rows.first()
            && rows.iter().any(|r| r.unlocked)
        {
            assert!(first.unlocked);
        }
    }
}
