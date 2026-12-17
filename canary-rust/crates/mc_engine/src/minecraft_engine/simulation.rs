//! Frame-by-frame simulation loop (`step`), combat & damage mitigation,
//! mining & right-click block/item interaction, explosions, projectiles,
//! directional circular chunk streaming (up to 512-chunk Canary radius),
//! Sound 2.0 voxel acoustics, and HUD snapshot construction for `MinecraftEngine`.

use std::f64::consts::{PI, TAU};

use mc_audio_core::acoustics::{probe_voxel_acoustics, scan_nearby_world_emitters};
use mc_audio_core::audio_mixer::{MovementSfxKind, get_movement_sfx_kind};
use mc_gameplay::armor::{
    MAX_ARMOR_DEFENSE, MAX_ARMOR_TOUGHNESS, compute_armor_totals, compute_mitigated_damage,
};
use mc_gameplay::beacon::{
    BeaconEffectId, compute_beacon_pyramid_tier, has_beacon_sky_access,
};
use mc_gameplay::block_id::{
    BlockId, SoundMaterial, block_particle_color, block_sound_material, is_block_solid,
    item_name_ru,
};
use mc_gameplay::block_support::{
    collect_unsupported_column_blocks, step_lava_burn_damage,
};
use mc_gameplay::chest_storage::{chest_pos_key, get_or_create_chest_slots};
use mc_gameplay::difficulty::{
    get_difficulty_config, scale_hunger_drain, scale_incoming_damage,
};
use mc_gameplay::enchanting::{
    consume_item_durability, get_efficiency_speed_multiplier, get_sharpness_bonus_damage,
    roll_fortune_bonus_count,
};
use mc_gameplay::farming::{is_wheat_crop_block, roll_crop_harvest};
use mc_gameplay::mob_loot::roll_mob_loot;
use mc_gameplay::neo_combat::{evaluate_aerial_crit, register_combat_hit, step_neo_combat};
use mc_gameplay::status_effects::StatusEffectId;
use mc_gameplay::trading::count_item_in_slots;
use mc_math::chunk_streaming::{
    CHUNK_SIZE, compute_chunk_cache_limit, compute_worker_streaming_caps,
    for_each_concentric_circular_chunk, is_chunk_in_circular_radius,
};
use mc_math::distant_horizons::LodBiome;
use mc_math::graphics_math::fast_chunk_key;
use mc_math::raycast::raycast_voxel_bounded_into;
use mc_simulation::advancements::{
    AdvancementId, TOTAL_ADVANCEMENTS, compute_drop_throw_velocity,
};
use mc_simulation::dimensions::{DimensionId, ignite_nether_portal_at};
use mc_simulation::end_dimension::{damage_ender_dragon, place_eye_in_portal_frame};
use mc_simulation::gameplay_polish::{
    CameraFeelInput, is_sword_item, step_camera_feel, trigger_damage_tilt,
};
use mc_simulation::neo_remaster::compute_handheld_light_spec;
use mc_simulation::physics::{
    MovementInput, PLAYER_EYE_HEIGHT, block_intersects_player, step_player_physics,
};
use mc_simulation::weather_sim::WeatherType;
use mc_telemetry::hud_prefs::compute_heading_degrees;
use mc_telemetry::i18n::t_item_name;
use mc_telemetry::player_settings::{
    AutoJumpState, compute_effective_base_fov, should_trigger_auto_jump,
};

use crate::chat_command_system::GameMode;
use crate::drop_system::DropEvent;
use crate::end_boss::EndBossRenderer;
use crate::projectile_system::{ProjectileKind, ProjectileMobTarget, ProjectileOwner};

use super::actions::{has_status_effect, tick_status_effects, upsert_status_effect};
use super::types::{
    ActiveBeaconHud, AppState, CameraView, CardinalDirection, DeathLocation, EngineAudioEvent,
    EngineWorld, EngineWorldBridge, EngineWorldRefBridge, HOTBAR_SIZE, HudSnapshot,
    InspectedMobHud, UltraAssetsHudStatus, VibrationSource, to_acoustic_dimension,
    to_nav_dimension,
};
use super::{MinecraftEngine, add_item_to_inventory, consume_slot_item};

#[must_use]
fn item_label(id: BlockId) -> &'static str {
    t_item_name(id.0).unwrap_or_else(|| item_name_ru(id))
}

#[must_use]
const fn biome_label_ru(biome: LodBiome) -> &'static str {
    match biome {
        LodBiome::Plains => "Равнины",
        LodBiome::OakForest => "Дубовый лес",
        LodBiome::BirchForest => "Берёзовый лес",
        LodBiome::Taiga => "Тайга",
        LodBiome::Swamp => "Болото",
        LodBiome::Desert => "Пустыня",
        LodBiome::SnowyPeaks => "Снежные пики",
        LodBiome::NetherWastes => "Пустоши Незера",
        LodBiome::SoulValley => "Долина песка душ",
        LodBiome::NetherFortress => "Крепость Незера",
        LodBiome::TheEnd => "Край",
    }
}

#[must_use]
const fn is_block_placeable(id: BlockId) -> bool {
    id.0 > 0 && (id.0 < 100 || (id.0 >= 203 && id.0 <= 225))
}

#[must_use]
const fn is_interactive_block(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::CRAFTING_TABLE
            | BlockId::FURNACE
            | BlockId::CHEST
            | BlockId::ENCHANTING_TABLE
            | BlockId::ANVIL
            | BlockId::BEACON
            | BlockId::SMITHING_TABLE
            | BlockId::JUKEBOX
            | BlockId::CAMPFIRE
            | BlockId::DOOR_CLOSED
            | BlockId::DOOR_OPEN
            | BlockId::BED
    )
}

#[must_use]
fn base_attack_damage(held: Option<BlockId>) -> u32 {
    match held {
        Some(BlockId::NETHERITE_SWORD) => 9,
        Some(BlockId::DIAMOND_SWORD | BlockId::TRIDENT) => 8,
        Some(BlockId::IRON_SWORD | BlockId::DIAMOND_AXE | BlockId::NETHERITE_AXE) => 7,
        Some(BlockId::STONE_SWORD | BlockId::IRON_AXE) => 6,
        Some(BlockId::WOOD_SWORD | BlockId::STONE_AXE) => 5,
        Some(BlockId::WOOD_AXE | BlockId::DIAMOND_PICKAXE | BlockId::NETHERITE_PICKAXE) => 4,
        Some(BlockId::IRON_PICKAXE | BlockId::STONE_PICKAXE) => 3,
        _ => 2,
    }
}

#[must_use]
fn mining_duration_seconds(
    block: BlockId,
    held: Option<BlockId>,
    creative: bool,
    efficiency_mult: f64,
) -> f64 {
    if block == BlockId::BEDROCK && !creative {
        return f64::INFINITY;
    }
    if creative {
        return 0.05;
    }
    let base = match block {
        BlockId::OBSIDIAN | BlockId::ANCIENT_DEBRIS => 4.2,
        BlockId::DIAMOND_ORE | BlockId::EMERALD_ORE | BlockId::IRON_ORE | BlockId::GOLD_ORE => 1.8,
        BlockId::STONE | BlockId::COBBLESTONE | BlockId::BRICKS | BlockId::COAL_ORE => 1.25,
        BlockId::OAK_LOG | BlockId::BIRCH_LOG | BlockId::SPRUCE_LOG | BlockId::OAK_PLANKS => 0.9,
        BlockId::DIRT | BlockId::GRASS | BlockId::SAND | BlockId::GRAVEL => 0.45,
        BlockId::TORCH | BlockId::TALL_GRASS | BlockId::WHEAT_STAGE_0 | BlockId::WHEAT_STAGE_2 => {
            0.08
        }
        _ => 0.75,
    };
    let tool_speed = match held {
        Some(BlockId::NETHERITE_PICKAXE | BlockId::NETHERITE_AXE | BlockId::NETHERITE_SHOVEL) => 4.5,
        Some(BlockId::DIAMOND_PICKAXE | BlockId::DIAMOND_AXE | BlockId::DIAMOND_SHOVEL) => 3.8,
        Some(BlockId::IRON_PICKAXE | BlockId::IRON_AXE | BlockId::IRON_SHOVEL) => 2.8,
        Some(BlockId::STONE_PICKAXE | BlockId::STONE_AXE | BlockId::STONE_SHOVEL) => 2.0,
        Some(BlockId::WOOD_PICKAXE | BlockId::WOOD_AXE | BlockId::WOOD_SHOVEL) => 1.45,
        _ => 1.0,
    };
    (base / (tool_speed * efficiency_mult.max(1.0))).max(0.06)
}

#[must_use]
const fn is_ore_block(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::COAL_ORE
            | BlockId::IRON_ORE
            | BlockId::GOLD_ORE
            | BlockId::DIAMOND_ORE
            | BlockId::EMERALD_ORE
            | BlockId::QUARTZ_ORE
            | BlockId::ANCIENT_DEBRIS
    )
}

#[must_use]
const fn is_gravity_block(id: BlockId) -> bool {
    matches!(id, BlockId::SAND | BlockId::GRAVEL)
}

impl<W: EngineWorld> MinecraftEngine<W> {
    // --- Main Frame Tick (`step`) ---

