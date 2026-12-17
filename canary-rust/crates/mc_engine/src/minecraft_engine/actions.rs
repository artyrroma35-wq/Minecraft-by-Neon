//! Gameplay actions, crafting/anvil/smithing/trading/enchanting/beacons,
//! builder tools with undo stack, settings/shaders/dimensions/waypoints/chat,
//! and full save/load snapshot serialization for `MinecraftEngine`.

use std::f64::consts::{PI, TAU};

use mc_audio_core::audio_mixer::AudioChannel;
use mc_gameplay::anvil::{compute_anvil_preview, get_display_item_name};
use mc_gameplay::armor::{ArmorLoadout, ArmorSlot, get_armor_spec};
use mc_gameplay::beacon::{
    BeaconEffectId, compute_beacon_pyramid_tier, has_beacon_sky_access, is_beacon_effect_unlocked,
};
use mc_gameplay::block_id::{BlockId, InventorySlot, ItemMeta, SoundMaterial, is_block_solid, item_name_ru};
use mc_gameplay::chest_storage::{chest_pos_key, get_or_create_chest_slots};
use mc_gameplay::difficulty::{DifficultyId, get_difficulty_config};
use mc_gameplay::enchanting::EnchantOffer;
use mc_gameplay::gamerules::{GameRuleId, get_game_rule_meta};
use mc_gameplay::kits::{StarterKitId, get_starter_kit};
use mc_gameplay::neo_combat::NeoCombatState;
use mc_gameplay::status_effects::{ActiveStatusEffect, StatusEffectId, get_status_effect_meta};
use mc_gameplay::trading::{VillagerTradeOffer, count_item_in_slots, execute_trade};
use mc_math::chunk_streaming::{CHUNK_SIZE, MIN_RENDER_DISTANCE};
use mc_math::shader_pack::{ShaderMode, cycle_shader_mode};
use mc_simulation::advancements::{AdvancementId, try_unlock_advancement};
use mc_simulation::dimensions::{
    DimensionId, GraphicsQuality, build_arrival_portal, get_graphics_preset_config,
};
use mc_simulation::end_dimension::{END_ARRIVAL_Z, END_ISLAND_BASE_Y, EnderDragonPhase};
use mc_simulation::gameplay_polish::trigger_equip_dip;
use mc_simulation::multiplayer_protocol::{ChatKind, ChatMessage};
use mc_simulation::neo_quests::{NeoJournalInput, evaluate_neo_journal};
use mc_simulation::neo_remaster::{ColorGradeId, get_color_grade_config};
use mc_simulation::weather_sim::WeatherType;
use mc_simulation::world_presets::{WorldPresetId, get_world_preset_config};
use mc_telemetry::i18n::t_item_name;
use mc_telemetry::photo_mode::{clamp_photo_fov, normalize_photo_time};
use mc_telemetry::player_settings::{
    PartialPlayerSettings, PlayerSettings, compute_effective_base_fov, sanitize_player_settings,
};

use crate::chat_command_system::{ChatCommandAction, GameMode, TimeOfDayPreset};
use crate::save_persistence::{SavedBeaconRef, SavedPlayerPose, SavedWorldData};

use super::types::{
    ActiveBossHud, AppState, BlueprintId, CANARY_MAX_RENDER_DISTANCE, CameraView,
    EngineAudioEvent, EngineWorld, EngineWorldBridge, HOTBAR_SIZE, SparseVoxelWorld, UndoBatch,
    VoxelEdit, WorldWaypoint, from_nav_dimension, to_nav_dimension,
};
use super::{
    MinecraftEngine, add_item_to_inventory, remove_items_from_inventory,
};

/// Returns the smithing upgrade result for a diamond tool/armor piece + Netherite ingot.
#[must_use]
pub fn smithing_netherite_upgrade(base: &InventorySlot) -> Option<InventorySlot> {
    let upgraded_id = match base.id {
        BlockId::DIAMOND_SWORD => BlockId::NETHERITE_SWORD,
        BlockId::DIAMOND_PICKAXE => BlockId::NETHERITE_PICKAXE,
        BlockId::DIAMOND_AXE => BlockId::NETHERITE_AXE,
        BlockId::DIAMOND_SHOVEL => BlockId::NETHERITE_SHOVEL,
        BlockId::DIAMOND_HELMET => BlockId::NETHERITE_HELMET,
        BlockId::DIAMOND_CHESTPLATE => BlockId::NETHERITE_CHESTPLATE,
        BlockId::DIAMOND_LEGGINGS => BlockId::NETHERITE_LEGGINGS,
        BlockId::DIAMOND_BOOTS => BlockId::NETHERITE_BOOTS,
        _ => return None,
    };
    Some(InventorySlot {
        id: upgraded_id,
        count: base.count,
        meta: base.meta.clone(),
    })
}

/// Inserts or refreshes a timed status effect on the player.
pub fn upsert_status_effect(
    effects: &mut Vec<ActiveStatusEffect>,
    id: StatusEffectId,
    duration_sec: f64,
) {
    if let Some(existing) = effects.iter_mut().find(|e| e.id == id) {
        existing.remaining_sec = existing.remaining_sec.max(duration_sec);
        existing.duration_sec = existing.duration_sec.max(duration_sec);
    } else {
        effects.push(ActiveStatusEffect {
            id,
            remaining_sec: duration_sec,
            duration_sec,
        });
    }
}

#[must_use]
pub fn has_status_effect(effects: &[ActiveStatusEffect], id: StatusEffectId) -> bool {
    effects.iter().any(|e| e.id == id && e.remaining_sec > 0.0)
}

pub fn tick_status_effects(effects: &mut Vec<ActiveStatusEffect>, dt: f64) {
    for eff in effects.iter_mut() {
        eff.remaining_sec -= dt;
    }
    effects.retain(|e| e.remaining_sec > 0.0);
}

#[must_use]
fn item_label(id: BlockId) -> &'static str {
    t_item_name(id.0).unwrap_or_else(|| item_name_ru(id))
}

impl<W: EngineWorld> MinecraftEngine<W> {
    // --- Difficulty & Game Rules ---

    pub fn set_difficulty(&mut self, next: DifficultyId, announce: bool) {
        self.difficulty = next;
        let cfg = get_difficulty_config(next);
        if !cfg.hostiles_allowed {
            self.mobs.despawn_hostiles();
            self.hunger = self.max_hunger;
        }
        if announce {
            self.show_toast(format!("Сложность: {}", cfg.label_ru));
        }
        self.hud_dirty = true;
    }

    #[must_use]
    pub const fn get_game_rule(&self, rule: GameRuleId) -> bool {
        self.game_rules.get(rule)
    }

    pub fn set_game_rule(&mut self, rule: GameRuleId, value: bool, announce: bool) {
        self.game_rules.set(rule, value);
        if announce {
            let meta = get_game_rule_meta(rule);
            self.show_toast(format!(
                "Правило «{}»: {}",
                meta.label_ru,
                if value { "ВКЛ" } else { "ВЫКЛ" }
            ));
        }
        self.hud_dirty = true;
    }

    // --- Modals & Overlays ---

    pub fn open_inventory(&mut self, crafting_table: bool) {
        if self.app_state == AppState::Playing {
            self.clear_all_inputs();
            self.chat_open = false;
            self.using_crafting_table = crafting_table;
            self.app_state = AppState::Inventory;
            self.hud_dirty = true;
        } else if self.app_state.is_resumable_overlay() && self.app_state != AppState::Paused {
            self.resume_game();
        }
    }

    pub fn open_furnace(&mut self) {
        if self.app_state == AppState::Playing {
            self.clear_all_inputs();
            self.using_crafting_table = false;
            self.app_state = AppState::Furnace;
            self.hud_dirty = true;
        }
    }

