//! `mc_wasm` — Full Pure-Rust WebAssembly (`wasm32-unknown-unknown`) Engine & GPU/Audio/HUD Kernel.
//!
//! Owns 100% of game state, `-64..319` paletted world generation, `u64` Binary Greedy Meshing,
//! GPU-ready float32 vertex/index buffers, 3D SoA Mob simulation + dynamic mesh generation,
//! AABB player physics & raycast block editing, `DynamicSkySystem` + perspective MVP camera math,
//! `mc_ui` HUD draw-command buffer generation, and 32-bit float procedural DSP audio output.
//!
//! Zero Three.js, zero React, zero TypeScript gameplay logic required in the browser host.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

pub mod live_logic;
pub mod live_mesher;
use live_logic::LiveVoxelStore;
use live_mesher::LiveMeshEngine;

use mc_audio_core::acoustics::{IrPreset, generate_true_stereo_ir};
use mc_audio_core::audio_engine::{AudioQualityProfile, RustAudioEngine, SfxKind};
use mc_engine::chat_command_system::GameMode;
use mc_engine::chunk_mesher_core::{PaddedSectionVolume, binary_greedy_mesh_section};
use mc_engine::minecraft_engine::MinecraftEngine;
use mc_engine::mobs_engine::{MobKind, MobWorldSoA};
use mc_engine::sky_system::{DynamicSkySystem, SkyWeather};
use mc_gameplay::block_id::{BlockId, InventorySlot};
use mc_gameplay::blocks_registry::{BFLAG_LIQUID, BFLAG_SOLID, BLOCK_FLAGS_LUT};
use mc_gameplay::crafting::{create_starter_inventory, make_item_slot};
use mc_math::chunk_streaming::for_each_concentric_circular_chunk;
use mc_math::noise::SeededNoise;
use mc_simulation::world_gen::{
    CHUNK_SIZE, ChunkColumn, VoxelWorldGenerator, WORLD_MAX_Y, WORLD_MIN_Y, WorldDimension,
};
use mc_ui::game_hud::{HudRenderInput, UiDrawCommand, build_hud_draw_list};

/// Stride of every GPU terrain/mob vertex emitted by Rust:
/// `[x, y, z, nx, ny, nz, r, g, b, ao, block_id]` (11 f32 = 44 bytes).
pub const GPU_VERTEX_FLOATS: usize = 11;

/// Stride of every 2D HUD command emitted by Rust:
/// `[x, y, w, h, r, g, b, a, item_id, count]` (10 f32 = 40 bytes).
pub const HUD_QUAD_FLOATS: usize = 10;

/// 9 placeable hotbar blocks matching slots 1..=9.
const HOTBAR_BLOCKS: [BlockId; 9] = [
    BlockId::OAK_PLANKS,
    BlockId::COBBLESTONE,
    BlockId::GRASS,
    BlockId::DIRT,
    BlockId::OAK_LOG,
    BlockId::BRICKS,
    BlockId::GLASS,
    BlockId::GLOWSTONE,
    BlockId::SAND,
];

/// App screen states owned by Rust.
/// `0 = Title`, `1 = Playing`, `2 = Paused`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u32)]
pub enum AppScreen {
    Title = 0,
    Playing = 1,
    Paused = 2,
}

#[derive(Debug, Clone, Copy, Default)]
struct RayHit {
    hit: bool,
    bx: i32,
    by: i32,
    bz: i32,
    px: i32,
    py: i32,
    pz: i32,
}

#[derive(Debug)]
struct WasmKernelState {
    // Legacy/benchmarked full MinecraftEngine mirror
    engine: MinecraftEngine,
    ticks: u32,
    last_mesh_raw_quads: u32,
    last_mesh_merged_quads: u32,
    last_mesh_vertices: u32,
    audio_ultra: RustAudioEngine,

    // Live Pure-Rust Interactive World & GPU Runtime
    seed: u32,
    creative: bool,
    screen: AppScreen,
    time_sec: f32,
    title_orbit_angle: f32,
    world_gen: VoxelWorldGenerator,
    chunks: HashMap<(i32, i32), ChunkColumn>,
    stream_radius: i32,
    center_cx: i32,
    center_cz: i32,

    // Authoritative Rust Player Physics
    px: f32,
    py: f32,
    pz: f32,
    vx: f32,
    vy: f32,
    vz: f32,
    yaw: f32,
    pitch: f32,
    on_ground: bool,
    flying: bool,
    in_water: bool,
    in_forward: f32,
    in_strafe: f32,
    in_sprint: bool,
    in_jump: bool,
    in_crouch: bool,
    step_accum: f32,
    selected_slot: usize,
    blocks_mined: u32,
    blocks_placed: u32,
    hotbar: Vec<Option<InventorySlot>>,
    target: RayHit,

    // Live Rust SoA Mobs & Sky
    mobs: MobWorldSoA,
    sky: DynamicSkySystem,

    // Direct GPU Linear-Memory Buffers (zero-copy read by WebGL2 host)
    gpu_dirty: bool,
    gpu_vertices: Vec<f32>,
    gpu_indices: Vec<u32>,
    water_vertices: Vec<f32>,
    water_indices: Vec<u32>,
    mob_vertices: Vec<f32>,
    wireframe_vertices: Vec<f32>,
    camera_mvp: [f32; 16],
    uniforms: [f32; 16], // [camX,camY,camZ,time, sunX,sunY,sunZ,daylight, skyTopR,G,B,fogDist, skyHorR,G,B,underwater]

    // Direct 2D HUD Quad Buffer (from mc_ui::game_hud)
    hud_quads: Vec<f32>,

    // Direct 32-bit float Stereo Audio PCM Buffer (48 kHz from RustAudioEngine)
    audio_live: RustAudioEngine,
    audio_pcm: Vec<f32>,
}

impl WasmKernelState {
    fn new_with_seed(seed: u32, creative: bool) -> Self {
        let seed_str = format!("canary-{seed}");
        let mut engine = MinecraftEngine::new(&seed_str, creative);
        engine.start_game(
            Some(if creative { GameMode::Creative } else { GameMode::Survival }),
            None,
        );
        engine.set_render_distance(16);

        let world_gen = VoxelWorldGenerator::new(seed, WorldDimension::Overworld);
        let mut state = Self {
            engine,
            ticks: 0,
            last_mesh_raw_quads: 0,
            last_mesh_merged_quads: 0,
            last_mesh_vertices: 0,
            audio_ultra: RustAudioEngine::new(AudioQualityProfile::Ultra655k32Bit71),

            seed,
            creative,
            screen: AppScreen::Title,
            time_sec: 0.0,
            title_orbit_angle: 0.45,
            world_gen,
            chunks: HashMap::with_capacity(49),
            stream_radius: 2, // 5x5 = 25 chunks (~40k triangles) — crisp 60 FPS on GPU & software WebGL2
            center_cx: 0,
            center_cz: 0,

            px: 8.5,
            py: 80.0,
            pz: 8.5,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            yaw: -0.65,
            pitch: -0.18,
            on_ground: false,
            flying: creative,
            in_water: false,
            in_forward: 0.0,
            in_strafe: 0.0,
            in_sprint: false,
            in_jump: false,
            in_crouch: false,
            step_accum: 0.0,
            selected_slot: 0,
            blocks_mined: 0,
            blocks_placed: 0,
            hotbar: create_starter_inventory(creative),
            target: RayHit::default(),

            mobs: MobWorldSoA::new(),
            sky: DynamicSkySystem {
                weather: SkyWeather::Clear,
                time_of_day: 0.24, // Bright golden-morning sunlit voxel valley
                ..DynamicSkySystem::default()
            },

            gpu_dirty: true,
            gpu_vertices: Vec::with_capacity(120_000 * GPU_VERTEX_FLOATS),
            gpu_indices: Vec::with_capacity(180_000),
            water_vertices: Vec::with_capacity(16_000 * GPU_VERTEX_FLOATS),
            water_indices: Vec::with_capacity(24_000),
            mob_vertices: Vec::with_capacity(16_000 * GPU_VERTEX_FLOATS),
            wireframe_vertices: Vec::with_capacity(72),
            camera_mvp: [0.0; 16],
            uniforms: [0.0; 16],

            hud_quads: Vec::with_capacity(128 * HUD_QUAD_FLOATS),

            audio_live: RustAudioEngine::new(AudioQualityProfile::Standard48kStereo),
            audio_pcm: Vec::with_capacity(4096),
        };

        // Ensure hotbar slots 0..9 reflect the 9 placeable blocks cleanly
        for (i, &blk) in HOTBAR_BLOCKS.iter().enumerate() {
            if i < state.hotbar.len() {
                state.hotbar[i] = Some(make_item_slot(blk, 64));
            }
        }

        state.ensure_chunks_around(0, 0);
        // Find dry sunlit spawn spot near (8, z, 8)
        let (sx, sy, sz) = state.find_good_spawn();
        state.px = sx;
        state.py = sy;
        state.pz = sz;
        state.spawn_valley_mobs();
        state.rebuild_gpu_world_mesh();
        state.rebuild_mob_mesh();
        state.update_camera_and_uniforms(16.0 / 9.0);
        state
    }

