//! Comprehensive integration tests for the pure-Rust `MinecraftEngine` port.

use mc_audio_core::audio_mixer::AudioChannel;
use mc_gameplay::armor::ArmorLoadout;
use mc_gameplay::beacon::BeaconEffectId;
use mc_gameplay::block_id::{BlockId, InventorySlot};
use mc_gameplay::difficulty::DifficultyId;
use mc_gameplay::kits::StarterKitId;
use mc_gameplay::status_effects::StatusEffectId;
use mc_gameplay::trading::{TradeCategory, VillagerTradeOffer};
use mc_simulation::advancements::AdvancementId;
use mc_simulation::dimensions::{DimensionId, GraphicsQuality};
use mc_simulation::weather_sim::WeatherType;
use mc_simulation::world_presets::WorldPresetId;

use crate::chat_command_system::{GameMode, TimeOfDayPreset};
use crate::minecraft_engine::types::{AppState, BlueprintId, CANARY_MAX_RENDER_DISTANCE, EngineWorld};
use crate::minecraft_engine::{MinecraftEngine, add_item_to_inventory};

fn new_superflat_engine(seed: &str, mode: GameMode) -> MinecraftEngine {
    let mut engine = MinecraftEngine::new(seed, false);
    engine.reset_world_with_seed(seed, mode, WorldPresetId::Superflat);
    engine
}

#[test]
fn lifecycle_title_playing_pause_resume_and_hud() {
    let mut engine = new_superflat_engine("rust-canary-lifecycle", GameMode::Survival);
    assert_eq!(engine.app_state, AppState::Title);

    // Title tour orbit should advance smoothly without mutating survival HP.
    for _ in 0..10 {
        engine.step(1.0 / 60.0);
    }
    assert_eq!(engine.app_state, AppState::Title);
    assert_eq!(engine.hp, engine.max_hp);

    engine.start_game(Some(GameMode::Survival), Some(DifficultyId::Normal));
    assert_eq!(engine.app_state, AppState::Playing);
    engine.step(1.0 / 60.0);

    let hud = engine.build_hud_snapshot();
    assert_eq!(hud.app_state, AppState::Playing);
    assert_eq!(hud.seed, "rust-canary-lifecycle");
    assert_eq!(hud.dimension, DimensionId::Overworld);
    assert_eq!(hud.hp, 20);

    engine.pause_game();
    assert_eq!(engine.app_state, AppState::Paused);
    engine.resume_game();
    assert_eq!(engine.app_state, AppState::Playing);

    engine.return_to_title();
    assert_eq!(engine.app_state, AppState::Title);
}

#[test]
fn physics_raycast_block_placement_mining_and_drop_pickup() {
    let mut engine = new_superflat_engine("rust-canary-mining", GameMode::Survival);
    engine.start_game(Some(GameMode::Survival), None);

    // Settle onto flat ground.
    for _ in 0..30 {
        engine.step(1.0 / 60.0);
    }
    assert!(engine.player.on_ground);

    // Place a target cobblestone block directly in front of the player's eye ray.
    engine.player.yaw = 0.0;
    engine.player.pitch = 0.0;
    let bx = engine.player.x.floor() as i32;
    let by = (engine.player.y + 1.62).floor() as i32;
    let bz = (engine.player.z - 3.0).floor() as i32;
    assert!(engine.active_world_mut().set_block(bx, by, bz, BlockId::COBBLESTONE));

    engine.step(1.0 / 60.0);
    let hit = engine
        .current_target
        .expect("DDA raycast should hit block directly ahead");
    assert_eq!([hit.x, hit.y, hit.z], [bx, by, bz]);
    assert_eq!(BlockId(hit.block_id), BlockId::COBBLESTONE);

    // Place an oak planks block on the near face via right-click action.
    engine.inventory[0] = Some(InventorySlot::new(BlockId::OAK_PLANKS, 16));
    engine.select_hotbar_slot(0);
    engine.handle_right_click_action();
    assert_eq!(engine.blocks_placed, 1);
    assert_eq!(
        engine
            .active_world()
            .get_block(hit.x + hit.nx, hit.y + hit.ny, hit.z + hit.nz),
        BlockId::OAK_PLANKS
    );

    // Mine the newly placed oak planks block by holding left mouse button.
    engine.inventory[0] = Some(InventorySlot::new(BlockId::DIAMOND_AXE, 1));
    engine.left_mouse_down = true;
    for _ in 0..45 {
        engine.step(1.0 / 60.0);
        if engine.blocks_mined >= 1 {
            break;
        }
    }
    engine.left_mouse_down = false;
    assert!(engine.blocks_mined >= 1);
    assert_eq!(
        engine
            .active_world()
            .get_block(hit.x + hit.nx, hit.y + hit.ny, hit.z + hit.nz),
        BlockId::AIR
    );
}