    pub fn open_anvil(&mut self) {
        if self.app_state == AppState::Playing {
            self.clear_all_inputs();
            self.using_crafting_table = false;
            self.active_chest_key = None;
            self.active_beacon_pos = None;
            self.app_state = AppState::Anvil;
            self.hud_dirty = true;
        }
    }

    pub fn open_trade(&mut self) {
        if self.app_state == AppState::Playing {
            self.clear_all_inputs();
            self.using_crafting_table = false;
            self.active_chest_key = None;
            self.app_state = AppState::Trade;
            self.hud_dirty = true;
        }
    }

    pub fn open_smithing(&mut self) {
        if self.app_state == AppState::Playing {
            self.clear_all_inputs();
            self.chat_open = false;
            self.app_state = AppState::Smithing;
            self.hud_dirty = true;
        }
    }

    pub fn open_world_map(&mut self) {
        if self.app_state == AppState::WorldMap {
            self.resume_game();
            return;
        }
        if matches!(self.app_state, AppState::Playing | AppState::Paused) {
            self.clear_all_inputs();
            self.chat_open = false;
            self.app_state = AppState::WorldMap;
            self.hud_dirty = true;
        }
    }

    pub fn open_advancements(&mut self) {
        if self.app_state == AppState::Advancements {
            self.resume_game();
            return;
        }
        if matches!(self.app_state, AppState::Playing | AppState::Paused) {
            self.clear_all_inputs();
            self.chat_open = false;
            self.app_state = AppState::Advancements;
            self.hud_dirty = true;
        }
    }

    pub fn open_multiplayer(&mut self, initial_room_id: Option<&str>) {
        if let Some(id) = initial_room_id {
            let trimmed = id.trim();
            if !trimmed.is_empty() {
                self.multiplayer.room_id = trimmed.to_ascii_uppercase();
            }
        }
        if self.app_state == AppState::Multiplayer {
            self.resume_game();
            return;
        }
        if self.app_state == AppState::Title {
            self.start_game(None, None);
        }
        self.clear_all_inputs();
        self.chat_open = false;
        self.app_state = AppState::Multiplayer;
        self.hud_dirty = true;
    }

    pub fn open_google_drive(&mut self) {
        if self.app_state == AppState::GDrive {
            self.resume_game();
            return;
        }
        self.gdrive_opened_from_title = self.app_state == AppState::Title;
        self.clear_all_inputs();
        self.chat_open = false;
        self.app_state = AppState::GDrive;
        self.hud_dirty = true;
    }

    pub fn open_google_sheets(&mut self) {
        if self.app_state == AppState::GSheets {
            self.resume_game();
            return;
        }
        self.gsheets_opened_from_title = self.app_state == AppState::Title
            || (self.app_state == AppState::Workspace && self.workspace_opened_from_title)
            || (self.app_state == AppState::Gmail && self.gmail_opened_from_title);
        self.workspace_opened_from_title = false;
        self.gmail_opened_from_title = false;
        self.clear_all_inputs();
        self.chat_open = false;
        self.app_state = AppState::GSheets;
        self.hud_dirty = true;
    }

    pub fn open_gmail(&mut self) {
        if self.app_state == AppState::Gmail {
            self.resume_game();
            return;
        }
        self.gmail_opened_from_title = self.app_state == AppState::Title
            || (self.app_state == AppState::Workspace && self.workspace_opened_from_title);
        self.workspace_opened_from_title = false;
        self.clear_all_inputs();
        self.chat_open = false;
        self.app_state = AppState::Gmail;
        self.hud_dirty = true;
    }

    pub fn open_google_maps(&mut self) {
        if self.app_state == AppState::GMaps {
            self.resume_game();
            return;
        }
        self.gmaps_opened_from_title = self.app_state == AppState::Title
            || (self.app_state == AppState::Workspace && self.workspace_opened_from_title);
        self.workspace_opened_from_title = false;
        self.clear_all_inputs();
        self.chat_open = false;
        self.app_state = AppState::GMaps;
        self.hud_dirty = true;
    }

    pub fn open_google_workspace(&mut self) {
        if self.app_state == AppState::Workspace {
            self.resume_game();
            return;
        }
        self.workspace_opened_from_title = self.app_state == AppState::Title;
        self.clear_all_inputs();
        self.chat_open = false;
        self.app_state = AppState::Workspace;
        self.hud_dirty = true;
    }

    pub fn open_chest(&mut self, x: i32, y: i32, z: i32) {
        if self.app_state != AppState::Playing {
            return;
        }
        let dim_str = match self.dimension {
            DimensionId::Overworld => "overworld",
            DimensionId::Nether => "nether",
            DimensionId::End => "end",
        };
        let key = chest_pos_key(dim_str, x, y, z);
        let is_first_open = !self.opened_chests.contains(&key) && !self.chest_storages.contains_key(&key);
        let slots = get_or_create_chest_slots(&mut self.chest_storages, &key);
        let has_diamond = slots.iter().flatten().any(|s| s.id == BlockId::DIAMOND);
        if is_first_open {
            self.opened_chests.insert(key.clone());
            self.add_xp(0.35);
            self.unlock_advancement(AdvancementId::TreasureHunter);
            if has_diamond {
                self.unlock_advancement(AdvancementId::Diamonds);
            }
            self.particle_system
                .emit_burst(x as f32 + 0.5, y as f32 + 1.0, z as f32 + 0.5, "#ffdf6b", 14, false);
        }
        self.push_audio(EngineAudioEvent::ChestOpen);
        self.clear_all_inputs();
        self.using_crafting_table = false;
        self.active_chest_key = Some(key);
        self.app_state = AppState::Chest;
        self.hud_dirty = true;
    }

    pub fn update_active_chest(
        &mut self,
        next_chest: Vec<Option<InventorySlot>>,
        next_inventory: Vec<Option<InventorySlot>>,
    ) {
        if let Some(key) = self.active_chest_key.clone() {
            self.chest_storages.insert(key, next_chest);
        }
        self.inventory = next_inventory;
        self.hud_dirty = true;
    }

    pub fn open_enchanting_table(&mut self, x: i32, y: i32, z: i32) {
        if self.app_state != AppState::Playing {
            return;
        }
        let mut shelves = 0u32;
        for dy in -1..=2 {
            for dz in -3..=3 {
                for dx in -3..=3 {
                    if self.active_world().get_block(x + dx, y + dy, z + dz) == BlockId::BOOKSHELF {
                        shelves += 1;
                    }
                }
            }
        }
        self.active_enchant_bookshelves = shelves.min(15);
        self.clear_all_inputs();
        self.using_crafting_table = false;
        self.active_chest_key = None;
        self.app_state = AppState::Enchant;
        self.hud_dirty = true;
    }

    // --- Forging, Enchanting, Trading, Beacons ---

    pub fn apply_anvil_forge(
        &mut self,
        primary_idx: usize,
        secondary_idx: Option<usize>,
        custom_name: &str,
    ) -> bool {
        let Some(primary) = self.inventory.get(primary_idx).and_then(|s| s.clone()) else {
            return false;
        };
        let secondary = secondary_idx
            .filter(|&i| i != primary_idx)
            .and_then(|i| self.inventory.get(i).and_then(|s| s.clone()));
        let Some(preview) = compute_anvil_preview(&primary, secondary.as_ref(), custom_name) else {
            self.show_toast("Невозможно объединить эти предметы на наковальне");
            return false;
        };
        if self.mode != GameMode::Creative && self.xp_level < preview.xp_cost {
            self.show_toast(format!("Нужен {} ур. опыта для ковки!", preview.xp_cost));
            return false;
        }
        if self.mode != GameMode::Creative {
            self.xp_level = self.xp_level.saturating_sub(preview.xp_cost);
        }
        let display_name = get_display_item_name(&preview.result);
        self.inventory[primary_idx] = Some(preview.result);
        if let (Some(sec_idx), Some(sec)) = (secondary_idx.filter(|&i| i != primary_idx), secondary) {
            if sec.count > 1 {
                let mut next_sec = sec;
                next_sec.count -= 1;
                self.inventory[sec_idx] = Some(next_sec);
            } else {
                self.inventory[sec_idx] = None;
            }
        }
        self.push_audio(EngineAudioEvent::AnvilClang);
        self.particle_system.emit_burst(
            self.player.x as f32,
            (self.player.y + 1.1) as f32,
            self.player.z as f32,
            "#facc15",
            14,
            false,
        );
        self.show_toast(format!("Выковано: {display_name}!"));
        true
    }

