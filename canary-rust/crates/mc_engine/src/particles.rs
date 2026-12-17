//! Pure Rust dual-layer instanced voxel particle renderer (3D atlas-textured debris shards
//! + billboarded dust puffs) with zero-allocation frame packing.
//! Ported 1:1 from `src/engine/particles.ts`.

use mc_gameplay::block_id::{BlockId, block_particle_color};
use mc_math::texture_spec::compute_tile_uv_rect;
use mc_simulation::particle_sim::ParticlePool;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ParticleStepCounts {
    pub active_debris: usize,
    pub active_dust: usize,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DebrisInstance {
    pub position: [f32; 3],
    pub rotation: [f32; 3],
    pub scale: f32,
    pub uv_rect: [f32; 4],
    pub color_rgb: [u8; 3],
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DustInstance {
    pub position: [f32; 3],
    pub spin_z: f32,
    pub scale: f32,
    pub alpha: f32,
    pub color_rgb: [u8; 3],
}

/// Generates a 16x16 soft-edged procedural dust puff RGBA8 sprite.
#[must_use]
pub fn generate_dust_puff_rgba() -> Vec<u8> {
    let mut out = vec![0u8; 16 * 16 * 4];
    for y in 0..16usize {
        for x in 0..16usize {
            let dx = (x as f32 + 0.5 - 8.0) / 7.5;
            let dy = (y as f32 + 0.5 - 8.0) / 7.5;
            let dist = dx.hypot(dy) * 0.78 + dx.abs().max(dy.abs()) * 0.22;
            if dist < 0.96 {
                let a = ((1.0 - dist) * 1.45).clamp(0.0, 1.0);
                let shade = 232u8 + (((x * 7 + y * 13) % 5) as u8) * 4;
                let idx = (y * 16 + x) * 4;
                out[idx] = shade;
                out[idx + 1] = shade;
                out[idx + 2] = shade;
                out[idx + 3] = (a * a * 0.92 * 255.0).round() as u8;
            }
        }
    }
    out
}

#[derive(Debug, Clone)]
pub struct VoxelParticleSystem {
    pub pool: ParticlePool,
    pub debris_instances: Vec<DebrisInstance>,
    pub dust_instances: Vec<DustInstance>,
    density_scale: f32,
}

impl VoxelParticleSystem {
    #[must_use]
    pub fn new(max_debris: usize, max_dust: usize) -> Self {
        Self {
            pool: ParticlePool::new(max_debris, max_dust, 0x9E37_79B9),
            debris_instances: Vec::with_capacity(max_debris),
            dust_instances: Vec::with_capacity(max_dust),
            density_scale: 1.0,
        }
    }

    pub fn set_density_scale(&mut self, scale: f32) {
        self.density_scale = scale.clamp(0.3, 1.0);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn emit_mining_hit(
        &mut self,
        bx: i32,
        by: i32,
        bz: i32,
        nx: i32,
        ny: i32,
        nz: i32,
        block_id: BlockId,
        progress: f32,
    ) {
        let count = ((3.0 + progress.clamp(0.0, 1.0) * 4.0) * self.density_scale).round() as usize;
        self.pool.emit_burst(
            bx as f32 + 0.5 + nx as f32 * 0.5,
            by as f32 + 0.5 + ny as f32 * 0.5,
            bz as f32 + 0.5 + nz as f32 * 0.5,
            block_particle_color(block_id),
            count.max(1),
            false,
        );
    }

    pub fn emit_block_break(&mut self, bx: i32, by: i32, bz: i32, block_id: BlockId) {
        self.pool.emit_block_break(bx, by, bz, block_id);
    }

    pub fn emit_block_place(&mut self, bx: i32, by: i32, bz: i32, block_id: BlockId) {
        let count = ((6.0 * self.density_scale).round() as usize).max(2);
        self.pool.emit_burst(
            bx as f32 + 0.5,
            by as f32 + 0.5,
            bz as f32 + 0.5,
            block_particle_color(block_id),
            count,
            true,
        );
    }

    pub fn emit_footstep_dust(&mut self, x: f32, y: f32, z: f32, block_id: BlockId, count: usize) {
        let scaled = ((count as f32 * self.density_scale).round() as usize).max(1);
        self.pool
            .emit_burst(x, y, z, block_particle_color(block_id), scaled, true);
    }

    pub fn emit_burst(
        &mut self,
        x: f32,
        y: f32,
        z: f32,
        hex_color: &str,
        count: usize,
        with_smoke: bool,
    ) {
        let scaled = ((count as f32 * self.density_scale).round() as usize).max(2);
        self.pool.emit_burst(x, y, z, hex_color, scaled, with_smoke);
    }

    pub fn clear(&mut self) {
        self.pool.clear();
        self.debris_instances.clear();
        self.dust_instances.clear();
    }

    pub fn update<F>(&mut self, dt: f32, is_solid_at: F) -> ParticleStepCounts
    where
        F: Fn(i32, i32, i32) -> bool,
    {
        let (active_debris, active_dust) = self.pool.step(dt, is_solid_at);
        let counts = ParticleStepCounts {
            active_debris,
            active_dust,
        };
        self.debris_instances.clear();
        self.dust_instances.clear();

        if counts.active_debris > 0 {
            for p in &self.pool.debris {
                if !p.active {
                    continue;
                }
                let t = 1.0 - p.life / p.max_life.max(0.001);
                let shrink_t = if t > 0.7 { (t - 0.7) / 0.3 } else { 0.0 };
                let s = (p.start_scale * (1.0 - shrink_t) + p.end_scale * shrink_t).max(0.01);

                let uv_rect = if p.tile_index >= 0 {
                    let rect = compute_tile_uv_rect(p.tile_index as usize);
                    let span_u = rect.u1 - rect.u0;
                    let span_v = rect.v1 - rect.v0;
                    [
                        rect.u0 + p.sub_u * span_u,
                        rect.v0 + p.sub_v * span_v,
                        p.sub_size * span_u,
                        p.sub_size * span_v,
                    ]
                } else {
                    [0.0; 4]
                };

                self.debris_instances.push(DebrisInstance {
                    position: [p.x, p.y, p.z],
                    rotation: [p.rx, p.ry, p.rz],
                    scale: s,
                    uv_rect,
                    color_rgb: p.color_rgb,
                });
            }
        }

        if counts.active_dust > 0 {
            for d in &self.pool.dust {
                if !d.active {
                    continue;
                }
                let t = 1.0 - d.life / d.max_life.max(0.001);
                let s = (d.start_scale + (d.end_scale - d.start_scale) * (1.0 - (1.0 - t) * (1.0 - t)))
                    .max(0.01);
                let fade = if t < 0.15 { t / 0.15 } else { 1.0 - (t - 0.15) / 0.85 };
                self.dust_instances.push(DustInstance {
                    position: [d.x, d.y, d.z],
                    spin_z: d.rz,
                    scale: s,
                    alpha: (d.alpha * fade).max(0.0),
                    color_rgb: d.color_rgb,
                });
            }
        }

        counts
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packs_debris_and_dust_instances_on_block_break() {
        let mut sys = VoxelParticleSystem::new(64, 32);
        sys.emit_block_break(4, 21, 4, BlockId::STONE);
        let counts = sys.update(0.016, |_, y, _| y < 20);
        assert!(counts.active_debris > 0);
        assert_eq!(sys.debris_instances.len(), counts.active_debris);
        assert_eq!(generate_dust_puff_rgba().len(), 16 * 16 * 4);
    }
}
