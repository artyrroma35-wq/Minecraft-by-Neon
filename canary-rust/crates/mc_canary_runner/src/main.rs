//! `mc_canary_runner` — Native standalone Rust Canary binary exercising the entire
//! 8-crate stack end-to-end (`MinecraftEngine`, `-64..319` Paletted WorldGen, `u64` Binary Greedy
//! Mesher, 512-chunk Concentric Streaming, SoA Mobs + 500k Meshlet LOD, 655.35 kHz 7.1 Surround
//! DSP Audio, WGSL Sky/CSM, React-free `AppController` + wgpu HUD DrawList, and `RustServerCore`).

#![forbid(unsafe_code)]

use std::collections::BTreeMap;
use std::time::Instant;

use mc_audio_core::audio_engine::{AudioQualityProfile, RustAudioEngine, SfxKind};
use mc_engine::chat_command_system::GameMode;
use mc_engine::chunk_mesher_core::{PaddedSectionVolume, binary_greedy_mesh_section};
use mc_engine::minecraft_engine::MinecraftEngine;
use mc_engine::mobs_engine::{MobKind, MobWorldSoA};
use mc_engine::sky_system::{DynamicSkySystem, SkyWeather};
use mc_math::chunk_streaming::for_each_concentric_circular_chunk;
use mc_services::server_core::{HttpRequest, RustServerCore};
use mc_simulation::world_gen::{VoxelWorldGenerator, WorldDimension};
use mc_ui::app_controller::{AppController, AppHotkey};
use mc_ui::game_hud::{HudRenderInput, build_hud_draw_list};

fn main() {
    let t0 = Instant::now();

    // 1. Boot Root Rust App State Machine (no React) + MinecraftEngine
    let mut app = AppController::new();
    let _ = app.enter_world(1337, false);
    let _ = app.handle_hotkey(AppHotkey::Digit(1));

    let mut engine = MinecraftEngine::new("canary-native-2026", false);
    engine.start_game(Some(GameMode::Survival), None);
    engine.set_render_distance(32);
    engine.set_virtual_move(1.0, 0.0);
    engine.set_virtual_sprint(true);

    let sim_start = Instant::now();
    for i in 0..120u32 {
        if i % 30 == 0 {
            engine.jump_just_pressed = true;
        }
        engine.step(1.0 / 60.0);
    }
    let sim_ms = sim_start.elapsed().as_secs_f64() * 1000.0;

    // 2. Generate -64..319 paletted Overworld chunk + u64 Binary Greedy Mesh
    let world_gen = VoxelWorldGenerator::new(1337, WorldDimension::Overworld);
    let chunk = world_gen.generate_chunk(0, 0);
    let mut raw_quads = 0u32;
    let mut merged_quads = 0u32;
    for (idx, sec) in chunk.sections.iter().enumerate() {
        if sec.is_all_air() {
            continue;
        }
        let vol = PaddedSectionVolume::from_section(sec);
        let mesh = binary_greedy_mesh_section(&vol, idx as u32);
        raw_quads += mesh.quads_before_merge;
        merged_quads += mesh.quads_after_merge;
    }

    // 3. 512-chunk Concentric Circular Disk check
    let mut disk_chunks = 0u32;
    for_each_concentric_circular_chunk(512.0, |_, _, _| {
        disk_chunks += 1;
        true
    });

    // 4. SoA Mobs + 500k Meshlet LOD + Dynamic Sky CSM + 655.35 kHz 7.1 Surround DSP
    let mut mobs = MobWorldSoA::new();
    for i in 0..64 {
        mobs.spawn(MobKind::Warden, (i % 8) as f32 * 4.0, 66.0, (i / 8) as f32 * 4.0);
    }
    let _ = mobs.step(1.0 / 60.0, [0.0, 64.0, 0.0], &|_, _| 64.0);
    let warden_lod = MobKind::Warden.ultra_meshlet_spec(true);

    let mut sky = DynamicSkySystem {
        weather: SkyWeather::Clear,
        ..DynamicSkySystem::default()
    };
    sky.step(1.0 / 60.0, true);
    let sky_u = sky.build_uniforms();

    let mut audio = RustAudioEngine::new(AudioQualityProfile::Ultra655k32Bit71);
    audio.trigger_sfx(SfxKind::Explosion, 0.9, 0.0);
    let pcm = audio.render_block(2048);

    // 5. wgpu 2D HUD DrawList + RustServerCore health check
    let hud_cmds = build_hud_draw_list(&HudRenderInput {
        screen_w: 1920.0,
        screen_h: 1080.0,
        is_mobile: false,
        creative: false,
        health: engine.hp as f32,
        max_health: engine.max_hp as f32,
        hunger: engine.hunger as f32,
        armor: 16,
        oxygen: 10.0,
        xp_level: 7,
        xp_progress: 0.4,
        selected_slot: app.selected_hotbar,
        hotbar: &engine.inventory[..9],
        boss_title: None,
        boss_hp_frac: 1.0,
        toast: Some("Canary Native Rust Engine Ready"),
        show_minimap: true,
    });

    let mut server = RustServerCore::new(3000);
    let health = server.handle_http(
        &HttpRequest {
            method: "GET".into(),
            path: "/api/health".into(),
            client_ip: "127.0.0.1".into(),
            headers: BTreeMap::new(),
            body: String::new(),
        },
        1000,
    );

    println!("=== BlockCrafter Canary Rust Native Runner ===");
    println!(
        "Engine: 120 ticks in {sim_ms:.2} ms | pos=({:.2}, {:.2}, {:.2}) | chunks={}",
        engine.player.x,
        engine.player.y,
        engine.player.z,
        engine.rendered_chunks.len()
    );
    println!(
        "Greedy Mesh: {raw_quads} raw -> {merged_quads} merged quads ({:.1}x) | chunk mem={} B",
        raw_quads as f32 / merged_quads.max(1) as f32,
        chunk.memory_bytes()
    );
    println!(
        "512-chunk disk: {disk_chunks} chunks | Warden LOD0={} tris ({} meshlets)",
        warden_lod.lod0_triangles, warden_lod.meshlet_count_lod0
    );
    println!(
        "Sky CSM splits={:?} | Audio 655.35kHz 7.1 samples={} | HUD draw cmds={} | Server HTTP {}",
        sky_u.csm_splits,
        pcm.len(),
        hud_cmds.len(),
        health.status
    );
    println!("Total native boot & verification: {:.2} ms", t0.elapsed().as_secs_f64() * 1000.0);
}
