//! Pure Rust ViewModel port of `src/components/TitleScreen.tsx` — main menu state,
//! world generation parameter cycling, and seed normalization.

use mc_gameplay::difficulty::{cycle_difficulty, get_difficulty_config, DifficultyId};
use mc_services::cloud_saves_validation::GameMode;
use mc_simulation::world_presets::{cycle_world_preset, get_world_preset_config, WorldPresetId};

pub const PRESET_SEEDS: [&str; 5] = [
    "482917304",
    "-719402815",
    "1904827361",
    "-305819244",
    "847261905",
];

#[derive(Debug, Clone)]
pub struct TitleScreenState {
    pub mode: GameMode,
    pub seed: String,
    pub difficulty: DifficultyId,
    pub world_preset: WorldPresetId,
    pub seed_idx: usize,
    pub options_open: bool,
    pub has_save: bool,
}

impl TitleScreenState {
    #[must_use]
    pub fn new(
        initial_mode: GameMode,
        initial_seed: impl Into<String>,
        initial_difficulty: DifficultyId,
        initial_world_preset: WorldPresetId,
        has_save: bool,
    ) -> Self {
        Self {
            mode: initial_mode,
            seed: initial_seed.into(),
            difficulty: initial_difficulty,
            world_preset: initial_world_preset,
            seed_idx: 0,
            options_open: false,
            has_save,
        }
    }

    pub fn toggle_mode(&mut self) {
        self.mode = match self.mode {
            GameMode::Survival => GameMode::Creative,
            GameMode::Creative => GameMode::Survival,
        };
    }

    pub fn cycle_difficulty(&mut self) {
        self.difficulty = cycle_difficulty(self.difficulty);
    }

    pub fn cycle_world_preset(&mut self) {
        self.world_preset = cycle_world_preset(self.world_preset);
    }

    pub fn cycle_seed(&mut self) {
        self.seed_idx = (self.seed_idx + 1) % PRESET_SEEDS.len();
        self.seed = PRESET_SEEDS[self.seed_idx].to_string();
    }

    #[must_use]
    pub fn normalized_seed(&self) -> String {
        let trimmed: String = self.seed.trim().chars().take(28).collect();
        if trimmed.is_empty() {
            "482917304".to_string()
        } else {
            trimmed
        }
    }

    #[must_use]
    pub fn difficulty_short_ru(&self) -> &'static str {
        get_difficulty_config(self.difficulty).short_ru
    }

    #[must_use]
    pub fn preset_short_ru(&self) -> &'static str {
        get_world_preset_config(self.world_preset).short_ru
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cycles_seed_mode_difficulty_and_preset() {
        let mut screen = TitleScreenState::new(
            GameMode::Survival,
            "   ",
            DifficultyId::Normal,
            WorldPresetId::Default,
            true,
        );
        assert_eq!(screen.normalized_seed(), "482917304");
        screen.cycle_seed();
        assert_eq!(screen.normalized_seed(), PRESET_SEEDS[1]);
        screen.toggle_mode();
        assert_eq!(screen.mode, GameMode::Creative);
        screen.cycle_difficulty();
        screen.cycle_world_preset();
        assert!(!screen.difficulty_short_ru().is_empty());
        assert!(!screen.preset_short_ru().is_empty());
    }
}