    pub fn open_beacon(&mut self, x: i32, y: i32, z: i32) {
        if self.app_state != AppState::Playing {
            return;
        }
        self.sync_beacon_at(x, y, z, None);
        self.clear_all_inputs();
        self.using_crafting_table = false;
        self.active_chest_key = None;
        self.active_beacon_pos = Some([x, y, z]);
        self.app_state = AppState::Beacon;
        self.hud_dirty = true;
    }

    pub fn sync_beacon_at(
        &mut self,
        x: i32,
        y: i32,
        z: i32,
        override_effect: Option<Option<BeaconEffectId>>,
    ) {
        let world_ref = match self.dimension {
            DimensionId::Overworld => &self.overworld,
            DimensionId::Nether => &self.nether,
            DimensionId::End => &self.end,
        };
        let _ = self.beacon_system.sync_at(
            |bx, by, bz| world_ref.get_block(bx, by, bz),
            x,
            y,
            z,
            override_effect,
        );
    }

    pub fn set_beacon_effect(&mut self, effect: Option<BeaconEffectId>) -> bool {
        let Some([x, y, z]) = self.active_beacon_pos else {
            return false;
        };
        let tier = compute_beacon_pyramid_tier(|bx, by, bz| self.active_world().get_block(bx, by, bz), x, y, z);
        let sky_clear = has_beacon_sky_access(
            |bx, by, bz| self.active_world().get_block(bx, by, bz),
            |id| is_block_solid(id) && id != BlockId::GLASS && id != BlockId::BEACON,
            x,
            y,
            z,
            64,
        );
        if let Some(eff) = effect
            && (!sky_clear || !is_beacon_effect_unlocked(eff, tier))
        {
            self.show_toast("Постройте большую пирамиду из драгоценных блоков под маяком!");
            return false;
        }
        self.sync_beacon_at(x, y, z, Some(effect));
        if let Some(eff) = effect {
            self.push_audio(EngineAudioEvent::BeaconActivate);
            self.unlock_advancement(AdvancementId::Beaconator);
            self.particle_system.emit_burst(
                x as f32 + 0.5,
                y as f32 + 1.2,
                z as f32 + 0.5,
                "#67e8f9",
                22,
                false,
            );
            let label = match eff {
                BeaconEffectId::Speed => "Скорость",
                BeaconEffectId::Haste => "Спешка",
                BeaconEffectId::JumpBoost => "Прыгучесть",
                BeaconEffectId::Regeneration => "Регенерация",
            };
            self.show_toast(format!("Маяк активирован: {label}!"));
        } else {
            self.show_toast("Аура маяка отключена");
        }
        true
    }

    pub fn execute_villager_trade(&mut self, offer: &VillagerTradeOffer) -> bool {
        let hero_discount = has_status_effect(&self.status_effects, StatusEffectId::HeroOfVillage);
        let mut effective = offer.clone();
        if hero_discount {
            effective.cost_count = ((f64::from(effective.cost_count) * 0.65).floor() as u32).max(1);
        }
        if self.mode == GameMode::Creative {
            let added = add_item_to_inventory(
                &mut self.inventory,
                effective.reward_id,
                effective.reward_count,
            );
            if added == 0 {
                self.show_toast("Инвентарь переполнен");
                return false;
            }
        } else {
            let Some(next_inv) = execute_trade(&self.inventory, &effective) else {
                self.show_toast("Недостаточно ресурсов для обмена");
                return false;
            };
            self.inventory = next_inv;
        }
        self.add_xp(0.32);
        self.unlock_advancement(AdvancementId::VillagerTrader);
        self.push_audio(EngineAudioEvent::Pickup);
        self.show_toast(format!(
            "Обмен выполнен: {}× {}!",
            effective.reward_count,
            item_label(effective.reward_id)
        ));
        true
    }

    pub fn apply_smithing_upgrade(&mut self, slot_idx: usize) -> bool {
        let Some(base) = self.inventory.get(slot_idx).and_then(|s| s.clone()) else {
            self.show_toast("Выберите алмазный инструмент или броню");
            return false;
        };
        let has_ingot = self.mode == GameMode::Creative
            || count_item_in_slots(&self.inventory, BlockId::NETHERITE_INGOT) >= 1;
        if !has_ingot {
            self.show_toast("Нужен Незеритовый слиток");
            return false;
        }
        let Some(upgraded) = smithing_netherite_upgrade(&base) else {
            self.show_toast("Этот предмет нельзя улучшить незеритом");
            return false;
        };
        if self.mode != GameMode::Creative {
            let _ = remove_items_from_inventory(&mut self.inventory, BlockId::NETHERITE_INGOT, 1);
        }
        let upgraded_id = upgraded.id;
        self.inventory[slot_idx] = Some(upgraded);
        self.push_audio(EngineAudioEvent::AnvilClang);
        self.unlock_advancement(AdvancementId::NetheriteAge);
        self.particle_system.emit_burst(
            self.player.x as f32,
            (self.player.y + 1.1) as f32,
            self.player.z as f32,
            "#a855f7",
            16,
            false,
        );
        self.show_toast(format!("Выковано: {} (Незерит)!", item_label(upgraded_id)));
        true
    }

    pub fn enchant_inventory_slot(&mut self, slot_idx: usize, offer: &EnchantOffer) -> bool {
        let Some(mut slot) = self.inventory.get(slot_idx).and_then(|s| s.clone()) else {
            return false;
        };
        if self.mode != GameMode::Creative && self.xp_level < offer.xp_cost {
            self.show_toast(format!("Нужен {} ур. опыта для зачарования!", offer.xp_cost));
            return false;
        }
        if self.mode != GameMode::Creative {
            self.xp_level = self.xp_level.saturating_sub(offer.xp_cost);
        }
        let mut meta = slot.meta.unwrap_or_default();
        meta.enchant = Some((offer.id, offer.level));
        slot.meta = Some(meta);
        let id = slot.id;
        self.inventory[slot_idx] = Some(slot);
        self.push_audio(EngineAudioEvent::Advancement);
        self.show_toast(format!("Зачаровано: {} ({})!", item_label(id), offer.label));
        true
    }

    // --- Builder Tools & Undo Stack ---

    pub(crate) fn mark_light_area_dirty(&mut self, wx: i32, wz: i32) {
        let cx = wx.div_euclid(CHUNK_SIZE);
        let cz = wz.div_euclid(CHUNK_SIZE);
        for dz in -1..=1 {
            for dx in -1..=1 {
                self.active_world_mut().mark_chunk_dirty(cx + dx, cz + dz);
            }
        }
    }

