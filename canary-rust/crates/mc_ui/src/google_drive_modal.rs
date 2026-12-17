//! Pure Rust ViewModel port of `src/components/GoogleDriveModal.tsx` — Drive file
//! browser state, overwrite/delete/rename explicit confirmation gate, and badges.

use mc_services::google_drive::{
    format_drive_file_size, format_drive_world_file_name, is_minecraft_world_file,
    is_screenshot_image_file, strip_world_file_extension, DriveFileEntry,
};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PendingDriveConfirm {
    Delete {
        file: DriveFileEntry,
    },
    Overwrite {
        file: DriveFileEntry,
    },
    Rename {
        file: DriveFileEntry,
        next_name: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DriveFileBadge {
    World,
    Screenshot,
    Generic,
}

impl DriveFileBadge {
    #[must_use]
    pub const fn label_ru(self) -> &'static str {
        match self {
            Self::World => "МИР",
            Self::Screenshot => "PNG",
            Self::Generic => "ФАЙЛ",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DriveFileRowView {
    pub id: String,
    pub display_name: String,
    pub badge: DriveFileBadge,
    pub size_label: String,
    pub is_world: bool,
}

#[derive(Debug, Clone)]
pub struct GoogleDriveModalState {
    pub folder_id: Option<String>,
    pub files: Vec<DriveFileEntry>,
    pub scope_all: bool,
    pub search_text: String,
    pub world_name_input: String,
    pub status_message: Option<String>,
    pub error_message: Option<String>,
    pub pending_confirm: Option<PendingDriveConfirm>,
}

impl GoogleDriveModalState {
    #[must_use]
    pub fn new(current_seed: &str, current_day: u32) -> Self {
        Self {
            folder_id: None,
            files: Vec::new(),
            scope_all: false,
            search_text: String::new(),
            world_name_input: format!("Мир {current_seed} (День {current_day})"),
            status_message: None,
            error_message: None,
            pending_confirm: None,
        }
    }

    /// Checks whether saving `world_name_input` collides with an existing file;
    /// if so, arms `PendingDriveConfirm::Overwrite` and returns `true`.
    pub fn check_save_collision(&mut self) -> bool {
        let target_name = format_drive_world_file_name(&self.world_name_input);
        if let Some(existing) = self
            .files
            .iter()
            .find(|f| f.name.eq_ignore_ascii_case(&target_name))
            .cloned()
        {
            self.pending_confirm = Some(PendingDriveConfirm::Overwrite { file: existing });
            true
        } else {
            false
        }
    }

    pub fn request_rename(&mut self, file: DriveFileEntry) {
        let next_name = if is_minecraft_world_file(&file.name, &file.mime_type) {
            strip_world_file_extension(&file.name)
        } else {
            file.name.clone()
        };
        self.pending_confirm = Some(PendingDriveConfirm::Rename { file, next_name });
    }

    pub fn request_delete(&mut self, file: DriveFileEntry) {
        self.pending_confirm = Some(PendingDriveConfirm::Delete { file });
    }

    /// Computes the sanitized final name when confirming a rename action.
    #[must_use]
    pub fn finalize_rename_target(file: &DriveFileEntry, next_name: &str) -> String {
        if is_minecraft_world_file(&file.name, &file.mime_type) {
            format_drive_world_file_name(next_name)
        } else {
            let trimmed: String = next_name.trim().chars().take(80).collect();
            if trimmed.is_empty() {
                file.name.clone()
            } else {
                trimmed
            }
        }
    }

    #[must_use]
    pub fn file_rows(&self) -> Vec<DriveFileRowView> {
        self.files
            .iter()
            .map(|f| {
                let is_world = is_minecraft_world_file(&f.name, &f.mime_type);
                let is_img = is_screenshot_image_file(&f.name, &f.mime_type);
                let badge = if is_world {
                    DriveFileBadge::World
                } else if is_img {
                    DriveFileBadge::Screenshot
                } else {
                    DriveFileBadge::Generic
                };
                DriveFileRowView {
                    id: f.id.clone(),
                    display_name: if is_world {
                        strip_world_file_extension(&f.name)
                    } else {
                        f.name.clone()
                    },
                    badge,
                    size_label: format_drive_file_size(f.size.map(|s| s as f64)),
                    is_world,
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arms_overwrite_confirmation_on_existing_world_name() {
        let mut state = GoogleDriveModalState::new("SEED-7", 3);
        state.world_name_input = "Base".to_string();
        state.files.push(DriveFileEntry {
            id: "f1".into(),
            name: "Base.mcworld.json".into(),
            mime_type: "application/json".into(),
            size: Some(4096),
            modified_time: None,
            web_view_link: None,
        });
        assert!(state.check_save_collision());
        assert!(matches!(state.pending_confirm, Some(PendingDriveConfirm::Overwrite { .. })));
        let rows = state.file_rows();
        assert_eq!(rows[0].badge, DriveFileBadge::World);
        assert_eq!(rows[0].display_name, "Base");
    }
}