    fn ensure_chunks_around(&mut self, ccx: i32, ccz: i32) -> bool {
        let r = self.stream_radius;
        let mut changed = false;
        for dx in -r..=r {
            for dz in -r..=r {
                let key = (ccx + dx, ccz + dz);
                if !self.chunks.contains_key(&key) {
                    let chunk = self.world_gen.generate_chunk(key.0, key.1);
                    self.chunks.insert(key, chunk);
                    changed = true;
                }
            }
        }
        // Prune chunks beyond r + 2 to keep WASM memory compact
        let keep_r = r + 2;
        let before = self.chunks.len();
        self.chunks
            .retain(|&(cx, cz), _| (cx - ccx).abs() <= keep_r && (cz - ccz).abs() <= keep_r);
        if self.chunks.len() != before {
            changed = true;
        }
        self.center_cx = ccx;
        self.center_cz = ccz;
        changed
    }

    #[inline]
    fn get_block(&self, wx: i32, wy: i32, wz: i32) -> BlockId {
        if !(WORLD_MIN_Y..=WORLD_MAX_Y).contains(&wy) {
            return BlockId::AIR;
        }
        let cx = wx.div_euclid(CHUNK_SIZE as i32);
        let cz = wz.div_euclid(CHUNK_SIZE as i32);
        let lx = wx.rem_euclid(CHUNK_SIZE as i32) as usize;
        let lz = wz.rem_euclid(CHUNK_SIZE as i32) as usize;
        let sec_idx = ((wy - WORLD_MIN_Y) >> 4) as usize;
        let ly = ((wy - WORLD_MIN_Y) & 15) as usize;
        match self.chunks.get(&(cx, cz)) {
            Some(chunk) => chunk
                .sections
                .get(sec_idx)
                .map_or(BlockId::AIR, |s| s.get(lx, ly, lz)),
            None => BlockId::AIR,
        }
    }

    fn set_block(&mut self, wx: i32, wy: i32, wz: i32, block: BlockId) -> bool {
        if !(WORLD_MIN_Y..=WORLD_MAX_Y).contains(&wy) {
            return false;
        }
        let cx = wx.div_euclid(CHUNK_SIZE as i32);
        let cz = wz.div_euclid(CHUNK_SIZE as i32);
        let lx = wx.rem_euclid(CHUNK_SIZE as i32) as usize;
        let lz = wz.rem_euclid(CHUNK_SIZE as i32) as usize;
        let sec_idx = ((wy - WORLD_MIN_Y) >> 4) as usize;
        let ly = ((wy - WORLD_MIN_Y) & 15) as usize;
        if let Some(chunk) = self.chunks.get_mut(&(cx, cz)) {
            if let Some(sec) = chunk.sections.get_mut(sec_idx) {
                sec.set(lx, ly, lz, block);
                self.gpu_dirty = true;
                return true;
            }
        }
        false
    }

    fn surface_y_at(&self, wx: i32, wz: i32) -> f32 {
        for y in (WORLD_MIN_Y..=160).rev() {
            let b = self.get_block(wx, y, wz);
            if b != BlockId::AIR && b != BlockId::WATER {
                return (y + 1) as f32;
            }
        }
        68.0
    }

    fn find_good_spawn(&self) -> (f32, f32, f32) {
        // Search outward from (8, 8) for dry land above water level
        for radius in 0..24i32 {
            for dx in -radius..=radius {
                for dz in -radius..=radius {
                    let wx = 8 + dx * 2;
                    let wz = 8 + dz * 2;
                    for y in (58..=130).rev() {
                        let b = self.get_block(wx, y, wz);
                        if b == BlockId::WATER {
                            break;
                        }
                        if is_solid(b) && self.get_block(wx, y + 1, wz) == BlockId::AIR {
                            return (wx as f32 + 0.5, (y + 1) as f32 + 0.05, wz as f32 + 0.5);
                        }
                    }
                }
            }
        }
        let sy = self.surface_y_at(8, 8);
        (8.5, sy + 1.0, 8.5)
    }

    fn spawn_valley_mobs(&mut self) {
        self.mobs = MobWorldSoA::new();
        let roster = [
            (MobKind::Horse, 6.0, -7.0),
            (MobKind::Sheep, -5.0, -8.0),
            (MobKind::Cow, 9.0, -11.0),
            (MobKind::Pig, -8.0, -5.0),
            (MobKind::Wolf, 3.0, -6.0),
            (MobKind::Sheep, 12.0, 5.0),
            (MobKind::Cow, -11.0, 7.0),
            (MobKind::Pig, 4.0, 11.0),
            (MobKind::Horse, -6.0, 12.0),
            (MobKind::Villager, 10.0, 2.0),
            (MobKind::Zombie, -16.0, -14.0),
            (MobKind::Skeleton, 18.0, -15.0),
        ];
        for (kind, ox, oz) in roster {
            let mx = self.px + ox;
            let mz = self.pz + oz;
            let my = self.surface_y_at(mx.floor() as i32, mz.floor() as i32);
            self.mobs.spawn(kind, mx, my, mz);
        }
    }

    fn rebuild_gpu_world_mesh(&mut self) {
        self.gpu_vertices.clear();
        self.gpu_indices.clear();
        self.water_vertices.clear();
        self.water_indices.clear();

        let r = self.stream_radius;
        let ccx = self.center_cx;
        let ccz = self.center_cz;

        let mut total_raw = 0u32;
        let mut total_merged = 0u32;

        // Collect keys in deterministic concentric order
        let mut keys = Vec::with_capacity(((2 * r + 1) * (2 * r + 1)) as usize);
        for dx in -r..=r {
            for dz in -r..=r {
                keys.push((ccx + dx, ccz + dz));
            }
        }

        for (cx, cz) in keys {
            let Some(chunk) = self.chunks.get(&(cx, cz)) else {
                continue;
            };
            let base_x = cx * CHUNK_SIZE as i32;
            let base_z = cz * CHUNK_SIZE as i32;

            // Mesh surface & upper-cave bands (48..=128) for fast WebGL2 frame times
            for (sec_idx, sec) in chunk.sections.iter().enumerate() {
                if sec.is_all_air() {
                    continue;
                }
                let sec_base_y = WORLD_MIN_Y + (sec_idx as i32) * 16;
                if sec_base_y < 48 || sec_base_y > 128 {
                    continue;
                }

                // Also track greedy compression metrics using our real u64 Binary Greedy Mesher on center chunks
                if (cx - ccx).abs() <= 1 && (cz - ccz).abs() <= 1 {
                    let vol = PaddedSectionVolume::from_section(sec);
                    let gm = binary_greedy_mesh_section(&vol, sec_idx as u32);
                    total_raw += gm.quads_before_merge;
                    total_merged += gm.quads_after_merge;
                }

                for ly in 0..16usize {
                    let wy = sec_base_y + ly as i32;
                    for lz in 0..16usize {
                        let wz = base_z + lz as i32;
                        for lx in 0..16usize {
                            let b = sec.get(lx, ly, lz);
                            if b == BlockId::AIR {
                                continue;
                            }
                            let wx = base_x + lx as i32;
                            let is_water = b == BlockId::WATER;
                            let is_leaves = matches!(
                                b,
                                BlockId::OAK_LEAVES | BlockId::BIRCH_LEAVES | BlockId::SPRUCE_LEAVES
                            );

                            // Check 6 neighbor faces
                            for face in 0..6u8 {
                                if face == 1 && wy < 56 {
                                    continue;
                                }
                                let (nx, ny, nz) = FACE_NORMALS[face as usize];
                                let nb = self.get_block(wx + nx, wy + ny, wz + nz);
                                let visible = if is_water {
                                    nb == BlockId::AIR && face == 0 // Crisp water surface plane
                                } else if is_leaves {
                                    nb == BlockId::AIR || nb == BlockId::WATER || nb == BlockId::GLASS
                                } else {
                                    nb == BlockId::AIR
                                        || nb == BlockId::WATER
                                        || nb == BlockId::GLASS
                                        || nb == BlockId::OAK_LEAVES
                                        || nb == BlockId::BIRCH_LEAVES
                                        || nb == BlockId::SPRUCE_LEAVES
                                };
                                if !visible {
                                    continue;
                                }

                                let (cr, cg, cb) = block_face_color(b, face);
                                let ao_corners = compute_face_ao(self, wx, wy, wz, face);
                                let verts = FACE_CORNERS[face as usize];
                                let (vbuf, ibuf) = if is_water {
                                    (&mut self.water_vertices, &mut self.water_indices)
                                } else {
                                    (&mut self.gpu_vertices, &mut self.gpu_indices)
                                };

                                let base_v = (vbuf.len() / GPU_VERTEX_FLOATS) as u32;
                                let y_bias = if is_water { -0.12 } else { 0.0 };
                                for c in 0..4usize {
                                    let [vx, vy, vz] = verts[c];
                                    vbuf.push(wx as f32 + vx);
                                    vbuf.push(wy as f32 + vy + y_bias);
                                    vbuf.push(wz as f32 + vz);
                                    vbuf.push(nx as f32);
                                    vbuf.push(ny as f32);
                                    vbuf.push(nz as f32);
                                    vbuf.push(cr);
                                    vbuf.push(cg);
                                    vbuf.push(cb);
                                    vbuf.push(ao_corners[c]);
                                    vbuf.push(b.0 as f32);
                                }
                                // Flip quad diagonal when needed to avoid AO anisotropy artifacts
                                if ao_corners[0] + ao_corners[2] > ao_corners[1] + ao_corners[3] {
                                    ibuf.extend_from_slice(&[
                                        base_v,
                                        base_v + 1,
                                        base_v + 2,
                                        base_v,
                                        base_v + 2,
                                        base_v + 3,
                                    ]);
                                } else {
                                    ibuf.extend_from_slice(&[
                                        base_v + 1,
                                        base_v + 2,
                                        base_v + 3,
                                        base_v + 1,
                                        base_v + 3,
                                        base_v,
                                    ]);
                                }
                            }
                        }
                    }
                }
            }
        }

        if total_merged > 0 {
            self.last_mesh_raw_quads = total_raw;
            self.last_mesh_merged_quads = total_merged;
            self.last_mesh_vertices = total_merged * 4;
        }
        self.gpu_dirty = true;
    }