    pub fn apply_batch_voxel_edits(&mut self, edits: &[VoxelEdit], label: &str) -> u32 {
        let mut previous_blocks = Vec::with_capacity(edits.len());
        let mut placed = 0u32;
        for &edit in edits {
            let prev = self.active_world().get_block(edit.x, edit.y, edit.z);
            if prev == BlockId::BEDROCK || prev == edit.block_id {
                continue;
            }
            if self
                .active_world_mut()
                .set_block(edit.x, edit.y, edit.z, edit.block_id)
            {
                previous_blocks.push(VoxelEdit {
                    x: edit.x,
                    y: edit.y,
                    z: edit.z,
                    block_id: prev,
                });
                placed += 1;
                if edit.block_id == BlockId::TORCH
                    || edit.block_id == BlockId::GLOWSTONE
                    || prev == BlockId::TORCH
                    || prev == BlockId::GLOWSTONE
                {
                    self.mark_light_area_dirty(edit.x, edit.z);
                }
            }
        }
        if !previous_blocks.is_empty() {
            if self.build_undo_history.len() >= 20 {
                self.build_undo_history.remove(0);
            }
            self.build_undo_history.push(UndoBatch {
                label: label.to_string(),
                dimension: self.dimension,
                previous_blocks,
            });
            self.blocks_placed = self.blocks_placed.saturating_add(placed);
            self.push_audio(EngineAudioEvent::BlockPlace(SoundMaterial::Wood));
            self.show_toast(format!("{label} ({placed} блоков)"));
        }
        placed
    }

    pub fn build_structure(&mut self, blueprint: BlueprintId) -> u32 {
        let cx = self.player.x.floor() as i32 + 4;
        let cy = self.player.y.floor() as i32;
        let cz = self.player.z.floor() as i32;
        let mut edits = Vec::new();
        match blueprint {
            BlueprintId::OakCabin => {
                for dx in -2..=2 {
                    for dz in -2..=2 {
                        edits.push(VoxelEdit { x: cx + dx, y: cy - 1, z: cz + dz, block_id: BlockId::COBBLESTONE });
                        edits.push(VoxelEdit { x: cx + dx, y: cy + 3, z: cz + dz, block_id: BlockId::OAK_PLANKS });
                        let edge = dx.abs() == 2 || dz.abs() == 2;
                        if edge {
                            for dy in 0..=2 {
                                if dx == 0 && dz == -2 && dy <= 1 {
                                    continue;
                                }
                                let id = if dx.abs() == 2 && dz.abs() == 2 {
                                    BlockId::OAK_LOG
                                } else if dy == 1 && (dx == 0 || dz == 0) {
                                    BlockId::GLASS
                                } else {
                                    BlockId::OAK_PLANKS
                                };
                                edits.push(VoxelEdit { x: cx + dx, y: cy + dy, z: cz + dz, block_id: id });
                            }
                        }
                    }
                }
                edits.push(VoxelEdit { x: cx, y: cy + 2, z: cz, block_id: BlockId::GLOWSTONE });
            }
            BlueprintId::WatchTower => {
                for dy in 0..=7 {
                    for dx in -1..=1 {
                        for dz in -1..=1 {
                            if dx == 0 && dz == 0 && dy < 7 {
                                continue;
                            }
                            edits.push(VoxelEdit {
                                x: cx + dx,
                                y: cy + dy,
                                z: cz + dz,
                                block_id: if dy == 7 { BlockId::BRICKS } else { BlockId::COBBLESTONE },
                            });
                        }
                    }
                }
            }
            BlueprintId::StoneBridge => {
                for dx in 0..=8 {
                    for dz in -1..=1 {
                        edits.push(VoxelEdit { x: cx + dx, y: cy, z: cz + dz, block_id: BlockId::BRICKS });
                    }
                }
            }
            BlueprintId::NetherShrine => {
                for dx in -2..=2 {
                    for dz in -2..=2 {
                        edits.push(VoxelEdit { x: cx + dx, y: cy - 1, z: cz + dz, block_id: BlockId::OBSIDIAN });
                    }
                }
                edits.push(VoxelEdit { x: cx, y: cy, z: cz, block_id: BlockId::GLOWSTONE });
            }
        }
        let label = format!("Построено: {}", blueprint.label_ru());
        let placed = self.apply_batch_voxel_edits(&edits, &label);
        if placed > 0 {
            self.structures_built = self.structures_built.saturating_add(1);
            self.check_neo_journal_completions();
        }
        placed
    }

    pub fn fill_region(&mut self, block_id: BlockId, radius: i32) -> u32 {
        let r = radius.clamp(1, 12);
        let cx = self.player.x.floor() as i32;
        let cy = self.player.y.floor() as i32 - 1;
        let cz = self.player.z.floor() as i32;
        let mut edits = Vec::with_capacity(((r * 2 + 1) * (r * 2 + 1)) as usize);
        for dz in -r..=r {
            for dx in -r..=r {
                edits.push(VoxelEdit { x: cx + dx, y: cy, z: cz + dz, block_id });
            }
        }
        let label = if block_id == BlockId::AIR {
            format!("Расчистка R={r}")
        } else {
            format!("Площадка R={r}")
        };
        self.apply_batch_voxel_edits(&edits, &label)
    }

    pub fn build_sphere(&mut self, block_id: BlockId, radius: i32, hollow: bool) -> u32 {
        let r = radius.clamp(2, 10);
        let cx = self.player.x.floor() as i32;
        let cy = self.player.y.floor() as i32 + 1;
        let cz = self.player.z.floor() as i32;
        let r_sq = r * r;
        let inner_sq = (r - 1) * (r - 1);
        let mut edits = Vec::new();
        for dy in -r..=r {
            for dz in -r..=r {
                for dx in -r..=r {
                    let d2 = dx * dx + dy * dy + dz * dz;
                    if d2 <= r_sq && (!hollow || d2 >= inner_sq) {
                        edits.push(VoxelEdit { x: cx + dx, y: cy + dy, z: cz + dz, block_id });
                    }
                }
            }
        }
        let label = if hollow {
            format!("Купол R={r}")
        } else {
            format!("Сфера R={r}")
        };
        let placed = self.apply_batch_voxel_edits(&edits, &label);
        if placed > 0 {
            self.structures_built = self.structures_built.saturating_add(1);
            self.check_neo_journal_completions();
        }
        placed
    }

    pub fn build_pyramid(&mut self, block_id: BlockId, radius: i32, hollow: bool) -> u32 {
        let r = radius.clamp(2, 12);
        let cx = self.player.x.floor() as i32;
        let cy = self.player.y.floor() as i32;
        let cz = self.player.z.floor() as i32;
        let mut edits = Vec::new();
        for layer in 0..=r {
            let span = r - layer;
            for dz in -span..=span {
                for dx in -span..=span {
                    if hollow && layer < r && dx.abs() < span && dz.abs() < span {
                        continue;
                    }
                    edits.push(VoxelEdit { x: cx + dx, y: cy + layer, z: cz + dz, block_id });
                }
            }
        }
        let label = if hollow {
            format!("Полая пирамида R={r}")
        } else {
            format!("Пирамида R={r}")
        };
        let placed = self.apply_batch_voxel_edits(&edits, &label);
        if placed > 0 {
            self.structures_built = self.structures_built.saturating_add(1);
            self.check_neo_journal_completions();
        }
        placed
    }

    pub fn undo_last_build(&mut self) -> Option<(String, u32)> {
        let batch = self.build_undo_history.pop()?;
        if batch.dimension != self.dimension {
            self.build_undo_history.push(batch);
            self.show_toast("Последняя постройка находится в другом измерении");
            return None;
        }
        let mut restored = 0u32;
        for prev in batch.previous_blocks.iter().rev() {
            if self
                .active_world_mut()
                .set_block(prev.x, prev.y, prev.z, prev.block_id)
            {
                restored += 1;
            }
        }
        self.push_audio(EngineAudioEvent::BlockBreak(SoundMaterial::Wood));
        self.show_toast(format!("Отменено: {} ({restored} блоков)", batch.label));
        Some((batch.label, restored))
    }