    /// Advances the entire engine simulation by `dt` seconds (clamped to `[0, 0.1]`).
    pub fn step(&mut self, raw_dt: f64) {
        if self.disposed {
            return;
        }
        let dt = raw_dt.clamp(0.0, 0.1);
        self.water_time += dt;

        if self.toast_timer > 0.0 {
            self.toast_timer -= dt;
            if self.toast_timer <= 0.0 {
                self.toast_message = None;
                self.hud_dirty = true;
            }
        }
        if self.advancement_banner_timer > 0.0 {
            self.advancement_banner_timer -= dt;
            if self.advancement_banner_timer <= 0.0 {
                self.advancement_banner = None;
                self.hud_dirty = true;
            }
        }
        if self.damage_flash > 0.0 {
            self.damage_flash = (self.damage_flash - dt * 1.8).max(0.0);
        }
        if self.camera_trauma > 0.0 {
            self.camera_trauma = (self.camera_trauma - dt * 2.4).max(0.0);
        }

        if self.app_state == AppState::Title {
            self.title_orbit_angle += dt * 0.09;
            let radius = 22.0;
            self.camera.position = [
                self.player.x + self.title_orbit_angle.cos() * radius,
                (self.player.y + 11.0).max(34.0),
                self.player.z + self.title_orbit_angle.sin() * radius,
            ];
            self.sky.update(dt * 0.35, self.dimension, true, false);
            self.stream_chunks();
            return;
        }

        if matches!(self.app_state, AppState::Paused | AppState::GameOver) {
            return;
        }

        if self.hitstop_timer > 0.0 {
            self.hitstop_timer = (self.hitstop_timer - dt).max(0.0);
            let world_ref = match self.dimension {
                DimensionId::Overworld => &self.overworld,
                DimensionId::Nether => &self.nether,
                DimensionId::End => &self.end,
            };
            let _ = self
                .particle_system
                .update(dt as f32, |x, y, z| is_block_solid(world_ref.get_block(x, y, z)));
            return;
        }

        let active_play = self.app_state == AppState::Playing;
        let key_forward = if active_play {
            let fwd = i32::from(self.keys.contains("KeyW") || self.keys.contains("ArrowUp"));
            let back = i32::from(self.keys.contains("KeyS") || self.keys.contains("ArrowDown"));
            f64::from(fwd - back)
        } else {
            0.0
        };
        let key_strafe = if active_play {
            let right = i32::from(self.keys.contains("KeyD") || self.keys.contains("ArrowRight"));
            let left = i32::from(self.keys.contains("KeyA") || self.keys.contains("ArrowLeft"));
            f64::from(right - left)
        } else {
            0.0
        };
        let forward = if active_play {
            (key_forward + self.virtual_forward).clamp(-1.0, 1.0)
        } else {
            0.0
        };
        let strafe = if active_play {
            (key_strafe + self.virtual_strafe).clamp(-1.0, 1.0)
        } else {
            0.0
        };

        let prev_x = self.player.x;
        let prev_z = self.player.z;
        let prev_on_ground = self.player.on_ground;
        let pre_step_vy = self.player.vy;
        if prev_on_ground {
            self.air_peak_y = self.player.y;
        } else if self.player.y > self.air_peak_y {
            self.air_peak_y = self.player.y;
        }

        let feet_pre = self.active_world().get_block(
            self.player.x.floor() as i32,
            (self.player.y + 0.3).floor() as i32,
            self.player.z.floor() as i32,
        );
        let head_pre = self.active_world().get_block(
            self.player.x.floor() as i32,
            (self.player.y + 1.3).floor() as i32,
            self.player.z.floor() as i32,
        );
        let in_cobweb = feet_pre == BlockId::COBWEB || head_pre == BlockId::COBWEB;
        let beacon_speed_mult = if self.beacon_system.active_aura == Some(BeaconEffectId::Speed) {
            1.32
        } else {
            1.0
        };
        let swiftness_mult =
            (if has_status_effect(&self.status_effects, StatusEffectId::Swiftness) {
                1.38
            } else {
                1.0
            }) * beacon_speed_mult
                * (if in_cobweb { 0.28 } else { 1.0 });

        // Spyglass & quick-zoom state
        let wants_spyglass = active_play
            && ((self.right_mouse_held && self.held_item() == Some(BlockId::SPYGLASS))
                || (self.keys.contains("KeyZ") && self.has_spyglass()));
        let wants_quick_zoom = active_play && self.keys.contains("KeyZ") && !wants_spyglass;
        if wants_spyglass != self.spyglass_zooming || wants_quick_zoom != self.quick_zooming {
            if wants_spyglass != self.spyglass_zooming {
                self.spyglass_zooming = wants_spyglass;
                self.push_audio(EngineAudioEvent::SpyglassClick(wants_spyglass));
            }
            self.quick_zooming = wants_quick_zoom;
            self.hud_dirty = true;
        }

        if self.hit_marker_timer > 0.0 {
            self.hit_marker_timer = (self.hit_marker_timer - dt).max(0.0);
        }
        if self.last_hit_mob_timer > 0.0 {
            self.last_hit_mob_timer = (self.last_hit_mob_timer - dt).max(0.0);
            if self.last_hit_mob_timer == 0.0 {
                self.last_hit_mob_id = None;
            }
        }
        if self.attack_cooldown > 0.0 {
            self.attack_cooldown = (self.attack_cooldown - dt).max(0.0);
        }
        if self.bow_charging && active_play && self.held_item() == Some(BlockId::BOW) {
            self.bow_charge = (self.bow_charge + dt / 0.85).min(1.0);
        } else if self.bow_charging {
            self.bow_charging = false;
            self.bow_charge = 0.0;
        }

        // Player movement physics (when not mounted on a boat/minecart/horse)
        if self.vehicle_system.riding_boat_id.is_none()
            && self.vehicle_system.riding_minecart_id.is_none()
            && self.horse_system.riding_horse_id.is_none()
        {
            let world_ref = match self.dimension {
                DimensionId::Overworld => &self.overworld,
                DimensionId::Nether => &self.nether,
                DimensionId::End => &self.end,
            };
            let fluid_bridge = EngineWorldRefBridge(world_ref);
            let fluid_flow = self.world_sim.fluids.compute_flow_vector(
                &fluid_bridge,
                self.player.x,
                self.player.y + 0.35,
                self.player.z,
            );
            let sneak_input = active_play
                && (self.keys.contains("KeyC")
                    || self.keys.contains("ControlLeft")
                    || self.virtual_sneak);
            let auto_jump = active_play
                && should_trigger_auto_jump(
                    AutoJumpState {
                        enabled: self.player_settings.auto_jump,
                        on_ground: self.player.on_ground,
                        flying: self.player.flying,
                        sneaking: sneak_input,
                        in_water: self.player.in_water,
                        forward_input: forward,
                        x: self.player.x,
                        y: self.player.y,
                        z: self.player.z,
                        yaw: self.player.yaw,
                    },
                    |bx, by, bz| is_block_solid(world_ref.get_block(bx, by, bz)),
                );
            let movement = MovementInput {
                forward,
                strafe,
                jump_held: active_play
                    && (self.keys.contains("Space") || self.virtual_jump_held || auto_jump),
                jump_just_pressed: active_play && (self.jump_just_pressed || auto_jump),
                sprint: active_play
                    && (self.keys.contains("ShiftLeft")
                        || self.keys.contains("ShiftRight")
                        || self.double_tap_sprint.active
                        || self.virtual_sprint),
                sneak: sneak_input,
                creative: self.mode == GameMode::Creative,
                wearing_elytra: self.armor.chestplate == Some(BlockId::ELYTRA),
                speed_multiplier: swiftness_mult,
                fluid_current: Some(fluid_flow),
            };
            step_player_physics(&mut self.player, &movement, dt, |bx, by, bz| {
                world_ref.get_block(bx, by, bz)
            });

            if prev_on_ground && !self.player.on_ground && self.player.vy > 2.5 {
                self.world_stats.jumps = self.world_stats.jumps.saturating_add(1);
            }
            if (self.beacon_system.active_aura == Some(BeaconEffectId::JumpBoost)
                || has_status_effect(&self.status_effects, StatusEffectId::JumpBoost))
                && prev_on_ground
                && !self.player.on_ground
                && self.player.vy > 4.0
            {
                let boost = if has_status_effect(&self.status_effects, StatusEffectId::JumpBoost) {
                    1.36
                } else {
                    1.24
                };
                self.player.vy *= boost;
            }
        }
        self.jump_just_pressed = false;

        let shield_equipped = self.held_item() == Some(BlockId::SHIELD)
            || self
                .offhand_slot
                .as_ref()
                .is_some_and(|s| s.id == BlockId::SHIELD);
        self.blocking_with_shield = active_play
            && shield_equipped
            && (self.player.sneaking || (self.right_mouse_held && !self.spyglass_zooming));

        // Nether & End portal warp timers
        if self.portal_cooldown > 0.0 {
            self.portal_cooldown = (self.portal_cooldown - dt).max(0.0);
        }
        let feet_block = self.active_world().get_block(
            self.player.x.floor() as i32,
            (self.player.y + 0.3).floor() as i32,
            self.player.z.floor() as i32,
        );
        let head_block = self.active_world().get_block(
            self.player.x.floor() as i32,
            (self.player.y + 1.3).floor() as i32,
            self.player.z.floor() as i32,
        );
        let inside_nether_portal = active_play
            && self.portal_cooldown <= 0.0
            && (feet_block == BlockId::NETHER_PORTAL || head_block == BlockId::NETHER_PORTAL);
        let inside_end_portal = active_play
            && self.portal_cooldown <= 0.0
            && (feet_block == BlockId::END_PORTAL || head_block == BlockId::END_PORTAL);
        if inside_end_portal {
            self.portal_timer += dt;
            self.portal_overlay = (self.portal_timer / 0.45).min(1.0);
            if self.portal_timer >= 0.45 {
                let target = if self.dimension == DimensionId::End {
                    DimensionId::Overworld
                } else {
                    DimensionId::End
                };
                self.switch_dimension(target);
                return;
            }
        } else if inside_nether_portal {
            self.portal_timer += dt;
            self.portal_overlay = (self.portal_timer / 1.45).min(1.0);
            if self.portal_timer >= 1.45 {
                let target = if self.dimension == DimensionId::Overworld {
                    DimensionId::Nether
                } else {
                    DimensionId::Overworld
                };
                self.switch_dimension(target);
                return;
            }
        } else {
            self.portal_timer = (self.portal_timer - dt * 2.5).max(0.0);
            self.portal_overlay = (self.portal_overlay - dt * 2.5).max(0.0);
        }

        // Play time, distance, pressure plate TNT trap, jump/land/footstep foley
        let step_dist = (self.player.x - prev_x).hypot(self.player.z - prev_z);
        if active_play {
            self.world_stats.play_time_seconds += dt;
            if step_dist > 0.0 && step_dist < 8.0 {
                self.world_stats.distance_walked += step_dist;
            }
        }
        let under_block = self.active_world().get_block(
            self.player.x.floor() as i32,
            (self.player.y - 0.2).floor() as i32,
            self.player.z.floor() as i32,
        );
        let under_sound = block_sound_material(under_block);

        if self.pressure_plate_cooldown > 0.0 {
            self.pressure_plate_cooldown = (self.pressure_plate_cooldown - dt).max(0.0);
        }
        if active_play
            && self.pressure_plate_cooldown <= 0.0
            && matches!(
                feet_block,
                BlockId::PRESSURE_PLATE | BlockId::PRESSURE_PLATE_PRESSED
            )
        {
            let px = self.player.x.floor() as i32;
            let py = self.player.y.floor() as i32;
            let pz = self.player.z.floor() as i32;
            let mut triggered = false;
            for dy in -2..=0 {
                for dz in -1..=1 {
                    for dx in -1..=1 {
                        if self.active_world().get_block(px + dx, py + dy, pz + dz) == BlockId::TNT
                        {
                            let fuse = 1.7 + self.rng.next_f64() * 0.25;
                            self.ignite_tnt(px + dx, py + dy, pz + dz, fuse);
                            triggered = true;
                        }
                    }
                }
            }
            if triggered {
                self.pressure_plate_cooldown = 4.0;
                self.unlock_advancement(AdvancementId::DungeonRaider);
                self.show_toast("Сработала ловушка в пустынной пирамиде! Бегите!");
            }
        }

        if active_play {
            if prev_on_ground && !self.player.on_ground && !self.player.in_water && self.player.vy > 4.0 {
                self.push_audio(EngineAudioEvent::Jump(under_sound));
            }
            let fall_dist = (self.air_peak_y - self.player.y).max(0.0);
            match get_movement_sfx_kind(
                self.was_on_ground,
                self.player.on_ground,
                self.was_in_water,
                self.player.in_water,
                fall_dist,
            ) {
                MovementSfxKind::SplashEnter => {
                    self.push_audio(EngineAudioEvent::WaterSplash(true));
                }
                MovementSfxKind::SplashExit => {
                    self.push_audio(EngineAudioEvent::WaterSplash(false));
                }
                MovementSfxKind::LandHeavy => {
                    self.push_audio(EngineAudioEvent::Land {
                        material: under_sound,
                        heavy: true,
                    });
                }
                MovementSfxKind::LandSoft => {
                    self.push_audio(EngineAudioEvent::Land {
                        material: under_sound,
                        heavy: false,
                    });
                }
                MovementSfxKind::None => {}
            }
        }
        self.was_on_ground = self.player.on_ground;
        self.was_in_water = self.player.in_water;

        if self.player.last_fall_damage > 0 {
            self.damage_player(self.player.last_fall_damage, false, false);
        }

        // Footsteps & swimming strokes
        if self.player.in_water && step_dist > 0.001 {
            self.walk_bob_phase += step_dist * 1.8;
            self.swim_stroke_dist += step_dist;
            if self.swim_stroke_dist >= 2.25 {
                self.swim_stroke_dist = 0.0;
                self.push_audio(EngineAudioEvent::SwimStroke);
            }
        } else if self.player.on_ground && step_dist > 0.001 {
            self.walk_bob_phase += step_dist * 2.8;
            self.footstep_dist += step_dist;
            let stride = if self.player.sprinting {
                1.65
            } else if self.player.sneaking {
                2.3
            } else {
                1.95
            };
            if self.footstep_dist >= stride {
                self.footstep_dist = 0.0;
                let wet = self.dimension == DimensionId::Overworld
                    && self.sky.weather == WeatherType::Rain
                    && self.sky.weather_blend > 0.25
                    && !self.last_player_sheltered;
                let armored = self.armor.helmet.is_some()
                    || self.armor.chestplate.is_some()
                    || self.armor.leggings.is_some()
                    || self.armor.boots.is_some();
                self.push_audio(EngineAudioEvent::Footstep {
                    material: under_sound,
                    sprinting: self.player.sprinting,
                    sneaking: self.player.sneaking,
                    wet,
                    armored,
                });
                let vib = if self.player.sprinting {
                    VibrationSource::Sprint
                } else {
                    VibrationSource::Step
                };
                self.trigger_acoustic_vibration(self.player.x, self.player.y, self.player.z, vib);
                if self.player.sprinting && under_block != BlockId::AIR && under_block != BlockId::WATER {
                    self.particle_system.emit_footstep_dust(
                        self.player.x as f32,
                        self.player.y as f32,
                        self.player.z as f32,
                        under_block,
                        2,
                    );
                }
            }
        }

        // Survival hunger, natural regen, underwater oxygen, and lava burn
        if self.mode == GameMode::Survival && active_play {
            let diff_cfg = get_difficulty_config(self.difficulty);
            if diff_cfg.hunger_drain_multiplier <= 0.0 {
                self.hunger = self.max_hunger;
                self.hunger_drain_dist = 0.0;
            } else {
                let raw_drain = step_dist * if self.player.sprinting { 1.8 } else { 0.7 };
                self.hunger_drain_dist += scale_hunger_drain(raw_drain, self.difficulty);
                if self.hunger_drain_dist >= 38.0 {
                    self.hunger_drain_dist = 0.0;
                    self.hunger = self.hunger.saturating_sub(1);
                }
            }

            let regen_interval = if diff_cfg.peaceful_regen_interval_sec > 0.0 {
                diff_cfg.peaceful_regen_interval_sec
            } else if self.hunger >= 16 {
                4.0
            } else {
                0.0
            };
            if regen_interval > 0.0 && self.hp < self.max_hp {
                self.regen_timer += dt;
                if self.regen_timer >= regen_interval {
                    self.regen_timer = 0.0;
                    self.hp = (self.hp + 1).min(self.max_hp);
                }
            } else {
                self.regen_timer = 0.0;
            }

            if self.player.head_in_water {
                if has_status_effect(&self.status_effects, StatusEffectId::ConduitPower) {
                    self.oxygen = self.max_oxygen;
                } else {
                    self.oxygen = (self.oxygen - dt * 1.25).max(0.0);
                    if self.oxygen <= 0.0 {
                        self.regen_timer += dt;
                        if self.regen_timer >= 1.2 {
                            self.regen_timer = 0.0;
                            self.damage_player(2, true, false);
                        }
                    }
                }
            } else {
                self.oxygen = (self.oxygen + dt * 3.5).min(self.max_oxygen);
            }

            let lava_res = step_lava_burn_damage(
                &mut self.lava_burn_state,
                self.player.in_lava,
                self.player.in_water,
                has_status_effect(&self.status_effects, StatusEffectId::FireResistance),
                false,
                dt,
            );
            if lava_res.damage > 0 {
                self.damage_player(lava_res.damage, true, false);
            }
            if lava_res.on_fire && (lava_res.damage > 0 || self.rng.next_f64() < dt * 4.0) {
                self.particle_system.emit_burst(
                    self.player.x as f32,
                    (self.player.y + 0.85) as f32,
                    self.player.z as f32,
                    "#ff6b00",
                    if lava_res.damage >= 4 { 8 } else { 4 },
                    false,
                );
            }
        }

        // Active status effects & nearby crops
        if !self.status_effects.is_empty() && active_play {
            tick_status_effects(&mut self.status_effects, dt);
            if has_status_effect(&self.status_effects, StatusEffectId::Regeneration)
                && self.hp < self.max_hp
            {
                self.regen_effect_accum += dt;
                if self.regen_effect_accum >= 1.6 {
                    self.regen_effect_accum = 0.0;
                    self.hp = (self.hp + 1).min(self.max_hp);
                }
            } else {
                self.regen_effect_accum = 0.0;
            }
        }
        if active_play {
            let player_pos = [self.player.x, self.player.y, self.player.z];
            let world_mut = match self.dimension {
                DimensionId::Overworld => &mut self.overworld,
                DimensionId::Nether => &mut self.nether,
                DimensionId::End => &mut self.end,
            };
            let mut bridge = EngineWorldBridge(world_mut);
            let _ = self.world_sim.tick_nearby_crops(dt, &mut bridge, player_pos);
        }

        // Camera feel, 3rd-person wall pull-in, FOV damping & viewmodel bob
        let base_fov = self.photo_fov_override.unwrap_or_else(|| {
            compute_effective_base_fov(self.player_settings.fov, self.camera.aspect)
        });
        let just_landed = !prev_on_ground && self.player.on_ground && !self.player.in_water;
        let cam_feel = step_camera_feel(
            &mut self.camera_feel,
            &CameraFeelInput {
                dt,
                just_landed,
                impact_speed: (-pre_step_vy).max(0.0),
                strafe,
                sprinting: self.player.sprinting,
                gliding: self.player.gliding,
                underwater: self.player.head_in_water,
                spyglass_zooming: self.spyglass_zooming,
                quick_zooming: self.quick_zooming,
                base_fov,
                sneaking: self.player.sneaking,
                step_up_delta: self.player.last_step_up_delta,
                look_angles: Some((self.player.yaw, self.player.pitch)),
            },
        );
        let eff_eye_y = PLAYER_EYE_HEIGHT + cam_feel.eye_dip_offset;
        self.camera.yaw = self.player.yaw;
        self.camera.pitch = self.player.pitch;
        self.camera.roll = if self.camera_view == CameraView::First {
            cam_feel.camera_roll_rad
        } else {
            0.0
        };
        self.camera.recompute_forward();
        let fwd = self.camera.forward;

        if self.camera_view == CameraView::Third {
            let mut pull_dist = 3.8;
            let mut d = 0.5;
            while d <= 3.8 {
                let cx = self.player.x - fwd[0] * d;
                let cy = self.player.y + eff_eye_y - fwd[1] * d + 0.25;
                let cz = self.player.z - fwd[2] * d;
                if is_block_solid(self.active_world().get_block(
                    cx.floor() as i32,
                    cy.floor() as i32,
                    cz.floor() as i32,
                )) {
                    pull_dist = (d - 0.35).max(0.65);
                    break;
                }
                d += 0.25;
            }
            self.camera.position = [
                self.player.x - fwd[0] * pull_dist,
                self.player.y + eff_eye_y - fwd[1] * pull_dist + 0.25,
                self.player.z - fwd[2] * pull_dist,
            ];
            self.viewmodel.visible = false;
        } else {
            self.camera.position = [self.player.x, self.player.y + eff_eye_y, self.player.z];
            self.viewmodel.visible =
                !self.spyglass_zooming && !self.quick_zooming && self.photo_fov_override.is_none();
        }
        let fov_alpha = 1.0 - (-cam_feel.fov_damp_rate * dt).exp();
        self.camera.fov += (cam_feel.target_fov - self.camera.fov) * fov_alpha;

        if self.swing_timer > 0.0 {
            self.swing_timer = (self.swing_timer - dt).max(0.0);
        }
        let swing_angle = ((self.swing_timer / 0.24) * PI).sin() * 0.72;
        self.viewmodel.held_item = self.held_item();
        self.viewmodel.offhand_item = self.offhand_slot.as_ref().map(|s| s.id);
        self.viewmodel.position = [
            self.walk_bob_phase.cos() * 0.022 + cam_feel.viewmodel_sway_x,
            -self.walk_bob_phase.sin().abs() * 0.028
                + cam_feel.viewmodel_equip_y_offset
                + cam_feel.viewmodel_sway_y,
            -swing_angle * 0.18,
        ];
        self.viewmodel.rotation = [
            -swing_angle * 0.85,
            swing_angle * 0.35 + cam_feel.viewmodel_sway_x * 1.4,
            0.0,
        ];
        self.avatar.set_gliding(self.player.gliding);

        // Zero-GC 3D DDA Voxel raycast from player eye line
        let eye_origin = [self.player.x, self.player.y + eff_eye_y, self.player.z];
        let world_ref = match self.dimension {
            DimensionId::Overworld => &self.overworld,
            DimensionId::Nether => &self.nether,
            DimensionId::End => &self.end,
        };
        let hit_found = raycast_voxel_bounded_into(
            &mut self.ray_hit_scratch,
            eye_origin,
            fwd,
            5.5,
            |bx, by, bz| world_ref.get_block(bx, by, bz).0,
            false,
            0,
            64,
        );
        self.current_target = if hit_found {
            Some(self.ray_hit_scratch)
        } else {
            None
        };

        if let Some(hit) = self.current_target
            && active_play
        {
            self.viewmodel.highlight_visible = true;
            self.viewmodel.highlight_pos = [hit.x, hit.y, hit.z];
            self.viewmodel.highlight_interactive = is_interactive_block(BlockId(hit.block_id));
        } else {
            self.viewmodel.highlight_visible = false;
        }

        // Target mob inspector
        if active_play {
            let inspected_idx = self.mobs.hit_test_ray(eye_origin, fwd, 9.0).or_else(|| {
                let id = self.last_hit_mob_id?;
                self.mobs
                    .mobs
                    .iter()
                    .position(|m| m.id == id && !m.dead && m.dying_timer <= 0.0)
            });
            self.target_mob_info = inspected_idx.and_then(|idx| {
                let m = &self.mobs.mobs[idx];
                if m.kind == "wither_boss" || m.kind == "warden" {
                    return None;
                }
                let dist = ((m.x - self.player.x).powi(2)
                    + (m.y - self.player.y).powi(2)
                    + (m.z - self.player.z).powi(2))
                .sqrt();
                Some(InspectedMobHud {
                    id: m.id,
                    kind: m.kind.clone(),
                    name: m.kind.clone(),
                    hp: m.hp.ceil() as u32,
                    max_hp: m.max_hp,
                    hostile: m.hostile && !m.tamed,
                    tamed: m.tamed,
                    is_baby: m.is_baby,
                    distance: (dist * 10.0).round() / 10.0,
                })
            });
        } else {
            self.target_mob_info = None;
        }

        // Mining & Right-Click placement / interaction
        if active_play {
            self.update_mining(dt);
            if self.right_mouse_just_pressed {
                self.right_mouse_just_pressed = false;
                self.handle_right_click_action();
            }
        }

        // Biomes, Neo combat combo decay, Neo Journal & handheld dynamic light
        let current_biome = self
            .active_world()
            .get_biome_at(self.player.x.floor() as i32, self.player.z.floor() as i32);
        let _ = step_neo_combat(&mut self.neo_combat, dt);
        if self.biome_banner_timer > 0.0 {
            self.biome_banner_timer = (self.biome_banner_timer - dt).max(0.0);
            if self.biome_banner_timer == 0.0 {
                self.biome_banner_ru = None;
            }
        }
        if active_play {
            if self.last_visited_biome.is_none() {
                self.last_visited_biome = Some(current_biome);
                self.biomes_visited.insert(current_biome);
            } else if self.last_visited_biome != Some(current_biome) {
                self.last_visited_biome = Some(current_biome);
                if self.biomes_visited.insert(current_biome) {
                    self.biome_banner_ru = Some(biome_label_ru(current_biome).to_string());
                    self.biome_banner_timer = 3.2;
                }
            }
            self.neo_journal_check_accum += dt;
            if self.neo_journal_check_accum >= 1.5 {
                self.neo_journal_check_accum = 0.0;
                self.check_neo_journal_completions();
            }
        }

        let light_spec = compute_handheld_light_spec(
            self.held_item(),
            self.offhand_slot.as_ref().map(|s| s.id),
            self.world_stats.play_time_seconds,
        );
        self.handheld_light_label = if light_spec.active {
            light_spec.label_ru.to_string()
        } else {
            String::new()
        };

        // Sky, TNT, Projectiles, Beacons, Campfires, Jukebox, Sound 2.0 acoustics
        self.sky.update(
            dt,
            self.dimension,
            self.game_rules.do_daylight_cycle,
            self.game_rules.do_weather_cycle,
        );
        self.update_primed_tnts(dt);
        self.update_projectiles(dt);
        self.update_beacons(dt, active_play);
        self.update_campfires_and_jukebox(dt);

        if active_play {
            let roof_y = self.active_world().find_highest_solid_y(
                self.player.x.floor() as i32,
                self.player.z.floor() as i32,
            );
            self.last_player_sheltered =
                self.dimension != DimensionId::Overworld || f64::from(roof_y) > self.player.y + 1.8;
            self.acoustic_probe_accum += dt;
            if self.acoustic_probe_accum >= 0.25 {
                self.acoustic_probe_accum = 0.0;
                let world_ref = match self.dimension {
                    DimensionId::Overworld => &self.overworld,
                    DimensionId::Nether => &self.nether,
                    DimensionId::End => &self.end,
                };
                self.cached_acoustic_profile = probe_voxel_acoustics(
                    self.player.x,
                    self.player.y + PLAYER_EYE_HEIGHT,
                    self.player.z,
                    to_acoustic_dimension(self.dimension),
                    self.player.head_in_water,
                    |bx, by, bz| world_ref.get_block(bx, by, bz).0,
                    |id| is_block_solid(BlockId(id)),
                    14,
                );
                self.cached_world_emitters = scan_nearby_world_emitters(
                    self.player.x,
                    self.player.y + 0.5,
                    self.player.z,
                    |bx, by, bz| world_ref.get_block(bx, by, bz).0,
                    7,
                );
            }
        }

        if self.totem_flash > 0.0 {
            self.totem_flash = (self.totem_flash - dt * 0.72).max(0.0);
        }
        if self.darkness_pulse > 0.0 {
            self.darkness_pulse = (self.darkness_pulse - dt * 0.45).max(0.0);
        }

        // Hopper auto-vacuum into adjacent chests
        if active_play {
            self.step_hopper_vacuum(dt);
        }

        // Mobs, particles, drops, fluids & directional circular chunk streaming
        self.mobs.step(dt);
        self.update_drops(dt);
        self.step_fluids(dt);
        let world_ref = match self.dimension {
            DimensionId::Overworld => &self.overworld,
            DimensionId::Nether => &self.nether,
            DimensionId::End => &self.end,
        };
        let _ = self
            .particle_system
            .update(dt as f32, |x, y, z| is_block_solid(world_ref.get_block(x, y, z)));
        self.stream_chunks();

        // Throttled 10Hz HUD snapshot refresh
        self.hud_sync_accum += dt;
        if self.hud_dirty || self.hud_sync_accum >= 0.1 {
            self.hud_sync_accum = 0.0;
            self.hud_dirty = false;
            self.last_hud_snapshot = Some(self.build_hud_snapshot());
        }
    }