    fn rebuild_mob_mesh(&mut self) {
        self.mob_vertices.clear();
        for i in 0..self.mobs.len() {
            let kind = self.mobs.kinds[i];
            let mx = self.mobs.pos_x[i];
            let my = self.mobs.pos_y[i];
            let mz = self.mobs.pos_z[i];
            let yaw = self.mobs.yaw[i];
            let phase = self.mobs.anim_phase[i];
            let (body_rgb, head_rgb, leg_rgb, is_biped, scale) = mob_palette(kind);

            let cy = yaw.cos();
            let sy = yaw.sin();
            let leg_swing = phase.sin() * 0.14;

            if is_biped {
                // Legs
                push_oriented_box(
                    &mut self.mob_vertices,
                    mx,
                    my,
                    mz,
                    cy,
                    sy,
                    -0.16 * scale,
                    0.35 * scale,
                    leg_swing,
                    0.26 * scale,
                    0.7 * scale,
                    0.26 * scale,
                    leg_rgb,
                    200.0,
                );
                push_oriented_box(
                    &mut self.mob_vertices,
                    mx,
                    my,
                    mz,
                    cy,
                    sy,
                    0.16 * scale,
                    0.35 * scale,
                    -leg_swing,
                    0.26 * scale,
                    0.7 * scale,
                    0.26 * scale,
                    leg_rgb,
                    200.0,
                );
                // Torso
                push_oriented_box(
                    &mut self.mob_vertices,
                    mx,
                    my,
                    mz,
                    cy,
                    sy,
                    0.0,
                    1.05 * scale,
                    0.0,
                    0.56 * scale,
                    0.72 * scale,
                    0.30 * scale,
                    body_rgb,
                    201.0,
                );
                // Head
                push_oriented_box(
                    &mut self.mob_vertices,
                    mx,
                    my,
                    mz,
                    cy,
                    sy,
                    0.0,
                    1.66 * scale,
                    0.0,
                    0.48 * scale,
                    0.48 * scale,
                    0.48 * scale,
                    head_rgb,
                    202.0,
                );
            } else {
                // Quadruped 4 legs
                for (lx, lz, sign) in [
                    (-0.24, 0.34, 1.0),
                    (0.24, 0.34, -1.0),
                    (-0.24, -0.34, -1.0),
                    (0.24, -0.34, 1.0),
                ] {
                    push_oriented_box(
                        &mut self.mob_vertices,
                        mx,
                        my,
                        mz,
                        cy,
                        sy,
                        lx * scale,
                        0.28 * scale,
                        lz * scale + leg_swing * sign,
                        0.20 * scale,
                        0.56 * scale,
                        0.20 * scale,
                        leg_rgb,
                        200.0,
                    );
                }
                // Body
                push_oriented_box(
                    &mut self.mob_vertices,
                    mx,
                    my,
                    mz,
                    cy,
                    sy,
                    0.0,
                    0.76 * scale,
                    0.0,
                    0.66 * scale,
                    0.52 * scale,
                    1.02 * scale,
                    body_rgb,
                    201.0,
                );
                // Head
                push_oriented_box(
                    &mut self.mob_vertices,
                    mx,
                    my,
                    mz,
                    cy,
                    sy,
                    0.0,
                    1.02 * scale,
                    0.66 * scale,
                    0.44 * scale,
                    0.44 * scale,
                    0.44 * scale,
                    head_rgb,
                    202.0,
                );
            }
        }
    }

    fn step_player_physics(&mut self, dt: f32) {
        let sin_y = self.yaw.sin();
        let cos_y = self.yaw.cos();
        let fwd_x = -sin_y;
        let fwd_z = -cos_y;
        let right_x = cos_y;
        let right_z = -sin_y;

        let mut wish_x = fwd_x * self.in_forward + right_x * self.in_strafe;
        let mut wish_z = fwd_z * self.in_forward + right_z * self.in_strafe;
        let len = (wish_x * wish_x + wish_z * wish_z).sqrt();
        if len > 1.0 {
            wish_x /= len;
            wish_z /= len;
        }

        let feet_block = self.get_block(
            self.px.floor() as i32,
            (self.py + 0.2).floor() as i32,
            self.pz.floor() as i32,
        );
        self.in_water = feet_block == BlockId::WATER;

        let speed = if self.flying {
            if self.in_sprint { 14.0 } else { 9.0 }
        } else if self.in_water {
            3.4
        } else if self.in_sprint {
            7.2
        } else {
            4.8
        };

        self.vx = wish_x * speed;
        self.vz = wish_z * speed;

        if self.flying {
            let up = if self.in_jump {
                7.5
            } else if self.in_crouch {
                -7.5
            } else {
                0.0
            };
            self.vy = up;
        } else if self.in_water {
            self.vy = if self.in_jump {
                3.6
            } else {
                (self.vy - 6.0 * dt).max(-2.5)
            };
        } else {
            if self.in_jump && self.on_ground {
                self.vy = 8.4;
                self.on_ground = false;
                self.audio_live.trigger_sfx(SfxKind::Footstep, 0.45, 0.0);
            }
            self.vy = (self.vy - 24.0 * dt).max(-38.0);
        }

        // Axis-separated AABB collision (player radius 0.3, height 1.75)
        let nx = self.px + self.vx * dt;
        if !self.collides_aabb(nx, self.py, self.pz) {
            self.px = nx;
        }
        let nz = self.pz + self.vz * dt;
        if !self.collides_aabb(self.px, self.py, nz) {
            self.pz = nz;
        }
        let ny = self.py + self.vy * dt;
        if !self.collides_aabb(self.px, ny, self.pz) {
            self.py = ny;
            self.on_ground = false;
        } else {
            if self.vy < 0.0 {
                self.py = self.py.floor();
                self.on_ground = true;
            }
            self.vy = 0.0;
        }

        // Prevent falling out of world
        if self.py < 2.0 {
            self.py = self.surface_y_at(self.px.floor() as i32, self.pz.floor() as i32) + 2.0;
            self.vy = 0.0;
        }

        // Procedural Rust footstep audio
        let horiz_speed = (self.vx * self.vx + self.vz * self.vz).sqrt();
        if self.on_ground && horiz_speed > 0.5 && !self.flying {
            self.step_accum += horiz_speed * dt;
            if self.step_accum >= 2.2 {
                self.step_accum = 0.0;
                self.audio_live.trigger_sfx(SfxKind::Footstep, 0.35, 0.0);
            }
        }

        // Dynamic chunk streaming when crossing chunk boundary
        let pcx = (self.px.floor() as i32).div_euclid(CHUNK_SIZE as i32);
        let pcz = (self.pz.floor() as i32).div_euclid(CHUNK_SIZE as i32);
        if pcx != self.center_cx || pcz != self.center_cz {
            if self.ensure_chunks_around(pcx, pcz) {
                self.rebuild_gpu_world_mesh();
            }
        }
    }

    fn collides_aabb(&self, x: f32, y: f32, z: f32) -> bool {
        let r = 0.28;
        let min_x = (x - r).floor() as i32;
        let max_x = (x + r).floor() as i32;
        let min_y = (y + 0.02).floor() as i32;
        let max_y = (y + 1.72).floor() as i32;
        let min_z = (z - r).floor() as i32;
        let max_z = (z + r).floor() as i32;

        for bx in min_x..=max_x {
            for by in min_y..=max_y {
                for bz in min_z..=max_z {
                    if is_solid(self.get_block(bx, by, bz)) {
                        return true;
                    }
                }
            }
        }
        false
    }