#[test]
fn builder_tools_and_undo_stack_restore_voxels() {
    let mut engine = new_superflat_engine("rust-canary-builder", GameMode::Creative);
    engine.start_game(Some(GameMode::Creative), None);
    engine.step(1.0 / 60.0);

    let placed_tower = engine.build_structure(BlueprintId::WatchTower);
    assert!(placed_tower > 20);
    assert_eq!(engine.structures_built, 1);
    assert_eq!(engine.build_undo_history.len(), 1);

    let placed_sphere = engine.build_sphere(BlockId::GLASS, 3, true);
    assert!(placed_sphere > 10);
    assert_eq!(engine.structures_built, 2);

    let placed_pyramid = engine.build_pyramid(BlockId::SANDSTONE, 3, false);
    assert!(placed_pyramid > 10);
    assert_eq!(engine.build_undo_history.len(), 3);

    // Undo all 3 builds cleanly.
    for _ in 0..3 {
        let undone = engine.undo_last_build();
        assert!(undone.is_some());
    }
    assert!(engine.build_undo_history.is_empty());
}

#[test]
fn melee_combat_aerial_crit_and_raid_progression() {
    let mut engine = new_superflat_engine("rust-canary-combat", GameMode::Survival);
    engine.start_game(Some(GameMode::Survival), None);
    engine.inventory[0] = Some(InventorySlot::new(BlockId::NETHERITE_SWORD, 1));
    engine.select_hotbar_slot(0);

    // Position player facing -Z and spawn a zombie 2.5m ahead.
    engine.player.yaw = 0.0;
    engine.player.pitch = 0.0;
    engine.player.on_ground = false;
    engine.player.vy = -2.0; // Aerial crit!
    let sx = engine.player.x;
    let sy = engine.player.y;
    let sz = engine.player.z - 2.5;
    engine.mobs.spawn_mob("zombie", sx, sy, sz);

    engine.attack_cooldown = 0.0;
    engine.try_attack_mob();
    assert!(engine.neo_combat.streak >= 1);
    assert!(engine.neo_combat.last_crit);
    assert!(engine.hitstop_timer > 0.0);

    // Finish the zombie with a second strike.
    engine.attack_cooldown = 0.0;
    engine.try_attack_mob();
    assert!(engine.mobs_defeated >= 1);
    assert!(engine.unlocked_advancements.contains(&AdvancementId::MonsterHunter));

    // Trigger Pillager Raid and verify wave 1 spawns.
    engine.start_pillager_raid();
    assert!(engine.raid.active);
    assert_eq!(engine.raid.wave, 1);
    assert_eq!(engine.raid.remaining_mobs, 4);
}

