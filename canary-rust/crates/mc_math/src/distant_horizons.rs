//! Port of `src/game/distantHorizons.ts`.
//!
//! Pure Distant Horizons LOD ring planner, sRGB-to-Linear calibrated biome color
//! sampler, analytical-AABB growable geometry accumulator, and multi-ring stepped
//! voxel terrain + water/lava mesh synthesizer.

use crate::chunk_streaming::{CHUNK_SIZE, MAX_RENDER_DISTANCE, MIN_RENDER_DISTANCE};
use crate::waypoint_nav::DimensionId;

pub const SEA_LEVEL: i32 = 20;
pub const NETHER_LAVA_LEVEL: i32 = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum LodBiome {
    Plains,
    OakForest,
    BirchForest,
    Taiga,
    Swamp,
    Desert,
    SnowyPeaks,
    NetherWastes,
    SoulValley,
    NetherFortress,
    TheEnd,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LodWorldPreset {
    Default,
    Superflat,
    Skyblock,
    Amplified,
    Islands,
    Caves,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LodRingSpec {
    pub ring_index: usize,
    pub inner_chunks: i32,
    pub outer_chunks: i32,
    pub cell_blocks: i32,
}

pub trait LodTerrainSampler {
    fn dimension(&self) -> DimensionId;
    fn world_preset(&self) -> LodWorldPreset {
        LodWorldPreset::Default
    }
    fn biome_at(&self, x: i32, z: i32) -> LodBiome;
    fn surface_height_at(&self, x: i32, z: i32, known_biome: Option<LodBiome>) -> i32;
}

#[derive(Debug, Clone, PartialEq)]
pub struct LodGeometryBufferData {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub colors: Vec<f32>,
    pub indices: Vec<u32>,
    pub vertex_count: usize,
    pub index_count: usize,
    pub min: [f32; 3],
    pub max: [f32; 3],
}

#[derive(Debug, Clone, PartialEq)]
pub struct LodRingBufferData {
    pub spec: LodRingSpec,
    pub opaque: Option<LodGeometryBufferData>,
    pub water: Option<LodGeometryBufferData>,
    pub cell_count: usize,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct LodBuildOptions {
    pub circular_inner_mask: bool,
}

/// Pure Distant Horizons LOD ring planner (up to 3 merged super-chunk tiers).
#[must_use]
pub fn compute_lod_ring_plan(
    render_distance_chunks: i32,
    near_detail_radius: i32,
) -> Vec<LodRingSpec> {
    let clamped_dist = render_distance_chunks.clamp(MIN_RENDER_DISTANCE, MAX_RENDER_DISTANCE);
    let effective_near = near_detail_radius.clamp(1, clamped_dist);
    if clamped_dist <= effective_near {
        return Vec::new();
    }

    const TIER_BREAKS: [(i32, i32); 3] = [(10, 4), (20, 8), (MAX_RENDER_DISTANCE, 16)];
    let mut rings = Vec::with_capacity(3);
    let mut prev_outer = effective_near;
    for &(max_outer, cell_blocks) in &TIER_BREAKS {
        if prev_outer >= clamped_dist {
            break;
        }
        let outer = clamped_dist.min(max_outer);
        if outer <= prev_outer {
            continue;
        }
        rings.push(LodRingSpec {
            ring_index: rings.len(),
            inner_chunks: prev_outer,
            outer_chunks: outer,
            cell_blocks,
        });
        prev_outer = outer;
    }
    rings
}

#[must_use]
#[inline(always)]
pub const fn count_total_chunks_in_range(render_distance_chunks: i32) -> usize {
    let r = if render_distance_chunks < 0 {
        0usize
    } else {
        render_distance_chunks as usize
    };
    let side = r * 2 + 1;
    side * side
}

#[inline(always)]
fn cell_hash_01(ix: i32, iz: i32) -> f32 {
    let mut h = ix.wrapping_mul(374_761_393).wrapping_add(iz.wrapping_mul(668_265_263));
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    ((h ^ (h >> 16)) as u32) as f32 / 4_294_967_295.0
}

#[must_use]
#[inline(always)]
pub fn srgb_to_linear(c: f32) -> f32 {
    let clamped = c.clamp(0.0, 1.0);
    if clamped <= 0.04045 {
        clamped / 12.92
    } else {
        ((clamped + 0.055) / 1.055).powf(2.4)
    }
}

#[inline]
fn sample_linear_lod_colors(
    dim: DimensionId,
    biome: LodBiome,
    surface_y: i32,
    ix: i32,
    iz: i32,
) -> ([f32; 3], [f32; 3]) {
    let jitter = (cell_hash_01(ix, iz) - 0.5) * 0.08;
    let (top, cliff) = match dim {
        DimensionId::Nether => {
            let t = match biome {
                LodBiome::SoulValley => [0.28 + jitter * 0.4, 0.22 + jitter * 0.3, 0.20 + jitter * 0.3],
                LodBiome::NetherFortress => [0.24 + jitter * 0.3, 0.12 + jitter * 0.2, 0.14 + jitter * 0.2],
                _ => [0.42 + jitter * 0.5, 0.15 + jitter * 0.3, 0.14 + jitter * 0.3],
            };
            (t, [t[0] * 0.76, t[1] * 0.72, t[2] * 0.76])
        }
        DimensionId::TheEnd => (
            [0.78 + jitter * 0.35, 0.76 + jitter * 0.35, 0.56 + jitter * 0.3],
            [0.62, 0.60, 0.44],
        ),
        DimensionId::Overworld => {
            if surface_y <= SEA_LEVEL {
                ([0.76 + jitter * 0.3, 0.70 + jitter * 0.3, 0.48 + jitter * 0.25], [0.54, 0.50, 0.38])
            } else if surface_y <= SEA_LEVEL + 1 && !matches!(biome, LodBiome::Swamp | LodBiome::SnowyPeaks) {
                ([0.85 + jitter * 0.25, 0.79 + jitter * 0.25, 0.55 + jitter * 0.2], [0.66, 0.60, 0.42])
            } else {
                match biome {
                    LodBiome::SnowyPeaks if surface_y >= 33 => (
                        [0.90 + jitter * 0.15, 0.94 + jitter * 0.12, 0.98],
                        [0.50, 0.53, 0.58],
                    ),
                    LodBiome::SnowyPeaks => (
                        [0.46 + jitter * 0.4, 0.50 + jitter * 0.4, 0.53 + jitter * 0.4],
                        [0.42, 0.44, 0.48],
                    ),
                    LodBiome::Desert => (
                        [0.86 + jitter * 0.3, 0.78 + jitter * 0.3, 0.50 + jitter * 0.25],
                        [0.72, 0.63, 0.39],
                    ),
                    LodBiome::Taiga => {
                        let canopy = cell_hash_01(ix + 17, iz - 29) > 0.58;
                        (
                            [
                                (if canopy { 0.18 } else { 0.26 }) + jitter * 0.35,
                                (if canopy { 0.39 } else { 0.48 }) + jitter * 0.45,
                                (if canopy { 0.24 } else { 0.30 }) + jitter * 0.3,
                            ],
                            [0.42, 0.34, 0.26],
                        )
                    }
                    LodBiome::Swamp => (
                        [0.29 + jitter * 0.35, 0.45 + jitter * 0.4, 0.22 + jitter * 0.25],
                        [0.36, 0.31, 0.23],
                    ),
                    LodBiome::BirchForest => {
                        let canopy = cell_hash_01(ix - 31, iz + 13) > 0.46;
                        (
                            [
                                (if canopy { 0.32 } else { 0.36 }) + jitter * 0.35,
                                (if canopy { 0.56 } else { 0.59 }) + jitter * 0.4,
                                0.24 + jitter * 0.22,
                            ],
                            [0.50, 0.39, 0.28],
                        )
                    }
                    LodBiome::OakForest => {
                        let canopy = cell_hash_01(ix - 31, iz + 13) > 0.46;
                        (
                            [
                                (if canopy { 0.24 } else { 0.33 }) + jitter * 0.35,
                                (if canopy { 0.48 } else { 0.56 }) + jitter * 0.4,
                                (if canopy { 0.19 } else { 0.22 }) + jitter * 0.22,
                            ],
                            [0.50, 0.39, 0.28],
                        )
                    }
                    _ => (
                        [0.35 + jitter * 0.38, 0.56 + jitter * 0.42, 0.23 + jitter * 0.22],
                        [0.50, 0.39, 0.28],
                    ),
                }
            }
        }
    };

    (
        [srgb_to_linear(top[0]), srgb_to_linear(top[1]), srgb_to_linear(top[2])],
        [srgb_to_linear(cliff[0]), srgb_to_linear(cliff[1]), srgb_to_linear(cliff[2])],
    )
}

struct LodBufferAccumulator {
    positions: Vec<f32>,
    normals: Vec<f32>,
    colors: Vec<f32>,
    indices: Vec<u32>,
    vertex_count: usize,
    min: [f32; 3],
    max: [f32; 3],
}

impl LodBufferAccumulator {
    fn with_capacity(verts: usize, indices: usize) -> Self {
        Self {
            positions: Vec::with_capacity(verts * 3),
            normals: Vec::with_capacity(verts * 3),
            colors: Vec::with_capacity(verts * 3),
            indices: Vec::with_capacity(indices),
            vertex_count: 0,
            min: [f32::INFINITY; 3],
            max: [f32::NEG_INFINITY; 3],
        }
    }

    #[inline]
    fn push_quad(&mut self, pts: [[f32; 3]; 4], norm: [f32; 3], col: [f32; 3]) {
        let base = self.vertex_count as u32;
        for p in pts {
            self.positions.extend_from_slice(&p);
            self.normals.extend_from_slice(&norm);
            self.colors.extend_from_slice(&col);
            for axis in 0..3 {
                if p[axis] < self.min[axis] {
                    self.min[axis] = p[axis];
                }
                if p[axis] > self.max[axis] {
                    self.max[axis] = p[axis];
                }
            }
        }
        self.indices
            .extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        self.vertex_count += 4;
    }

    fn finalize(self) -> Option<LodGeometryBufferData> {
        if self.vertex_count == 0 || self.indices.is_empty() {
            return None;
        }
        let index_count = self.indices.len();
        Some(LodGeometryBufferData {
            positions: self.positions,
            normals: self.normals,
            colors: self.colors,
            indices: self.indices,
            vertex_count: self.vertex_count,
            index_count,
            min: self.min,
            max: self.max,
        })
    }
}

/// Generates merged opaque & water/lava stepped voxel buffers for a single Distant Horizons ring.
#[must_use]
pub fn build_lod_ring_buffers<S: LodTerrainSampler>(
    world: &S,
    center_chunk_x: i32,
    center_chunk_z: i32,
    spec: LodRingSpec,
    options: LodBuildOptions,
) -> LodRingBufferData {
    let step = spec.cell_blocks.max(1);
    let cells_per_chunk = (CHUNK_SIZE / step).max(1);
    let grid_chunks = spec.outer_chunks * 2 + 1;
    let grid_side = (grid_chunks * cells_per_chunk) as usize;
    let total_cells = grid_side * grid_side;

    let dim = world.dimension();
    let preset = world.world_preset();
    if dim == DimensionId::Overworld && preset == LodWorldPreset::Skyblock {
        return LodRingBufferData {
            spec,
            opaque: None,
            water: None,
            cell_count: 0,
        };
    }
    let is_superflat = dim == DimensionId::Overworld && preset == LodWorldPreset::Superflat;

    let origin_x = (center_chunk_x - spec.outer_chunks) * CHUNK_SIZE;
    let origin_z = (center_chunk_z - spec.outer_chunks) * CHUNK_SIZE;
    let mut heights = vec![0i16; total_cells];
    let mut valid = vec![0u8; total_cells];
    let mut skirt_mask = if options.circular_inner_mask {
        vec![0u8; total_cells]
    } else {
        Vec::new()
    };
    let mut biomes = vec![LodBiome::Plains; total_cells];

    let center_wx = (center_chunk_x as f64 + 0.5) * f64::from(CHUNK_SIZE);
    let center_wz = (center_chunk_z as f64 + 0.5) * f64::from(CHUNK_SIZE);
    let inner_thresh = if spec.ring_index == 0 {
        (f64::from(spec.inner_chunks) - 0.85).max(0.5)
    } else {
        (f64::from(spec.inner_chunks) - 0.15).max(0.5)
    };
    let inner_dist_sq = (inner_thresh * f64::from(CHUNK_SIZE)).powi(2);
    let skirt_outer_sq = ((f64::from(spec.inner_chunks) + 0.45) * f64::from(CHUNK_SIZE)).powi(2);
    let outer_dist_sq = ((f64::from(spec.outer_chunks) + 0.55) * f64::from(CHUNK_SIZE)).powi(2);

    let mut cell_count = 0usize;
    for gz in 0..grid_side {
        let cz_rel = (gz as i32) / cells_per_chunk - spec.outer_chunks;
        let abs_cz = cz_rel.abs();
        let row_off = gz * grid_side;
        let wz = origin_z + (gz as i32) * step;
        let sample_z = wz + (step >> 1);
        let dz_world = f64::from(sample_z) - center_wz;

        for gx in 0..grid_side {
            let cx_rel = (gx as i32) / cells_per_chunk - spec.outer_chunks;
            let abs_cx = cx_rel.abs();
            let wx = origin_x + (gx as i32) * step;
            let sample_x = wx + (step >> 1);

            if options.circular_inner_mask {
                let dx_world = f64::from(sample_x) - center_wx;
                let dist_sq = dx_world * dx_world + dz_world * dz_world;
                if dist_sq <= inner_dist_sq || dist_sq > outer_dist_sq {
                    continue;
                }
                if spec.ring_index == 0 && dist_sq < skirt_outer_sq {
                    skirt_mask[row_off + gx] = 1;
                }
            } else if abs_cx <= spec.inner_chunks && abs_cz <= spec.inner_chunks {
                continue;
            }

            let idx = row_off + gx;
            let biome = world.biome_at(sample_x, sample_z);
            let h = world.surface_height_at(sample_x, sample_z, Some(biome));
            heights[idx] = h as i16;
            biomes[idx] = if is_superflat { LodBiome::Plains } else { biome };
            valid[idx] = 1;
            cell_count += 1;
        }
    }

    if dim == DimensionId::Overworld && !is_superflat && grid_side > 2 {
        let passes = if options.circular_inner_mask { 2 } else { 1 };
        let threshold = if options.circular_inner_mask { 1.5 } else { 3.0 };
        let mut smoothed = heights.clone();
        for _ in 0..passes {
            smoothed.copy_from_slice(&heights);
            for gz in 1..(grid_side - 1) {
                let row_off = gz * grid_side;
                for gx in 1..(grid_side - 1) {
                    let idx = row_off + gx;
                    if valid[idx] == 0 {
                        continue;
                    }
                    let mut sum = 0i32;
                    let mut cnt = 0i32;
                    for n_idx in [idx - 1, idx + 1, idx - grid_side, idx + grid_side] {
                        if valid[n_idx] != 0 {
                            sum += i32::from(heights[n_idx]);
                            cnt += 1;
                        }
                    }
                    if cnt >= 2 {
                        let avg = f64::from(sum) / f64::from(cnt);
                        if (f64::from(heights[idx]) - avg).abs() > threshold {
                            smoothed[idx] = ((f64::from(heights[idx]) + avg * 2.0) / 3.0).round() as i16;
                        }
                    }
                }
            }
            heights.copy_from_slice(&smoothed);
        }
    }

    let mut opaque_acc = LodBufferAccumulator::with_capacity(cell_count * 8, cell_count * 12);
    let mut water_acc =
        LodBufferAccumulator::with_capacity((cell_count * 2).max(256), (cell_count * 3).max(384));

    let liquid_level = match dim {
        DimensionId::Nether => NETHER_LAVA_LEVEL,
        DimensionId::Overworld if !is_superflat => SEA_LEVEL,
        _ => -999,
    };

    for gz in 0..grid_side {
        let row_off = gz * grid_side;
        let z0 = (origin_z + (gz as i32) * step) as f32;
        let z1 = z0 + step as f32;
        let world_cell_z = (origin_z + (gz as i32) * step).div_euclid(step);

        for gx in 0..grid_side {
            let idx = row_off + gx;
            if valid[idx] == 0 {
                continue;
            }
            let h = i32::from(heights[idx]);
            if dim == DimensionId::TheEnd && h <= 0 {
                continue;
            }
            let x0 = (origin_x + (gx as i32) * step) as f32;
            let x1 = x0 + step as f32;
            let world_cell_x = (origin_x + (gx as i32) * step).div_euclid(step);
            let skirt_bias = if !skirt_mask.is_empty() && skirt_mask[idx] == 1 {
                -0.22f32
            } else {
                0.0f32
            };
            let top_y = (h + 1) as f32 + skirt_bias;
            let color_h = if is_superflat { SEA_LEVEL + 4 } else { h };
            let (top_rgb, cliff_rgb) =
                sample_linear_lod_colors(dim, biomes[idx], color_h, world_cell_x, world_cell_z);

            opaque_acc.push_quad(
                [[x0, top_y, z1], [x1, top_y, z1], [x1, top_y, z0], [x0, top_y, z0]],
                [0.0, 1.0, 0.0],
                top_rgb,
            );

            let fallback_y = if is_superflat {
                h
            } else if liquid_level > -500 {
                (h - 2).min(liquid_level)
            } else {
                h - 2
            };

            let h_pos_x = if gx + 1 < grid_side && valid[idx + 1] != 0 {
                i32::from(heights[idx + 1])
            } else {
                fallback_y
            };
            if h > h_pos_x {
                let y_bot = (h_pos_x + 1) as f32 + skirt_bias;
                let gentle = h - h_pos_x <= 2;
                let bw = if gentle { top_rgb } else { cliff_rgb };
                let s = if gentle { 0.92 } else { 0.88 };
                opaque_acc.push_quad(
                    [[x1, y_bot, z1], [x1, y_bot, z0], [x1, top_y, z0], [x1, top_y, z1]],
                    [1.0, 0.0, 0.0],
                    [bw[0] * s, bw[1] * s, bw[2] * s],
                );
            }

            let h_neg_x = if gx > 0 && valid[idx - 1] != 0 {
                i32::from(heights[idx - 1])
            } else {
                fallback_y
            };
            if h > h_neg_x {
                let y_bot = (h_neg_x + 1) as f32 + skirt_bias;
                let gentle = h - h_neg_x <= 2;
                let bw = if gentle { top_rgb } else { cliff_rgb };
                let s = if gentle { 0.89 } else { 0.84 };
                opaque_acc.push_quad(
                    [[x0, y_bot, z0], [x0, y_bot, z1], [x0, top_y, z1], [x0, top_y, z0]],
                    [-1.0, 0.0, 0.0],
                    [bw[0] * s, bw[1] * s, bw[2] * s],
                );
            }

            let h_pos_z = if gz + 1 < grid_side && valid[idx + grid_side] != 0 {
                i32::from(heights[idx + grid_side])
            } else {
                fallback_y
            };
            if h > h_pos_z {
                let y_bot = (h_pos_z + 1) as f32 + skirt_bias;
                let gentle = h - h_pos_z <= 2;
                let bw = if gentle { top_rgb } else { cliff_rgb };
                let s = if gentle { 0.95 } else { 0.92 };
                opaque_acc.push_quad(
                    [[x0, y_bot, z1], [x1, y_bot, z1], [x1, top_y, z1], [x0, top_y, z1]],
                    [0.0, 0.0, 1.0],
                    [bw[0] * s, bw[1] * s, bw[2] * s],
                );
            }

            let h_neg_z = if gz > 0 && valid[idx - grid_side] != 0 {
                i32::from(heights[idx - grid_side])
            } else {
                fallback_y
            };
            if h > h_neg_z {
                let y_bot = (h_neg_z + 1) as f32 + skirt_bias;
                let gentle = h - h_neg_z <= 2;
                let bw = if gentle { top_rgb } else { cliff_rgb };
                let s = if gentle { 0.91 } else { 0.87 };
                opaque_acc.push_quad(
                    [[x1, y_bot, z0], [x0, y_bot, z0], [x0, top_y, z0], [x1, top_y, z0]],
                    [0.0, 0.0, -1.0],
                    [bw[0] * s, bw[1] * s, bw[2] * s],
                );
            }

            if h < liquid_level {
                let wy = liquid_level as f32 + 0.86;
                let col = if dim == DimensionId::Nether {
                    [srgb_to_linear(0.96), srgb_to_linear(0.38), srgb_to_linear(0.08)]
                } else {
                    let depth = ((liquid_level - h) as f32 / 10.0).min(1.0);
                    [
                        srgb_to_linear(0.14 * (1.0 - depth * 0.35)),
                        srgb_to_linear(0.52 * (1.0 - depth * 0.26)),
                        srgb_to_linear(0.76 * (1.0 - depth * 0.14)),
                    ]
                };
                water_acc.push_quad(
                    [[x0, wy, z1], [x1, wy, z1], [x1, wy, z0], [x0, wy, z0]],
                    [0.0, 1.0, 0.0],
                    col,
                );
            }
        }
    }

    LodRingBufferData {
        spec,
        opaque: opaque_acc.finalize(),
        water: water_acc.finalize(),
        cell_count,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct FlatOceanSampler;
    impl LodTerrainSampler for FlatOceanSampler {
        fn dimension(&self) -> DimensionId {
            DimensionId::Overworld
        }
        fn biome_at(&self, x: i32, _z: i32) -> LodBiome {
            if x > 0 { LodBiome::Plains } else { LodBiome::Desert }
        }
        fn surface_height_at(&self, x: i32, _z: i32, _b: Option<LodBiome>) -> i32 {
            if x > 32 { 25 } else { 15 }
        }
    }

    #[test]
    fn plans_three_tiers_and_generates_opaque_and_water_buffers() {
        let rings = compute_lod_ring_plan(32, 4);
        assert_eq!(rings.len(), 3);
        assert_eq!(count_total_chunks_in_range(4), 81);
        let data = build_lod_ring_buffers(&FlatOceanSampler, 0, 0, rings[0], LodBuildOptions::default());
        assert!(data.cell_count > 0);
        assert!(data.opaque.is_some());
        assert!(data.water.is_some());
    }
}