    fn update_raycast(&mut self) {
        self.target = RayHit::default();
        self.wireframe_vertices.clear();
        if self.screen != AppScreen::Playing {
            return;
        }

        let ox = self.px;
        let oy = self.py + 1.62;
        let oz = self.pz;
        let cp = self.pitch.cos();
        let dx = -self.yaw.sin() * cp;
        let dy = self.pitch.sin();
        let dz = -self.yaw.cos() * cp;

        let mut prev = (ox.floor() as i32, oy.floor() as i32, oz.floor() as i32);
        let steps = 96;
        let max_dist = 6.0f32;
        for s in 1..=steps {
            let t = (s as f32 / steps as f32) * max_dist;
            let bx = (ox + dx * t).floor() as i32;
            let by = (oy + dy * t).floor() as i32;
            let bz = (oz + dz * t).floor() as i32;
            if (bx, by, bz) == prev {
                continue;
            }
            let blk = self.get_block(bx, by, bz);
            if blk != BlockId::AIR && blk != BlockId::WATER {
                self.target = RayHit {
                    hit: true,
                    bx,
                    by,
                    bz,
                    px: prev.0,
                    py: prev.1,
                    pz: prev.2,
                };
                push_box_wireframe(&mut self.wireframe_vertices, bx as f32, by as f32, bz as f32);
                return;
            }
            prev = (bx, by, bz);
        }
    }

    fn update_camera_and_uniforms(&mut self, aspect: f32) {
        let (cam_x, cam_y, cam_z, view) = if self.screen == AppScreen::Title {
            let radius = 18.0f32;
            let cx = self.px + self.title_orbit_angle.cos() * radius;
            let cz = self.pz + self.title_orbit_angle.sin() * radius;
            let cy = self.py + 9.5;
            let view = mat4_look_at([cx, cy, cz], [self.px, self.py + 1.8, self.pz], [0.0, 1.0, 0.0]);
            (cx, cy, cz, view)
        } else {
            let ex = self.px;
            let ey = self.py + 1.62;
            let ez = self.pz;
            let cp = self.pitch.cos();
            let fx = -self.yaw.sin() * cp;
            let fy = self.pitch.sin();
            let fz = -self.yaw.cos() * cp;
            let view = mat4_look_at([ex, ey, ez], [ex + fx, ey + fy, ez + fz], [0.0, 1.0, 0.0]);
            (ex, ey, ez, view)
        };

        let proj = mat4_perspective(72.0_f32.to_radians(), aspect.clamp(0.4, 4.0), 0.1, 220.0);
        self.camera_mvp = mat4_mul(proj, view);

        let sky_u = self.sky.build_uniforms();
        let head_block = self.get_block(
            cam_x.floor() as i32,
            cam_y.floor() as i32,
            cam_z.floor() as i32,
        );
        let underwater = if head_block == BlockId::WATER { 1.0 } else { 0.0 };

        // Crisp sunlit Minecraft sky & sun vector directly from DynamicSkySystem
        let sun_x = sky_u.sun_dir[0];
        let sun_y = sky_u.sun_dir[1].max(0.35);
        let sun_z = sky_u.sun_dir[2];
        let daylight = (sky_u.sun_dir[1] * 0.5 + 0.65).clamp(0.45, 1.0);
        let fog_dist = (self.stream_radius as f32) * 15.2;

        self.uniforms = [
            cam_x,
            cam_y,
            cam_z,
            self.time_sec,
            sun_x,
            sun_y,
            sun_z,
            daylight,
            sky_u.zenith_color[0].max(0.32),
            sky_u.zenith_color[1].max(0.58),
            sky_u.zenith_color[2].max(0.90),
            fog_dist,
            sky_u.horizon_color[0].max(0.64),
            sky_u.horizon_color[1].max(0.80),
            sky_u.horizon_color[2].max(0.96),
            underwater,
        ];
    }

    fn rebuild_hud_buffer(&mut self, screen_w: f32, screen_h: f32) {
        self.hud_quads.clear();
        if self.screen != AppScreen::Playing {
            return;
        }
        let cmds = build_hud_draw_list(&HudRenderInput {
            screen_w: screen_w.max(320.0),
            screen_h: screen_h.max(240.0),
            is_mobile: screen_w < 768.0,
            creative: self.creative,
            health: self.engine.hp as f32,
            max_health: self.engine.max_hp as f32,
            hunger: self.engine.hunger as f32,
            armor: 8,
            oxygen: 10.0,
            xp_level: (self.blocks_mined + self.blocks_placed) / 5,
            xp_progress: (((self.blocks_mined + self.blocks_placed) % 5) as f32) / 5.0,
            selected_slot: self.selected_slot,
            hotbar: &self.hotbar[..9.min(self.hotbar.len())],
            boss_title: None,
            boss_hp_frac: 1.0,
            toast: None,
            show_minimap: false,
        });

        for cmd in cmds {
            match cmd {
                UiDrawCommand::Quad { rect, color_rgba, .. } => {
                    self.hud_quads.extend_from_slice(&[
                        rect.x,
                        rect.y,
                        rect.w,
                        rect.h,
                        f32::from(color_rgba[0]) / 255.0,
                        f32::from(color_rgba[1]) / 255.0,
                        f32::from(color_rgba[2]) / 255.0,
                        f32::from(color_rgba[3]) / 255.0,
                        0.0,
                        0.0,
                    ]);
                }
                UiDrawCommand::IconSprite { rect, item_id, count } => {
                    let (r, g, b) = block_face_color(BlockId(item_id), 0);
                    self.hud_quads.extend_from_slice(&[
                        rect.x,
                        rect.y,
                        rect.w,
                        rect.h,
                        r,
                        g,
                        b,
                        1.0,
                        f32::from(item_id),
                        count as f32,
                    ]);
                }
                UiDrawCommand::Label { .. } => {}
            }
        }
    }
}

impl Default for WasmKernelState {
    fn default() -> Self {
        Self::new_with_seed(482_917_304, false)
    }
}

static KERNEL: OnceLock<Mutex<WasmKernelState>> = OnceLock::new();

fn with_kernel<R>(f: impl FnOnce(&mut WasmKernelState) -> R) -> R {
    let lock = KERNEL.get_or_init(|| Mutex::new(WasmKernelState::default()));
    let mut guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    f(&mut guard)
}

#[inline]
fn is_solid(block: BlockId) -> bool {
    let flags = BLOCK_FLAGS_LUT[block.0 as usize];
    (flags & BFLAG_SOLID) != 0 && (flags & BFLAG_LIQUID) == 0
}

const FACE_NORMALS: [(i32, i32, i32); 6] = [
    (0, 1, 0),  // 0: +Y Top
    (0, -1, 0), // 1: -Y Bottom
    (1, 0, 0),  // 2: +X East
    (-1, 0, 0), // 3: -X West
    (0, 0, 1),  // 4: +Z South
    (0, 0, -1), // 5: -Z North
];

// Counter-clockwise quad corners for outward facing triangles
const FACE_CORNERS: [[[f32; 3]; 4]; 6] = [
    // +Y Top
    [[0.0, 1.0, 1.0], [1.0, 1.0, 1.0], [1.0, 1.0, 0.0], [0.0, 1.0, 0.0]],
    // -Y Bottom
    [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [1.0, 0.0, 1.0], [0.0, 0.0, 1.0]],
    // +X East
    [[1.0, 0.0, 1.0], [1.0, 0.0, 0.0], [1.0, 1.0, 0.0], [1.0, 1.0, 1.0]],
    // -X West
    [[0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0, 1.0], [0.0, 1.0, 0.0]],
    // +Z South
    [[0.0, 0.0, 1.0], [1.0, 0.0, 1.0], [1.0, 1.0, 1.0], [0.0, 1.0, 1.0]],
    // -Z North
    [[1.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 1.0, 0.0], [1.0, 1.0, 0.0]],
];

fn compute_face_ao(state: &WasmKernelState, wx: i32, wy: i32, wz: i32, face: u8) -> [f32; 4] {
    let (nx, ny, nz) = FACE_NORMALS[face as usize];
    let ax = wx + nx;
    let ay = wy + ny;
    let az = wz + nz;

    let mut out = [1.0f32; 4];
    for (idx, &[vx, vy, vz]) in FACE_CORNERS[face as usize].iter().enumerate() {
        let sx = if vx > 0.5 { 1 } else { -1 };
        let sy = if vy > 0.5 { 1 } else { -1 };
        let sz = if vz > 0.5 { 1 } else { -1 };
        let (s1, s2, corner) = match face {
            0 | 1 => (
                is_solid(state.get_block(ax + sx, ay, az)),
                is_solid(state.get_block(ax, ay, az + sz)),
                is_solid(state.get_block(ax + sx, ay, az + sz)),
            ),
            2 | 3 => (
                is_solid(state.get_block(ax, ay + sy, az)),
                is_solid(state.get_block(ax, ay, az + sz)),
                is_solid(state.get_block(ax, ay + sy, az + sz)),
            ),
            _ => (
                is_solid(state.get_block(ax + sx, ay, az)),
                is_solid(state.get_block(ax, ay + sy, az)),
                is_solid(state.get_block(ax + sx, ay + sy, az)),
            ),
        };
        let occ = if s1 && s2 {
            3
        } else {
            u8::from(s1) + u8::from(s2) + u8::from(corner)
        };
        out[idx] = match occ {
            0 => 1.0,
            1 => 0.84,
            2 => 0.68,
            _ => 0.52,
        };
    }
    out
}

