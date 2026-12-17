//! Pure Rust dual-channel BFS voxel lighting engine (4-bit sunlight + 4-bit blocklight)
//! ported 1:1 from `src/game/lighting.ts` (759 lines).
//!
//! Packs sunlight (`high nibble`, 0..15) and blocklight (`low nibble`, 0..15) into a single `u8`
//! per voxel, with BFS flood-fill propagation, fast light-removal re-flooding, and vertex light
//! averaging for smooth shading.

use std::collections::{HashMap, VecDeque};

use mc_gameplay::block_id::BlockId;
use mc_gameplay::blocks_registry::{BLOCK_EMISSION_LUT, is_block_opaque};

pub const MAX_LIGHT: u8 = 15;

const NEIGHBORS_6: [(i32, i32, i32); 6] = [
    (1, 0, 0),
    (-1, 0, 0),
    (0, 1, 0),
    (0, -1, 0),
    (0, 0, 1),
    (0, 0, -1),
];

/// Packed skylight (`high 4 bits`) and blocklight (`low 4 bits`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[repr(transparent)]
pub struct PackedLight(pub u8);

impl PackedLight {
    #[inline]
    #[must_use]
    pub const fn new(sky: u8, block: u8) -> Self {
        Self(((sky & 0x0F) << 4) | (block & 0x0F))
    }

    #[inline]
    #[must_use]
    pub const fn sky(self) -> u8 {
        self.0 >> 4
    }

    #[inline]
    #[must_use]
    pub const fn block(self) -> u8 {
        self.0 & 0x0F
    }

    #[inline]
    #[must_use]
    pub const fn with_sky(self, sky: u8) -> Self {
        Self((self.0 & 0x0F) | ((sky & 0x0F) << 4))
    }

    #[inline]
    #[must_use]
    pub const fn with_block(self, block: u8) -> Self {
        Self((self.0 & 0xF0) | (block & 0x0F))
    }

    /// Combines sky (scaled by daylight `0.0..=1.0`) and block light into `[0.06, 1.0]` brightness.
    #[inline]
    #[must_use]
    pub fn effective_brightness(self, daylight: f32) -> f32 {
        let s = (self.sky() as f32 / 15.0) * daylight.clamp(0.05, 1.0);
        let b = self.block() as f32 / 15.0;
        let combined = s.max(b);
        0.06 + 0.94 * combined * combined.powf(0.35)
    }
}

/// Sparse/chunked dual-channel voxel light volume supporting incremental updates.
#[derive(Debug, Clone, Default)]
pub struct VoxelLightingEngine {
    pub min_y: i32,
    pub max_y: i32,
    light_map: HashMap<(i32, i32, i32), PackedLight>,
    block_add_queue: VecDeque<(i32, i32, i32)>,
    block_rem_queue: VecDeque<(i32, i32, i32, u8)>,
    sky_add_queue: VecDeque<(i32, i32, i32)>,
    sky_rem_queue: VecDeque<(i32, i32, i32, u8)>,
}

impl VoxelLightingEngine {
    #[must_use]
    pub fn new(min_y: i32, max_y: i32) -> Self {
        Self {
            min_y,
            max_y,
            ..Self::default()
        }
    }

    #[inline]
    #[must_use]
    pub fn get_light(&self, x: i32, y: i32, z: i32) -> PackedLight {
        self.light_map.get(&(x, y, z)).copied().unwrap_or_default()
    }

    #[inline]
    pub fn set_sky_light(&mut self, x: i32, y: i32, z: i32, level: u8) {
        let entry = self.light_map.entry((x, y, z)).or_default();
        *entry = entry.with_sky(level.min(MAX_LIGHT));
    }

    #[inline]
    pub fn set_block_light(&mut self, x: i32, y: i32, z: i32, level: u8) {
        let entry = self.light_map.entry((x, y, z)).or_default();
        *entry = entry.with_block(level.min(MAX_LIGHT));
    }

