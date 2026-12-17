//! Massive Final Integration, Determinism & Stress Suite for BlockCrafter Rust Canary.
//! Exercises every major subsystem across all 10 workspace crates at production scale.

#![forbid(unsafe_code)]

use std::collections::BTreeMap;
use std::time::Instant;

use mc_audio_core::acoustics::{IrPreset, generate_true_stereo_ir};
use mc_audio_core::audio_engine::{AudioQualityProfile, RustAudioEngine, SfxKind};
use mc_engine::chat_command_system::GameMode;
use mc_engine::chunk_mesher_core::{PaddedSectionVolume, binary_greedy_mesh_section};
use mc_engine::minecraft_engine::MinecraftEngine;
use mc_engine::mobs_engine::{MobKind, MobWorldSoA};
use mc_engine::sky_system::{DynamicSkySystem, SkyWeather};
use mc_engine::texture_pipeline::generate_rgba8_mip_chain;
use mc_engine::textures_atlas::{build_block_pbr_tile, rasterize_block_tile};
use mc_gameplay::block_id::BlockId;
use mc_gameplay::blocks_registry::{
    BFLAG_OPAQUE, BFLAG_SOLID, BLOCK_EMISSION_LUT, BLOCK_FLAGS_LUT, BLOCK_LUT_SIZE, BLOCK_META_LUT,
};
use mc_gameplay::crafting::{
    add_item_to_inventory, count_item_in_inventory, create_starter_inventory, find_smithing_recipe,
    make_item_slot,
};
use mc_math::chunk_streaming::for_each_concentric_circular_chunk;
use mc_services::server_core::{HttpRequest, RustServerCore};
use mc_simulation::geo_world::{GeoCoord, GeoWorldConfig, GeoWorldProjector};
use mc_simulation::lighting::VoxelLightingEngine;
use mc_simulation::redstone::{RedstoneFacing, RedstoneSimulator};
use mc_simulation::world_gen::{VoxelWorldGenerator, WorldDimension};
use mc_ui::app_controller::{AppController, AppHotkey};
use mc_ui::game_hud::{HudRenderInput, build_hud_draw_list};
use mc_ui::google_workspace_modal::GoogleWorkspaceModalState;
use mc_ui::inventory_modal::{InventoryModalState, SlotTarget};

#[test]
fn mega_01_compile_time_256_block_registry_and_crafting_parity() {
    assert_eq!(BLOCK_META_LUT.len(), BLOCK_LUT_SIZE);
    assert_eq!(BLOCK_FLAGS_LUT.len(), BLOCK_LUT_SIZE);
    assert_eq!(BLOCK_EMISSION_LUT.len(), BLOCK_LUT_SIZE);

    assert_eq!(BLOCK_FLAGS_LUT[BlockId::AIR.0 as usize] & BFLAG_SOLID, 0);
    assert_ne!(BLOCK_FLAGS_LUT[BlockId::STONE.0 as usize] & BFLAG_SOLID, 0);
    assert_ne!(BLOCK_FLAGS_LUT[BlockId::OBSIDIAN.0 as usize] & BFLAG_OPAQUE, 0);
    assert!(BLOCK_EMISSION_LUT[BlockId::GLOWSTONE.0 as usize] >= 14);
    assert!(BLOCK_EMISSION_LUT[BlockId::TORCH.0 as usize] >= 12);

    let mut inv = create_starter_inventory(false);
    assert_eq!(inv.len(), 36);
    let leftover = add_item_to_inventory(&mut inv, BlockId::DIAMOND, 128);
    assert_eq!(leftover, 0);
    assert_eq!(count_item_in_inventory(&inv, BlockId::DIAMOND), 128);

    assert!(find_smithing_recipe(BlockId::DIAMOND_SWORD, BlockId::NETHERITE_INGOT).is_some());
    assert_eq!(make_item_slot(BlockId::DIAMOND_PICKAXE, 1).count, 1);
    println!("[MEGA 01] 256-entry const LUT + inventory/smithing crafting parity verified");
}