    pub fn pick_target_block(&mut self) -> bool {
        let Some(hit) = self.current_target else {
            return false;
        };
        let picked = BlockId(hit.block_id);
        if picked == BlockId::AIR {
            return false;
        }
        for i in 0..HOTBAR_SIZE {
            if self.inventory[i].as_ref().is_some_and(|s| s.id == picked) {
                self.select_hotbar_slot(i);
                self.push_audio(EngineAudioEvent::Pickup);
                return true;
            }
        }
        for i in HOTBAR_SIZE..self.inventory.len() {
            if self.inventory[i].as_ref().is_some_and(|s| s.id == picked) {
                self.inventory.swap(self.selected_slot, i);
                self.push_audio(EngineAudioEvent::Pickup);
                self.show_toast(format!("Выбран блок: {}", item_label(picked)));
                return true;
            }
        }
        if self.mode == GameMode::Creative {
            self.inventory[self.selected_slot] = Some(InventorySlot::new(picked, 64));
            self.push_audio(EngineAudioEvent::Pickup);
            self.show_toast(format!("Выдан блок: {}", item_label(picked)));
            return true;
        }
        false
    }

    pub fn grant_starter_kit(&mut self, kit_id: StarterKitId) -> usize {
        let kit = get_starter_kit(kit_id);
        for item in kit.items {
            add_item_to_inventory(&mut self.inventory, item.id, item.count);
        }
        self.push_audio(EngineAudioEvent::Pickup);
        self.show_toast(format!("Выдан: {}", kit.label_ru));
        kit.items.len()
    }

    #[must_use]
    pub fn world_info_summary(&self) -> String {
        let preset_cfg = get_world_preset_config(self.world_preset);
        let diff_cfg = get_difficulty_config(self.difficulty);
        let dim_label = match self.dimension {
            DimensionId::Nether => "Незер",
            DimensionId::End => "Край",
            DimensionId::Overworld => "Обычный мир",
        };
        format!(
            "Мир «{}» · Тип: {} · Измерение: {} · Сложность: {} · Отмены /undo: {}",
            self.active_world().seed(),
            preset_cfg.label_ru,
            dim_label,
            diff_cfg.label_ru,
            self.build_undo_history.len()
        )
    }

    // --- Modes, Shaders, Weather, Camera, Settings, Audio, Inventory ---

    pub fn set_game_mode(&mut self, mode: GameMode) {
        self.mode = mode;
        if mode == GameMode::Creative {
            self.hp = self.max_hp;
            self.hunger = self.max_hunger;
            self.oxygen = self.max_oxygen;
        } else {
            self.player.flying = false;
        }
        self.show_toast(format!(
            "Режим: {}",
            if mode == GameMode::Creative {
                "Творческий"
            } else {
                "Выживание"
            }
        ));
    }

    pub fn set_time_of_day(&mut self, preset: TimeOfDayPreset) {
        self.sky.set_preset(preset);
        let ru = match preset {
            TimeOfDayPreset::Dawn => "Рассвет",
            TimeOfDayPreset::Day => "День",
            TimeOfDayPreset::Sunset => "Закат",
            TimeOfDayPreset::Night => "Ночь",
        };
        self.show_toast(format!("Время: {ru}"));
    }

    pub fn set_normalized_time_of_day(&mut self, time_of_day: f64) {
        self.sky.time_of_day = normalize_photo_time(time_of_day);
        self.hud_dirty = true;
    }

    pub fn set_photo_fov_override(&mut self, fov: Option<f64>) {
        self.photo_fov_override = fov.map(|v| f64::from(clamp_photo_fov(v)));
        if let Some(f) = self.photo_fov_override {
            self.camera.fov = f;
        }
        self.hud_dirty = true;
    }

    pub fn set_shader_mode(&mut self, mode: ShaderMode, notify: bool) {
        self.shader_mode = mode;
        let enabled = mode != ShaderMode::Off;
        self.shader_pack_enabled = enabled;
        self.post_pipeline.set_enabled(enabled);
        if notify {
            let label = match mode {
                ShaderMode::V2 => "Графика V2 (4K POM + WebGPU) ВКЛ",
                ShaderMode::Neo => "Шейдеры Neo 2.0 ВКЛ",
                ShaderMode::Vibrant => "Шейдеры+: Vibrant Visuals ВКЛ",
                ShaderMode::Standard => "Шейдеры: BSL ВКЛ",
                ShaderMode::Off => "Шейдеры: ВЫКЛ",
            };
            self.show_toast(label);
        } else {
            self.hud_dirty = true;
        }
    }

    pub fn toggle_shader_pack(&mut self) {
        self.set_shader_mode(cycle_shader_mode(self.shader_mode), true);
    }

    pub fn set_color_grade(&mut self, grade: ColorGradeId, notify: bool) {
        self.color_grade = grade;
        let cfg = get_color_grade_config(grade);
        if notify {
            self.show_toast(format!("Цветокоррекция: {}", cfg.label_ru));
        } else {
            self.hud_dirty = true;
        }
    }

    pub fn face_sun(&mut self) {
        let angle = self.sky.time_of_day * TAU;
        let sx = angle.cos() * 115.0;
        let sy = angle.sin() * 115.0;
        let sz = -28.0;
        let horiz = sx.hypot(sz).max(1.0);
        self.player.yaw = (-sx).atan2(-sz);
        self.player.pitch = sy.atan2(horiz).clamp(-0.45, 0.55);
        self.camera.yaw = self.player.yaw;
        self.camera.pitch = self.player.pitch;
        self.camera.recompute_forward();
    }

    pub fn set_weather(&mut self, weather: WeatherType, immediate: bool) {
        self.sky.set_weather(weather, immediate);
        if weather == WeatherType::Clear && immediate {
            self.weather_system.clear();
        }
        let label = match weather {
            WeatherType::Rain => "Дождь",
            WeatherType::Snow => "Снег",
            WeatherType::Clear => "Ясно",
        };
        self.show_toast(format!("Погода: {label}"));
    }

    pub fn cycle_weather(&mut self) {
        let next = match self.sky.weather {
            WeatherType::Clear => WeatherType::Rain,
            WeatherType::Rain => WeatherType::Snow,
            WeatherType::Snow => WeatherType::Clear,
        };
        self.set_weather(next, false);
    }

    pub fn toggle_camera_view(&mut self) {
        self.camera_view = match self.camera_view {
            CameraView::First => CameraView::Third,
            CameraView::Third => CameraView::First,
        };
        self.show_toast(if self.camera_view == CameraView::Third {
            "Вид от 3-го лица"
        } else {
            "Вид от 1-го лица"
        });
    }

    /// Adjusts render distance from `MIN_RENDER_DISTANCE` up to Canary's 512-chunk horizon!
    pub fn set_render_distance(&mut self, chunks: i32) {
        self.render_distance = chunks.clamp(MIN_RENDER_DISTANCE, CANARY_MAX_RENDER_DISTANCE);
        self.chunks_fully_streamed = false;
        self.last_stream_chunk_x = i32::MAX;
        self.hud_dirty = true;
    }

    pub fn set_graphics_quality(&mut self, quality: GraphicsQuality) {
        self.graphics_quality = quality;
        let cfg = get_graphics_preset_config(quality);
        self.render_distance = cfg.render_distance as i32;
        self.last_stream_chunk_x = i32::MAX;
        self.chunks_fully_streamed = false;
        if cfg.disable_shaders {
            self.set_shader_mode(ShaderMode::Off, false);
        }
        let scale = self
            .perf_controller
            .budgets()
            .particle_scale
            .min(f64::from(cfg.particle_density_cap)) as f32;
        self.particle_system.set_density_scale(scale);
        self.weather_system.set_density_scale(scale);
        self.atmosphere_particles
            .set_density_scale(if cfg.disable_atmosphere_particles { 0.0 } else { scale });
        let label = match quality {
            GraphicsQuality::UltraLite => "Ультра лайт",
            GraphicsQuality::Low => "Низкое",
            GraphicsQuality::Medium => "Среднее",
            GraphicsQuality::High => "Высокое",
            GraphicsQuality::Ultra => "Ультра",
        };
        self.show_toast(format!("Качество графики: {label}"));
    }

