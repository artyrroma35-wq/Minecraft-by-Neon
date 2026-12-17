//! `mc_simulation` — Pure Rust world simulation: player physics, cellular-automata fluids,
//! ring-buffered particle & weather simulation, dimensions/portals, Ender Dragon boss & Elytra
//! aerodynamics, world presets, deterministic surface/underground/GeoWorld structures,
//! ultra asset manifests, advancements, Neo quests/color grading, camera feel, and
//! server-authoritative multiplayer room protocol.
//!
//! Ported 1:1 from 15 modules in `src/game/`:
//! `dimensions`, `endDimension`, `physics`, `fluids`, `particleSim`, `weatherSim`, `worldPresets`,
//! `worldStructures`, `worldGeoStructures`, `ultraAssets`, `advancements`, `neoQuests`,
//! `neoRemaster`, `gameplayPolish`, `multiplayerProtocol`.

#![forbid(unsafe_code)]
#![cfg_attr(feature = "nightly", feature(portable_simd))]

pub mod advancements;
pub mod dimensions;
pub mod end_dimension;
pub mod fluids;
pub mod gameplay_polish;
pub mod geo_world;
pub mod lighting;
pub mod multiplayer_protocol;
pub mod neo_quests;
pub mod neo_remaster;
pub mod particle_sim;
pub mod physics;
pub mod redstone;
pub mod ultra_assets;
pub mod weather_sim;
pub mod world_gen;
pub mod world_geo_structures;
pub mod world_presets;
pub mod world_structures;
