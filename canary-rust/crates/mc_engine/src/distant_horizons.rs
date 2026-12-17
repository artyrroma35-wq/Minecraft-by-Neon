//! Pure Rust Distant Horizons Multi-Ring LOD Terrain Renderer manager.
//! Streams one LOD super-chunk ring per frame, maintains GPU mesh statistics,
//! and keeps atmospheric horizon haze synced to the real chunk boundary.
//! Ported 1:1 from `src/engine/distantHorizons.ts`.

use std::collections::{BTreeMap, VecDeque};

use mc_math::distant_horizons::{
    LodBuildOptions, LodGeometryBufferData, LodRingSpec, LodTerrainSampler, LodWorldPreset,
    build_lod_ring_buffers, compute_lod_ring_plan,
};
use mc_math::waypoint_nav::DimensionId;

#[derive(Debug, Clone, PartialEq)]
pub struct LodRingMeshes {
    pub opaque: Option<LodGeometryBufferData>,
    pub water: Option<LodGeometryBufferData>,
    pub triangles: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DistantHorizonsStats {
    pub ring_count: usize,
    pub draw_calls: usize,
    pub triangles: usize,
    pub pending_rings: usize,
}

#[derive(Debug, Clone)]
pub struct DistantHorizonsSystem {
    rings: BTreeMap<usize, LodRingMeshes>,
    pending_specs: VecDeque<LodRingSpec>,
    anchor_chunk_x: i32,
    anchor_chunk_z: i32,
    last_render_distance: i32,
    last_near_radius: i32,
    last_dimension: Option<DimensionId>,
    last_seed: String,
    last_preset: Option<LodWorldPreset>,
    pub lod_fade_start: f32,
    pub lod_fade_end: f32,
}

impl Default for DistantHorizonsSystem {
    fn default() -> Self {
        Self::new()
    }
}

impl DistantHorizonsSystem {
    #[must_use]
    pub fn new() -> Self {
        Self {
            rings: BTreeMap::new(),
            pending_specs: VecDeque::new(),
            anchor_chunk_x: 999_999,
            anchor_chunk_z: 999_999,
            last_render_distance: -1,
            last_near_radius: -1,
            last_dimension: None,
            last_seed: String::new(),
            last_preset: None,
            lod_fade_start: 128.0,
            lod_fade_end: 320.0,
        }
    }

    pub fn update<S: LodTerrainSampler>(
        &mut self,
        world: &S,
        seed: &str,
        player_chunk_x: i32,
        player_chunk_z: i32,
        render_distance_chunks: i32,
        near_detail_radius: i32,
    ) {
        let current_preset = world.world_preset();
        let current_dim = world.dimension();

        self.lod_fade_start = ((near_detail_radius as f32 - 1.5) * 16.0).max(48.0);
        self.lod_fade_end = (render_distance_chunks as f32 * 16.0).max(self.lod_fade_start + 96.0);

        let needs_replan = self.last_dimension != Some(current_dim)
            || self.last_seed != seed
            || self.last_preset != Some(current_preset)
            || render_distance_chunks != self.last_render_distance
            || near_detail_radius != self.last_near_radius
            || player_chunk_x != self.anchor_chunk_x
            || player_chunk_z != self.anchor_chunk_z;

        if needs_replan {
            self.last_dimension = Some(current_dim);
            self.last_seed.clear();
            self.last_seed.push_str(seed);
            self.last_preset = Some(current_preset);
            self.last_render_distance = render_distance_chunks;
            self.last_near_radius = near_detail_radius;
            self.anchor_chunk_x = player_chunk_x;
            self.anchor_chunk_z = player_chunk_z;

            let plan = if current_dim == DimensionId::Overworld
                && current_preset == LodWorldPreset::Skyblock
            {
                Vec::new()
            } else {
                compute_lod_ring_plan(render_distance_chunks, near_detail_radius)
            };

            self.pending_specs.clear();
            self.rings.retain(|&ring_idx, _| ring_idx < plan.len());
            for spec in plan {
                self.pending_specs.push_back(spec);
            }
        }

        let Some(next_spec) = self.pending_specs.pop_front() else {
            return;
        };
        let built = build_lod_ring_buffers(
            world,
            self.anchor_chunk_x,
            self.anchor_chunk_z,
            next_spec,
            LodBuildOptions {
                circular_inner_mask: true,
            },
        );
        let mut triangles = 0usize;
        if let Some(ref op) = built.opaque {
            triangles += op.index_count / 3;
        }
        if let Some(ref wa) = built.water {
            triangles += wa.index_count / 3;
        }
        self.rings.insert(
            next_spec.ring_index,
            LodRingMeshes {
                opaque: built.opaque,
                water: built.water,
                triangles,
            },
        );
    }

    #[must_use]
    pub fn ring(&self, ring_index: usize) -> Option<&LodRingMeshes> {
        self.rings.get(&ring_index)
    }

    #[must_use]
    pub fn stats(&self) -> DistantHorizonsStats {
        let mut draw_calls = 0usize;
        let mut triangles = 0usize;
        for rec in self.rings.values() {
            if rec.opaque.is_some() {
                draw_calls += 1;
            }
            if rec.water.is_some() {
                draw_calls += 1;
            }
            triangles += rec.triangles;
        }
        DistantHorizonsStats {
            ring_count: self.rings.len(),
            draw_calls,
            triangles,
            pending_rings: self.pending_specs.len(),
        }
    }

    pub fn clear(&mut self) {
        self.rings.clear();
        self.pending_specs.clear();
        self.anchor_chunk_x = 999_999;
        self.anchor_chunk_z = 999_999;
        self.last_render_distance = -1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_math::distant_horizons::LodBiome;

    struct FlatSampler;
    impl LodTerrainSampler for FlatSampler {
        fn dimension(&self) -> DimensionId {
            DimensionId::Overworld
        }
        fn biome_at(&self, _x: i32, _z: i32) -> LodBiome {
            LodBiome::Plains
        }
        fn surface_height_at(&self, _x: i32, _z: i32, _known: Option<LodBiome>) -> i32 {
            24
        }
    }

    #[test]
    fn streams_one_lod_ring_per_update_step() {
        let mut sys = DistantHorizonsSystem::new();
        sys.update(&FlatSampler, "SEED-1", 0, 0, 16, 4);
        let st1 = sys.stats();
        assert_eq!(st1.ring_count, 1);
        assert!(st1.triangles > 0);
        assert!(st1.pending_rings >= 1);

        sys.update(&FlatSampler, "SEED-1", 0, 0, 16, 4);
        let st2 = sys.stats();
        assert_eq!(st2.ring_count, 2);
    }
}