    pub fn set_player_settings(&mut self, next: PlayerSettings) {
        self.player_settings = sanitize_player_settings(Some(PartialPlayerSettings {
            fov: Some(next.fov),
            mouse_sensitivity: Some(next.mouse_sensitivity),
            invert_y: Some(next.invert_y),
            auto_jump: Some(next.auto_jump),
        }));
        if !self.spyglass_zooming && !self.quick_zooming {
            self.camera.fov =
                compute_effective_base_fov(self.player_settings.fov, self.camera.aspect);
        }
        self.hud_dirty = true;
    }

    pub fn toggle_mute(&mut self) {
        self.muted = !self.muted;
        self.audio_settings.muted = self.muted;
        if self.muted {
            self.audio_events.push(EngineAudioEvent::SilenceAmbient);
        }
        self.hud_dirty = true;
    }

    pub fn set_audio_volume(&mut self, channel: AudioChannel, value: f64) {
        let clamped = value.clamp(0.0, 1.0);
        match channel {
            AudioChannel::Master => self.audio_settings.master = clamped,
            AudioChannel::Music => self.audio_settings.music = clamped,
            AudioChannel::Ambient => self.audio_settings.ambient = clamped,
            AudioChannel::Sfx => self.audio_settings.sfx = clamped,
        }
        self.hud_dirty = true;
    }

    pub fn set_sound2_enabled(&mut self, enabled: bool) {
        self.sound2_enabled = enabled;
        self.hud_dirty = true;
    }

    pub fn select_hotbar_slot(&mut self, index: usize) {
        if index < HOTBAR_SIZE && index != self.selected_slot {
            self.selected_slot = index;
            trigger_equip_dip(&mut self.camera_feel);
            self.viewmodel.held_item = self.held_item();
            self.hud_dirty = true;
        }
    }

    pub fn set_inventory(&mut self, next: Vec<Option<InventorySlot>>) {
        self.inventory = next;
        self.viewmodel.held_item = self.held_item();
        self.hud_dirty = true;
    }

    pub fn set_armor(&mut self, next: ArmorLoadout) {
        self.armor = next;
        self.avatar.update_armor(&self.armor);
        self.hud_dirty = true;
    }

    pub fn set_offhand_slot(&mut self, slot: Option<InventorySlot>) {
        self.offhand_slot = slot;
        self.avatar
            .update_offhand(self.offhand_slot.as_ref().map(|s| s.id));
        self.viewmodel.offhand_item = self.offhand_slot.as_ref().map(|s| s.id);
        self.hud_dirty = true;
    }

    pub fn swap_offhand(&mut self) {
        let current = self.inventory[self.selected_slot].take();
        self.inventory[self.selected_slot] = self.offhand_slot.take();
        self.offhand_slot = current;
        self.avatar
            .update_offhand(self.offhand_slot.as_ref().map(|s| s.id));
        self.viewmodel.held_item = self.held_item();
        self.viewmodel.offhand_item = self.offhand_slot.as_ref().map(|s| s.id);
        trigger_equip_dip(&mut self.camera_feel);
        self.push_audio(EngineAudioEvent::Pickup);
        self.hud_dirty = true;
    }

    pub fn give_creative_item(&mut self, id: BlockId) {
        add_item_to_inventory(&mut self.inventory, id, 64);
        self.push_audio(EngineAudioEvent::Pickup);
        self.hud_dirty = true;
    }

    // --- Dimensions, Waypoints, Chat, Raids, Status Effects & XP ---

    pub fn travel_to_dimension(&mut self, target: DimensionId) {
        if target != self.dimension {
            self.switch_dimension(target);
        }
    }

    pub(crate) fn switch_dimension(&mut self, target: DimensionId) {
        self.clear_world_entities();
        self.rendered_chunks.clear();
        self.portal_timer = 0.0;
        self.portal_overlay = 0.0;
        self.portal_cooldown = 3.5;
        self.dimension = target;

        match target {
            DimensionId::Nether => {
                self.end_boss.sync_dragon(&self.end_dragon, false);
                let landing = if self.nether_arrival_built {
                    [4.0, 27.1, 6.2]
                } else {
                    self.nether_arrival_built = true;
                    let mut bridge = EngineWorldBridge(&mut self.nether);
                    build_arrival_portal(&mut bridge, 4.0, 26.0, 4.0)
                };
                self.player.x = landing[0];
                self.player.y = landing[1];
                self.player.z = landing[2];
                self.player.yaw = -PI * 0.46;
                self.player.pitch = -0.06;
                self.player.vx = 0.0;
                self.player.vy = 0.0;
                self.player.vz = 0.0;
                self.player.gliding = false;
                self.unlock_advancement(AdvancementId::EnterNether);
                self.show_toast("Вы вошли в Незер · Ищите Крепость Незера на востоке!");
            }
            DimensionId::End => {
                self.player.x = 0.5;
                self.player.y = f64::from(END_ISLAND_BASE_Y) + 1.15;
                self.player.z = f64::from(END_ARRIVAL_Z) + 0.5;
                self.player.yaw = 0.0;
                self.player.pitch = 0.12;
                self.player.vx = 0.0;
                self.player.vy = 0.0;
                self.player.vz = 0.0;
                self.player.gliding = false;
                self.end_boss.sync_dragon(&self.end_dragon, true);
                if self.end_dragon.phase != EnderDragonPhase::Dead {
                    self.active_boss = Some(ActiveBossHud {
                        name: "Дракон Края".to_string(),
                        hp: self.end_dragon.hp.ceil() as u32,
                        max_hp: self.end_dragon.max_hp as u32,
                    });
                }
                self.unlock_advancement(AdvancementId::EnterEnd);
                self.push_audio(EngineAudioEvent::DragonRoar);
                self.show_toast("Вы вошли в Край · Уничтожьте Кристаллы Края и победите Дракона!");
            }
            DimensionId::Overworld => {
                self.end_boss.sync_dragon(&self.end_dragon, false);
                let spawn = self
                    .custom_spawn
                    .unwrap_or_else(|| self.overworld.find_safe_spawn());
                self.player.x = spawn[0];
                self.player.y = spawn[1];
                self.player.z = spawn[2];
                self.player.vx = 0.0;
                self.player.vy = 0.0;
                self.player.vz = 0.0;
                self.player.gliding = false;
                self.show_toast("Возвращение в Обычный мир!");
            }
        }

        self.geo_markers.set_visible(target == DimensionId::Overworld);
        self.ultra_models
            .set_dimension_active(target == DimensionId::Overworld);
        self.last_stream_chunk_x = i32::MAX;
        self.chunks_fully_streamed = false;
        self.push_audio(EngineAudioEvent::Advancement);
        self.particle_system.emit_burst(
            self.player.x as f32,
            (self.player.y + 1.1) as f32,
            self.player.z as f32,
            "#c084fc",
            24,
            false,
        );
        self.hud_dirty = true;
    }

    pub fn set_chat_open(&mut self, open: bool) {
        self.chat_open = open;
        if open {
            self.clear_all_inputs();
        }
        self.hud_dirty = true;
    }

    pub fn push_system_chat(&mut self, text: impl Into<String>) {
        let id = format!("sys-{}", self.chat_messages.len() + 1);
        self.chat_messages.push(ChatMessage {
            id,
            sender: "Система".to_string(),
            text: text.into(),
            kind: ChatKind::System,
            ts: self.world_stats.play_time_seconds as u64,
        });
        if self.chat_messages.len() > 40 {
            let drain = self.chat_messages.len() - 40;
            self.chat_messages.drain(0..drain);
        }
        self.hud_dirty = true;
    }

