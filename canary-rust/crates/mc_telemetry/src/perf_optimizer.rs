//! Port of `src/game/perfOptimizer.ts`.
//!
//! Lossless 64-bit numeric 3D voxel key packing, little-endian ABGR32 encoder,
//! O(1) pooled 2D Spatial Hash Grid, EWMA Adaptive Performance Controller with
//! hysteresis, reusable TypedMeshBuilder with O(1) analytical AABB/BoundingSphere,
//! and per-key CooldownLimiter.

use std::collections::HashMap;

const COORD_BIAS: i64 = 524_288;
const COORD_SPAN: i64 = 1_048_576;
const Y_SPAN: i64 = 128;
const XZ_MULT: i64 = COORD_SPAN * Y_SPAN;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct UnpackedCoord {
    pub x: i32,
    pub y: i32,
    pub z: i32,
}

/// Losslessly packs `(x, y, z)` (`x, z in [-524288, 524287]`, `y in [0, 127]`) into a single `u64` key.
#[must_use]
#[inline(always)]
pub const fn pack_block_key(x: i32, y: i32, z: i32) -> u64 {
    let ux = (x as i64 + COORD_BIAS) as u64;
    let uz = (z as i64 + COORD_BIAS) as u64;
    let uy = (y & 127) as u64;
    ux * (XZ_MULT as u64) + uz * (Y_SPAN as u64) + uy
}

/// Unpacks a numeric key produced by [`pack_block_key`] with zero allocations.
#[must_use]
#[inline(always)]
pub const fn unpack_block_key(key: u64) -> UnpackedCoord {
    let uy = (key % (Y_SPAN as u64)) as i32;
    let rem = (key / (Y_SPAN as u64)) as i64;
    let uz = rem % COORD_SPAN;
    let ux = (rem - uz) / COORD_SPAN;
    UnpackedCoord {
        x: (ux - COORD_BIAS) as i32,
        y: uy,
        z: (uz - COORD_BIAS) as i32,
    }
}

/// Converts a CSS hex color (`"#rrggbb"` or `"rrggbb"`) into packed little-endian `0xAABBGGRR`.
#[must_use]
pub fn pack_hex_to_abgr32(hex: &str, alpha: u8) -> u32 {
    let clean = hex.strip_prefix('#').unwrap_or(hex);
    if clean.len() != 6 {
        return u32::from(alpha) << 24;
    }
    let Ok(rgb) = u32::from_str_radix(clean, 16) else {
        return u32::from(alpha) << 24;
    };
    let r = (rgb >> 16) & 0xff;
    let g = (rgb >> 8) & 0xff;
    let b = rgb & 0xff;
    (u32::from(alpha) << 24) | (b << 16) | (g << 8) | r
}

/// O(1) broad-phase 2D Spatial Hash Grid with bucket reuse pool.
#[derive(Debug, Clone)]
pub struct SpatialHashGrid2D<T> {
    inv_cell_size: f64,
    buckets: HashMap<u32, Vec<T>>,
    free_pool: Vec<Vec<T>>,
}

impl<T: Copy> SpatialHashGrid2D<T> {
    #[must_use]
    pub fn new(cell_size: f64) -> Self {
        Self {
            inv_cell_size: cell_size.max(0.5).recip(),
            buckets: HashMap::with_capacity(64),
            free_pool: Vec::with_capacity(64),
        }
    }

    #[inline(always)]
    const fn cell_key(cx: i32, cz: i32) -> u32 {
        (((cx.wrapping_add(32_768) as u32) & 0xffff) << 16)
            | ((cz.wrapping_add(32_768) as u32) & 0xffff)
    }

    pub fn clear(&mut self) {
        for (_, mut bucket) in self.buckets.drain() {
            bucket.clear();
            self.free_pool.push(bucket);
        }
    }

    #[inline]
    pub fn insert(&mut self, x: f64, z: f64, item: T) {
        let cx = (x * self.inv_cell_size).floor() as i32;
        let cz = (z * self.inv_cell_size).floor() as i32;
        let key = Self::cell_key(cx, cz);
        let bucket = self
            .buckets
            .entry(key)
            .or_insert_with(|| self.free_pool.pop().unwrap_or_default());
        bucket.push(item);
    }

    /// Writes all nearby items into caller-provided `out` without allocating.
    pub fn query_into(&self, x: f64, z: f64, radius: f64, out: &mut Vec<T>) {
        out.clear();
        let min_cx = ((x - radius) * self.inv_cell_size).floor() as i32;
        let max_cx = ((x + radius) * self.inv_cell_size).floor() as i32;
        let min_cz = ((z - radius) * self.inv_cell_size).floor() as i32;
        let max_cz = ((z + radius) * self.inv_cell_size).floor() as i32;
        for cz in min_cz..=max_cz {
            for cx in min_cx..=max_cx {
                if let Some(bucket) = self.buckets.get(&Self::cell_key(cx, cz)) {
                    out.extend_from_slice(bucket);
                }
            }
        }
    }