    // --- Directional Circular Chunk Streaming (supports 2..=512 chunks) ---

    pub fn stream_chunks(&mut self) {
        let pcx = (self.player.x.floor() as i32).div_euclid(CHUNK_SIZE);
        let pcz = (self.player.z.floor() as i32).div_euclid(CHUNK_SIZE);
        let near_r = self.render_distance;
        self.active_near_radius = near_r;
        let stream_caps = compute_worker_streaming_caps(
            self.is_software_gl,
            self.last_reported_frame_ms,
            self.chunk_workers.stats().pool_size,
        );

        let ready = self.chunk_workers.drain_completed(stream_caps.max_drain_per_frame);
        for job in ready {
            if !is_chunk_in_circular_radius(job.cx - pcx, job.cz - pcz, f64::from(near_r + 1)) {
                continue;
            }
            self.active_world_mut().clear_chunk_dirty(job.cx, job.cz);
            self.rendered_chunks.insert(job.key);
        }

        let crossed_boundary = pcx != self.last_stream_chunk_x || pcz != self.last_stream_chunk_z;
        if crossed_boundary {
            self.last_stream_chunk_x = pcx;
            self.last_stream_chunk_z = pcz;
            self.chunks_fully_streamed = false;
            self.chunk_workers
                .prune_out_of_range(pcx, pcz, f64::from(near_r + 1));
            self.chunk_workers.prioritize_near(pcx, pcz);
            let cache_limit = compute_chunk_cache_limit(f64::from(near_r));
            self.active_world_mut()
                .prune_distant_chunks(pcx, pcz, near_r + 2, cache_limit);
        }

        let terrain_ver = self.active_world().terrain_version();
        if self.chunks_fully_streamed
            && terrain_ver == self.last_stream_terrain_version
            && self.chunk_workers.pending_count() == 0
        {
            return;
        }
        self.last_stream_terrain_version = terrain_ver;

        self.pending_chunks_scratch.clear();
        let look_x = self.camera.forward[0];
        let look_z = self.camera.forward[2];
        let collect_target = (stream_caps.max_dispatch_per_frame * 3).max(32);
        let mut stopped_early = false;
        let mut has_in_flight = false;

        let world_ref = match self.dimension {
            DimensionId::Overworld => &self.overworld,
            DimensionId::Nether => &self.nether,
            DimensionId::End => &self.end,
        };
        let rendered = &self.rendered_chunks;
        let workers = &self.chunk_workers;
        let pending = &mut self.pending_chunks_scratch;

        for_each_concentric_circular_chunk(f64::from(near_r), |dx, dz, _ring| {
            let cx = pcx + dx;
            let cz = pcz + dz;
            let key = fast_chunk_key(cx, cz);
            let is_dirty = world_ref.is_chunk_dirty(cx, cz);
            if !rendered.contains(&key) || is_dirty {
                if !is_dirty && workers.has_in_flight(cx, cz) {
                    has_in_flight = true;
                    return true;
                }
                let dist = f64::from(dx).hypot(f64::from(dz));
                let forward_dot = if dist > 0.01 {
                    (f64::from(dx) * look_x + f64::from(dz) * look_z) / dist
                } else {
                    0.0
                };
                let score = dist - forward_dot * 2.4 - if is_dirty { 16.0 } else { 0.0 };
                pending.push((cx, cz, score));
                if pending.len() >= collect_target {
                    stopped_early = true;
                    return false;
                }
            }
            true
        });

        if self.pending_chunks_scratch.is_empty() {
            if !has_in_flight && !stopped_early {
                self.chunks_fully_streamed = true;
            }
            return;
        }
        self.pending_chunks_scratch
            .sort_by(|a, b| a.2.total_cmp(&b.2));
        let budget_chunks = stream_caps.max_dispatch_per_frame.max(4);
        let count = budget_chunks.min(self.pending_chunks_scratch.len());
        for i in 0..count {
            let (cx, cz, _) = self.pending_chunks_scratch[i];
            let key = fast_chunk_key(cx, cz);
            self.active_world_mut().clear_chunk_dirty(cx, cz);
            self.rendered_chunks.insert(key);
        }
    }