    pub fn add_waypoint(&mut self, name: &str, color: &str) -> WorldWaypoint {
        let wp = WorldWaypoint {
            id: format!("wp-{}", self.waypoints.len() + 1),
            name: name.trim().to_string(),
            x: self.player.x.round() as i32,
            y: self.player.y.round() as i32,
            z: self.player.z.round() as i32,
            dimension: to_nav_dimension(self.dimension),
            color: color.to_string(),
            created_at_ms: (self.world_stats.play_time_seconds * 1000.0) as u64,
        };
        self.waypoints.push(wp.clone());
        self.show_toast(format!(
            "Метка «{}» (X:{} Y:{} Z:{})",
            wp.name, wp.x, wp.y, wp.z
        ));
        wp
    }

    pub fn remove_waypoint(&mut self, id: &str) {
        self.waypoints.retain(|w| w.id != id);
        self.hud_dirty = true;
    }

    pub fn teleport_to(&mut self, x: f64, y: f64, z: f64) {
        self.player.x = x;
        self.player.y = y;
        self.player.z = z;
        self.player.vx = 0.0;
        self.player.vy = 0.0;
        self.player.vz = 0.0;
        self.air_peak_y = y;
        self.last_stream_chunk_x = i32::MAX;
        self.chunks_fully_streamed = false;
        self.hud_dirty = true;
    }

    pub fn start_pillager_raid(&mut self) {
        if self.raid.active {
            return;
        }
        self.raid = super::types::RaidHudState {
            active: true,
            wave: 1,
            max_waves: 3,
            remaining_mobs: 4,
        };
        self.spawn_raid_wave(1);
        self.push_audio(EngineAudioEvent::RaidHorn);
        self.push_system_chat("⚔ Начался рейд разбойников! Волна 1 / 3!");
        self.show_toast("⚔ Рейд разбойников! Волна 1 / 3");
    }

    pub(crate) fn spawn_raid_wave(&mut self, wave: u8) {
        let kinds: &[&str] = match wave {
            1 => &["pillager", "pillager", "pillager", "pillager"],
            2 => &["pillager", "pillager", "evoker", "pillager"],
            _ => &["pillager", "evoker", "ravager", "pillager", "evoker"],
        };
        self.raid.remaining_mobs = kinds.len() as u32;
        for (idx, kind) in kinds.iter().enumerate() {
            let ang = (idx as f64 / kinds.len() as f64) * TAU;
            let sx = self.player.x + ang.cos() * 14.0;
            let sz = self.player.z + ang.sin() * 14.0;
            let sy = f64::from(
                self.active_world()
                    .find_highest_solid_y(sx.floor() as i32, sz.floor() as i32)
                    + 1,
            )
            .max(20.0);
            self.mobs.spawn_mob(kind, sx, sy, sz);
        }
    }

    pub fn send_chat_or_command(&mut self, raw: &str) -> bool {
        let seed = self.overworld.seed().to_string();
        let actions = self.chat_command_system.execute(raw, &seed);
        if actions.is_empty() {
            return false;
        }
        for action in actions {
            match action {
                ChatCommandAction::BroadcastChat(text) => {
                    let id = format!("chat-{}", self.chat_messages.len() + 1);
                    self.chat_messages.push(ChatMessage {
                        id,
                        sender: self.multiplayer.player_name.clone(),
                        text,
                        kind: ChatKind::Player,
                        ts: self.world_stats.play_time_seconds as u64,
                    });
                }
                ChatCommandAction::SystemNotice(msg) => self.push_system_chat(msg),
                ChatCommandAction::ClearChat => self.chat_messages.clear(),
                ChatCommandAction::HealPlayer => {
                    self.hp = self.max_hp;
                    self.hunger = self.max_hunger;
                    self.oxygen = self.max_oxygen;
                    self.push_audio(EngineAudioEvent::Pickup);
                }
                ChatCommandAction::TeleportSpawn => {
                    if self.dimension != DimensionId::Overworld {
                        self.travel_to_dimension(DimensionId::Overworld);
                    }
                    let spawn = self
                        .custom_spawn
                        .unwrap_or_else(|| self.overworld.find_safe_spawn());
                    self.teleport_to(spawn[0], spawn[1], spawn[2]);
                }
                ChatCommandAction::Teleport { x, y, z } => {
                    self.teleport_to(f64::from(x) + 0.5, f64::from(y), f64::from(z) + 0.5);
                }
                ChatCommandAction::GiveItem { item_id, count } => {
                    add_item_to_inventory(&mut self.inventory, item_id, u32::from(count));
                    self.push_audio(EngineAudioEvent::Pickup);
                }
                ChatCommandAction::SetTime(preset) => self.set_time_of_day(preset),
                ChatCommandAction::SetWeather(w) => self.set_weather(w, true),
                ChatCommandAction::SetGameMode(m) => self.set_game_mode(m),
                ChatCommandAction::SetDifficulty(d) => self.set_difficulty(d, false),
                ChatCommandAction::SetGameRule { rule, value } => {
                    self.set_game_rule(rule, value, true);
                }
                ChatCommandAction::ApplyEffect {
                    effect,
                    duration_sec,
                } => self.apply_status_effect(effect, Some(f64::from(duration_sec))),
                ChatCommandAction::SetShaderMode(mode) => self.set_shader_mode(mode, true),
                ChatCommandAction::SetColorGrade(grade) => self.set_color_grade(grade, true),
                ChatCommandAction::GrantKit(kit) => {
                    let _ = self.grant_starter_kit(kit);
                }
                ChatCommandAction::GrantXp(levels) => self.grant_xp_levels(levels),
                ChatCommandAction::SummonMob(kind) => {
                    let sx = self.player.x + self.camera.forward[0] * 6.0;
                    let sz = self.player.z + self.camera.forward[2] * 6.0;
                    let sy = self.player.y.max(f64::from(
                        self.active_world()
                            .find_highest_solid_y(sx.floor() as i32, sz.floor() as i32)
                            + 1,
                    ));
                    self.mobs.spawn_mob(kind, sx, sy, sz);
                }
                ChatCommandAction::StartRaid => self.start_pillager_raid(),
                ChatCommandAction::TravelDimension(dim) => {
                    self.travel_to_dimension(from_nav_dimension(dim));
                }
                ChatCommandAction::AddWaypoint(name) => {
                    let _ = self.add_waypoint(&name, "#38bdf8");
                }
                ChatCommandAction::UndoLastBuild => {
                    let _ = self.undo_last_build();
                }
            }
        }
        self.hud_dirty = true;
        true
    }

    pub fn apply_status_effect(
        &mut self,
        effect: Option<StatusEffectId>,
        duration_sec: Option<f64>,
    ) {
        let Some(eff) = effect else {
            self.status_effects.clear();
            self.show_toast("Эффекты статуса сняты");
            return;
        };
        let meta = get_status_effect_meta(eff);
        let sec = duration_sec.unwrap_or(f64::from(meta.default_duration_sec));
        upsert_status_effect(&mut self.status_effects, eff, sec);
        self.push_audio(EngineAudioEvent::Pickup);
        self.show_toast(format!("Эффект: {} ({}с)", meta.label_ru, sec.round() as u32));
    }

    pub fn grant_xp_levels(&mut self, levels: u32) {
        let safe = levels.clamp(1, 100);
        self.xp_level = self.xp_level.saturating_add(safe);
        self.push_audio(EngineAudioEvent::Pickup);
        self.show_toast(format!("+{safe} ур. опыта (всего {})", self.xp_level));
    }

    pub(crate) fn add_xp(&mut self, amount: f64) {
        self.xp_progress += amount;
        while self.xp_progress >= 1.0 {
            self.xp_progress -= 1.0;
            self.xp_level = self.xp_level.saturating_add(1);
        }
    }