fn block_face_color(block: BlockId, face: u8) -> (f32, f32, f32) {
    match block {
        BlockId::GRASS => match face {
            0 => (0.43, 0.72, 0.27), // Lush grass top
            1 => (0.50, 0.36, 0.24), // Dirt bottom
            _ => (0.52, 0.39, 0.25), // Dirt side (fragment shader paints crisp grass overhang)
        },
        BlockId::DIRT | BlockId::FARMLAND => (0.52, 0.37, 0.24),
        BlockId::STONE | BlockId::GRAVEL => (0.52, 0.53, 0.55),
        BlockId::COBBLESTONE => (0.46, 0.47, 0.49),
        BlockId::BEDROCK => (0.18, 0.18, 0.20),
        BlockId::SAND | BlockId::SANDSTONE => (0.86, 0.81, 0.58),
        BlockId::WATER => (0.20, 0.52, 0.86),
        BlockId::LAVA => (0.95, 0.36, 0.08),
        BlockId::OAK_LOG => match face {
            0 | 1 => (0.64, 0.52, 0.34),
            _ => (0.40, 0.30, 0.18),
        },
        BlockId::BIRCH_LOG => (0.86, 0.85, 0.81),
        BlockId::SPRUCE_LOG => (0.26, 0.19, 0.12),
        BlockId::OAK_LEAVES => (0.27, 0.56, 0.20),
        BlockId::BIRCH_LEAVES => (0.39, 0.64, 0.28),
        BlockId::SPRUCE_LEAVES => (0.20, 0.42, 0.24),
        BlockId::OAK_PLANKS => (0.71, 0.56, 0.34),
        BlockId::SNOW => (0.93, 0.96, 0.99),
        BlockId::ICE => (0.62, 0.82, 0.98),
        BlockId::BRICKS => (0.64, 0.32, 0.26),
        BlockId::GLASS => (0.76, 0.89, 0.96),
        BlockId::GLOWSTONE => (0.98, 0.86, 0.42),
        BlockId::OBSIDIAN => (0.14, 0.10, 0.20),
        BlockId::COAL_ORE => (0.38, 0.39, 0.40),
        BlockId::IRON_ORE => (0.62, 0.56, 0.52),
        BlockId::GOLD_ORE => (0.76, 0.68, 0.34),
        BlockId::DIAMOND_ORE => (0.40, 0.72, 0.76),
        BlockId::EMERALD_ORE => (0.34, 0.72, 0.44),
        BlockId::REDSTONE_ORE => (0.68, 0.34, 0.34),
        BlockId::CACTUS => (0.24, 0.58, 0.24),
        BlockId::FLOWER_RED => (0.86, 0.20, 0.20),
        BlockId::FLOWER_YELLOW => (0.95, 0.84, 0.18),
        BlockId::TALL_GRASS => (0.34, 0.64, 0.22),
        BlockId::NETHERRACK => (0.46, 0.18, 0.18),
        _ => (0.62, 0.60, 0.58),
    }
}

fn mob_palette(kind: MobKind) -> ([f32; 3], [f32; 3], [f32; 3], bool, f32) {
    match kind {
        MobKind::Pig => ([0.94, 0.62, 0.66], [0.96, 0.68, 0.70], [0.84, 0.52, 0.56], false, 0.85),
        MobKind::Cow => ([0.34, 0.24, 0.18], [0.42, 0.32, 0.26], [0.28, 0.20, 0.15], false, 1.0),
        MobKind::Sheep => ([0.93, 0.92, 0.89], [0.76, 0.68, 0.60], [0.72, 0.64, 0.56], false, 0.92),
        MobKind::Wolf => ([0.76, 0.76, 0.78], [0.82, 0.82, 0.84], [0.62, 0.62, 0.65], false, 0.75),
        MobKind::Horse => ([0.52, 0.31, 0.16], [0.44, 0.25, 0.13], [0.34, 0.18, 0.10], false, 1.25),
        MobKind::Zombie => ([0.22, 0.56, 0.58], [0.32, 0.58, 0.28], [0.24, 0.26, 0.58], true, 1.0),
        MobKind::Skeleton => ([0.84, 0.84, 0.80], [0.90, 0.90, 0.86], [0.74, 0.74, 0.70], true, 1.0),
        MobKind::Villager => ([0.54, 0.36, 0.22], [0.80, 0.64, 0.50], [0.38, 0.26, 0.16], true, 1.0),
        _ => ([0.20, 0.42, 0.44], [0.26, 0.56, 0.58], [0.14, 0.24, 0.28], true, 1.25),
    }
}

#[allow(clippy::too_many_arguments)]
fn push_oriented_box(
    out: &mut Vec<f32>,
    ox: f32,
    oy: f32,
    oz: f32,
    cy: f32,
    sy: f32,
    lx: f32,
    ly: f32,
    lz: f32,
    w: f32,
    h: f32,
    d: f32,
    rgb: [f32; 3],
    block_tag: f32,
) {
    let hw = w * 0.5;
    let hh = h * 0.5;
    let hd = d * 0.5;
    let xform = |x: f32, y: f32, z: f32| -> [f32; 3] {
        let rx = lx + x;
        let rz = lz + z;
        [ox + rx * cy + rz * sy, oy + ly + y, oz - rx * sy + rz * cy]
    };

    let faces: [([f32; 3], [[f32; 3]; 4]); 6] = [
        ([0.0, 1.0, 0.0], [[-hw, hh, hd], [hw, hh, hd], [hw, hh, -hd], [-hw, hh, -hd]]),
        ([0.0, -1.0, 0.0], [[-hw, -hh, -hd], [hw, -hh, -hd], [hw, -hh, hd], [-hw, -hh, hd]]),
        ([1.0, 0.0, 0.0], [[hw, -hh, hd], [hw, -hh, -hd], [hw, hh, -hd], [hw, hh, hd]]),
        ([-1.0, 0.0, 0.0], [[-hw, -hh, -hd], [-hw, -hh, hd], [-hw, hh, hd], [-hw, hh, -hd]]),
        ([0.0, 0.0, 1.0], [[-hw, -hh, hd], [hw, -hh, hd], [hw, hh, hd], [-hw, hh, hd]]),
        ([0.0, 0.0, -1.0], [[hw, -hh, -hd], [-hw, -hh, -hd], [-hw, hh, -hd], [hw, hh, -hd]]),
    ];

    for (n, corners) in faces {
        let rn = [n[0] * cy + n[2] * sy, n[1], -n[0] * sy + n[2] * cy];
        let p = [
            xform(corners[0][0], corners[0][1], corners[0][2]),
            xform(corners[1][0], corners[1][1], corners[1][2]),
            xform(corners[2][0], corners[2][1], corners[2][2]),
            xform(corners[3][0], corners[3][1], corners[3][2]),
        ];
        for &idx in &[0usize, 1, 2, 0, 2, 3] {
            out.extend_from_slice(&[
                p[idx][0], p[idx][1], p[idx][2], rn[0], rn[1], rn[2], rgb[0], rgb[1], rgb[2], 1.0,
                block_tag,
            ]);
        }
    }
}

fn push_box_wireframe(out: &mut Vec<f32>, x: f32, y: f32, z: f32) {
    let e = 0.006;
    let x0 = x - e;
    let y0 = y - e;
    let z0 = z - e;
    let x1 = x + 1.0 + e;
    let y1 = y + 1.0 + e;
    let z1 = z + 1.0 + e;
    let segs = [
        ([x0, y0, z0], [x1, y0, z0]),
        ([x1, y0, z0], [x1, y0, z1]),
        ([x1, y0, z1], [x0, y0, z1]),
        ([x0, y0, z1], [x0, y0, z0]),
        ([x0, y1, z0], [x1, y1, z0]),
        ([x1, y1, z0], [x1, y1, z1]),
        ([x1, y1, z1], [x0, y1, z1]),
        ([x0, y1, z1], [x0, y1, z0]),
        ([x0, y0, z0], [x0, y1, z0]),
        ([x1, y0, z0], [x1, y1, z0]),
        ([x1, y0, z1], [x1, y1, z1]),
        ([x0, y0, z1], [x0, y1, z1]),
    ];
    for (a, b) in segs {
        out.extend_from_slice(&a);
        out.extend_from_slice(&b);
    }
}