#[test]
fn mega_02_multidimension_worldgen_25_chunks_2_4m_voxels_and_determinism() {
    let t0 = Instant::now();
    let overworld = VoxelWorldGenerator::new(2026_1001, WorldDimension::Overworld);
    let nether = VoxelWorldGenerator::new(2026_1001, WorldDimension::Nether);
    let the_end = VoxelWorldGenerator::new(2026_1001, WorldDimension::TheEnd);

    let mut total_sections = 0usize;
    let mut non_air_sections = 0usize;
    let mut total_mem_bytes = 0usize;

    for cx in -2..=2 {
        for cz in -2..=2 {
            let chunk = overworld.generate_chunk(cx, cz);
            total_sections += chunk.sections.len();
            non_air_sections += chunk.sections.iter().filter(|s| !s.is_all_air()).count();
            total_mem_bytes += chunk.memory_bytes();
        }
    }

    let c_a = overworld.generate_chunk(0, 0);
    let c_b = overworld.generate_chunk(0, 0);
    assert_eq!(c_a.memory_bytes(), c_b.memory_bytes());
    for s in 0..c_a.sections.len() {
        assert_eq!(c_a.sections[s].is_all_air(), c_b.sections[s].is_all_air());
        assert_eq!(c_a.sections[s].get(7, 7, 7), c_b.sections[s].get(7, 7, 7));
    }

    let n_chunk = nether.generate_chunk(0, 0);
    let e_chunk = the_end.generate_chunk(0, 0);
    assert!(n_chunk.sections.iter().any(|s| !s.is_all_air()));
    assert!(e_chunk.sections.iter().any(|s| !s.is_all_air()));

    assert_eq!(total_sections, 25 * 24);
    assert!(non_air_sections > 100);
    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
    println!(
        "[MEGA 02] 25 Overworld chunks ({} sections, 2.46M voxels) + Nether + End in {:.2} ms | mem={:.1} KB",
        total_sections,
        elapsed_ms,
        total_mem_bytes as f64 / 1024.0
    );
}

#[test]
fn mega_03_binary_greedy_mesher_stress_25_chunks_600_sections() {
    let overworld = VoxelWorldGenerator::new(1337, WorldDimension::Overworld);
    let mut chunks = Vec::with_capacity(25);
    for cx in -2..=2 {
        for cz in -2..=2 {
            chunks.push(overworld.generate_chunk(cx, cz));
        }
    }

    let t0 = Instant::now();
    let mut total_raw_quads = 0u64;
    let mut total_merged_quads = 0u64;
    let mut total_vertices = 0u64;
    let mut total_indices = 0u64;
    let mut meshed_sections = 0u32;

    for chunk in &chunks {
        for (sec_idx, sec) in chunk.sections.iter().enumerate() {
            if sec.is_all_air() {
                continue;
            }
            let vol = PaddedSectionVolume::from_section(sec);
            let mesh = binary_greedy_mesh_section(&vol, sec_idx as u32);
            assert_eq!(mesh.vertices.len(), mesh.quads_after_merge as usize * 4);
            assert_eq!(mesh.indices.len(), mesh.quads_after_merge as usize * 6);
            total_raw_quads += u64::from(mesh.quads_before_merge);
            total_merged_quads += u64::from(mesh.quads_after_merge);
            total_vertices += mesh.vertices.len() as u64;
            total_indices += mesh.indices.len() as u64;
            meshed_sections += 1;
        }
    }

    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
    let ratio = total_raw_quads as f64 / total_merged_quads.max(1) as f64;
    assert!(total_raw_quads > 150_000);
    assert!(ratio > 2.0, "Expected >2x greedy merge compression, got {ratio:.2}x");
    assert_eq!(total_vertices, total_merged_quads * 4);
    assert_eq!(total_indices, total_merged_quads * 6);
    println!(
        "[MEGA 03] Binary Greedy Meshed {} sections: {} -> {} quads ({:.2}x) in {:.2} ms",
        meshed_sections, total_raw_quads, total_merged_quads, ratio, elapsed_ms
    );
}