    pub(crate) fn unlock_advancement(&mut self, id: AdvancementId) {
        if let Some(def) = try_unlock_advancement(&mut self.unlocked_advancements, id) {
            self.advancement_banner = Some(def);
            self.advancement_banner_timer = 3.8;
            self.add_xp(f64::from(def.xp_reward));
            self.push_audio(EngineAudioEvent::Advancement);
            self.hud_dirty = true;
        }
    }

    pub(crate) fn check_neo_journal_completions(&mut self) {
        let summary = evaluate_neo_journal(&NeoJournalInput {
            blocks_mined: self.blocks_mined,
            blocks_placed: self.blocks_placed,
            mobs_defeated: self.mobs_defeated,
            distance_meters: self.world_stats.distance_walked,
            biomes_visited_count: self.biomes_visited.len() as u32,
            structures_built: self.structures_built,
            best_combo_streak: self.neo_combat.best_streak,
            advancements_unlocked: self.unlocked_advancements.len() as u32,
        });
        for ch in summary.challenges {
            if ch.completed && self.completed_neo_challenges.insert(ch.id.to_string()) {
                self.xp_level = self.xp_level.saturating_add(ch.reward_xp_levels);
                self.push_audio(EngineAudioEvent::Advancement);
                self.show_toast(format!(
                    "Испытание Neo: {} (+{} ур. опыта)",
                    ch.title_ru, ch.reward_xp_levels
                ));
            }
        }
    }

    // --- World Snapshot Export ---

    #[must_use]
    pub fn export_world_snapshot(&self) -> SavedWorldData {
        let chests = self
            .chest_storages
            .iter()
            .map(|(k, slots)| (k.clone(), slots.iter().flatten().cloned().collect()))
            .collect();
        let beacons = self
            .beacon_system
            .export_all()
            .into_iter()
            .map(|b| SavedBeaconRef {
                x: b.x,
                y: b.y,
                z: b.z,
                effect: b.effect,
            })
            .collect();
        SavedWorldData {
            seed: self.active_world().seed().to_string(),
            mode: self.mode,
            difficulty: Some(self.difficulty),
            world_preset: Some(self.world_preset),
            color_grade: Some(self.color_grade),
            structures_built: self.structures_built,
            biomes_visited: self
                .biomes_visited
                .iter()
                .map(|b| format!("{b:?}"))
                .collect(),
            best_combo_streak: self.neo_combat.best_streak,
            game_rules: Some(self.game_rules),
            stats: Some(self.world_stats),
            player: SavedPlayerPose {
                x: self.player.x,
                y: self.player.y,
                z: self.player.z,
                yaw: self.player.yaw,
                pitch: self.player.pitch,
            },
            spawn_point: self.custom_spawn,
            weather: Some(self.sky.weather),
            opened_chests: self.opened_chests.iter().cloned().collect(),
            chests,
            advancements: self.unlocked_advancements.iter().copied().collect(),
            hp: self.hp,
            hunger: self.hunger,
            xp_level: self.xp_level,
            xp_progress: self.xp_progress,
            time_of_day: self.sky.time_of_day,
            day_count: self.sky.day_count,
            inventory: self
                .inventory
                .iter()
                .map(|opt| opt.clone().unwrap_or_else(|| InventorySlot::new(BlockId::AIR, 0)))
                .collect(),
            offhand_slot: self.offhand_slot.clone(),
            beacons,
            armor: Some(self.armor),
            selected_slot: self.selected_slot,
            blocks_mined: self.blocks_mined,
            blocks_placed: self.blocks_placed,
            mobs_defeated: self.mobs_defeated,
            modifications: self.active_world().export_modifications(),
        }
    }

    pub fn save_world(&mut self) -> bool {
        let snapshot = self.export_world_snapshot();
        let ok = self.save_store.write_saved_world(snapshot);
        self.show_toast(if ok {
            "Мир сохранён!"
        } else {
            "Не удалось сохранить мир"
        });
        ok
    }
}

impl MinecraftEngine<SparseVoxelWorld> {
    pub fn import_world_snapshot(&mut self, data: &SavedWorldData, toast_label: Option<&str>) -> bool {
        if !data.is_valid() {
            return false;
        }
        let preset = data.world_preset.unwrap_or(WorldPresetId::Default);
        self.reset_world_with_seed(&data.seed, data.mode, preset);
        self.active_world_mut().import_modifications(&data.modifications);
        self.player.x = data.player.x;
        self.player.y = data.player.y;
        self.player.z = data.player.z;
        self.player.yaw = data.player.yaw;
        self.player.pitch = data.player.pitch;
        self.custom_spawn = data.spawn_point;
        self.opened_chests = data.opened_chests.iter().cloned().collect();
        self.unlocked_advancements = data.advancements.iter().copied().collect();
        if let Some(w) = data.weather {
            self.sky.set_weather(w, true);
        }
        if let Some(diff) = data.difficulty {
            self.set_difficulty(diff, false);
        }
        self.hp = data.hp.min(self.max_hp);
        self.hunger = data.hunger.min(self.max_hunger);
        self.xp_level = data.xp_level;
        self.xp_progress = data.xp_progress;
        self.sky.time_of_day = data.time_of_day;
        self.sky.day_count = data.day_count;
        if data.inventory.len() == self.inventory.len() {
            self.inventory = data
                .inventory
                .iter()
                .map(|slot| {
                    if slot.id == BlockId::AIR || slot.count == 0 {
                        None
                    } else {
                        Some(slot.clone())
                    }
                })
                .collect();
        }
        self.offhand_slot = data.offhand_slot.clone();
        let raw_armor = data.armor.unwrap_or_default();
        self.armor = ArmorLoadout {
            helmet: raw_armor
                .helmet
                .filter(|&id| get_armor_spec(id).is_some_and(|s| s.slot == ArmorSlot::Helmet)),
            chestplate: raw_armor.chestplate.filter(|&id| {
                id == BlockId::ELYTRA
                    || get_armor_spec(id).is_some_and(|s| s.slot == ArmorSlot::Chestplate)
            }),
            leggings: raw_armor
                .leggings
                .filter(|&id| get_armor_spec(id).is_some_and(|s| s.slot == ArmorSlot::Leggings)),
            boots: raw_armor
                .boots
                .filter(|&id| get_armor_spec(id).is_some_and(|s| s.slot == ArmorSlot::Boots)),
        };
        self.avatar.update_armor(&self.armor);
        self.selected_slot = data.selected_slot.min(HOTBAR_SIZE - 1);
        self.blocks_mined = data.blocks_mined;
        self.blocks_placed = data.blocks_placed;
        self.mobs_defeated = data.mobs_defeated;
        self.structures_built = data.structures_built;
        if let Some(grade) = data.color_grade {
            self.color_grade = grade;
        }
        self.neo_combat = NeoCombatState {
            best_streak: data.best_combo_streak,
            ..NeoCombatState::default()
        };
        if let Some(rules) = data.game_rules {
            self.game_rules = rules;
        }
        if let Some(stats) = data.stats {
            self.world_stats = stats;
        }
        for b in &data.beacons {
            self.sync_beacon_at(b.x, b.y, b.z, Some(b.effect));
        }
        self.start_game(Some(self.mode), None);
        if let Some(label) = toast_label {
            self.show_toast(format!("Загружен мир из Google Диска: «{label}»!"));
        } else {
            self.show_toast("Сохранённый мир загружен!");
        }
        true
    }

    pub fn load_saved_world(&mut self) -> bool {
        let Some(data) = self.save_store.read_saved_world().cloned() else {
            return false;
        };
        self.import_world_snapshot(&data, None)
    }
}

/// Ensures `ItemMeta` is available for external callers constructing custom items.
#[must_use]
pub fn with_custom_name(mut slot: InventorySlot, name: String) -> InventorySlot {
    let mut meta = slot.meta.unwrap_or_else(ItemMeta::default);
    meta.custom_name = Some(name);
    slot.meta = Some(meta);
    slot
}
