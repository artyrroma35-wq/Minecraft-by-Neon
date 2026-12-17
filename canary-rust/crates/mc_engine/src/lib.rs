//! `mc_engine` — Pure Rust rendering scene-graph, instanced particle/weather/atmosphere
//! buffers, articulated rigs (Ender Dragon, Player Avatar, Ultra GLB Props/Mobs),
//! Distant Horizons LOD ring manager, off-thread chunk worker pool, TSL/WGSL-ready
//! material & post-processing uniform pipelines, and 18 isolated engine subsystems.
//!
//! Ported 1:1 from all 28 non-excluded files in `src/engine/` and `src/engine/systems/`.

#![forbid(unsafe_code)]

pub mod atmosphere_particles;
pub mod beacon_system;
pub mod block_interaction;
pub mod campfire_jukebox_system;
pub mod chat_command_system;
pub mod chunk_mesher_core;
pub mod chunk_worker;
pub mod chunk_worker_manager;
pub mod distant_horizons;
pub mod drop_system;
pub mod end_boss;
pub mod end_dimension_system;
pub mod explosion_light_system;
pub mod geo_markers;
pub mod horse_system;
pub mod input_binding_system;
pub mod map_sampler;
pub mod mesher;
pub mod minecraft_engine;
pub mod mobs_engine;
pub mod multiplayer_client;
pub mod particles;
pub mod player_avatar;
pub mod post_processing;
pub mod projectile_system;
pub mod save_persistence;
pub mod sky_system;
pub mod special_blocks;
pub mod terrain_materials;
pub mod texture_pipeline;
pub mod textures_atlas;
pub mod tnt_system;
pub mod ultra_models;
pub mod vehicle_system;
pub mod weather;
pub mod world_simulation_system;
pub mod world_storage;