    // --- Mining & Right-Click Placement/Interaction ---

    pub fn reset_mining(&mut self) {
        self.mining_block_pos = None;
        self.mining_elapsed = 0.0;
        self.viewmodel.crack_visible = false;
        self.viewmodel.crack_stage = 0;
    }

    fn update_mining(&mut self, dt: f64) {
        let holding = self.left_mouse_down || self.virtual_mining;
        let Some(hit) = self.current_target else {
            self.reset_mining();
            return;
        };
        if !holding {
            self.reset_mining();
            return;
        }
        let block_id = BlockId(hit.block_id);
        let pos = [hit.x, hit.y, hit.z];
        if self.mining_block_pos != Some(pos) {
            self.mining_block_pos = Some(pos);
            self.mining_elapsed = 0.0;
            let held_meta = self
                .inventory
                .get(self.selected_slot)
                .and_then(|s| s.as_ref().and_then(|slot| slot.meta.as_ref()));
            let haste_mult = if self.beacon_system.active_aura == Some(BeaconEffectId::Haste) {
                1.45
            } else {
                1.0
            };
            let eff_mult = get_efficiency_speed_multiplier(held_meta) * haste_mult;
            self.mining_duration = mining_duration_seconds(
                block_id,
                self.held_item(),
                self.mode == GameMode::Creative,
                eff_mult,
            );
            self.mine_tick_accum = 0.0;
        }
        if !self.mining_duration.is_finite() {
            self.viewmodel.crack_visible = false;
            return;
        }
        self.mining_elapsed += dt;
        self.mine_tick_accum += dt;
        if self.swing_timer <= 0.04 {
            self.swing_timer = 0.22;
        }
        let progress = (self.mining_elapsed / self.mining_duration).min(1.0);
        if self.mine_tick_accum >= 0.14 {
            self.mine_tick_accum = 0.0;
            self.push_audio(EngineAudioEvent::MineTick {
                material: block_sound_material(block_id),
                progress,
            });
            self.particle_system.emit_mining_hit(
                hit.x,
                hit.y,
                hit.z,
                hit.nx,
                hit.ny,
                hit.nz,
                block_id,
                progress as f32,
            );
        }
        self.viewmodel.crack_visible = progress > 0.05 && self.mode != GameMode::Creative;
        self.viewmodel.crack_stage = ((progress * 9.0).floor() as u8).min(9);

        if self.mining_elapsed >= self.mining_duration {
            self.break_block_at(hit.x, hit.y, hit.z, block_id);
            self.blocks_mined = self.blocks_mined.saturating_add(1);
            self.reset_mining();
            if self.mode == GameMode::Creative {
                self.left_mouse_down = false;
                self.virtual_mining = false;
            }
            self.hud_dirty = true;
        }
    }