    #[must_use]
    pub fn bucket_count(&self) -> usize {
        self.buckets.len()
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AdaptivePerfBudgets {
    pub avg_frame_ms: f64,
    pub chunk_build_budget_ms: f64,
    pub max_chunks_per_frame: usize,
    pub dpr_scale: f64,
    pub particle_scale: f64,
    pub is_healthy: bool,
}

/// Real-time EWMA adaptive performance governor with anti-oscillation hysteresis.
#[derive(Debug, Clone)]
pub struct AdaptivePerformanceController {
    ewma_ms: f64,
    dpr_scale: f64,
    particle_scale: f64,
    slow_streak: u32,
    fast_streak: u32,
    min_dpr_scale: f64,
    target_frame_ms: f64,
}

impl AdaptivePerformanceController {
    #[must_use]
    pub fn new(target_frame_ms: f64, min_dpr_scale: f64) -> Self {
        Self {
            ewma_ms: target_frame_ms,
            dpr_scale: 1.0,
            particle_scale: 1.0,
            slow_streak: 0,
            fast_streak: 0,
            min_dpr_scale,
            target_frame_ms,
        }
    }

    pub fn reset(&mut self) {
        self.ewma_ms = self.target_frame_ms;
        self.dpr_scale = 1.0;
        self.particle_scale = 1.0;
        self.slow_streak = 0;
        self.fast_streak = 0;
    }

    pub fn record_frame(&mut self, frame_ms: f64) -> AdaptivePerfBudgets {
        let clamped = if frame_ms.is_finite() {
            frame_ms.clamp(4.0, 120.0)
        } else {
            16.67
        };
        self.ewma_ms = self.ewma_ms * 0.92 + clamped * 0.08;

        if self.ewma_ms > self.target_frame_ms * 1.55 {
            self.slow_streak += 1;
            self.fast_streak = 0;
            if self.slow_streak >= 35 {
                self.dpr_scale =
                    (((self.dpr_scale - 0.06) * 100.0).round() / 100.0).max(self.min_dpr_scale);
                self.particle_scale =
                    (((self.particle_scale - 0.10) * 100.0).round() / 100.0).max(0.45);
                self.slow_streak = 0;
            }
        } else if self.ewma_ms < self.target_frame_ms * 1.12 {
            self.fast_streak += 1;
            self.slow_streak = 0;
            if self.fast_streak >= 90 && (self.dpr_scale < 1.0 || self.particle_scale < 1.0) {
                self.dpr_scale = (((self.dpr_scale + 0.04) * 100.0).round() / 100.0).min(1.0);
                self.particle_scale =
                    (((self.particle_scale + 0.08) * 100.0).round() / 100.0).min(1.0);
                self.fast_streak = 0;
            }
        } else {
            self.slow_streak = self.slow_streak.saturating_sub(1);
            self.fast_streak = self.fast_streak.saturating_sub(1);
        }

        self.budgets()
    }

    #[must_use]
    pub fn budgets(&self) -> AdaptivePerfBudgets {
        let (chunk_build_budget_ms, max_chunks_per_frame) = if self.ewma_ms > 30.0 {
            (2.2, 1)
        } else if self.ewma_ms > 22.0 {
            (4.0, 2)
        } else if self.ewma_ms < 14.0 {
            (8.0, 4)
        } else {
            (6.5, 3)
        };
        AdaptivePerfBudgets {
            avg_frame_ms: self.ewma_ms,
            chunk_build_budget_ms,
            max_chunks_per_frame,
            dpr_scale: self.dpr_scale,
            particle_scale: self.particle_scale,
            is_healthy: self.ewma_ms < 21.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AnalyticalBounds {
    pub min: [f32; 3],
    pub max: [f32; 3],
    pub center: [f32; 3],
    pub radius: f32,
}

/// Reusable typed geometry builder with inline O(1) AABB & BoundingSphere tracking.
#[derive(Debug, Clone)]
pub struct TypedMeshBuilder {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    pub tile_rects: Vec<f32>,
    pub colors: Vec<f32>,
    pub sways: Vec<f32>,
    pub indices: Vec<u32>,
    pub vertex_count: usize,
    pub index_count: usize,
    pub min: [f32; 3],
    pub max: [f32; 3],
}

impl TypedMeshBuilder {
    #[must_use]
    pub fn with_capacity(initial_vertices: usize, initial_indices: usize) -> Self {
        Self {
            positions: Vec::with_capacity(initial_vertices * 3),
            normals: Vec::with_capacity(initial_vertices * 3),
            uvs: Vec::with_capacity(initial_vertices * 2),
            tile_rects: Vec::with_capacity(initial_vertices * 4),
            colors: Vec::with_capacity(initial_vertices * 3),
            sways: Vec::with_capacity(initial_vertices),
            indices: Vec::with_capacity(initial_indices),
            vertex_count: 0,
            index_count: 0,
            min: [f32::INFINITY; 3],
            max: [f32::NEG_INFINITY; 3],
        }
    }

    pub fn reset(&mut self) {
        self.positions.clear();
        self.normals.clear();
        self.uvs.clear();
        self.tile_rects.clear();
        self.colors.clear();
        self.sways.clear();
        self.indices.clear();
        self.vertex_count = 0;
        self.index_count = 0;
        self.min = [f32::INFINITY; 3];
        self.max = [f32::NEG_INFINITY; 3];
    }

    #[inline]
    pub fn push_vertex(
        &mut self,
        pos: [f32; 3],
        norm: [f32; 3],
        uv: [f32; 2],
        tile_rect: [f32; 4],
        color: [f32; 3],
        sway: f32,
    ) {
        self.positions.extend_from_slice(&pos);
        self.normals.extend_from_slice(&norm);
        self.uvs.extend_from_slice(&uv);
        self.tile_rects.extend_from_slice(&tile_rect);
        self.colors.extend_from_slice(&color);
        self.sways.push(sway);
        for axis in 0..3 {
            if pos[axis] < self.min[axis] {
                self.min[axis] = pos[axis];
            }
            if pos[axis] > self.max[axis] {
                self.max[axis] = pos[axis];
            }
        }
        self.vertex_count += 1;
    }

    #[inline]
    pub fn push_quad_indices(&mut self, base: u32, flip_diag: bool) {
        if flip_diag {
            self.indices
                .extend_from_slice(&[base, base + 1, base + 3, base + 1, base + 2, base + 3]);
        } else {
            self.indices
                .extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        }
        self.index_count += 6;
    }

    #[must_use]
    pub fn compute_analytical_bounds(&self) -> Option<AnalyticalBounds> {
        if self.vertex_count == 0 {
            return None;
        }
        let center = [
            (self.min[0] + self.max[0]) * 0.5,
            (self.min[1] + self.max[1]) * 0.5,
            (self.min[2] + self.max[2]) * 0.5,
        ];
        let dx = self.max[0] - center[0];
        let dy = self.max[1] - center[1];
        let dz = self.max[2] - center[2];
        Some(AnalyticalBounds {
            min: self.min,
            max: self.max,
            center,
            radius: (dx * dx + dy * dy + dz * dz).sqrt(),
        })
    }
}

/// Per-key cooldown rate limiter for SFX polyphony and particle burst throttling.
#[derive(Debug, Default)]
pub struct CooldownLimiter {
    last_trigger_ms: HashMap<String, f64>,
}

impl CooldownLimiter {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn can_trigger(&mut self, key: &str, now_ms: f64, min_interval_ms: f64) -> bool {
        if let Some(&prev) = self.last_trigger_ms.get(key) {
            if now_ms - prev < min_interval_ms {
                return false;
            }
        }
        self.last_trigger_ms.insert(key.to_owned(), now_ms);
        true
    }

    pub fn clear(&mut self) {
        self.last_trigger_ms.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn block_key_abgr_spatial_hash_and_controller_work() {
        let k = pack_block_key(-12345, 63, 98765);
        assert_eq!(unpack_block_key(k), UnpackedCoord { x: -12345, y: 63, z: 98765 });
        assert_eq!(pack_hex_to_abgr32("#112233", 255), 0xff33_2211);

        let mut grid = SpatialHashGrid2D::new(4.0);
        grid.insert(1.0, 1.0, 10u32);
        grid.insert(2.0, 2.0, 20u32);
        grid.insert(50.0, 50.0, 99u32);
        let mut res = Vec::new();
        grid.query_into(1.5, 1.5, 2.0, &mut res);
        assert_eq!(res.len(), 2);

        let mut ctrl = AdaptivePerformanceController::new(16.67, 0.72);
        for _ in 0..80 {
            ctrl.record_frame(42.0);
        }
        assert!(ctrl.budgets().dpr_scale < 1.0);
        assert_eq!(ctrl.budgets().max_chunks_per_frame, 1);

        let mut mb = TypedMeshBuilder::with_capacity(16, 24);
        mb.push_vertex([0.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0], [0.0; 4], [1.0; 3], 0.0);
        mb.push_vertex([2.0, 2.0, 2.0], [0.0, 1.0, 0.0], [1.0, 1.0], [0.0; 4], [1.0; 3], 0.0);
        let b = mb.compute_analytical_bounds().unwrap();
        assert_eq!(b.center, [1.0, 1.0, 1.0]);
    }
}
