//! Pure Rust dynamic weather precipitation (rain streaks, snowflakes, roof occlusion, splashes).
//! Ported 1:1 from `src/game/weatherSim.ts`.

use std::f32::consts::TAU;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WeatherType {
    Clear,
    Rain,
    Snow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EffectivePrecipitation {
    None,
    Rain,
    Snow,
}

#[must_use]
pub fn resolve_effective_precipitation(
    weather: WeatherType,
    biome: &str,
    underwater: bool,
) -> EffectivePrecipitation {
    if underwater || weather == WeatherType::Clear {
        return EffectivePrecipitation::None;
    }
    if weather == WeatherType::Snow {
        return EffectivePrecipitation::Snow;
    }
    if biome == "Snowy Peaks" {
        return EffectivePrecipitation::Snow;
    }
    if biome == "Desert" {
        return EffectivePrecipitation::None;
    }
    EffectivePrecipitation::Rain
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WeatherParticle {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub phase: f32,
    pub size: f32,
    pub spin: f32,
    pub spin_speed: f32,
    pub alpha: f32,
    pub visible: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RainSplash {
    pub active: bool,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub vx: f32,
    pub vy: f32,
    pub vz: f32,
    pub life: f32,
    pub max_life: f32,
    pub scale: f32,
}

const VOLUME_HALF_XZ: f32 = 11.5;
const VOLUME_SPAN_XZ: f32 = VOLUME_HALF_XZ * 2.0;
const VOLUME_BOTTOM_OFFSET: f32 = -2.5;
const VOLUME_TOP_OFFSET: f32 = 14.5;
const VOLUME_HEIGHT: f32 = VOLUME_TOP_OFFSET - VOLUME_BOTTOM_OFFSET;

#[derive(Debug, Clone)]
pub struct WeatherParticlePool {
    pub particles: Vec<WeatherParticle>,
    pub splashes: Vec<RainSplash>,
    splash_cursor: usize,
    initialized: bool,
    elapsed: f32,
    last_mode: EffectivePrecipitation,
    rng_state: u32,
}

impl WeatherParticlePool {
    #[must_use]
    pub fn new(max_particles: usize, max_splashes: usize, seed: u32) -> Self {
        let mut pool = Self {
            particles: Vec::with_capacity(max_particles),
            splashes: vec![
                RainSplash {
                    active: false,
                    x: 0.0,
                    y: -999.0,
                    z: 0.0,
                    vx: 0.0,
                    vy: 0.0,
                    vz: 0.0,
                    life: 0.0,
                    max_life: 0.28,
                    scale: 0.7,
                };
                max_splashes.max(1)
            ],
            splash_cursor: 0,
            initialized: false,
            elapsed: 0.0,
            last_mode: EffectivePrecipitation::None,
            rng_state: if seed == 0 { 0x1357_9BDF } else { seed },
        };
        for _ in 0..max_particles {
            let phase = pool.rand() * TAU;
            let size = 0.62 + pool.rand() * 0.58;
            let spin = pool.rand() * TAU;
            let spin_speed = (pool.rand() - 0.5) * 2.4;
            pool.particles.push(WeatherParticle {
                x: 0.0,
                y: -999.0,
                z: 0.0,
                vx: 0.0,
                vy: -10.0,
                vz: 0.0,
                phase,
                size,
                spin,
                spin_speed,
                alpha: 0.0,
                visible: false,
            });
        }
        pool
    }

    #[inline]
    fn rand(&mut self) -> f32 {
        let mut x = self.rng_state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng_state = x;
        (x as f32) / (u32::MAX as f32)
    }

    fn spawn_splash(&mut self, x: f32, y: f32, z: f32) {
        for _ in 0..2 {
            let angle = self.rand() * TAU;
            let speed = 0.65 + self.rand() * 1.15;
            let jx = (self.rand() - 0.5) * 0.12;
            let jz = (self.rand() - 0.5) * 0.12;
            let vy = 1.45 + self.rand() * 1.35;
            let max_life = 0.22 + self.rand() * 0.14;
            let scale = 0.6 + self.rand() * 0.5;
            let idx = self.splash_cursor;
            self.splash_cursor = (self.splash_cursor + 1) % self.splashes.len();
            let s = &mut self.splashes[idx];
            s.active = true;
            s.x = x + jx;
            s.y = y + 0.06;
            s.z = z + jz;
            s.vx = angle.cos() * speed;
            s.vy = vy;
            s.vz = angle.sin() * speed;
            s.max_life = max_life;
            s.life = max_life;
            s.scale = scale;
        }
    }

    pub fn clear(&mut self) {
        self.initialized = false;
        self.last_mode = EffectivePrecipitation::None;
        for p in &mut self.particles {
            p.visible = false;
            p.alpha = 0.0;
        }
        for s in &mut self.splashes {
            s.active = false;
        }
    }

    pub fn step<F: Fn(i32, i32) -> f32>(
        &mut self,
        dt: f32,
        mode: EffectivePrecipitation,
        intensity: f32,
        anchor: [f32; 3],
        get_surface_y: Option<F>,
    ) -> (usize, usize) {
        self.elapsed += dt;
        let clamped_intensity = intensity.clamp(0.0, 1.0);
        let mut active_splashes = 0usize;
        for s in &mut self.splashes {
            if !s.active {
                continue;
            }
            s.life -= dt;
            if s.life <= 0.0 {
                s.active = false;
                continue;
            }
            active_splashes += 1;
            s.vy -= 12.5 * dt;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            s.z += s.vz * dt;
        }

        if mode == EffectivePrecipitation::None || clamped_intensity <= 0.02 {
            if self.last_mode != EffectivePrecipitation::None {
                for p in &mut self.particles {
                    p.visible = false;
                    p.alpha = 0.0;
                }
                self.last_mode = EffectivePrecipitation::None;
            }
            return (0, active_splashes);
        }

        let min_x = anchor[0] - VOLUME_HALF_XZ;
        let max_x = anchor[0] + VOLUME_HALF_XZ;
        let min_z = anchor[2] - VOLUME_HALF_XZ;
        let max_z = anchor[2] + VOLUME_HALF_XZ;
        let min_y = anchor[1] + VOLUME_BOTTOM_OFFSET;
        let max_y = anchor[1] + VOLUME_TOP_OFFSET;

        if !self.initialized || self.last_mode == EffectivePrecipitation::None {
            for i in 0..self.particles.len() {
                let rx = (self.rand() - 0.5) * VOLUME_SPAN_XZ;
                let rz = (self.rand() - 0.5) * VOLUME_SPAN_XZ;
                let ry = self.rand();
                let px = anchor[0] + rx;
                let pz = anchor[2] + rz;
                let floor_y = get_surface_y
                    .as_ref()
                    .map_or(min_y, |f| (f(px.floor() as i32, pz.floor() as i32) + 0.15).max(min_y));
                self.particles[i].x = px;
                self.particles[i].z = pz;
                self.particles[i].y = if floor_y < max_y {
                    floor_y + ry * (max_y - floor_y)
                } else {
                    max_y - ry * 1.5
                };
            }
            self.initialized = true;
        }
        self.last_mode = mode;

        let is_rain = mode == EffectivePrecipitation::Rain;
        let max_active = (self.particles.len() as f32
            * if is_rain { 1.0 } else { 0.88 }
            * (0.3 + clamped_intensity * 0.7).min(1.0)) as usize;

        let mut visible_particles = 0usize;
        let elapsed = self.elapsed;
        for i in 0..self.particles.len() {
            if i >= max_active {
                self.particles[i].visible = false;
                self.particles[i].alpha = 0.0;
                continue;
            }
            let (prev_y, mut px, mut py, mut pz, phase, size, spin_speed) = {
                let p = &mut self.particles[i];
                if is_rain {
                    p.vx = -2.1 + p.phase.sin() * 0.35;
                    p.vy = -(22.5 + (p.size - 0.6) * 8.5);
                    p.vz = -0.8 + p.phase.cos() * 0.25;
                } else {
                    p.vx = (elapsed * 1.65 + p.phase).sin() * 1.15 - 0.45;
                    p.vy = -(2.25 + (p.size - 0.6) * 1.6);
                    p.vz = (elapsed * 1.35 + p.phase * 1.3).cos() * 0.95 - 0.25;
                    p.spin += p.spin_speed * dt;
                }
                let prev = p.y;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                p.z += p.vz * dt;
                (prev, p.x, p.y, p.z, p.phase, p.size, p.spin_speed)
            };
            let _ = (phase, size, spin_speed);

            while px < min_x { px += VOLUME_SPAN_XZ; }
            while px > max_x { px -= VOLUME_SPAN_XZ; }
            while pz < min_z { pz += VOLUME_SPAN_XZ; }
            while pz > max_z { pz -= VOLUME_SPAN_XZ; }

            if py < min_y {
                py += VOLUME_HEIGHT;
                px = anchor[0] + (self.rand() - 0.5) * VOLUME_SPAN_XZ;
                pz = anchor[2] + (self.rand() - 0.5) * VOLUME_SPAN_XZ;
            } else if py > max_y {
                py -= VOLUME_HEIGHT;
            }

            let mut sheltered = false;
            if let Some(ref surface_fn) = get_surface_y {
                let sy = surface_fn(px.floor() as i32, pz.floor() as i32);
                if py <= sy + 0.06 {
                    if is_rain && prev_y > sy + 0.04 {
                        let dx = px - anchor[0];
                        let dz = pz - anchor[2];
                        if dx * dx + dz * dz <= 120.0 && self.rand() < 0.36 {
                            self.spawn_splash(px, sy, pz);
                        }
                    }
                    if sy < max_y - 0.3 {
                        py = max_y - self.rand() * 2.2;
                        px = anchor[0] + (self.rand() - 0.5) * VOLUME_SPAN_XZ;
                        pz = anchor[2] + (self.rand() - 0.5) * VOLUME_SPAN_XZ;
                        sheltered = py <= surface_fn(px.floor() as i32, pz.floor() as i32) + 0.06;
                    } else {
                        sheltered = true;
                    }
                }
            }

            let p = &mut self.particles[i];
            p.x = px;
            p.y = py;
            p.z = pz;

            if sheltered {
                p.visible = false;
                p.alpha = 0.0;
                continue;
            }
            let horiz_dist = (px - anchor[0]).hypot(pz - anchor[2]);
            if horiz_dist < 0.85 {
                p.visible = false;
                p.alpha = 0.0;
                continue;
            }
            let edge_fade = ((VOLUME_HALF_XZ - horiz_dist) / 2.8).clamp(0.0, 1.0);
            let top_fade = ((max_y - py) / 2.0).clamp(0.0, 1.0);
            let base_alpha = if is_rain { 0.82 } else { 0.94 };
            p.alpha = base_alpha * clamped_intensity * edge_fade * top_fade;
            p.visible = p.alpha > 0.03;
            if p.visible {
                visible_particles += 1;
            }
        }
        (visible_particles, active_splashes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desert_stays_dry_and_snowy_peaks_snows() {
        assert_eq!(resolve_effective_precipitation(WeatherType::Rain, "Desert", false), EffectivePrecipitation::None);
        assert_eq!(resolve_effective_precipitation(WeatherType::Rain, "Snowy Peaks", false), EffectivePrecipitation::Snow);
        let mut pool = WeatherParticlePool::new(120, 32, 7);
        let (vis, _) = pool.step(0.05, EffectivePrecipitation::Rain, 1.0, [0.0, 20.0, 0.0], Some(|_, _| 18.0));
        assert!(vis > 20);
    }
}