#[test]
fn mega_04_concentric_512_chunk_streaming_disk_stress() {
    let t0 = Instant::now();
    let mut count = 0u64;
    let mut max_dist_sq = 0i64;
    let mut prev_dist_sq = 0i64;
    let mut monotonic_violations = 0u64;

    for_each_concentric_circular_chunk(512.0, |dx, dz, _| {
        let d2 = i64::from(dx) * i64::from(dx) + i64::from(dz) * i64::from(dz);
        if d2 > max_dist_sq {
            max_dist_sq = d2;
        }
        if d2 + 4096 < prev_dist_sq {
            monotonic_violations += 1;
        }
        prev_dist_sq = d2;
        count += 1;
        true
    });

    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(count, 824_721);
    assert!(max_dist_sq <= 513 * 513);
    assert_eq!(monotonic_violations, 0);
    println!(
        "[MEGA 04] 512-chunk concentric disk ({} chunks) streamed in {:.2} ms",
        count, elapsed_ms
    );
}

#[test]
fn mega_05_soa_2048_mobs_60_ticks_122k_mob_ticks_and_meshlet_lod() {
    let mut mobs = MobWorldSoA::new();
    let species = [
        MobKind::Zombie,
        MobKind::Skeleton,
        MobKind::Creeper,
        MobKind::Cow,
        MobKind::Wolf,
        MobKind::Enderman,
        MobKind::Warden,
        MobKind::Blaze,
    ];
    for i in 0..2048usize {
        let kind = species[i % species.len()];
        mobs.spawn(kind, (i % 64) as f32 * 2.5, 68.0, (i / 64) as f32 * 2.5);
    }
    assert_eq!(mobs.len(), 2048);

    let t0 = Instant::now();
    for _ in 0..60 {
        let _ = mobs.step(1.0 / 60.0, [32.0, 64.0, 32.0], &|_, _| 64.0);
    }
    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;

    assert_eq!(mobs.len(), 2048);
    let warden = MobKind::Warden.ultra_meshlet_spec(true);
    let enderman = MobKind::Enderman.ultra_meshlet_spec(true);
    assert!(warden.lod0_triangles >= 150_000);
    assert!(enderman.lod0_triangles >= 150_000);
    println!(
        "[MEGA 05] 2048 SoA mobs x 60 ticks (122,880 mob-ticks) in {:.2} ms | Warden={} tris, Enderman={} tris",
        elapsed_ms, warden.lod0_triangles, enderman.lod0_triangles
    );
}

#[test]
fn mega_06_audio_655k_71_surround_dsp_and_192k_cave_ir_stress() {
    let t0 = Instant::now();
    let mut audio = RustAudioEngine::new(AudioQualityProfile::Ultra655k32Bit71);
    let sfx_all = [
        SfxKind::Explosion,
        SfxKind::BlockBreakStone,
        SfxKind::BlockPlace,
        SfxKind::BowShoot,
        SfxKind::SwordSwing,
        SfxKind::LevelUp,
        SfxKind::PortalWhoosh,
    ];
    for (idx, sfx) in sfx_all.iter().enumerate() {
        audio.trigger_sfx(*sfx, 0.85, (idx as f32 - 3.0) * 0.25);
    }
    let pcm = audio.render_block(16_384);
    let dsp_ms = t0.elapsed().as_secs_f64() * 1000.0;

    assert_eq!(pcm.len(), 16_384 * 8);
    let mut max_abs = 0.0f32;
    let mut sq_sum = 0.0f64;
    for &sample in &pcm {
        assert!(sample.is_finite(), "DSP emitted non-finite float");
        max_abs = max_abs.max(sample.abs());
        sq_sum += f64::from(sample) * f64::from(sample);
    }
    let rms = (sq_sum / pcm.len() as f64).sqrt();
    assert!(rms > 0.0005 && max_abs <= 4.0);

    let t_ir = Instant::now();
    let ir = generate_true_stereo_ir(192_000, IrPreset::Cave);
    let ir_ms = t_ir.elapsed().as_secs_f64() * 1000.0;
    assert!(ir.length > 400_000);
    println!(
        "[MEGA 06] 7.1 655.35kHz DSP ({} samples, RMS={:.4}, peak={:.3}) in {:.2} ms | 192kHz IR ({} samples) in {:.2} ms",
        pcm.len(),
        rms,
        max_abs,
        dsp_ms,
        ir.length,
        ir_ms
    );
}