    pub fn break_block_at(&mut self, x: i32, y: i32, z: i32, block_id: BlockId) {
        if block_id == BlockId::TNT {
            self.ignite_tnt(x, y, z, 2.2);
            return;
        }
        self.active_world_mut().set_block(x, y, z, BlockId::AIR);
        {
            let world_ref = match self.dimension {
                DimensionId::Overworld => &self.overworld,
                DimensionId::Nether => &self.nether,
                DimensionId::End => &self.end,
            };
            let bridge = EngineWorldRefBridge(world_ref);
            self.world_sim.on_block_changed(&bridge, x, y, z);
        }
        self.trigger_acoustic_vibration(
            f64::from(x) + 0.5,
            f64::from(y) + 0.5,
            f64::from(z) + 0.5,
            VibrationSource::Mine,
        );
        self.break_unsupported_above(x, y + 1, z);
        self.settle_gravity_at(x, y + 1, z);

        if matches!(block_id, BlockId::AMETHYST_BLOCK | BlockId::AMETHYST_CLUSTER) {
            self.push_audio(EngineAudioEvent::AmethystChime);
        } else {
            self.push_audio(EngineAudioEvent::BlockBreak(block_sound_material(block_id)));
        }
        self.particle_system.emit_block_break(x, y, z, block_id);
        self.camera_trauma = (self.camera_trauma + 0.075).min(1.0);

        // Spill stored chest items
        if block_id == BlockId::CHEST {
            let dim_str = match self.dimension {
                DimensionId::Overworld => "overworld",
                DimensionId::Nether => "nether",
                DimensionId::End => "end",
            };
            let key = chest_pos_key(dim_str, x, y, z);
            if let Some(stored) = self.chest_storages.remove(&key) {
                for slot in stored.into_iter().flatten() {
                    if slot.count > 0 {
                        self.drop_system.spawn(
                            slot.id,
                            slot.count.min(u32::from(u16::MAX)) as u16,
                            f64::from(x) + 0.5,
                            f64::from(y) + 0.55,
                            f64::from(z) + 0.5,
                            0.0,
                            2.4,
                            0.0,
                            0.25,
                        );
                    }
                }
            }
        }
        if block_id == BlockId::BEACON {
            self.sync_beacon_at(x, y, z, Some(None));
        }

        if self.mode == GameMode::Survival {
            let held_meta = self
                .inventory
                .get(self.selected_slot)
                .and_then(|s| s.as_ref().and_then(|slot| slot.meta.as_ref()));
            let rng_unit = self.rng.next_f64();
            let fortune_bonus = roll_fortune_bonus_count(held_meta, rng_unit);
            if is_wheat_crop_block(block_id) {
                let harvest = roll_crop_harvest(block_id, fortune_bonus, || self.rng.next_f64());
                if harvest.wheat_count > 0 {
                    self.drop_system.spawn(
                        BlockId::WHEAT,
                        harvest.wheat_count.min(u32::from(u16::MAX)) as u16,
                        f64::from(x) + 0.5,
                        f64::from(y) + 0.45,
                        f64::from(z) + 0.5,
                        0.0,
                        2.6,
                        0.0,
                        0.2,
                    );
                }
                if harvest.seed_count > 0 {
                    self.drop_system.spawn(
                        BlockId::WHEAT_SEEDS,
                        harvest.seed_count.min(u32::from(u16::MAX)) as u16,
                        f64::from(x) + 0.5,
                        f64::from(y) + 0.5,
                        f64::from(z) + 0.5,
                        0.0,
                        2.6,
                        0.0,
                        0.2,
                    );
                }
            } else {
                let drop_id = match block_id {
                    BlockId::STONE => BlockId::COBBLESTONE,
                    BlockId::GRASS => BlockId::DIRT,
                    BlockId::COAL_ORE => BlockId::COAL,
                    BlockId::DIAMOND_ORE => BlockId::DIAMOND,
                    BlockId::EMERALD_ORE => BlockId::EMERALD,
                    BlockId::QUARTZ_ORE => BlockId::QUARTZ,
                    other => other,
                };
                if drop_id != BlockId::AIR {
                    let extra = if matches!(
                        block_id,
                        BlockId::COAL_ORE
                            | BlockId::DIAMOND_ORE
                            | BlockId::EMERALD_ORE
                            | BlockId::QUARTZ_ORE
                    ) {
                        fortune_bonus
                    } else {
                        0
                    };
                    self.drop_system.spawn(
                        drop_id,
                        (1 + extra).min(u32::from(u16::MAX)) as u16,
                        f64::from(x) + 0.5,
                        f64::from(y) + 0.45,
                        f64::from(z) + 0.5,
                        0.0,
                        2.6,
                        0.0,
                        0.2,
                    );
                }
            }
            if is_ore_block(block_id) {
                self.add_xp(0.35);
                self.unlock_advancement(AdvancementId::StoneAge);
                if block_id == BlockId::DIAMOND_ORE {
                    self.unlock_advancement(AdvancementId::Diamonds);
                }
            } else if matches!(block_id, BlockId::STONE | BlockId::COBBLESTONE) {
                self.unlock_advancement(AdvancementId::StoneAge);
            } else if matches!(block_id, BlockId::OAK_LOG | BlockId::BIRCH_LOG | BlockId::SPRUCE_LOG) {
                self.unlock_advancement(AdvancementId::GettingWood);
            }
            self.wear_selected_slot_durability();
        }
    }

    fn break_unsupported_above(&mut self, x: i32, start_y: i32, z: i32) {
        let unsupported = collect_unsupported_column_blocks(
            x,
            start_y,
            z,
            64,
            |bx, by, bz| self.active_world().get_block(bx, by, bz),
        );
        for (ux, uy, uz, id) in unsupported {
            self.active_world_mut().set_block(ux, uy, uz, BlockId::AIR);
            if self.mode == GameMode::Survival {
                self.drop_system.spawn(
                    id,
                    1,
                    f64::from(ux) + 0.5,
                    f64::from(uy) + 0.4,
                    f64::from(uz) + 0.5,
                    0.0,
                    2.2,
                    0.0,
                    0.2,
                );
            }
        }
    }

    fn settle_gravity_at(&mut self, x: i32, start_y: i32, z: i32) {
        for y in start_y..64 {
            let id = self.active_world().get_block(x, y, z);
            if !is_gravity_block(id) {
                break;
            }
            let mut dest_y = y;
            while dest_y > 1 && !is_block_solid(self.active_world().get_block(x, dest_y - 1, z)) {
                dest_y -= 1;
            }
            if dest_y != y {
                self.active_world_mut().set_block(x, y, z, BlockId::AIR);
                self.active_world_mut().set_block(x, dest_y, z, id);
            }
        }
    }

    pub fn handle_right_click_action(&mut self) {
        let Some(hit) = self.current_target else {
            return;
        };
        let target_id = BlockId(hit.block_id);
        let held = self.held_item();

        // Interactive world blocks when not sneaking
        if !self.player.sneaking {
            match target_id {
                BlockId::CRAFTING_TABLE => {
                    self.open_inventory(true);
                    return;
                }
                BlockId::FURNACE => {
                    self.open_furnace();
                    return;
                }
                BlockId::CHEST => {
                    self.open_chest(hit.x, hit.y, hit.z);
                    return;
                }
                BlockId::ENCHANTING_TABLE => {
                    self.open_enchanting_table(hit.x, hit.y, hit.z);
                    return;
                }
                BlockId::ANVIL => {
                    self.open_anvil();
                    return;
                }
                BlockId::BEACON => {
                    self.open_beacon(hit.x, hit.y, hit.z);
                    return;
                }
                BlockId::SMITHING_TABLE => {
                    self.open_smithing();
                    return;
                }
                BlockId::BED => {
                    self.custom_spawn = Some([
                        f64::from(hit.x) + 0.5,
                        f64::from(hit.y) + 1.1,
                        f64::from(hit.z) + 0.5,
                    ]);
                    self.show_toast("Точка возрождения установлена!");
                    return;
                }
                BlockId::END_PORTAL_FRAME if held == Some(BlockId::EYE_OF_ENDER) => {
                    let mut bridge = EngineWorldBridge(self.active_world_mut());
                    let res = place_eye_in_portal_frame(&mut bridge, hit.x, hit.y, hit.z);
                    if res.slotted {
                        if self.mode == GameMode::Survival {
                            let _ = consume_slot_item(&mut self.inventory, self.selected_slot, 1);
                        }
                        self.push_audio(EngineAudioEvent::Advancement);
                        if res.portal_activated {
                            self.show_toast("Портал в Край активирован!");
                        }
                    }
                    return;
                }
                _ => {}
            }
        }

        // Flint & Steel Nether portal ignition or TNT ignition
        if held == Some(BlockId::FLINT_AND_STEEL) {
            if target_id == BlockId::TNT {
                self.ignite_tnt(hit.x, hit.y, hit.z, 2.2);
                self.wear_selected_slot_durability();
                return;
            }
            if target_id == BlockId::OBSIDIAN {
                let mut bridge = EngineWorldBridge(self.active_world_mut());
                let res = ignite_nether_portal_at(&mut bridge, hit.x, hit.y, hit.z);
                if res.ignited {
                    self.wear_selected_slot_durability();
                    self.push_audio(EngineAudioEvent::Advancement);
                    self.show_toast("Портал в Незер зажжён!");
                    return;
                }
            }
        }

        // Standard block placement
        if let Some(place_id) = held
            && is_block_placeable(place_id)
        {
            let px = hit.x + hit.nx;
            let py = hit.y + hit.ny;
            let pz = hit.z + hit.nz;
            if is_block_solid(place_id)
                && block_intersects_player(px, py, pz, self.player.x, self.player.y, self.player.z)
            {
                return;
            }
            if self.active_world_mut().set_block(px, py, pz, place_id) {
                if self.mode == GameMode::Survival {
                    let _ = consume_slot_item(&mut self.inventory, self.selected_slot, 1);
                }
                self.blocks_placed = self.blocks_placed.saturating_add(1);
                self.swing_timer = 0.22;
                self.push_audio(EngineAudioEvent::BlockPlace(block_sound_material(place_id)));
                self.particle_system.emit_block_place(px, py, pz, place_id);
                self.trigger_acoustic_vibration(
                    f64::from(px) + 0.5,
                    f64::from(py) + 0.5,
                    f64::from(pz) + 0.5,
                    VibrationSource::Place,
                );
                if place_id == BlockId::BEACON {
                    self.sync_beacon_at(px, py, pz, None);
                }
                self.hud_dirty = true;
            }
        }
    }

    // --- Combat, Mob Loot, Player Damage & Totem of Undying ---

    pub(crate) fn wear_selected_slot_durability(&mut self) {
        if self.mode != GameMode::Survival {
            return;
        }
        let Some(slot) = self.inventory[self.selected_slot].clone() else {
            return;
        };
        let step = consume_item_durability(slot.clone(), self.rng.next_f64());
        if step.durability_consumed {
            let broken_name = item_label(slot.id);
            self.inventory[self.selected_slot] = step.slot;
            if step.broke {
                self.push_audio(EngineAudioEvent::Hurt);
                self.show_toast(format!("Сломано: {broken_name}!"));
            }
            self.hud_dirty = true;
        }
    }

