//! Pure Rust ViewModel port of `src/components/WorldsModal.tsx` — multi-world
//! slot management, create/save/delete confirmation state, and `.mcworld.json` import/export.

use mc_engine::world_storage::{format_world_export_filename, SavedWorldSlotMeta};
use mc_services::cloud_saves_validation::GameMode;

#[derive(Debug, Clone)]
pub struct WorldsModalState {
    pub is_playing_world: bool,
    pub current_seed: String,
    pub current_mode: GameMode,
    pub active_world_id: Option<String>,
    pub worlds: Vec<SavedWorldSlotMeta>,
    pub show_create_form: bool,
    pub new_name: String,
    pub new_seed: String,
    pub new_mode: GameMode,
    pub save_name: String,
    pub confirm_delete_id: Option<String>,
    pub status_msg: Option<String>,
    pub error_msg: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NewWorldSpec {
    pub mode: GameMode,
    pub seed: String,
    pub world_name: String,
}

impl WorldsModalState {
    #[must_use]
    pub fn new(
        is_playing_world: bool,
        current_seed: impl Into<String>,
        current_mode: GameMode,
        active_world_id: Option<String>,
        active_world_name: Option<&str>,
        generated_seed: impl Into<String>,
    ) -> Self {
        let seed_str = current_seed.into();
        let save_name = active_world_name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| format!("Мир {seed_str}"));
        Self {
            is_playing_world,
            current_seed: seed_str,
            current_mode,
            active_world_id,
            worlds: Vec::new(),
            show_create_form: false,
            new_name: String::new(),
            new_seed: generated_seed.into(),
            new_mode: current_mode,
            save_name,
            confirm_delete_id: None,
            status_msg: None,
            error_msg: None,
        }
    }

    pub fn toggle_create_form(&mut self) {
        self.show_create_form = !self.show_create_form;
    }

    #[must_use]
    pub fn build_new_world_spec(&self) -> NewWorldSpec {
        let trimmed_seed = self.new_seed.trim().to_ascii_uppercase();
        let clean_seed = if trimmed_seed.is_empty() {
            "MINECRAFT-42".to_string()
        } else {
            trimmed_seed
        };
        let trimmed_name = self.new_name.trim();
        let clean_name = if trimmed_name.is_empty() {
            format!("Мир {clean_seed}")
        } else {
            trimmed_name.to_string()
        };
        NewWorldSpec {
            mode: self.new_mode,
            seed: clean_seed,
            world_name: clean_name,
        }
    }

    #[must_use]
    pub fn export_filename_for(world_name: &str) -> String {
        format_world_export_filename(world_name)
    }

    pub fn request_delete(&mut self, id: &str) {
        self.confirm_delete_id = Some(id.to_string());
    }

    pub fn confirm_delete(&mut self, id: &str) -> bool {
        if self.confirm_delete_id.as_deref() != Some(id) {
            return false;
        }
        let before = self.worlds.len();
        self.worlds.retain(|w| w.id != id);
        self.confirm_delete_id = None;
        self.status_msg = Some("Слот мира удалён.".to_string());
        self.worlds.len() < before
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_new_world_spec_and_formats_export_filename() {
        let mut st = WorldsModalState::new(
            true,
            "SEED-1",
            GameMode::Survival,
            None,
            None,
            "  alpha-9 ",
        );
        let spec = st.build_new_world_spec();
        assert_eq!(spec.seed, "ALPHA-9");
        assert_eq!(spec.world_name, "Мир ALPHA-9");
        assert!(WorldsModalState::export_filename_for("Моя База").ends_with(".mcworld.json"));
        st.toggle_create_form();
        assert!(st.show_create_form);
    }
}
