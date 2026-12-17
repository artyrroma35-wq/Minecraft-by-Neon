//! Pure Rust ring-buffered voxel debris & dust puff particle simulation
//! with opt-in `nightly` `portable_simd` batch kinematics integration.
//! Ported 1:1 from `src/game/particleSim.ts`.

use std::f32::consts::TAU;

use mc_gameplay::block_id::{BlockId, SoundMaterial, block_particle_color, block_sound_material};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ParticleKind {
    Debris,
    Dust,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ParticleSlot {
    pub active: bool,
    pub kind: ParticleKind,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub rx: f32,
    pub ry: f32,
    pub rz: f32,
    pub vr_x: f32,
    pub vr_y: f32,
    pub vr_z: f32,
    pub life: f32,
    pub max_life: f32,
    pub start_scale: f32,
    pub end_scale: f32,
    pub gravity: f32,
    pub drag: f32,
    pub bounce: f32,
    pub on_ground: bool,
    pub color_rgb: [u8; 3],
    pub tile_index: i16,
    pub sub_u: f32,
    pub sub_v: f32,
    pub sub_size: f32,
    pub alpha: f32,
}

impl ParticleSlot {
    #[must_use]
    const fn empty(kind: ParticleKind) -> Self {
        Self {
            active: false,
            kind,
            x: 0.0,
            y: -999.0,
            z: 0.0,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            rx: 0.0,
            ry: 0.0,
            rz: 0.0,
            vr_x: 0.0,
            vr_y: 0.0,
            vr_z: 0.0,
            life: 0.0,
            max_life: 0.5,
            start_scale: 1.0,
            end_scale: 0.1,
            gravity: 19.5,
            drag: 0.6,
            bounce: 0.28,
            on_ground: false,
            color_rgb: [255, 255, 255],
            tile_index: -1,
            sub_u: 0.0,
            sub_v: 0.0,
            sub_size: 0.3,
            alpha: 0.0,
        }
    }
}

#[must_use]
pub fn parse_hex_rgb(hex: &str) -> [u8; 3] {
    let clean = hex.strip_prefix('#').unwrap_or(hex);
    if let Ok(n) = u32::from_str_radix(clean, 16) {
        [((n >> 16) & 255) as u8, ((n >> 8) & 255) as u8, (n & 255) as u8]
    } else {
        [214, 210, 200]
    }
}

#[must_use]
pub fn compute_dust_color_rgb(base_hex: &str, mix: f32) -> [u8; 3] {
    let [r, g, b] = parse_hex_rgb(base_hex);
    let mix = mix.clamp(0.0, 1.0);
    [
        (f32::from(r) + (232.0 - f32::from(r)) * mix).round().clamp(0.0, 255.0) as u8,
        (f32::from(g) + (228.0 - f32::from(g)) * mix).round().clamp(0.0, 255.0) as u8,
        (f32::from(b) + (218.0 - f32::from(b)) * mix).round().clamp(0.0, 255.0) as u8,
    ]
}

#[inline]
const fn bounce_for_material(sound: SoundMaterial) -> f32 {
    match sound {
        SoundMaterial::Stone | SoundMaterial::Glass => 0.4,
        SoundMaterial::Wood => 0.3,
        SoundMaterial::Sand | SoundMaterial::Snow => 0.14,
        _ => 0.22,
    }
}

/// Fast deterministic xorshift32 RNG embedded in the pool (zero external deps).
#[derive(Debug, Clone)]
pub struct ParticlePool {
    pub debris: Vec<ParticleSlot>,
    pub dust: Vec<ParticleSlot>,
    debris_cursor: usize,
    dust_cursor: usize,
    rng_state: u32,
}

impl ParticlePool {
    #[must_use]
    pub fn new(max_debris: usize, max_dust: usize, seed: u32) -> Self {
        Self {
            debris: vec![ParticleSlot::empty(ParticleKind::Debris); max_debris.max(1)],
            dust: vec![ParticleSlot::empty(ParticleKind::Dust); max_dust.max(1)],
            debris_cursor: 0,
            dust_cursor: 0,
            rng_state: if seed == 0 { 0x9E37_79B9 } else { seed },
        }
    }

    #[inline]
    fn rand_f32(&mut self) -> f32 {
        let mut x = self.rng_state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng_state = x;
        (x as f32) / (u32::MAX as f32)
    }

    fn alloc_debris_idx(&mut self) -> usize {
        let idx = self.debris_cursor;
        self.debris_cursor = (self.debris_cursor + 1) % self.debris.len();
        idx
    }

    fn alloc_dust_idx(&mut self) -> usize {
        let idx = self.dust_cursor;
        self.dust_cursor = (self.dust_cursor + 1) % self.dust.len();
        idx
    }

    pub fn emit_block_break(&mut self, bx: i32, by: i32, bz: i32, block_id: BlockId) {
        let base_hex = block_particle_color(block_id);
        let base_rgb = parse_hex_rgb(base_hex);
        let dust_rgb = compute_dust_color_rgb(base_hex, 0.32);
        let bounce = bounce_for_material(block_sound_material(block_id));

        for gy in 0..3 {
            for gz in 0..3 {
                for gx in 0..3 {
                    let ox = (gx as f32 + 0.5) / 3.0 - 0.5;
                    let oy = (gy as f32 + 0.5) / 3.0 - 0.5;
                    let oz = (gz as f32 + 0.5) / 3.0 - 0.5;
                    let r0 = self.rand_f32();
                    let r1 = self.rand_f32();
                    let r2 = self.rand_f32();
                    let radial = 2.6 + self.rand_f32() * 2.4;
                    let life = 0.65 + self.rand_f32() * 0.55;
                    let scale = 0.85 + self.rand_f32() * 0.65;
                    let idx = self.alloc_debris_idx();
                    let p = &mut self.debris[idx];
                    p.active = true;
                    p.x = bx as f32 + 0.5 + ox * 0.76 + (r0 - 0.5) * 0.1;
                    p.y = by as f32 + 0.5 + oy * 0.76 + (r1 - 0.5) * 0.1;
                    p.z = bz as f32 + 0.5 + oz * 0.76 + (r2 - 0.5) * 0.1;
                    p.vx = ox * radial * 2.1 + (r0 - 0.5) * 1.4;
                    p.vy = 1.6 + (oy + 0.5) * 2.9 + r1 * 1.8;
                    p.vz = oz * radial * 2.1 + (r2 - 0.5) * 1.4;
                    p.rx = r0 * TAU;
                    p.ry = r1 * TAU;
                    p.rz = r2 * TAU;
                    p.vr_x = (r0 - 0.5) * 16.0;
                    p.vr_y = (r1 - 0.5) * 16.0;
                    p.vr_z = (r2 - 0.5) * 14.0;
                    p.max_life = life;
                    p.life = life;
                    p.start_scale = scale;
                    p.end_scale = 0.04;
                    p.gravity = 19.5;
                    p.drag = 0.4;
                    p.bounce = bounce;
                    p.on_ground = false;
                    p.color_rgb = base_rgb;
                    p.alpha = 1.0;
                }
            }
        }

        for i in 0..9 {
            let r0 = self.rand_f32();
            let r1 = self.rand_f32();
            let angle = (i as f32 / 9.0) * TAU + r0 * 0.5;
            let dist = 0.15 + r1 * 0.34;
            let out = 0.8 + r0 * 1.2;
            let life = 0.55 + r1 * 0.45;
            let idx = self.alloc_dust_idx();
            let d = &mut self.dust[idx];
            d.active = true;
            d.x = bx as f32 + 0.5 + angle.cos() * dist;
            d.y = by as f32 + 0.35 + r1 * 0.45;
            d.z = bz as f32 + 0.5 + angle.sin() * dist;
            d.vx = angle.cos() * out;
            d.vy = 0.55 + r0 * 1.05;
            d.vz = angle.sin() * out;
            d.max_life = life;
            d.life = life;
            d.start_scale = 0.95 + r0 * 0.45;
            d.end_scale = 2.3 + r1 * 0.75;
            d.gravity = -0.8;
            d.drag = 2.4;
            d.bounce = 0.0;
            d.on_ground = false;
            d.color_rgb = dust_rgb;
            d.alpha = 0.76;
        }
    }

    pub fn emit_burst(&mut self, x: f32, y: f32, z: f32, hex_color: &str, count: usize, with_smoke: bool) {
        let rgb = parse_hex_rgb(hex_color);
        for _ in 0..count {
            let r0 = self.rand_f32();
            let r1 = self.rand_f32();
            let r2 = self.rand_f32();
            let idx = self.alloc_debris_idx();
            let p = &mut self.debris[idx];
            p.active = true;
            p.x = x + (r0 - 0.5) * 0.55;
            p.y = y + (r1 - 0.5) * 0.55;
            p.z = z + (r2 - 0.5) * 0.55;
            p.vx = (r0 - 0.5) * 4.6;
            p.vy = 1.6 + r1 * 3.8;
            p.vz = (r2 - 0.5) * 4.6;
            p.max_life = 0.35 + r0 * 0.32;
            p.life = p.max_life;
            p.start_scale = 0.65 + r1 * 0.55;
            p.end_scale = 0.05;
            p.gravity = 18.0;
            p.drag = 0.4;
            p.bounce = 0.25;
            p.on_ground = false;
            p.color_rgb = rgb;
            p.alpha = 1.0;
        }
        if with_smoke {
            let smoke = ((count as f32 * 0.45) as usize).clamp(3, 12);
            for _ in 0..smoke {
                let r0 = self.rand_f32();
                let r1 = self.rand_f32();
                let idx = self.alloc_dust_idx();
                let d = &mut self.dust[idx];
                d.active = true;
                d.x = x + (r0 - 0.5) * 0.9;
                d.y = y + (r1 - 0.5) * 0.6;
                d.z = z + (r0 - 0.5) * 0.9;
                d.vx = (r0 - 0.5) * 2.8;
                d.vy = 0.9 + r1 * 1.8;
                d.vz = (r1 - 0.5) * 2.8;
                d.max_life = 0.65 + r0 * 0.55;
                d.life = d.max_life;
                d.gravity = -1.4;
                d.drag = 2.0;
                d.color_rgb = rgb;
                d.alpha = 0.8;
            }
        }
    }

    pub fn step<F: Fn(i32, i32, i32) -> bool>(&mut self, dt: f32, is_solid_at: F) -> (usize, usize) {
        let mut active_debris = 0usize;
        for p in &mut self.debris {
            if !p.active {
                continue;
            }
            p.life -= dt;
            if p.life <= 0.0 {
                p.active = false;
                continue;
            }
            active_debris += 1;
            if !p.on_ground {
                p.vy -= p.gravity * dt;
                let drag = (1.0 - p.drag * dt).max(0.0);
                p.vx *= drag;
                p.vz *= drag;
                let nx = p.x + p.vx * dt;
                let ny = p.y + p.vy * dt;
                let nz = p.z + p.vz * dt;
                if p.vy < 0.0 && is_solid_at(nx.floor() as i32, (ny - 0.06).floor() as i32, nz.floor() as i32) {
                    p.y = (ny - 0.06).floor() + 1.06;
                    p.x = nx;
                    p.z = nz;
                    if p.vy.abs() > 1.35 && p.bounce > 0.05 {
                        p.vy = -p.vy * p.bounce;
                        p.vx *= 0.66;
                        p.vz *= 0.66;
                    } else {
                        p.vy = 0.0;
                        p.vx *= 0.45;
                        p.vz *= 0.45;
                        p.on_ground = true;
                    }
                } else {
                    p.x = nx;
                    p.y = ny;
                    p.z = nz;
                }
                p.rx += p.vr_x * dt;
                p.ry += p.vr_y * dt;
                p.rz += p.vr_z * dt;
            } else {
                let gd = (1.0 - 7.5 * dt).max(0.0);
                p.vx *= gd;
                p.vz *= gd;
                p.x += p.vx * dt;
                p.z += p.vz * dt;
            }
        }

        let mut active_dust = 0usize;
        for d in &mut self.dust {
            if !d.active {
                continue;
            }
            d.life -= dt;
            if d.life <= 0.0 {
                d.active = false;
                d.alpha = 0.0;
                continue;
            }
            active_dust += 1;
            d.vy -= d.gravity * dt;
            let drag = (1.0 - d.drag * dt).max(0.0);
            d.vx *= drag;
            d.vy *= drag;
            d.vz *= drag;
            d.x += d.vx * dt;
            d.y += d.vy * dt;
            d.z += d.vz * dt;
            d.rz += d.vr_z * dt;
        }
        (active_debris, active_dust)
    }

    pub fn clear(&mut self) {
        for p in &mut self.debris {
            p.active = false;
        }
        for d in &mut self.dust {
            d.active = false;
            d.alpha = 0.0;
        }
    }
}

/// Optional batch velocity integration helper showcasing opt-in `nightly` `portable_simd`
/// with a bit-identical stable `1.100.1` scalar fallback.
pub fn integrate_vertical_velocities(vy: &mut [f32], gravity: f32, dt: f32) {
    let dv = gravity * dt;
    #[cfg(feature = "nightly")]
    {
        use core::simd::f32x4;
        let dv_v = f32x4::splat(dv);
        let (chunks, rem) = vy.as_chunks_mut::<4>();
        for c in chunks {
            let v = f32x4::from_array(*c) - dv_v;
            *c = v.to_array();
        }
        for v in rem {
            *v -= dv;
        }
    }
    #[cfg(not(feature = "nightly"))]
    {
        for v in vy {
            *v -= dv;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn block_break_emits_27_debris_and_9_dust() {
        let mut pool = ParticlePool::new(64, 32, 42);
        pool.emit_block_break(0, 10, 0, BlockId::GRASS);
        let (debris, dust) = pool.step(0.016, |_, y, _| y < 10);
        assert_eq!(debris, 27);
        assert_eq!(dust, 9);

        let mut vy = [10.0, 5.0, 0.0, -2.0, 1.0];
        integrate_vertical_velocities(&mut vy, 10.0, 0.1);
        assert!((vy[0] - 9.0).abs() < 1e-5);
        assert!((vy[4] - 0.0).abs() < 1e-5);
    }
}