#[test]
fn mega_07_pbr_texture_rasterizer_mipmap_chain_redstone_and_bfs_lighting() {
    let blocks = [
        BlockId::GRASS,
        BlockId::STONE,
        BlockId::OAK_PLANKS,
        BlockId::DIAMOND_ORE,
        BlockId::GOLD_ORE,
        BlockId::REDSTONE_ORE,
        BlockId::BRICKS,
        BlockId::OBSIDIAN,
        BlockId::GLOWSTONE,
        BlockId::WATER,
        BlockId::LAVA,
        BlockId::SAND,
        BlockId::TNT,
        BlockId::CRAFTING_TABLE,
        BlockId::FURNACE,
        BlockId::EMERALD_ORE,
    ];
    let t_tex = Instant::now();
    for block in blocks {
        let tile = rasterize_block_tile(block, 64);
        assert_eq!(tile.data.len(), 64 * 64 * 4);
        let pbr = build_block_pbr_tile(block, 64);
        assert_eq!(pbr.normal.len(), 64 * 64 * 4);
        assert_eq!(pbr.roughness.len(), 64 * 64);
        let mips = generate_rgba8_mip_chain(64, 64, pbr.albedo);
        assert_eq!(mips.len(), 7);
    }
    let tex_ms = t_tex.elapsed().as_secs_f64() * 1000.0;

    // Redstone circuit stress
    let mut redstone = RedstoneSimulator::new();
    let mut world_map: BTreeMap<(i32, i32, i32), BlockId> = BTreeMap::new();
    world_map.insert((0, 10, 0), BlockId::REDSTONE_TORCH);
    world_map.insert((1, 10, 0), BlockId::REDSTONE_DUST);
    world_map.insert((2, 10, 0), BlockId::REDSTONE_DUST);
    world_map.insert((3, 10, 0), BlockId::REDSTONE_REPEATER);
    world_map.insert((4, 10, 0), BlockId::REDSTONE_LAMP_OFF);
    redstone.register_repeater((3, 10, 0), RedstoneFacing::East, 2);
    let active: Vec<(i32, i32, i32)> = world_map.keys().copied().collect();
    for _ in 0..8 {
        let snapshot = world_map.clone();
        let _ = redstone.tick(
            &active,
            |x, y, z| *snapshot.get(&(x, y, z)).unwrap_or(&BlockId::AIR),
            |x, y, z, b| {
                world_map.insert((x, y, z), b);
            },
        );
    }
    assert!(redstone.power_at((1, 10, 0)) > 0);

    // BFS Voxel Lighting Engine
    let mut light = VoxelLightingEngine::new(0, 32);
    light.compute_region(-4, 4, -4, 4, |x, y, z| {
        if x == 0 && y == 10 && z == 0 {
            BlockId::TORCH
        } else if y < 10 {
            BlockId::STONE
        } else {
            BlockId::AIR
        }
    });
    assert!(light.get_light(0, 10, 0).effective_brightness(0.0) > 0.7);
    assert!(light.get_light(2, 10, 0).effective_brightness(0.0) > 0.4);
    println!("[MEGA 07] 16x 64px PBR+7-mipmaps in {:.2} ms | Redstone & BFS Lighting verified", tex_ms);
}