    /// Initializes vertical sunlight columns and emissive block sources across a region `[x0..=x1] x [z0..=z1]`.
    pub fn compute_region<F>(&mut self, x0: i32, x1: i32, z0: i32, z1: i32, get_block: F)
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        for z in z0..=z1 {
            for x in x0..=x1 {
                let mut sunlit = true;
                for y in (self.min_y..=self.max_y).rev() {
                    let b = get_block(x, y, z);
                    let opaque = is_block_opaque(b);
                    if opaque {
                        sunlit = false;
                    }
                    let sky = if sunlit { MAX_LIGHT } else { 0 };
                    let emit = BLOCK_EMISSION_LUT[(b.0 & 0xFF) as usize];
                    if sky > 0 || emit > 0 {
                        self.light_map.insert((x, y, z), PackedLight::new(sky, emit));
                    }
                    if sky > 0 && !opaque {
                        self.sky_add_queue.push_back((x, y, z));
                    }
                    if emit > 0 {
                        self.block_add_queue.push_back((x, y, z));
                    }
                }
            }
        }
        self.flush_queues(&get_block, x0 - 16, x1 + 16, z0 - 16, z1 + 16);
    }

    /// Handles a single block change at `(x, y, z)` incrementally without recomputing the whole chunk.
    pub fn on_block_changed<F>(
        &mut self,
        x: i32,
        y: i32,
        z: i32,
        old_block: BlockId,
        new_block: BlockId,
        get_block: F,
    ) where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let old_emit = BLOCK_EMISSION_LUT[(old_block.0 & 0xFF) as usize];
        let new_emit = BLOCK_EMISSION_LUT[(new_block.0 & 0xFF) as usize];
        let cur = self.get_light(x, y, z);

        // 1. Handle block light removal / addition
        if old_emit > new_emit || is_block_opaque(new_block) {
            if cur.block() > 0 {
                self.block_rem_queue.push_back((x, y, z, cur.block()));
                self.set_block_light(x, y, z, 0);
            }
        }
        if new_emit > 0 {
            self.set_block_light(x, y, z, new_emit);
            self.block_add_queue.push_back((x, y, z));
        } else if !is_block_opaque(new_block) {
            for (dx, dy, dz) in NEIGHBORS_6 {
                let nb = self.get_light(x + dx, y + dy, z + dz).block();
                if nb > 1 {
                    self.block_add_queue.push_back((x + dx, y + dy, z + dz));
                }
            }
        }

        // 2. Handle sky light change
        if is_block_opaque(new_block) && cur.sky() > 0 {
            self.sky_rem_queue.push_back((x, y, z, cur.sky()));
            self.set_sky_light(x, y, z, 0);
        } else if !is_block_opaque(new_block) {
            for (dx, dy, dz) in NEIGHBORS_6 {
                let ns = self.get_light(x + dx, y + dy, z + dz).sky();
                if ns > 1 {
                    self.sky_add_queue.push_back((x + dx, y + dy, z + dz));
                }
            }
        }

        self.flush_queues(&get_block, x - 16, x + 16, z - 16, z + 16);
    }

    fn flush_queues<F>(&mut self, get_block: &F, min_x: i32, max_x: i32, min_z: i32, max_z: i32)
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        // Block light removal BFS
        while let Some((x, y, z, prev_lvl)) = self.block_rem_queue.pop_front() {
            for (dx, dy, dz) in NEIGHBORS_6 {
                let (nx, ny, nz) = (x + dx, y + dy, z + dz);
                let nl = self.get_light(nx, ny, nz).block();
                if nl != 0 && nl < prev_lvl {
                    self.set_block_light(nx, ny, nz, 0);
                    self.block_rem_queue.push_back((nx, ny, nz, nl));
                } else if nl >= prev_lvl {
                    self.block_add_queue.push_back((nx, ny, nz));
                }
            }
        }

        // Block light propagation BFS
        while let Some((x, y, z)) = self.block_add_queue.pop_front() {
            let lvl = self.get_light(x, y, z).block();
            if lvl <= 1 {
                continue;
            }
            let next_lvl = lvl - 1;
            for (dx, dy, dz) in NEIGHBORS_6 {
                let (nx, ny, nz) = (x + dx, y + dy, z + dz);
                if nx < min_x || nx > max_x || nz < min_z || nz > max_z || ny < self.min_y || ny > self.max_y {
                    continue;
                }
                if is_block_opaque(get_block(nx, ny, nz)) {
                    continue;
                }
                if self.get_light(nx, ny, nz).block() < next_lvl {
                    self.set_block_light(nx, ny, nz, next_lvl);
                    self.block_add_queue.push_back((nx, ny, nz));
                }
            }
        }

        // Sky light removal BFS
        while let Some((x, y, z, prev_lvl)) = self.sky_rem_queue.pop_front() {
            for (dx, dy, dz) in NEIGHBORS_6 {
                let (nx, ny, nz) = (x + dx, y + dy, z + dz);
                let nl = self.get_light(nx, ny, nz).sky();
                if nl != 0 && (nl < prev_lvl || (dy == -1 && prev_lvl == MAX_LIGHT && nl == MAX_LIGHT)) {
                    self.set_sky_light(nx, ny, nz, 0);
                    self.sky_rem_queue.push_back((nx, ny, nz, nl));
                } else if nl >= prev_lvl {
                    self.sky_add_queue.push_back((nx, ny, nz));
                }
            }
        }

        // Sky light propagation BFS (downward full sky does not attenuate)
        while let Some((x, y, z)) = self.sky_add_queue.pop_front() {
            let lvl = self.get_light(x, y, z).sky();
            if lvl <= 1 {
                continue;
            }
            for (dx, dy, dz) in NEIGHBORS_6 {
                let (nx, ny, nz) = (x + dx, y + dy, z + dz);
                if nx < min_x || nx > max_x || nz < min_z || nz > max_z || ny < self.min_y || ny > self.max_y {
                    continue;
                }
                if is_block_opaque(get_block(nx, ny, nz)) {
                    continue;
                }
                let next_lvl = if dy == -1 && lvl == MAX_LIGHT {
                    MAX_LIGHT
                } else {
                    lvl - 1
                };
                if self.get_light(nx, ny, nz).sky() < next_lvl {
                    self.set_sky_light(nx, ny, nz, next_lvl);
                    self.sky_add_queue.push_back((nx, ny, nz));
                }
            }
        }
    }

    /// Samples smooth 4-voxel vertex brightness for a block face corner.
    #[must_use]
    pub fn sample_smooth_vertex_light(
        &self,
        samples: [(i32, i32, i32); 4],
        daylight: f32,
    ) -> f32 {
        let sum: f32 = samples
            .iter()
            .map(|&(x, y, z)| self.get_light(x, y, z).effective_brightness(daylight))
            .sum();
        sum * 0.25
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn torch_propagates_and_clears_cleanly_via_bfs() {
        let mut blocks: HashMap<(i32, i32, i32), BlockId> = HashMap::new();
        // Sealed dark room roof (y=5) + walls (|x|=6 or |z|=6)
        for z in -6..=6 {
            for x in -6..=6 {
                blocks.insert((x, 5, z), BlockId::STONE);
                if x.abs() == 6 || z.abs() == 6 {
                    for y in 0..5 {
                        blocks.insert((x, y, z), BlockId::STONE);
                    }
                }
            }
        }
        blocks.insert((0, 1, 0), BlockId::TORCH);

        let mut engine = VoxelLightingEngine::new(0, 6);
        engine.compute_region(-6, 6, -6, 6, |x, y, z| {
            blocks.get(&(x, y, z)).copied().unwrap_or(BlockId::AIR)
        });

        assert_eq!(engine.get_light(0, 1, 0).block(), 14);
        assert_eq!(engine.get_light(3, 1, 0).block(), 11);
        assert_eq!(engine.get_light(0, 6, 0).sky(), 15);
        assert_eq!(engine.get_light(0, 4, 0).sky(), 0);

        // Remove torch -> block light drops to 0 everywhere inside room
        blocks.remove(&(0, 1, 0));
        engine.on_block_changed(0, 1, 0, BlockId::TORCH, BlockId::AIR, |x, y, z| {
            blocks.get(&(x, y, z)).copied().unwrap_or(BlockId::AIR)
        });
        assert_eq!(engine.get_light(0, 1, 0).block(), 0);
        assert_eq!(engine.get_light(3, 1, 0).block(), 0);
    }
}