    pub fn try_attack_mob(&mut self) {
        let held_slot = self.inventory.get(self.selected_slot).and_then(|s| s.clone());
        let held_id = held_slot.as_ref().map(|s| s.id);
        let is_sword = held_id.is_some_and(is_sword_item);
        let charge_mult = 0.45 + 0.55 * (1.0 - self.attack_cooldown / 0.55).max(0.0);
        self.attack_cooldown = 0.55;

        self.camera.recompute_forward();
        let eye = [self.player.x, self.player.y + PLAYER_EYE_HEIGHT, self.player.z];
        let dir = self.camera.forward;

        // End Dragon & Crystal melee strikes
        if self.dimension == DimensionId::End {
            if let Some(cid) = EndBossRenderer::raycast_crystal(&self.end_dragon, eye, dir, 6.0) {
                self.hit_marker_timer = 0.24;
                self.hit_marker_crit = true;
                let crystal_pos = self
                    .end_dragon
                    .crystals
                    .iter()
                    .find(|c| c.id == cid)
                    .map(|c| [c.x, c.y, c.z]);
                let (destroyed, events) = self
                    .end_dimension_system
                    .handle_crystal_destroyed(&mut self.end_dragon, cid);
                if destroyed {
                    for ev in events {
                        if let crate::end_dimension_system::EndDimensionEvent::Toast(msg) = ev {
                            self.show_toast(msg);
                        }
                    }
                    if let Some(pos) = crystal_pos {
                        self.detonate_explosion(pos[0], pos[1], pos[2], 3.0);
                    }
                }
                return;
            }
            if EndBossRenderer::raycast_dragon(&self.end_dragon, eye, dir, 7.5) {
                let sharp = get_sharpness_bonus_damage(held_slot.as_ref().and_then(|s| s.meta.as_ref()));
                let raw = f64::from(base_attack_damage(held_id) + sharp);
                let dmg = (raw * charge_mult).round().max(2.0);
                let _ = damage_ender_dragon(&mut self.end_dragon, dmg);
                self.wear_selected_slot_durability();
                self.push_audio(EngineAudioEvent::Hurt);
                self.hitstop_timer = 0.05;
                self.hit_marker_timer = 0.24;
                self.hit_marker_crit = false;
                self.camera_trauma = (self.camera_trauma + 0.24).min(1.0);
                self.hud_dirty = true;
                return;
            }
        }

        let Some(hit_idx) = self.mobs.hit_test_ray(eye, dir, 4.2) else {
            return;
        };
        let aerial = evaluate_aerial_crit(
            self.player.vy,
            self.player.on_ground,
            self.player.in_water,
            false,
        );
        let is_crit = aerial.is_crit && charge_mult > 0.85;
        let sharp = get_sharpness_bonus_damage(held_slot.as_ref().and_then(|s| s.meta.as_ref()));
        let raw_dmg = f64::from(base_attack_damage(held_id) + sharp)
            * if is_crit { 1.5 } else { 1.0 };
        let base_charge_dmg = (raw_dmg * charge_mult).round().max(1.0);
        let target_hp = self.mobs.mobs[hit_idx].hp;
        let combo = register_combat_hit(
            &mut self.neo_combat,
            base_charge_dmg,
            is_crit,
            target_hp <= base_charge_dmg,
        );
        let final_dmg = combo.final_damage;
        let (mob_id, mob_kind, mob_hostile, mx, my, mz) = {
            let m = &self.mobs.mobs[hit_idx];
            (m.id, m.kind.clone(), m.hostile, m.x, m.y, m.z)
        };
        let killed = self
            .mobs
            .damage_mob_at(hit_idx, f64::from(final_dmg), self.player.x, self.player.z);
        self.wear_selected_slot_durability();
        self.push_audio(EngineAudioEvent::Hurt);
        self.hitstop_timer = (if is_crit { 0.055f64 } else { 0.04f64 }).max(combo.hitstop);
        self.hit_marker_timer = if is_crit { 0.30 } else { 0.22 };
        self.hit_marker_crit = is_crit;
        self.last_hit_mob_id = if killed { None } else { Some(mob_id) };
        self.last_hit_mob_timer = if killed { 0.0 } else { 2.6 };
        self.camera_trauma = (self.camera_trauma + if is_crit { 0.24 } else { 0.16 }).min(1.0);
        self.particle_system.emit_burst(
            mx as f32,
            (my + 0.9) as f32,
            mz as f32,
            if is_crit { "#ffe066" } else { "#e04a4a" },
            if killed { 18 } else if is_crit { 12 } else { 7 },
            false,
        );
        if is_crit {
            self.show_toast(format!("Критический удар! (-{final_dmg})"));
        }
        if killed {
            self.handle_mob_killed(&mob_kind, mob_hostile, mx, my, mz);
        }

        // Fully charged Sword Sweep Cleave
        if is_sword && charge_mult > 0.85 {
            let cleave_dmg = (f64::from(final_dmg) * 0.6).round().max(2.0);
            let mut cleave_targets = Vec::new();
            for (idx, other) in self.mobs.mobs.iter().enumerate() {
                if other.id == mob_id || other.dead || other.dying_timer > 0.0 || !other.hostile {
                    continue;
                }
                let d = ((other.x - mx).powi(2) + (other.y - my).powi(2) + (other.z - mz).powi(2))
                    .sqrt();
                if d <= 2.4 {
                    cleave_targets.push((idx, other.kind.clone(), other.hostile, other.x, other.y, other.z));
                }
            }
            for (idx, kind, hostile, ox, oy, oz) in cleave_targets {
                let okill = self
                    .mobs
                    .damage_mob_at(idx, cleave_dmg, self.player.x, self.player.z);
                if okill {
                    self.handle_mob_killed(&kind, hostile, ox, oy, oz);
                }
            }
        }
        self.hud_dirty = true;
    }

    pub(crate) fn handle_mob_killed(
        &mut self,
        kind: &str,
        hostile: bool,
        x: f64,
        y: f64,
        z: f64,
    ) {
        self.mobs_defeated = self.mobs_defeated.saturating_add(1);
        let xp = match kind {
            "wither_boss" => 3.5,
            "blaze" => 0.65,
            _ => 0.28,
        };
        self.add_xp(xp);
        if hostile || matches!(kind, "zombie" | "skeleton" | "creeper" | "blaze") {
            self.unlock_advancement(AdvancementId::MonsterHunter);
        }
        if kind == "wither_boss" {
            self.unlock_advancement(AdvancementId::NetherSlayer);
        } else if kind == "warden" {
            self.unlock_advancement(AdvancementId::DeepDark);
        } else if kind == "guardian" {
            self.unlock_advancement(AdvancementId::AquaticExplorer);
        }

        // Raid wave progression
        if self.raid.active && matches!(kind, "pillager" | "evoker" | "ravager") {
            self.raid.remaining_mobs = self.raid.remaining_mobs.saturating_sub(1);
            if self.raid.remaining_mobs == 0 {
                if self.raid.wave < self.raid.max_waves {
                    self.raid.wave += 1;
                    self.push_audio(EngineAudioEvent::RaidHorn);
                    self.spawn_raid_wave(self.raid.wave);
                    self.show_toast(format!("⚔ Волна {} / {}!", self.raid.wave, self.raid.max_waves));
                } else {
                    self.raid.active = false;
                    upsert_status_effect(&mut self.status_effects, StatusEffectId::HeroOfVillage, 300.0);
                    self.unlock_advancement(AdvancementId::HeroOfTheVillage);
                    self.push_audio(EngineAudioEvent::Advancement);
                    self.show_toast("🏆 Победа в рейде! Герой деревни (-35% цены)");
                }
            }
        }

        let loot = roll_mob_loot(kind, || self.rng.next_f64());
        for (idx, drop) in loot.iter().enumerate() {
            let ang = (idx as f64 / loot.len().max(1) as f64) * TAU + self.rng.next_f64() * 0.9;
            let spd = if loot.len() > 1 { 1.6 } else { 0.9 };
            self.drop_system.spawn(
                drop.id,
                drop.count.min(u32::from(u16::MAX)) as u16,
                x,
                y + 0.65,
                z,
                ang.cos() * spd,
                3.5,
                ang.sin() * spd,
                0.24,
            );
            self.particle_system.emit_burst(
                x as f32,
                (y + 0.7) as f32,
                z as f32,
                block_particle_color(drop.id),
                5,
                false,
            );
        }
        self.hud_dirty = true;
    }

    pub fn damage_player(&mut self, amount: u32, bypass_armor: bool, is_hostile_source: bool) {
        if self.mode == GameMode::Creative || amount == 0 || self.app_state != AppState::Playing {
            return;
        }
        let scaled = scale_incoming_damage(f64::from(amount), self.difficulty, is_hostile_source);
        if scaled <= 0.0 {
            return;
        }
        let mut final_dmg = scaled.round().max(1.0) as u32;

        // Shield block (-70%)
        let has_shield = self.held_item() == Some(BlockId::SHIELD)
            || self
                .offhand_slot
                .as_ref()
                .is_some_and(|s| s.id == BlockId::SHIELD);
        if !bypass_armor && self.blocking_with_shield && has_shield {
            final_dmg = ((f64::from(final_dmg) * 0.3).round() as u32).max(1);
            if self.held_item() == Some(BlockId::SHIELD) {
                self.wear_selected_slot_durability();
            }
            self.push_audio(EngineAudioEvent::BlockPlace(SoundMaterial::Stone));
            self.show_toast("Блок щитом! (-70% урона)");
        }

        if !bypass_armor {
            let totals = compute_armor_totals(self.armor);
            if totals.defense > 0 {
                final_dmg = compute_mitigated_damage(f64::from(final_dmg), totals.defense, totals.toughness);
            }
        }

        self.hp = self.hp.saturating_sub(final_dmg);
        self.damage_flash = 0.65;
        self.camera_trauma = (self.camera_trauma + 0.45).min(1.0);
        let sign = if self.rng.next_f64() < 0.5 { 1.0 } else { -1.0 };
        trigger_damage_tilt(&mut self.camera_feel, sign);
        self.push_audio(EngineAudioEvent::Hurt);

        if self.hp == 0 {
            // Totem of Undying check (offhand, selected slot, or hotbar)
            let saved_by_totem = if self
                .offhand_slot
                .as_ref()
                .is_some_and(|s| s.id == BlockId::TOTEM_OF_UNDYING)
            {
                self.offhand_slot = None;
                true
            } else if let Some(idx) = (0..HOTBAR_SIZE)
                .find(|&i| self.inventory[i].as_ref().is_some_and(|s| s.id == BlockId::TOTEM_OF_UNDYING))
            {
                let _ = consume_slot_item(&mut self.inventory, idx, 1);
                true
            } else {
                false
            };

            if saved_by_totem {
                self.hp = self.max_hp.min(10);
                upsert_status_effect(&mut self.status_effects, StatusEffectId::Regeneration, 30.0);
                upsert_status_effect(&mut self.status_effects, StatusEffectId::FireResistance, 40.0);
                self.totem_flash = 1.0;
                self.damage_flash = 0.0;
                self.push_audio(EngineAudioEvent::TotemResurrect);
                self.unlock_advancement(AdvancementId::PostMortem);
                self.particle_system.emit_burst(
                    self.player.x as f32,
                    (self.player.y + 1.2) as f32,
                    self.player.z as f32,
                    "#facc15",
                    28,
                    false,
                );
                self.show_toast("✨ Тотем бессмертия спас вас от гибели!");
                return;
            }

            self.world_stats.deaths = self.world_stats.deaths.saturating_add(1);
            self.last_death_pos = Some(DeathLocation {
                x: self.player.x.round() as i32,
                y: self.player.y.round() as i32,
                z: self.player.z.round() as i32,
                dimension: self.dimension,
            });
            if !self.game_rules.keep_inventory && self.mode == GameMode::Survival {
                self.xp_level = 0;
                self.xp_progress = 0.0;
                for i in HOTBAR_SIZE..self.inventory.len() {
                    if let Some(slot) = self.inventory[i].take() {
                        let ang = self.rng.next_f64() * TAU;
                        let spd = 1.6 + self.rng.next_f64() * 1.6;
                        self.drop_system.spawn(
                            slot.id,
                            slot.count.min(u32::from(u16::MAX)) as u16,
                            self.player.x,
                            self.player.y + 0.7,
                            self.player.z,
                            ang.cos() * spd,
                            3.2,
                            ang.sin() * spd,
                            0.9,
                        );
                    }
                }
            }
            self.app_state = AppState::GameOver;
            self.clear_all_inputs();
        }
        self.hud_dirty = true;
    }