fn mat4_perspective(fov_y_rad: f32, aspect: f32, near: f32, far: f32) -> [f32; 16] {
    let f = 1.0 / (fov_y_rad * 0.5).tan();
    let nf = 1.0 / (near - far);
    [
        f / aspect, 0.0, 0.0, 0.0,
        0.0, f, 0.0, 0.0,
        0.0, 0.0, (far + near) * nf, -1.0,
        0.0, 0.0, 2.0 * far * near * nf, 0.0,
    ]
}

fn mat4_look_at(eye: [f32; 3], target: [f32; 3], up: [f32; 3]) -> [f32; 16] {
    let mut zx = eye[0] - target[0];
    let mut zy = eye[1] - target[1];
    let mut zz = eye[2] - target[2];
    let zlen = (zx * zx + zy * zy + zz * zz).sqrt().max(1e-6);
    zx /= zlen;
    zy /= zlen;
    zz /= zlen;

    let mut xx = up[1] * zz - up[2] * zy;
    let mut xy = up[2] * zx - up[0] * zz;
    let mut xz = up[0] * zy - up[1] * zx;
    let xlen = (xx * xx + xy * xy + xz * xz).sqrt().max(1e-6);
    xx /= xlen;
    xy /= xlen;
    xz /= xlen;

    let yx = zy * xz - zz * xy;
    let yy = zz * xx - zx * xz;
    let yz = zx * xy - zy * xx;

    [
        xx, yx, zx, 0.0,
        xy, yy, zy, 0.0,
        xz, yz, zz, 0.0,
        -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
        -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
        -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
        1.0,
    ]
}

fn mat4_mul(a: [f32; 16], b: [f32; 16]) -> [f32; 16] {
    let mut out = [0.0f32; 16];
    for col in 0..4 {
        for row in 0..4 {
            out[col * 4 + row] = a[row] * b[col * 4]
                + a[4 + row] * b[col * 4 + 1]
                + a[8 + row] * b[col * 4 + 2]
                + a[12 + row] * b[col * 4 + 3];
        }
    }
    out
}

// ============================================================================
// C-ABI WebAssembly Exports (100% Pure Rust Runtime + Benchmark Exports)
// ============================================================================