#[test]
fn damage_mitigation_shield_totem_and_respawn() {
    let mut engine = new_superflat_engine("rust-canary-survival", GameMode::Survival);
    engine.start_game(Some(GameMode::Survival), Some(DifficultyId::Normal));

    // Full Diamond armor significantly reduces damage.
    engine.armor = ArmorLoadout {
        helmet: Some(BlockId::DIAMOND_HELMET),
        chestplate: Some(BlockId::DIAMOND_CHESTPLATE),
        leggings: Some(BlockId::DIAMOND_LEGGINGS),
        boots: Some(BlockId::DIAMOND_BOOTS),
    };
    engine.damage_player(10, false, true);
    assert!(
        engine.hp > 14,
        "Diamond armor should mitigate 10 raw damage, got hp={}",
        engine.hp
    );

    // Shield blocking reduces incoming damage further.
    engine.hp = 20;
    engine.armor = ArmorLoadout::default();
    engine.offhand_slot = Some(InventorySlot::new(BlockId::SHIELD, 1));
    engine.blocking_with_shield = true;
    engine.damage_player(10, false, true);
    assert_eq!(
        engine.hp, 17,
        "Shield should block 70% of 10 damage -> 3 dmg taken"
    );

    // Totem of Undying saves from lethal blow!
    engine.blocking_with_shield = false;
    engine.offhand_slot = Some(InventorySlot::new(BlockId::TOTEM_OF_UNDYING, 1));
    engine.damage_player(50, true, false);
    assert_eq!(engine.app_state, AppState::Playing);
    assert_eq!(engine.hp, 10);
    assert!(engine.offhand_slot.is_none());
    assert!(engine.unlocked_advancements.contains(&AdvancementId::PostMortem));
    assert!(engine.totem_flash > 0.5);

    // Without a totem, lethal damage transitions to GameOver and records death coords.
    engine.damage_player(50, true, false);
    assert_eq!(engine.app_state, AppState::GameOver);
    assert!(engine.last_death_pos.is_some());
    assert_eq!(engine.world_stats.deaths, 1);

    engine.respawn_player();
    assert_eq!(engine.app_state, AppState::Playing);
    assert_eq!(engine.hp, engine.max_hp);
}

#[test]
fn tri_dimension_travel_and_canary_512_chunk_streaming() {
    let mut engine = MinecraftEngine::new("rust-canary-dims", false);
    engine.start_game(Some(GameMode::Creative), None);

    // Overworld -> Nether
    engine.travel_to_dimension(DimensionId::Nether);
    assert_eq!(engine.dimension, DimensionId::Nether);
    assert!(engine.nether_arrival_built);
    assert!(engine.unlocked_advancements.contains(&AdvancementId::EnterNether));

    // Nether -> End
    engine.travel_to_dimension(DimensionId::End);
    assert_eq!(engine.dimension, DimensionId::End);
    assert!(engine.active_boss.is_some());
    assert!(engine.unlocked_advancements.contains(&AdvancementId::EnterEnd));

    // End -> Overworld
    engine.travel_to_dimension(DimensionId::Overworld);
    assert_eq!(engine.dimension, DimensionId::Overworld);

    // Verify 512-chunk Canary render distance cap & streaming tick.
    engine.set_render_distance(999);
    assert_eq!(engine.render_distance, CANARY_MAX_RENDER_DISTANCE);
    assert_eq!(engine.render_distance, 512);
    engine.step(1.0 / 60.0);
    assert_eq!(engine.active_near_radius, 512);
}