    // --- Item Drop, TNT, Explosions, Projectiles, Beacons, Fluids, Hoppers ---

    pub fn drop_active_item(&mut self) {
        let Some(slot) = self.inventory[self.selected_slot].clone() else {
            return;
        };
        if slot.count == 0 {
            return;
        }
        if self.mode == GameMode::Survival {
            let _ = consume_slot_item(&mut self.inventory, self.selected_slot, 1);
        }
        self.camera.recompute_forward();
        let d = self.camera.forward;
        let eye_y = self.player.y
            + if self.player.sneaking {
                PLAYER_EYE_HEIGHT - 0.22
            } else {
                PLAYER_EYE_HEIGHT
            };
        let vel = compute_drop_throw_velocity(d[0], d[1], d[2]);
        self.drop_system.spawn(
            slot.id,
            1,
            self.player.x + d[0] * 0.75,
            eye_y - 0.2,
            self.player.z + d[2] * 0.75,
            vel[0],
            vel[1],
            vel[2],
            0.55,
        );
        self.swing_timer = 0.2;
        self.push_audio(EngineAudioEvent::ItemDrop);
        self.hud_dirty = true;
    }

    pub fn ignite_tnt(&mut self, bx: i32, by: i32, bz: i32, fuse_seconds: f64) {
        self.active_world_mut().set_block(bx, by, bz, BlockId::AIR);
        let _ = self.tnt_system.ignite(bx, by, bz, fuse_seconds);
        self.push_audio(EngineAudioEvent::CreeperHiss);
    }

    pub fn detonate_explosion(&mut self, cx: f64, cy: f64, cz: f64, radius: f64) {
        let world_mut = match self.dimension {
            DimensionId::Overworld => &mut self.overworld,
            DimensionId::Nether => &mut self.nether,
            DimensionId::End => &mut self.end,
        };
        let mut tnt_chain = Vec::new();
        let mut destroyed = Vec::new();
        let r = radius.ceil() as i32;
        let r_sq = radius * radius;
        let ix = cx.floor() as i32;
        let iy = cy.floor() as i32;
        let iz = cz.floor() as i32;
        for dy in -r..=r {
            for dz in -r..=r {
                for dx in -r..=r {
                    if f64::from(dx * dx + dy * dy + dz * dz) > r_sq {
                        continue;
                    }
                    let bx = ix + dx;
                    let by = iy + dy;
                    let bz = iz + dz;
                    let id = world_mut.get_block(bx, by, bz);
                    if matches!(id, BlockId::AIR | BlockId::BEDROCK | BlockId::OBSIDIAN | BlockId::WATER | BlockId::LAVA) {
                        continue;
                    }
                    if id == BlockId::TNT {
                        tnt_chain.push((bx, by, bz));
                    } else {
                        world_mut.set_block(bx, by, bz, BlockId::AIR);
                        destroyed.push((bx, by, bz, id));
                    }
                }
            }
        }
        for (bx, by, bz) in tnt_chain {
            self.ignite_tnt(bx, by, bz, 0.55);
        }
        self.camera_trauma = (self.camera_trauma + 0.55).min(1.0);
        self.particle_system
            .emit_burst(cx as f32, cy as f32, cz as f32, "#fb923c", 28, false);
        let p_dist = ((self.player.x - cx).powi(2)
            + (self.player.y - cy).powi(2)
            + (self.player.z - cz).powi(2))
        .sqrt();
        if p_dist < radius * 1.6 {
            let dmg = ((1.0 - p_dist / (radius * 1.6)) * 12.0).round() as u32;
            if dmg > 0 {
                self.damage_player(dmg, false, true);
            }
        }
        self.trigger_acoustic_vibration(cx, cy, cz, VibrationSource::Explosion);
    }

    pub fn shoot_arrow(&mut self, charge: f64) {
        if self.mode == GameMode::Survival
            && !super::remove_items_from_inventory(&mut self.inventory, BlockId::ARROW, 1)
        {
            self.show_toast("Нет стрел!");
            return;
        }
        self.camera.recompute_forward();
        let d = self.camera.forward;
        let spd = 18.0 + charge.clamp(0.15, 1.0) * 24.0;
        let dmg = (3.0 + charge * 6.0).round() as u32;
        self.projectile_system.spawn(
            self.player.x + d[0] * 0.7,
            self.player.y + PLAYER_EYE_HEIGHT - 0.1,
            self.player.z + d[2] * 0.7,
            d[0] * spd,
            d[1] * spd + 1.5,
            d[2] * spd,
            ProjectileOwner::Player,
            ProjectileKind::Arrow,
            dmg,
        );
        self.push_audio(EngineAudioEvent::BowShoot);
        self.wear_selected_slot_durability();
    }

    fn update_primed_tnts(&mut self, dt: f64) {
        let dets = {
            let world_ref = match self.dimension {
                DimensionId::Overworld => &self.overworld,
                DimensionId::Nether => &self.nether,
                DimensionId::End => &self.end,
            };
            self.tnt_system
                .update(dt, |bx, by, bz| world_ref.get_block(bx, by, bz))
        };
        for det in dets {
            self.detonate_explosion(det.x, det.y, det.z, 3.4);
        }
    }

    fn update_projectiles(&mut self, dt: f64) {
        let targets: Vec<ProjectileMobTarget> = self
            .mobs
            .mobs
            .iter()
            .map(|m| ProjectileMobTarget {
                x: m.x,
                y: m.y,
                z: m.z,
                dead: m.dead,
                dying_timer: m.dying_timer,
            })
            .collect();
        let mut ppos = [self.player.x, self.player.y, self.player.z];
        let mut pvel = [self.player.vx, self.player.vy, self.player.vz];
        let nav_dim = to_nav_dimension(self.dimension);
        let is_survival = self.mode == GameMode::Survival;
        let events = {
            let world_ref = match self.dimension {
                DimensionId::Overworld => &self.overworld,
                DimensionId::Nether => &self.nether,
                DimensionId::End => &self.end,
            };
            self.projectile_system.update(
                dt,
                nav_dim,
                is_survival,
                &mut ppos,
                &mut pvel,
                &self.status_effects,
                &mut self.end_dragon,
                &targets,
                |bx, by, bz| world_ref.get_block(bx, by, bz),
            )
        };
        self.player.x = ppos[0];
        self.player.y = ppos[1];
        self.player.z = ppos[2];
        self.player.vx = pvel[0];
        self.player.vy = pvel[1];
        self.player.vz = pvel[2];

        for ev in events {
            match ev {
                crate::projectile_system::ProjectileEvent::PearlTeleport { x, y, z } => {
                    self.teleport_to(x, y, z);
                    self.damage_player(3, true, false);
                    self.push_audio(EngineAudioEvent::EndermanTeleport);
                }
                crate::projectile_system::ProjectileEvent::DamagePlayer {
                    amount,
                    bypass_armor,
                } => {
                    self.damage_player(amount, bypass_armor, true);
                }
                crate::projectile_system::ProjectileEvent::HitMob {
                    mob_index,
                    damage,
                    ..
                } => {
                    if let Some(m) = self.mobs.mobs.get(mob_index) {
                        let (kind, hostile, mx, my, mz) =
                            (m.kind.clone(), m.hostile, m.x, m.y, m.z);
                        if self.mobs.damage_mob_at(
                            mob_index,
                            f64::from(damage),
                            self.player.x,
                            self.player.z,
                        ) {
                            self.handle_mob_killed(&kind, hostile, mx, my, mz);
                        }
                    }
                }
                crate::projectile_system::ProjectileEvent::DestroyEndCrystal(cid) => {
                    let _ = self
                        .end_dimension_system
                        .handle_crystal_destroyed(&mut self.end_dragon, cid);
                }
                crate::projectile_system::ProjectileEvent::HitEnderDragon { x, y, z, .. } => {
                    self.particle_system
                        .emit_burst(x as f32, y as f32, z as f32, "#c084fc", 10, false);
                    self.push_audio(EngineAudioEvent::Hurt);
                }
                crate::projectile_system::ProjectileEvent::ArrowStuck {
                    x,
                    y,
                    z,
                    sound,
                    color,
                } => {
                    self.particle_system
                        .emit_burst(x as f32, y as f32, z as f32, color, 4, false);
                    self.push_audio(EngineAudioEvent::BlockPlace(sound));
                }
                crate::projectile_system::ProjectileEvent::SpawnParticles {
                    x,
                    y,
                    z,
                    color,
                    count,
                } => {
                    self.particle_system
                        .emit_burst(x as f32, y as f32, z as f32, color, count, false);
                }
            }
        }
    }

    fn update_beacons(&mut self, dt: f64, active_play: bool) {
        let needs_heal = self.hp < self.max_hp;
        let heal_hp = {
            let world_ref = match self.dimension {
                DimensionId::Overworld => &self.overworld,
                DimensionId::Nether => &self.nether,
                DimensionId::End => &self.end,
            };
            self.beacon_system.update(
                dt,
                active_play,
                self.player.x,
                self.player.z,
                needs_heal,
                |bx, by, bz| world_ref.get_block(bx, by, bz),
            )
        };
        if heal_hp > 0 && self.hp < self.max_hp {
            self.hp = (self.hp + heal_hp).min(self.max_hp);
        }
    }

    fn update_campfires_and_jukebox(&mut self, dt: f64) {
        let (camp_events, juke_events) = {
            let world_ref = match self.dimension {
                DimensionId::Overworld => &self.overworld,
                DimensionId::Nether => &self.nether,
                DimensionId::End => &self.end,
            };
            let c = self.campfire_jukebox.update_campfires(
                dt,
                [self.player.x, self.player.y, self.player.z],
                |bx, by, bz| world_ref.get_block(bx, by, bz),
            );
            let j = self
                .campfire_jukebox
                .update_jukebox(dt, |bx, by, bz| world_ref.get_block(bx, by, bz));
            (c, j)
        };
        for ev in camp_events {
            match ev {
                crate::campfire_jukebox_system::CampfireEvent::CookedDrop {
                    id,
                    x,
                    y,
                    z,
                    vx,
                    vy,
                    vz,
                    pickup_delay,
                } => {
                    self.drop_system
                        .spawn(id, 1, x, y, z, vx, vy, vz, pickup_delay);
                }
                crate::campfire_jukebox_system::CampfireEvent::PlaySizzle => {
                    self.push_audio(EngineAudioEvent::SteamHiss);
                }
                crate::campfire_jukebox_system::CampfireEvent::Particle {
                    x,
                    y,
                    z,
                    color,
                    count,
                }
                | crate::campfire_jukebox_system::CampfireEvent::Smoke {
                    x,
                    y,
                    z,
                    color,
                    count,
                } => {
                    self.particle_system
                        .emit_burst(x as f32, y as f32, z as f32, color, count, true);
                }
            }
        }
        for ev in juke_events {
            if let crate::campfire_jukebox_system::JukeboxEvent::NoteParticle {
                x,
                y,
                z,
                color,
                count,
            } = ev
            {
                self.particle_system
                    .emit_burst(x as f32, y as f32, z as f32, color, count, false);
            }
        }
    }

