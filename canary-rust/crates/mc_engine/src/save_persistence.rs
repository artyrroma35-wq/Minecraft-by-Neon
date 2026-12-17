//! Pure Rust world save schema and in-memory/key-value persistence layer
//! for single-slot quick-continue world state.
//! Ported 1:1 from `src/engine/systems/savePersistence.ts`.

use std::collections::BTreeMap;

use mc_gameplay::armor::ArmorLoadout;
use mc_gameplay::beacon::BeaconEffectId;
use mc_gameplay::block_id::{BlockId, InventorySlot};
use mc_gameplay::difficulty::DifficultyId;
use mc_gameplay::gamerules::GameRulesState;
use mc_simulation::advancements::AdvancementId;
use mc_simulation::neo_remaster::ColorGradeId;
use mc_simulation::weather_sim::WeatherType;
use mc_simulation::world_presets::WorldPresetId;
use mc_telemetry::world_stats::PersistedWorldStats;

use crate::chat_command_system::GameMode;

pub const SAVE_STORAGE_KEY: &str = "blockcraft_world_save_v1";

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SavedPlayerPose {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub pitch: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorldModification {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub id: BlockId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SavedBeaconRef {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub effect: Option<BeaconEffectId>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SavedWorldData {
    pub seed: String,
    pub mode: GameMode,
    pub difficulty: Option<DifficultyId>,
    pub world_preset: Option<WorldPresetId>,
    pub color_grade: Option<ColorGradeId>,
    pub structures_built: u32,
    pub biomes_visited: Vec<String>,
    pub best_combo_streak: u32,
    pub game_rules: Option<GameRulesState>,
    pub stats: Option<PersistedWorldStats>,
    pub player: SavedPlayerPose,
    pub spawn_point: Option<[f64; 3]>,
    pub weather: Option<WeatherType>,
    pub opened_chests: Vec<String>,
    pub chests: BTreeMap<String, Vec<InventorySlot>>,
    pub advancements: Vec<AdvancementId>,
    pub hp: u32,
    pub hunger: u32,
    pub xp_level: u32,
    pub xp_progress: f64,
    pub time_of_day: f64,
    pub day_count: u32,
    pub inventory: Vec<InventorySlot>,
    pub offhand_slot: Option<InventorySlot>,
    pub beacons: Vec<SavedBeaconRef>,
    pub armor: Option<ArmorLoadout>,
    pub selected_slot: usize,
    pub blocks_mined: u32,
    pub blocks_placed: u32,
    pub mobs_defeated: u32,
    pub modifications: Vec<WorldModification>,
}

impl SavedWorldData {
    #[must_use]
    pub fn is_valid(&self) -> bool {
        !self.seed.trim().is_empty()
            && self.player.x.is_finite()
            && self.player.y.is_finite()
            && self.player.z.is_finite()
    }
}

/// Abstract key-value store for deterministic offline/native persistence tests.
#[derive(Debug, Clone, Default)]
pub struct SavePersistenceStore {
    primary: Option<SavedWorldData>,
}

impl SavePersistenceStore {
    #[must_use]
    pub const fn new() -> Self {
        Self { primary: None }
    }

    #[must_use]
    pub const fn has_saved_world(&self) -> bool {
        self.primary.is_some()
    }

    pub fn write_saved_world(&mut self, data: SavedWorldData) -> bool {
        if !data.is_valid() {
            return false;
        }
        self.primary = Some(data);
        true
    }

    #[must_use]
    pub fn read_saved_world(&self) -> Option<&SavedWorldData> {
        self.primary.as_ref()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_and_roundtrips_saved_world() {
        let mut store = SavePersistenceStore::new();
        assert!(!store.has_saved_world());
        let data = SavedWorldData {
            seed: "ALPHA-42".to_string(),
            mode: GameMode::Survival,
            difficulty: Some(DifficultyId::Normal),
            world_preset: Some(WorldPresetId::Default),
            color_grade: None,
            structures_built: 0,
            biomes_visited: vec!["Plains".to_string()],
            best_combo_streak: 3,
            game_rules: None,
            stats: None,
            player: SavedPlayerPose {
                x: 0.0,
                y: 24.0,
                z: 0.0,
                yaw: 0.0,
                pitch: 0.0,
            },
            spawn_point: Some([0.0, 24.0, 0.0]),
            weather: Some(WeatherType::Clear),
            opened_chests: Vec::new(),
            chests: BTreeMap::new(),
            advancements: Vec::new(),
            hp: 20,
            hunger: 20,
            xp_level: 1,
            xp_progress: 0.25,
            time_of_day: 0.25,
            day_count: 1,
            inventory: Vec::new(),
            offhand_slot: None,
            beacons: Vec::new(),
            armor: None,
            selected_slot: 0,
            blocks_mined: 12,
            blocks_placed: 8,
            mobs_defeated: 1,
            modifications: Vec::new(),
        };
        assert!(store.write_saved_world(data));
        assert!(store.has_saved_world());
        assert_eq!(store.read_saved_world().unwrap().seed, "ALPHA-42");
    }
}