#[unsafe(no_mangle)]
pub extern "C" fn canary_version() -> u32 {
    10_500 // v1.5.0 Rust-Engineered Chunks, Lighting, Geometry & Logic + TS 4K PBR Display
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_init_engine(seed: u32, creative: u32) -> u32 {
    with_kernel(|k| {
        let prev_screen = k.screen;
        *k = WasmKernelState::new_with_seed(seed, creative != 0);
        k.screen = prev_screen;
        1
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_set_screen(screen: u32) {
    with_kernel(|k| {
        k.screen = match screen {
            1 => AppScreen::Playing,
            2 => AppScreen::Paused,
            _ => AppScreen::Title,
        };
        if k.screen == AppScreen::Playing {
            k.audio_live.trigger_sfx(SfxKind::UiClick, 0.5, 0.0);
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_get_screen() -> u32 {
    with_kernel(|k| k.screen as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_set_creative(creative: u32) {
    with_kernel(|k| {
        k.creative = creative != 0;
        k.flying = k.creative;
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_is_creative() -> u32 {
    with_kernel(|k| u32::from(k.creative))
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_toggle_fly() -> u32 {
    with_kernel(|k| {
        k.flying = !k.flying;
        k.vy = 0.0;
        u32::from(k.flying)
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_select_slot(slot: u32) {
    with_kernel(|k| {
        k.selected_slot = (slot as usize).min(8);
        k.audio_live.trigger_sfx(SfxKind::UiClick, 0.3, 0.0);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_selected_slot() -> u32 {
    with_kernel(|k| k.selected_slot as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_set_input_full(
    forward: f32,
    strafe: f32,
    sprint: u32,
    jump: u32,
    crouch: u32,
) {
    with_kernel(|k| {
        k.in_forward = forward.clamp(-1.0, 1.0);
        k.in_strafe = strafe.clamp(-1.0, 1.0);
        k.in_sprint = sprint != 0;
        k.in_jump = jump != 0;
        k.in_crouch = crouch != 0;
        k.engine.set_virtual_move(f64::from(forward), f64::from(strafe));
        k.engine.set_virtual_sprint(sprint != 0);
        if jump != 0 {
            k.engine.jump_just_pressed = true;
        }
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_set_move(forward: f32, strafe: f32, sprint: u32, jump: u32) {
    canary_set_input_full(forward, strafe, sprint, jump, 0);
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_add_look_delta(dyaw: f32, dpitch: f32) {
    with_kernel(|k| {
        k.yaw -= dyaw;
        k.pitch = (k.pitch - dpitch).clamp(-1.52, 1.52);
        k.engine.player.yaw = f64::from(k.yaw);
        k.engine.player.pitch = f64::from(k.pitch);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_set_look(yaw: f32, pitch: f32) {
    with_kernel(|k| {
        k.yaw = yaw;
        k.pitch = pitch.clamp(-1.52, 1.52);
        k.engine.player.yaw = f64::from(yaw);
        k.engine.player.pitch = f64::from(k.pitch);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_set_render_distance(chunks: u32) {
    with_kernel(|k| {
        k.engine.set_render_distance(chunks.clamp(4, 512) as i32);
        let target_r = if chunks > 24 { 3 } else { 2 };
        if target_r != k.stream_radius {
            k.stream_radius = target_r;
            let cx = k.center_cx;
            let cz = k.center_cz;
            k.ensure_chunks_around(cx, cz);
            k.rebuild_gpu_world_mesh();
        }
    });
}

/// Breaks the currently targeted voxel block in Rust and remeshes GPU buffers immediately.
#[unsafe(no_mangle)]
pub extern "C" fn canary_break_target_block() -> u32 {
    with_kernel(|k| {
        if !k.target.hit {
            return 0;
        }
        let (bx, by, bz) = (k.target.bx, k.target.by, k.target.bz);
        let old = k.get_block(bx, by, bz);
        if old == BlockId::BEDROCK || old == BlockId::AIR {
            return 0;
        }
        if k.set_block(bx, by, bz, BlockId::AIR) {
            k.blocks_mined = k.blocks_mined.saturating_add(1);
            k.audio_live.trigger_sfx(SfxKind::BlockBreakStone, 0.75, 0.0);
            k.rebuild_gpu_world_mesh();
            k.update_raycast();
            return 1;
        }
        0
    })
}

/// Places the currently selected hotbar block adjacent to the targeted face in Rust.
#[unsafe(no_mangle)]
pub extern "C" fn canary_place_target_block() -> u32 {
    with_kernel(|k| {
        if !k.target.hit {
            return 0;
        }
        let (px, py, pz) = (k.target.px, k.target.py, k.target.pz);
        // Do not place inside player's own feet/head voxels
        let plx = k.px.floor() as i32;
        let ply = k.py.floor() as i32;
        let plz = k.pz.floor() as i32;
        if px == plx && pz == plz && (py == ply || py == ply + 1) {
            return 0;
        }
        let blk = HOTBAR_BLOCKS[k.selected_slot.min(8)];
        if k.set_block(px, py, pz, blk) {
            k.blocks_placed = k.blocks_placed.saturating_add(1);
            k.audio_live.trigger_sfx(SfxKind::BlockPlace, 0.70, 0.0);
            k.rebuild_gpu_world_mesh();
            k.update_raycast();
            return 1;
        }
        0
    })
}

/// Advances the ENTIRE Pure-Rust engine for one frame: physics, SoA mobs, sky, raycast, MVP, HUD.
#[unsafe(no_mangle)]
pub extern "C" fn canary_frame(dt: f32, viewport_w: f32, viewport_h: f32) -> u32 {
    with_kernel(|k| {
        let dt_clamped = dt.clamp(0.001, 0.05);
        k.time_sec += dt_clamped;

        if k.screen == AppScreen::Title {
            k.title_orbit_angle += dt_clamped * 0.14;
            k.sky.step(dt_clamped * 0.25, true);
        } else if k.screen == AppScreen::Playing {
            k.step_player_physics(dt_clamped);
            k.sky.step(dt_clamped * 0.4, true);
            k.engine.step(f64::from(dt_clamped));
            k.ticks = k.ticks.wrapping_add(1);
        }

        // Step live SoA mobs on ground heights from our Rust paletted world
        if k.screen != AppScreen::Paused {
            let player_pos = [k.px, k.py, k.pz];
            let chunks_ref = &k.chunks;
            let ground_fn = |x: f32, z: f32| -> f32 {
                let wx = x.floor() as i32;
                let wz = z.floor() as i32;
                let cx = wx.div_euclid(CHUNK_SIZE as i32);
                let cz = wz.div_euclid(CHUNK_SIZE as i32);
                let lx = wx.rem_euclid(CHUNK_SIZE as i32) as usize;
                let lz = wz.rem_euclid(CHUNK_SIZE as i32) as usize;
                if let Some(chunk) = chunks_ref.get(&(cx, cz)) {
                    for y in (WORLD_MIN_Y..=140).rev() {
                        let sec_idx = ((y - WORLD_MIN_Y) >> 4) as usize;
                        let ly = ((y - WORLD_MIN_Y) & 15) as usize;
                        let b = chunk
                            .sections
                            .get(sec_idx)
                            .map_or(BlockId::AIR, |s| s.get(lx, ly, lz));
                        if b != BlockId::AIR && b != BlockId::WATER {
                            return (y + 1) as f32;
                        }
                    }
                }
                66.0
            };
            let _ = k.mobs.step(dt_clamped, player_pos, &ground_fn);
            k.rebuild_mob_mesh();
        }

        k.update_raycast();
        let aspect = if viewport_h > 1.0 {
            viewport_w / viewport_h
        } else {
            16.0 / 9.0
        };
        k.update_camera_and_uniforms(aspect);
        k.rebuild_hud_buffer(viewport_w, viewport_h);
        k.ticks
    })
}

/// Steps headless simulation (backwards-compatible export for benchmarks & tests).
#[unsafe(no_mangle)]
pub extern "C" fn canary_step(dt: f32) -> u32 {
    with_kernel(|k| {
        let clamped = f64::from(dt).clamp(0.001, 0.05);
        k.engine.step(clamped);
        k.ticks = k.ticks.wrapping_add(1);
        k.ticks
    })
}

// --- Direct GPU Linear Memory Pointers & Counts ---

#[unsafe(no_mangle)]
pub extern "C" fn canary_gpu_mesh_dirty() -> u32 {
    with_kernel(|k| u32::from(k.gpu_dirty))
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_gpu_clear_dirty() {
    with_kernel(|k| k.gpu_dirty = false);
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_gpu_vertex_ptr() -> *const f32 {
    with_kernel(|k| k.gpu_vertices.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_gpu_vertex_floats() -> u32 {
    with_kernel(|k| k.gpu_vertices.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_gpu_index_ptr() -> *const u32 {
    with_kernel(|k| k.gpu_indices.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_gpu_index_count() -> u32 {
    with_kernel(|k| k.gpu_indices.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_water_vertex_ptr() -> *const f32 {
    with_kernel(|k| k.water_vertices.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_water_vertex_floats() -> u32 {
    with_kernel(|k| k.water_vertices.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_water_index_ptr() -> *const u32 {
    with_kernel(|k| k.water_indices.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_water_index_count() -> u32 {
    with_kernel(|k| k.water_indices.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_mob_vertex_ptr() -> *const f32 {
    with_kernel(|k| k.mob_vertices.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_mob_vertex_floats() -> u32 {
    with_kernel(|k| k.mob_vertices.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_wireframe_vertex_ptr() -> *const f32 {
    with_kernel(|k| k.wireframe_vertices.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_wireframe_vertex_floats() -> u32 {
    with_kernel(|k| k.wireframe_vertices.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_camera_mvp_ptr() -> *const f32 {
    with_kernel(|k| k.camera_mvp.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_uniforms_ptr() -> *const f32 {
    with_kernel(|k| k.uniforms.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_hud_quad_ptr() -> *const f32 {
    with_kernel(|k| k.hud_quads.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_hud_quad_count() -> u32 {
    with_kernel(|k| (k.hud_quads.len() / HUD_QUAD_FLOATS) as u32)
}

/// Pulls `frames` interleaved stereo f32 samples directly from RustAudioEngine into WASM memory.
#[unsafe(no_mangle)]
pub extern "C" fn canary_audio_pull_stereo(frames: u32) -> u32 {
    with_kernel(|k| {
        let n = frames.clamp(128, 4096) as usize;
        k.audio_pcm = k.audio_live.render_block(n);
        k.audio_pcm.len() as u32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_audio_pcm_ptr() -> *const f32 {
    with_kernel(|k| k.audio_pcm.as_ptr())
}

// --- Live State Getters ---

#[unsafe(no_mangle)]
pub extern "C" fn canary_player_x() -> f64 {
    with_kernel(|k| f64::from(k.px))
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_player_y() -> f64 {
    with_kernel(|k| f64::from(k.py))
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_player_z() -> f64 {
    with_kernel(|k| f64::from(k.pz))
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_player_health() -> f32 {
    with_kernel(|k| k.engine.hp as f32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_player_hunger() -> f32 {
    with_kernel(|k| k.engine.hunger as f32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_rendered_chunks() -> u32 {
    with_kernel(|k| k.chunks.len().max(k.engine.rendered_chunks.len()) as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_blocks_mined() -> u32 {
    with_kernel(|k| k.blocks_mined)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_blocks_placed() -> u32 {
    with_kernel(|k| k.blocks_placed)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_world_seed() -> u32 {
    with_kernel(|k| k.seed)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_ticks() -> u32 {
    with_kernel(|k| k.ticks)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_time_of_day() -> f32 {
    with_kernel(|k| k.sky.time_of_day)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_set_time_of_day(time_of_day: f32) {
    with_kernel(|k| {
        k.sky.time_of_day = time_of_day.rem_euclid(1.0);
        k.audio_live.trigger_sfx(SfxKind::UiClick, 0.4, 0.0);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_set_weather(weather_code: u32) {
    with_kernel(|k| {
        k.sky.weather = match weather_code {
            1 => SkyWeather::Rain,
            2 => SkyWeather::Thunder,
            _ => SkyWeather::Clear,
        };
        k.audio_live.trigger_sfx(SfxKind::UiClick, 0.4, 0.0);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_mob_count() -> u32 {
    with_kernel(|k| k.mobs.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_spawn_director_mob(kind_code: u32) -> u32 {
    with_kernel(|k| {
        let kind = match kind_code {
            0 => MobKind::Sheep,
            1 => MobKind::Horse,
            2 => MobKind::Villager,
            3 => MobKind::Wolf,
            4 => MobKind::Zombie,
            _ => MobKind::Skeleton,
        };
        let angle = k.yaw + 0.25;
        let mx = k.px - angle.sin() * 6.5;
        let mz = k.pz - angle.cos() * 6.5;
        let my = k.surface_y_at(mx.floor() as i32, mz.floor() as i32);
        k.mobs.spawn(kind, mx, my, mz);
        k.rebuild_mob_mesh();
        k.audio_live.trigger_sfx(SfxKind::BlockPlace, 0.55, 0.0);
        k.mobs.len() as u32
    })
}

// --- Noise, Streaming, Mesher, Audio & SoA Mob Benchmark Exports ---

#[unsafe(no_mangle)]
pub extern "C" fn canary_noise_fbm2d(seed: u32, x: f64, z: f64, octaves: u32) -> f64 {
    let noise = SeededNoise::from_seed(seed);
    noise.fbm_2d(x, z, octaves.clamp(1, 8), 2.0, 0.5)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_noise_3d(seed: u32, x: f64, y: f64, z: f64) -> f64 {
    let noise = SeededNoise::from_seed(seed);
    noise.noise_3d(x, y, z)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_concentric_disk_count(radius: f32) -> u32 {
    let mut count = 0u32;
    for_each_concentric_circular_chunk(f64::from(radius.clamp(1.0, 512.0)), |_, _, _| {
        count += 1;
        true
    });
    count
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_binary_greedy_mesh_chunk(seed: u32, cx: i32, cz: i32) -> u32 {
    let world_gen = VoxelWorldGenerator::new(seed, WorldDimension::Overworld);
    let chunk = world_gen.generate_chunk(cx, cz);
    let mut raw_quads = 0u32;
    let mut merged_quads = 0u32;
    let mut vertices = 0u32;
    for (i, sec) in chunk.sections.iter().enumerate() {
        if sec.is_all_air() {
            continue;
        }
        let vol = PaddedSectionVolume::from_section(sec);
        let mesh = binary_greedy_mesh_section(&vol, i as u32);
        raw_quads += mesh.quads_before_merge;
        merged_quads += mesh.quads_after_merge;
        vertices += mesh.vertices.len() as u32;
    }
    with_kernel(|k| {
        k.last_mesh_raw_quads = raw_quads;
        k.last_mesh_merged_quads = merged_quads;
        k.last_mesh_vertices = vertices;
    });
    merged_quads
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_last_mesh_quads_raw() -> u32 {
    with_kernel(|k| k.last_mesh_raw_quads)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_last_mesh_quads_merged() -> u32 {
    with_kernel(|k| k.last_mesh_merged_quads)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_last_mesh_vertices() -> u32 {
    with_kernel(|k| k.last_mesh_vertices)
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_audio_render_71(frames: u32) -> f32 {
    with_kernel(|k| {
        k.audio_ultra.trigger_sfx(SfxKind::Explosion, 0.9, -0.2);
        k.audio_ultra.trigger_sfx(SfxKind::BlockBreakStone, 0.8, 0.25);
        let n = frames.clamp(64, 16_384) as usize;
        let buf = k.audio_ultra.render_block(n);
        let sq: f32 = buf.iter().map(|&s| s * s).sum();
        (sq / (buf.len().max(1) as f32)).sqrt()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_audio_ir_192k_len() -> u32 {
    generate_true_stereo_ir(192_000, IrPreset::Cave).length as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn canary_mob_soa_step(mob_count: u32, ticks: u32) -> u32 {
    let mut mobs = MobWorldSoA::new();
    let count = mob_count.clamp(1, 512);
    for i in 0..count {
        let kind = match i % 5 {
            0 => MobKind::Zombie,
            1 => MobKind::Skeleton,
            2 => MobKind::Cow,
            3 => MobKind::Wolf,
            _ => MobKind::Enderman,
        };
        mobs.spawn(kind, (i % 16) as f32 * 2.0, 66.0, (i / 16) as f32 * 2.0);
    }
    let steps = ticks.clamp(1, 200);
    for _ in 0..steps {
        let _ = mobs.step(1.0 / 60.0, [8.0, 64.0, 8.0], &|_, _| 64.0);
    }
    mobs.len() as u32
}

// ============================================================================
// Hybrid Live Gameplay Logic C-ABI Exports (Rust Logic + TS Three.js Display)
// ============================================================================

static LIVE_STORE: OnceLock<Mutex<LiveVoxelStore>> = OnceLock::new();

fn with_live<R>(f: impl FnOnce(&mut LiveVoxelStore) -> R) -> R {
    let lock = LIVE_STORE.get_or_init(|| Mutex::new(LiveVoxelStore::default()));
    let mut guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    f(&mut guard)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_clear_world() {
    with_live(|s| s.clear_world());
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_set_block_prop(id: u32, height_code: u32, flags: u32) {
    with_live(|s| s.set_block_prop(id, height_code, flags));
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_chunk_upload_ptr() -> *mut u8 {
    with_live(|s| s.chunk_upload_buf.as_mut_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_commit_chunk(cx: i32, cz: i32) {
    with_live(|s| s.commit_chunk(cx, cz));
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_evict_chunk(cx: i32, cz: i32) {
    with_live(|s| s.evict_chunk(cx, cz));
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_set_block(wx: i32, wy: i32, wz: i32, id: u32) -> u32 {
    with_live(|s| u32::from(s.set_block(wx, wy, wz, (id & 255) as u8)))
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_chunk_count() -> u32 {
    with_live(|s| s.chunk_count())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_physics_io_ptr() -> *mut f32 {
    with_live(|s| s.physics_io.as_mut_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_step_player_physics() {
    with_live(|s| s.step_player_physics());
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_raycast_out_ptr() -> *const f32 {
    with_live(|s| s.raycast_out.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_raycast_voxel(
    ox: f32,
    oy: f32,
    oz: f32,
    dx: f32,
    dy: f32,
    dz: f32,
    max_dist: f32,
    include_liquids: u32,
) -> u32 {
    with_live(|s| s.raycast_voxel(ox, oy, oz, dx, dy, dz, max_dist, include_liquids != 0))
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_mobs_io_ptr(count: u32) -> *mut f32 {
    with_live(|s| s.ensure_mobs_capacity(count as usize))
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_step_mobs_batch(count: u32, dt: f32, player_y: f32) -> u32 {
    with_live(|s| s.step_mobs_batch(count as usize, dt, player_y))
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_physics_steps() -> u32 {
    with_live(|s| s.physics_steps)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_raycast_calls() -> u32 {
    with_live(|s| s.raycast_calls)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_mob_batch_steps() -> u32 {
    with_live(|s| s.mob_batch_steps)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_mob_entities_stepped() -> u32 {
    with_live(|s| s.mob_entities_stepped)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_live_block_edits_synced() -> u32 {
    with_live(|s| s.block_edits_synced)
}

// ============================================================================
// Pure-Rust Live Chunk Lighting & 4K PBR Geometry Mesher C-ABI Exports
// ============================================================================

static LIVE_MESHER: OnceLock<Mutex<LiveMeshEngine>> = OnceLock::new();

fn with_mesher<R>(f: impl FnOnce(&mut LiveMeshEngine) -> R) -> R {
    let lock = LIVE_MESHER.get_or_init(|| Mutex::new(LiveMeshEngine::default()));
    let mut guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    f(&mut guard)
}

#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn rust_mesh_set_block_meta(
    id: u32,
    flags: u32,
    emission: u32,
    em_r: u32,
    em_g: u32,
    em_b: u32,
    t_top: u32,
    t_bot: u32,
    t_side: u32,
    t_front: u32,
) {
    with_mesher(|m| {
        m.set_block_meta(id, flags, emission, em_r, em_g, em_b, t_top, t_bot, t_side, t_front);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_set_tile_uv(tile: u32, u0: f32, v0: f32, u1: f32, v1: f32) {
    with_mesher(|m| m.set_tile_uv(tile, u0, v0, u1, v1));
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_neighbors_ptr() -> *mut u8 {
    with_mesher(|m| m.neighbors_buf.as_mut_ptr())
}

#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn rust_mesh_build_chunk(
    cx: i32,
    cz: i32,
    present_mask: u32,
    is_nether: u32,
    max_non_air_y: i32,
    halo_max_y: i32,
    halo_min_em_y: i32,
    halo_max_em_y: i32,
    slice_lo: u32,
    slice_hi: u32,
    skip_water_for_fluid_extra: u32,
) -> u32 {
    with_mesher(|m| {
        m.build_chunk(
            cx,
            cz,
            present_mask,
            is_nether != 0,
            max_non_air_y,
            halo_max_y,
            halo_min_em_y,
            halo_max_em_y,
            slice_lo,
            slice_hi,
            skip_water_for_fluid_extra != 0,
        )
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_vertex_count(layer: u32) -> u32 {
    with_mesher(|m| m.layer(layer).vertex_count)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_index_count(layer: u32) -> u32 {
    with_mesher(|m| m.layer(layer).indices.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_positions_ptr(layer: u32) -> *const f32 {
    with_mesher(|m| m.layer(layer).positions.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_normals_ptr(layer: u32) -> *const f32 {
    with_mesher(|m| m.layer(layer).normals.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_uvs_ptr(layer: u32) -> *const f32 {
    with_mesher(|m| m.layer(layer).uvs.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_tile_rects_ptr(layer: u32) -> *const f32 {
    with_mesher(|m| m.layer(layer).tile_rects.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_colors_ptr(layer: u32) -> *const f32 {
    with_mesher(|m| m.layer(layer).colors.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_sways_ptr(layer: u32) -> *const f32 {
    with_mesher(|m| m.layer(layer).sways.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_indices_ptr(layer: u32) -> *const u32 {
    with_mesher(|m| m.layer(layer).indices.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_bounds_ptr(layer: u32) -> *const f32 {
    with_mesher(|m| m.layer(layer).bounds.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_special_count() -> u32 {
    with_mesher(|m| m.special_coords.len() as u32)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_special_ptr() -> *const u16 {
    with_mesher(|m| m.special_coords.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_light_has_block_light() -> u32 {
    with_mesher(|m| u32::from(m.has_block_light))
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_light_levels_ptr() -> *const u8 {
    with_mesher(|m| m.block_levels.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_light_r_ptr() -> *const u8 {
    with_mesher(|m| m.light_r.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_light_g_ptr() -> *const u8 {
    with_mesher(|m| m.light_g.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_light_b_ptr() -> *const u8 {
    with_mesher(|m| m.light_b.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_light_sky_ptr() -> *const u8 {
    with_mesher(|m| m.sky_levels.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_chunks_meshed() -> u32 {
    with_mesher(|m| m.chunks_meshed)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_light_grids_computed() -> u32 {
    with_mesher(|m| m.light_grids_computed)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_vertices_built() -> u32 {
    with_mesher(|m| m.vertices_built)
}

#[unsafe(no_mangle)]
pub extern "C" fn rust_mesh_indices_built() -> u32 {
    with_mesher(|m| m.indices_built)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wasm_c_abi_exports_run_full_pure_rust_gpu_audio_hud_pipeline() {
        assert_eq!(canary_version(), 10_500);
        assert_eq!(canary_init_engine(1337, 0), 1);
        assert!(canary_gpu_vertex_floats() > 10_000);
        assert!(canary_gpu_index_count() > 3_000);
        assert!(canary_mob_vertex_floats() > 1_000);

        canary_set_screen(1);
        canary_set_move(1.0, 0.0, 1, 1);
        assert!(canary_frame(1.0 / 60.0, 1440.0, 900.0) >= 1);
        assert!(canary_hud_quad_count() >= 20);
        assert!(canary_player_health() > 0.0);

        let stereo_samples = canary_audio_pull_stereo(512);
        assert_eq!(stereo_samples, 1024);

        let merged = canary_binary_greedy_mesh_chunk(1337, 0, 0);
        assert!(merged > 0);
        assert!(canary_last_mesh_quads_raw() > merged);

        let disk = canary_concentric_disk_count(64.0);
        assert!(disk > 12_000);

        let rms = canary_audio_render_71(512);
        assert!(rms > 0.001 && rms.is_finite());

        assert!(canary_audio_ir_192k_len() > 400_000);
        assert_eq!(canary_mob_soa_step(32, 10), 32);
    }
}