#[test]
fn smithing_trading_beacon_chat_commands_and_audio_settings() {
    let mut engine = new_superflat_engine("rust-canary-systems", GameMode::Survival);
    engine.start_game(Some(GameMode::Survival), None);

    // Netherite smithing upgrade
    engine.inventory[0] = Some(InventorySlot::new(BlockId::DIAMOND_SWORD, 1));
    add_item_to_inventory(&mut engine.inventory, BlockId::NETHERITE_INGOT, 2);
    assert!(engine.apply_smithing_upgrade(0));
    assert_eq!(
        engine.inventory[0].as_ref().map(|s| s.id),
        Some(BlockId::NETHERITE_SWORD)
    );
    assert!(engine.unlocked_advancements.contains(&AdvancementId::NetheriteAge));

    // Villager trade with Hero of the Village discount (-35%)
    engine.apply_status_effect(Some(StatusEffectId::HeroOfVillage), Some(120.0));
    add_item_to_inventory(&mut engine.inventory, BlockId::EMERALD, 10);
    let offer = VillagerTradeOffer {
        id: "bread-trade",
        category: TradeCategory::Gear,
        title: "Хлеб",
        cost_id: BlockId::EMERALD,
        cost_count: 10,
        reward_id: BlockId::BREAD,
        reward_count: 6,
    };
    assert!(engine.execute_villager_trade(&offer));
    assert!(engine.unlocked_advancements.contains(&AdvancementId::VillagerTrader));

    // Beacon 3x3 iron pyramid activation
    for dx in -1..=1 {
        for dz in -1..=1 {
            engine
                .active_world_mut()
                .set_block(dx, 22, dz, BlockId::IRON_BLOCK);
        }
    }
    engine
        .active_world_mut()
        .set_block(0, 23, 0, BlockId::BEACON);
    engine.open_beacon(0, 23, 0);
    assert_eq!(engine.app_state, AppState::Beacon);
    assert!(engine.set_beacon_effect(Some(BeaconEffectId::Speed)));
    assert!(engine.unlocked_advancements.contains(&AdvancementId::Beaconator));
    engine.resume_game();

    // Chat commands, kits, graphics quality & audio settings
    assert!(engine.send_chat_or_command("/time night"));
    assert!(engine.send_chat_or_command("/weather rain"));
    assert_eq!(engine.sky.weather, WeatherType::Rain);
    assert!(engine.send_chat_or_command("/gamemode creative"));
    assert_eq!(engine.mode, GameMode::Creative);
    assert!(engine.grant_starter_kit(StarterKitId::Knight) > 0);

    engine.set_time_of_day(TimeOfDayPreset::Day);
    engine.set_graphics_quality(GraphicsQuality::Ultra);
    engine.set_audio_volume(AudioChannel::Ambient, 0.42);
    assert!((engine.audio_settings.ambient - 0.42).abs() < 1e-6);

    let wp = engine.add_waypoint("База", "#22c55e");
    assert_eq!(engine.waypoints.len(), 1);
    engine.remove_waypoint(&wp.id);
    assert!(engine.waypoints.is_empty());
}

#[test]
fn world_snapshot_save_and_load_round_trip() {
    let mut engine = new_superflat_engine("rust-canary-save", GameMode::Survival);
    engine.start_game(Some(GameMode::Survival), None);
    engine.teleport_to(12.5, 24.0, -7.25);
    engine.hp = 15;
    engine.hunger = 17;
    engine.xp_level = 9;
    engine.blocks_mined = 42;
    engine.blocks_placed = 19;
    engine.mobs_defeated = 5;
    engine
        .active_world_mut()
        .set_block(10, 23, -5, BlockId::DIAMOND_BLOCK);
    engine.armor.helmet = Some(BlockId::NETHERITE_HELMET);
    engine.custom_spawn = Some([12.5, 24.0, -7.25]);

    assert!(engine.save_world());
    let snapshot = engine.export_world_snapshot();

    // Corrupt current engine state with a fresh seed.
    engine.reset_world_with_seed("other-seed", GameMode::Creative, WorldPresetId::Amplified);
    assert_eq!(engine.overworld.seed(), "other-seed");
    assert_eq!(engine.blocks_mined, 0);

    // Restore from snapshot and verify fidelity.
    assert!(engine.import_world_snapshot(&snapshot, Some("Загружено")));
    assert_eq!(engine.overworld.seed(), "rust-canary-save");
    assert_eq!(engine.mode, GameMode::Survival);
    assert_eq!(engine.hp, 15);
    assert_eq!(engine.hunger, 17);
    assert_eq!(engine.xp_level, 9);
    assert_eq!(engine.blocks_mined, 42);
    assert_eq!(engine.blocks_placed, 19);
    assert_eq!(engine.mobs_defeated, 5);
    assert_eq!(engine.armor.helmet, Some(BlockId::NETHERITE_HELMET));
    assert_eq!(
        engine.active_world().get_block(10, 23, -5),
        BlockId::DIAMOND_BLOCK
    );
    assert_eq!(engine.custom_spawn, Some([12.5, 24.0, -7.25]));
}
