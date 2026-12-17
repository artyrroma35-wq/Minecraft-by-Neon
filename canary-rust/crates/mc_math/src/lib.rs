//! `mc_math` — Pure Rust voxel math, seeded gradient noise, 3D DDA raycasting,
//! PBR/atmospheric optics, concentric chunk streaming, waypoint navigation,
//! Distant Horizons LOD geometry synthesis, shader pack profiles, PBR atlas specs,
//! and precomputed mesher constants.

#![forbid(unsafe_code)]
#![cfg_attr(feature = "nightly", feature(portable_simd))]

pub mod chunk_streaming;
pub mod distant_horizons;
pub mod graphics_math;
pub mod mesher_constants;
pub mod noise;
pub mod raycast;
pub mod shader_pack;
pub mod texture_spec;
pub mod waypoint_nav;