    fn update_drops(&mut self, dt: f64) {
        let events = {
            let world_ref = match self.dimension {
                DimensionId::Overworld => &self.overworld,
                DimensionId::Nether => &self.nether,
                DimensionId::End => &self.end,
            };
            self.drop_system.update(
                dt,
                [self.player.x, self.player.y, self.player.z],
                |bx, by, bz| world_ref.get_block(bx, by, bz),
                |_| true,
            )
        };
        for ev in events {
            match ev {
                DropEvent::PickedUp { id, count } => {
                    let added = add_item_to_inventory(&mut self.inventory, id, u32::from(count));
                    if added > 0 {
                        self.push_audio(EngineAudioEvent::Pickup);
                        self.backpack_pulse_token = self.backpack_pulse_token.wrapping_add(1);
                        self.hud_dirty = true;
                    }
                }
                DropEvent::BurnedInLava { x, y, z } => {
                    self.particle_system
                        .emit_burst(x as f32, y as f32, z as f32, "#f97316", 6, false);
                    self.push_audio(EngineAudioEvent::SteamHiss);
                }
            }
        }
    }

    fn step_fluids(&mut self, dt: f64) {
        let player_pos = [self.player.x, self.player.y, self.player.z];
        let world_mut = match self.dimension {
            DimensionId::Overworld => &mut self.overworld,
            DimensionId::Nether => &mut self.nether,
            DimensionId::End => &mut self.end,
        };
        let mut bridge = EngineWorldBridge(world_mut);
        let outcome = self.world_sim.step(dt, &mut bridge, player_pos);
        let has_reaction = outcome
            .water_result
            .as_ref()
            .is_some_and(|r| !r.reactions.is_empty())
            || outcome
                .lava_result
                .as_ref()
                .is_some_and(|r| !r.reactions.is_empty());
        if has_reaction {
            self.push_audio(EngineAudioEvent::SteamHiss);
            self.unlock_advancement(AdvancementId::Hydrodynamics);
        }
    }

    fn step_hopper_vacuum(&mut self, dt: f64) {
        self.hopper_accum += dt;
        if self.hopper_accum < 0.45 || self.drop_system.items.is_empty() {
            return;
        }
        self.hopper_accum = 0.0;
        let dim_str = match self.dimension {
            DimensionId::Overworld => "overworld",
            DimensionId::Nether => "nether",
            DimensionId::End => "end",
        };
        let dirs = [(0, -1, 0), (1, 0, 0), (-1, 0, 0), (0, 0, 1), (0, 0, -1)];
        let mut idx = self.drop_system.items.len();
        while idx > 0 {
            idx -= 1;
            let drop = &self.drop_system.items[idx];
            if drop.picking_up {
                continue;
            }
            let bx = drop.x.floor() as i32;
            let by = (drop.y - 0.15).floor() as i32;
            let bz = drop.z.floor() as i32;
            if self.active_world().get_block(bx, by, bz) == BlockId::HOPPER {
                let drop_id = drop.id;
                let drop_count = drop.count;
                let mut stored = false;
                for (ox, oy, oz) in dirs {
                    if self.active_world().get_block(bx + ox, by + oy, bz + oz) == BlockId::CHEST {
                        let key = chest_pos_key(dim_str, bx + ox, by + oy, bz + oz);
                        let slots = get_or_create_chest_slots(&mut self.chest_storages, &key);
                        if add_item_to_inventory(slots, drop_id, u32::from(drop_count)) > 0 {
                            stored = true;
                            break;
                        }
                    }
                }
                if stored {
                    self.drop_system.items.remove(idx);
                    self.particle_system.emit_burst(
                        bx as f32 + 0.5,
                        by as f32 + 0.9,
                        bz as f32 + 0.5,
                        "#94a3b8",
                        5,
                        false,
                    );
                }
            }
        }
    }

    fn trigger_acoustic_vibration(&mut self, x: f64, y: f64, z: f64, source: VibrationSource) {
        if source.loudness(self.player.sneaking) == 0 {
            return;
        }
        if self.dimension == DimensionId::Overworld && y <= 18.0 {
            let below = self
                .active_world()
                .get_block(x.floor() as i32, (y - 1.0).floor() as i32, z.floor() as i32);
            if below == BlockId::SCULK_BLOCK {
                self.unlock_advancement(AdvancementId::DeepDark);
            }
        }
    }

    // --- HUD Snapshot Construction ---

    #[must_use]
    pub fn build_hud_snapshot(&self) -> HudSnapshot {
        let armor_totals = compute_armor_totals(self.armor);
        let biome = self
            .active_world()
            .get_biome_at(self.player.x.floor() as i32, self.player.z.floor() as i32);
        let active_beacon = self.active_beacon_pos.map(|[x, y, z]| {
            let tier = compute_beacon_pyramid_tier(
                |bx, by, bz| self.active_world().get_block(bx, by, bz),
                x,
                y,
                z,
            );
            let sky_clear = has_beacon_sky_access(
                |bx, by, bz| self.active_world().get_block(bx, by, bz),
                |id| is_block_solid(id) && id != BlockId::GLASS && id != BlockId::BEACON,
                x,
                y,
                z,
                64,
            );
            ActiveBeaconHud {
                x,
                y,
                z,
                tier,
                sky_clear,
                effect: self.beacon_system.effect_at(x, y, z),
            }
        });
        let active_chest_slots = self
            .active_chest_key
            .as_ref()
            .and_then(|k| self.chest_storages.get(k).cloned());
        let mining_progress = if self.mining_block_pos.is_some()
            && self.mining_duration.is_finite()
            && self.mining_duration > 0.0
        {
            (self.mining_elapsed / self.mining_duration).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let ultra_stats = self.ultra_models.stats();

        HudSnapshot {
            app_state: self.app_state,
            mode: self.mode,
            difficulty: self.difficulty,
            world_preset: self.world_preset,
            dimension: self.dimension,
            graphics_quality: self.graphics_quality,
            shader_pack_enabled: self.shader_pack_enabled,
            shader_mode: self.shader_mode,
            color_grade: self.color_grade,
            handheld_light_label: self.handheld_light_label.clone(),
            combo_streak: self.neo_combat.streak,
            combo_best_streak: self.neo_combat.best_streak,
            combo_last_crit: self.neo_combat.last_crit,
            structures_built: self.structures_built,
            biomes_visited_count: self.biomes_visited.len(),
            biome_banner_ru: self.biome_banner_ru.clone(),
            seed: self.active_world().seed().to_string(),
            hp: self.hp,
            max_hp: self.max_hp,
            hunger: self.hunger,
            max_hunger: self.max_hunger,
            oxygen: self.oxygen,
            max_oxygen: self.max_oxygen,
            armor: self.armor,
            armor_defense: armor_totals.defense,
            max_armor_defense: MAX_ARMOR_DEFENSE,
            armor_toughness: armor_totals.toughness,
            max_armor_toughness: MAX_ARMOR_TOUGHNESS,
            xp_level: self.xp_level,
            xp_progress: self.xp_progress,
            selected_slot: self.selected_slot,
            inventory: self.inventory.clone(),
            offhand_slot: self.offhand_slot.clone(),
            x: self.player.x,
            y: self.player.y,
            z: self.player.z,
            facing: CardinalDirection::from_yaw(self.player.yaw),
            heading_deg: compute_heading_degrees(self.player.yaw),
            biome,
            time_label: self.sky.time_label(),
            time_of_day: self.sky.time_of_day,
            weather: self.sky.weather,
            camera_view: self.camera_view,
            day_count: self.sky.day_count,
            flying: self.player.flying,
            gliding: self.player.gliding,
            underwater: self.player.head_in_water,
            in_lava: self.player.in_lava,
            blocking_with_shield: self.blocking_with_shield,
            riding_boat: self.vehicle_system.riding_boat_id.is_some(),
            riding_horse: self.horse_system.riding_horse_id.is_some(),
            riding_minecart: self.vehicle_system.riding_minecart_id.is_some(),
            horse_jump_charge: self.horse_system.jump_charge,
            spyglass_zooming: self.spyglass_zooming,
            quick_zooming: self.quick_zooming,
            now_playing_disc: self
                .campfire_jukebox
                .active_jukebox
                .as_ref()
                .map(|j| format!("{:?}", j.disc_id)),
            active_beacon,
            beacon_effect: self.beacon_system.active_aura,
            bow_charge: self.bow_charge,
            attack_charge: (1.0 - self.attack_cooldown / 0.55).clamp(0.0, 1.0),
            portal_overlay: self.portal_overlay,
            active_boss: self.active_boss.clone(),
            target_mob: self.target_mob_info.clone(),
            hit_marker: self.hit_marker_timer,
            hit_marker_crit: self.hit_marker_crit,
            status_effects: self.status_effects.clone(),
            active_chest_slots,
            active_enchant_bookshelves: self.active_enchant_bookshelves,
            damage_flash: self.damage_flash,
            pointer_locked: self.pointer_locked,
            target_block_id: self.current_target.map(|h| BlockId(h.block_id)),
            target_block_name: self
                .current_target
                .map(|h| item_label(BlockId(h.block_id)).to_string()),
            target_block_pos: self.current_target.map(|h| [h.x, h.y, h.z]),
            arrow_count: count_item_in_slots(&self.inventory, BlockId::ARROW),
            mining_progress,
            blocks_mined: self.blocks_mined,
            blocks_placed: self.blocks_placed,
            mobs_defeated: self.mobs_defeated,
            game_rules: self.game_rules,
            stats: self.world_stats,
            last_death_pos: self.last_death_pos,
            undo_depth: self.build_undo_history.len(),
            using_crafting_table: self.using_crafting_table,
            has_custom_spawn: self.custom_spawn.is_some(),
            muted: self.muted,
            audio_settings: self.audio_settings,
            sound2_enabled: self.sound2_enabled,
            acoustic_zone_label: self.cached_acoustic_profile.label_ru,
            nearby_emitters: self.cached_world_emitters,
            player_settings: self.player_settings,
            render_distance: self.render_distance,
            toast_message: self.toast_message.clone(),
            advancement_banner: self.advancement_banner,
            advancements_unlocked: self.unlocked_advancements.len(),
            advancements_total: TOTAL_ADVANCEMENTS,
            unlocked_advancement_ids: self.unlocked_advancements.iter().copied().collect(),
            pickup_feed: self.pickup_feed.clone(),
            hotbar_pulse_tokens: self.hotbar_pulse_tokens,
            backpack_pulse_token: self.backpack_pulse_token,
            raid: self.raid.clone(),
            totem_flash: self.totem_flash,
            darkness_pulse: self.darkness_pulse,
            conduit_active: self.conduit_active,
            hero_of_village: has_status_effect(&self.status_effects, StatusEffectId::HeroOfVillage),
            chat_open: self.chat_open,
            chat_messages: self.chat_messages.clone(),
            waypoints: self.waypoints.clone(),
            fps: self.last_reported_fps,
            frame_time_ms: self.last_reported_frame_ms,
            render_backend: self.backend_info.kind,
            render_backend_label: self.backend_info.badge_label.clone(),
            is_software_renderer: self.is_software_gl,
            ultra_assets: UltraAssetsHudStatus {
                prefs: self.ultra_asset_prefs,
                textures_4k_ready: self.textures_4k_ready,
                textures_4k_resolution: self.textures_4k_resolution.clone(),
                models_loaded: ultra_stats.loaded,
                models_total: ultra_stats.total,
                flac_enabled: self.ultra_asset_prefs.enable_flac_audio,
            },
            multiplayer: self.multiplayer.clone(),
        }
    }

    #[must_use]
    pub fn last_hud(&self) -> Option<&HudSnapshot> {
        self.last_hud_snapshot.as_ref()
    }
}