#[test]
fn mega_08_headless_minecraft_engine_600_tick_marathon() {
    let t0 = Instant::now();
    let mut engine = MinecraftEngine::new("mega-marathon-2026", false);
    engine.start_game(Some(GameMode::Survival), None);
    engine.set_render_distance(24);
    engine.set_virtual_move(1.0, 0.15);
    engine.set_virtual_sprint(true);

    let mut sky = DynamicSkySystem {
        weather: SkyWeather::Rain,
        ..DynamicSkySystem::default()
    };

    for tick in 0..600u32 {
        engine.player.yaw = (f64::from(tick) * 0.015).sin() * 0.6;
        if tick % 45 == 0 {
            engine.jump_just_pressed = true;
        }
        engine.step(1.0 / 60.0);
        sky.step(1.0 / 60.0, true);
    }
    let elapsed_ms = t0.elapsed().as_secs_f64() * 1000.0;
    let sky_u = sky.build_uniforms();

    assert!(engine.player.x.is_finite() && engine.player.y.is_finite() && engine.player.z.is_finite());
    assert!(engine.rendered_chunks.len() > 100);
    assert_eq!(sky_u.csm_splits.len(), 4);
    println!(
        "[MEGA 08] 600-tick MinecraftEngine marathon in {:.2} ms ({:.3} ms/tick) | chunks={} | pos=({:.1}, {:.1}, {:.1})",
        elapsed_ms,
        elapsed_ms / 600.0,
        engine.rendered_chunks.len(),
        engine.player.x,
        engine.player.y,
        engine.player.z
    );
}

#[test]
fn mega_09_ui_state_machines_geoworld_and_server_core_end_to_end() {
    let mut app = AppController::new();
    let _ = app.enter_world(9001, false);
    let _ = app.handle_hotkey(AppHotkey::KeyE);
    let _ = app.handle_hotkey(AppHotkey::Escape);

    let inv = create_starter_inventory(false);
    let cmds = build_hud_draw_list(&HudRenderInput {
        screen_w: 1920.0,
        screen_h: 1080.0,
        is_mobile: false,
        creative: false,
        health: 18.0,
        max_health: 20.0,
        hunger: 17.0,
        armor: 12,
        oxygen: 10.0,
        xp_level: 12,
        xp_progress: 0.65,
        selected_slot: 0,
        hotbar: &inv[..9],
        boss_title: Some("Хранитель"),
        boss_hp_frac: 0.72,
        toast: Some("Достижение открыто"),
        show_minimap: true,
    });
    assert!(cmds.len() >= 40);

    let mut inv_ui = InventoryModalState::new(inv, true);
    inv_ui.left_click(SlotTarget::Inventory(4));
    inv_ui.right_click(SlotTarget::CraftGrid(0));
    inv_ui.return_temp_items();

    let mut ws_ui = GoogleWorkspaceModalState::default();
    ws_ui.search_field.insert_str("Привет мир");
    assert_eq!(ws_ui.search_field.value, "Привет мир");

    let origin = GeoCoord { lat: 55.7539, lon: 37.6208 };
    let geo = GeoWorldProjector::new(GeoWorldConfig {
        origin,
        meters_per_block: 1.0,
        base_elevation_m: 140.0,
        base_voxel_y: 64,
        vertical_scale: 1.0,
    });
    let (vx, vz) = geo.latlon_to_voxel(GeoCoord { lat: 55.7549, lon: 37.6218 });
    let back = geo.voxel_to_latlon(vx, vz);
    assert!(GeoWorldProjector::haversine_meters(GeoCoord { lat: 55.7549, lon: 37.6218 }, back) < 2.5);

    let mut server = RustServerCore::new(3000);
    let ok = server.handle_http(
        &HttpRequest {
            method: "GET".into(),
            path: "/api/health".into(),
            client_ip: "127.0.0.1".into(),
            headers: BTreeMap::new(),
            body: String::new(),
        },
        1000,
    );
    assert_eq!(ok.status, 200);
    println!("[MEGA 09] UI state machines, Cyrillic Workspace, GeoWorld, and ServerCore verified");
}
