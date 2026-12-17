//! Pure Rust Multi-World Slot Storage manager: world name sanitization,
//! export filename formatting (`.mcworld.json`), export envelope wrapping,
//! and multi-slot CRUD with automatic legacy quick-continue mirroring.
//! Ported 1:1 from `src/engine/systems/worldStorage.ts`.

use std::collections::BTreeMap;

use crate::chat_command_system::GameMode;
use crate::save_persistence::{SavePersistenceStore, SavedWorldData};

pub const MAX_WORLD_NAME_LEN: usize = 36;
pub const EXPORT_FORMAT_TAG: &str = "minecraft-by-neon-world";
pub const EXPORT_FORMAT_VERSION: u32 = 1;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedWorldSlotMeta {
    pub id: String,
    pub name: String,
    pub seed: String,
    pub mode: GameMode,
    pub day_count: u32,
    pub blocks_mined: u32,
    pub blocks_placed: u32,
    pub mobs_defeated: u32,
    pub created_at: u64,
    pub updated_at: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SavedWorldSlotRecord {
    pub meta: SavedWorldSlotMeta,
    pub data: SavedWorldData,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ExportedWorldFileV1 {
    pub format: &'static str,
    pub version: u32,
    pub exported_at_ms: u64,
    pub meta: SavedWorldSlotMeta,
    pub data: SavedWorldData,
}

#[must_use]
pub fn sanitize_world_slot_name(raw: &str, fallback_seed: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|&c| !c.is_control())
        .collect::<String>()
        .trim()
        .chars()
        .take(MAX_WORLD_NAME_LEN)
        .collect();
    if !cleaned.is_empty() {
        cleaned
    } else {
        let seed_prefix: String = fallback_seed.chars().take(14).collect();
        format!("Мир {seed_prefix}")
    }
}

#[must_use]
pub fn format_world_export_filename(name: &str) -> String {
    let sanitized = sanitize_world_slot_name(name, "world").to_lowercase();
    let mut slug = String::new();
    let mut last_dash = false;
    for ch in sanitized.chars() {
        let ok = ch.is_ascii_alphanumeric()
            || ch == '_'
            || ch == '-'
            || ('а'..='я').contains(&ch)
            || ch == 'ё';
        if ok {
            slug.push(ch);
            last_dash = false;
        } else if !last_dash && !slug.is_empty() {
            slug.push('-');
            last_dash = true;
        }
    }
    let trimmed = slug.trim_matches('-');
    let clipped: String = trimmed.chars().take(32).collect();
    let final_slug = if clipped.is_empty() {
        "minecraft-world".to_string()
    } else {
        clipped
    };
    format!("{final_slug}.mcworld.json")
}

#[must_use]
pub fn build_exported_world_file(
    meta: SavedWorldSlotMeta,
    data: SavedWorldData,
    exported_at_ms: u64,
) -> ExportedWorldFileV1 {
    ExportedWorldFileV1 {
        format: EXPORT_FORMAT_TAG,
        version: EXPORT_FORMAT_VERSION,
        exported_at_ms,
        meta,
        data,
    }
}

#[derive(Debug, Clone, Default)]
pub struct MultiWorldStorage {
    slots: BTreeMap<String, SavedWorldSlotRecord>,
    legacy: SavePersistenceStore,
    migrated_legacy: bool,
    next_id_seq: u64,
}

impl MultiWorldStorage {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_legacy_world(&mut self, data: SavedWorldData) {
        self.legacy.write_saved_world(data);
        self.migrated_legacy = false;
    }

    fn ensure_legacy_migrated(&mut self, now_ms: u64) {
        if self.migrated_legacy {
            return;
        }
        self.migrated_legacy = true;
        if !self.slots.is_empty() {
            return;
        }
        if let Some(legacy) = self.legacy.read_saved_world().cloned()
            && legacy.is_valid()
        {
            let name = format!("Основной мир ({})", legacy.seed);
            let _ = self.save_world_slot(Some("legacy_primary"), &name, legacy, now_ms);
        }
    }

    pub fn list_worlds(&mut self, now_ms: u64) -> Vec<SavedWorldSlotMeta> {
        self.ensure_legacy_migrated(now_ms);
        let mut out: Vec<SavedWorldSlotMeta> =
            self.slots.values().map(|r| r.meta.clone()).collect();
        out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        out
    }

    pub fn load_world_slot(&mut self, id: &str, now_ms: u64) -> Option<SavedWorldSlotRecord> {
        self.ensure_legacy_migrated(now_ms);
        self.slots.get(id).cloned()
    }

    pub fn save_world_slot(
        &mut self,
        id: Option<&str>,
        name: &str,
        data: SavedWorldData,
        now_ms: u64,
    ) -> SavedWorldSlotMeta {
        let existing_created = id
            .and_then(|k| self.slots.get(k))
            .map(|r| r.meta.created_at);
        let slot_id = match id {
            Some(k) if !k.is_empty() => k.to_string(),
            _ => {
                self.next_id_seq += 1;
                format!("w_{now_ms}_{}", self.next_id_seq)
            }
        };
        let meta = SavedWorldSlotMeta {
            id: slot_id.clone(),
            name: sanitize_world_slot_name(name, &data.seed),
            seed: data.seed.clone(),
            mode: data.mode,
            day_count: data.day_count,
            blocks_mined: data.blocks_mined,
            blocks_placed: data.blocks_placed,
            mobs_defeated: data.mobs_defeated,
            created_at: existing_created.unwrap_or(now_ms),
            updated_at: now_ms,
        };
        self.legacy.write_saved_world(data.clone());
        self.slots.insert(
            slot_id,
            SavedWorldSlotRecord {
                meta: meta.clone(),
                data,
            },
        );
        meta
    }

    pub fn delete_world_slot(&mut self, id: &str) -> bool {
        self.slots.remove(id).is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::save_persistence::SavedPlayerPose;

    fn sample_world(seed: &str) -> SavedWorldData {
        SavedWorldData {
            seed: seed.to_string(),
            mode: GameMode::Survival,
            difficulty: None,
            world_preset: None,
            color_grade: None,
            structures_built: 0,
            biomes_visited: Vec::new(),
            best_combo_streak: 0,
            game_rules: None,
            stats: None,
            player: SavedPlayerPose {
                x: 0.0,
                y: 22.0,
                z: 0.0,
                yaw: 0.0,
                pitch: 0.0,
            },
            spawn_point: None,
            weather: None,
            opened_chests: Vec::new(),
            chests: BTreeMap::new(),
            advancements: Vec::new(),
            hp: 20,
            hunger: 20,
            xp_level: 0,
            xp_progress: 0.0,
            time_of_day: 0.25,
            day_count: 2,
            inventory: Vec::new(),
            offhand_slot: None,
            beacons: Vec::new(),
            armor: None,
            selected_slot: 0,
            blocks_mined: 5,
            blocks_placed: 3,
            mobs_defeated: 1,
            modifications: Vec::new(),
        }
    }

    #[test]
    fn sanitizes_names_formats_filenames_and_manages_slots() {
        assert_eq!(sanitize_world_slot_name("  \n\t ", "SEED-99"), "Мир SEED-99");
        assert_eq!(
            format_world_export_filename("Мой Новый Мир!"),
            "мой-новый-мир.mcworld.json"
        );

        let mut storage = MultiWorldStorage::new();
        let m1 = storage.save_world_slot(None, "База 1", sample_world("S1"), 1000);
        let m2 = storage.save_world_slot(None, "База 2", sample_world("S2"), 2000);
        let list = storage.list_worlds(2500);
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].id, m2.id);
        assert!(storage.delete_world_slot(&m1.id));
        assert_eq!(storage.list_worlds(3000).len(), 1);
    }
}
