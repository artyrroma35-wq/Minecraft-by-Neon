//! Pure Rust instanced weather particle renderer state (rain streaks, snowflakes, splashes)
//! with zero-allocation instance buffer packing and procedural pixel-art textures.
//! Ported 1:1 from `src/engine/weather.ts`.

use mc_simulation::weather_sim::{
    EffectivePrecipitation, WeatherParticlePool, WeatherType, resolve_effective_precipitation,
};

pub const RAIN_DAY_COLOR: [f32; 3] = [0.7137, 0.8627, 1.0];
pub const RAIN_NIGHT_COLOR: [f32; 3] = [0.4196, 0.5569, 0.7608];
pub const SNOW_DAY_COLOR: [f32; 3] = [0.9686, 0.9843, 1.0];
pub const SNOW_NIGHT_COLOR: [f32; 3] = [0.7059, 0.8, 0.9098];
pub const SPLASH_DAY_COLOR: [f32; 3] = [0.8, 0.9098, 1.0];
pub const SPLASH_NIGHT_COLOR: [f32; 3] = [0.4863, 0.6392, 0.8314];

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WeatherInstance {
    pub position: [f32; 3],
    pub yaw: f32,
    pub roll: f32,
    pub scale: [f32; 3],
    pub alpha: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WeatherFrameStats {
    pub mode: EffectivePrecipitation,
    pub visible_particles: usize,
    pub active_splashes: usize,
}

#[inline]
fn lerp_rgb(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    let t = t.clamp(0.0, 1.0);
    [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    ]
}

/// Generates a 16x32 RGBA8 rain streak sprite texture.
#[must_use]
pub fn generate_rain_streak_rgba() -> Vec<u8> {
    let mut out = vec![0u8; 16 * 32 * 4];
    for y in 0..32usize {
        let ny = y as f32 / 31.0;
        let vertical_fade = (ny * std::f32::consts::PI).sin();
        let tail_boost = if ny > 0.55 { 1.0 } else { 0.72 + ny * 0.5 };
        for x in 5..=10usize {
            let center_dist = (x as f32 - 7.5).abs() / 3.0;
            let core = (1.0 - center_dist).max(0.0);
            let alpha = (vertical_fade * tail_boost * (core * 0.95 + 0.1)).min(1.0);
            if alpha > 0.05 {
                let bright = if core > 0.65 { 255u8 } else { 215u8 };
                let idx = (y * 16 + x) * 4;
                out[idx] = bright;
                out[idx + 1] = bright.saturating_add(10);
                out[idx + 2] = 255;
                out[idx + 3] = (alpha * 255.0).round() as u8;
            }
        }
    }
    out
}

/// Generates a 16x16 RGBA8 pixel-art snowflake texture.
#[must_use]
pub fn generate_snowflake_rgba() -> Vec<u8> {
    const PATTERN: [&[u8; 16]; 16] = [
        b".......2........",
        b"......212.......",
        b"..2....1....2...",
        b"...22..1..22....",
        b"....12.1.21.....",
        b".....11111......",
        b".2...11111...2..",
        b"211111111111112.",
        b".2...11111...2..",
        b".....11111......",
        b"....12.1.21.....",
        b"...22..1..22....",
        b"..2....1....2...",
        b"......212.......",
        b".......2........",
        b"................",
    ];
    let mut out = vec![0u8; 16 * 16 * 4];
    for (y, row) in PATTERN.iter().enumerate() {
        for (x, &ch) in row.iter().enumerate() {
            let idx = (y * 16 + x) * 4;
            if ch == b'1' {
                out[idx..idx + 4].copy_from_slice(&[255, 255, 255, 245]);
            } else if ch == b'2' {
                out[idx..idx + 4].copy_from_slice(&[218, 238, 255, 173]);
            }
        }
    }
    out
}

#[derive(Debug, Clone)]
pub struct WeatherSystem {
    pub pool: WeatherParticlePool,
    pub rain_instances: Vec<WeatherInstance>,
    pub snow_instances: Vec<WeatherInstance>,
    pub splash_instances: Vec<WeatherInstance>,
    pub rain_tint: [f32; 3],
    pub snow_tint: [f32; 3],
    pub splash_tint: [f32; 3],
    active_mode: EffectivePrecipitation,
    density_scale: f32,
    last_daylight: f32,
}

impl WeatherSystem {
    #[must_use]
    pub fn new(max_particles: usize, max_splashes: usize) -> Self {
        Self {
            pool: WeatherParticlePool::new(max_particles, max_splashes, 0x57EA_74E2),
            rain_instances: Vec::with_capacity(max_particles),
            snow_instances: Vec::with_capacity(max_particles),
            splash_instances: Vec::with_capacity(max_splashes),
            rain_tint: RAIN_DAY_COLOR,
            snow_tint: SNOW_DAY_COLOR,
            splash_tint: SPLASH_DAY_COLOR,
            active_mode: EffectivePrecipitation::None,
            density_scale: 1.0,
            last_daylight: -1.0,
        }
    }

    pub fn set_density_scale(&mut self, scale: f32) {
        self.density_scale = scale.clamp(0.35, 1.0);
    }

    #[must_use]
    pub const fn active_mode(&self) -> EffectivePrecipitation {
        self.active_mode
    }

    pub fn clear(&mut self) {
        self.pool.clear();
        self.active_mode = EffectivePrecipitation::None;
        self.rain_instances.clear();
        self.snow_instances.clear();
        self.splash_instances.clear();
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update<F>(
        &mut self,
        dt: f32,
        weather: WeatherType,
        weather_blend: f32,
        biome: &str,
        underwater: bool,
        daylight: f32,
        anchor: [f32; 3],
        camera_pos: [f32; 3],
        get_surface_y: Option<F>,
    ) -> WeatherFrameStats
    where
        F: Fn(i32, i32) -> f32,
    {
        let mode = resolve_effective_precipitation(weather, biome, underwater);
        self.active_mode = mode;

        let (visible_particles, active_splashes) =
            self.pool.step(dt, mode, weather_blend, anchor, get_surface_y);

        let daylight_changed = (daylight - self.last_daylight).abs() > 0.005;
        if daylight_changed {
            self.last_daylight = daylight;
        }

        self.rain_instances.clear();
        self.snow_instances.clear();
        self.splash_instances.clear();

        let limit = ((self.pool.particles.len() as f32 * self.density_scale).floor() as usize)
            .max(60)
            .min(self.pool.particles.len());

        if mode == EffectivePrecipitation::Rain && visible_particles > 0 {
            if daylight_changed {
                self.rain_tint = lerp_rgb(RAIN_NIGHT_COLOR, RAIN_DAY_COLOR, daylight);
            }
            for p in &self.pool.particles[..limit] {
                if !p.visible {
                    continue;
                }
                let yaw = (camera_pos[0] - p.x).atan2(camera_pos[2] - p.z);
                self.rain_instances.push(WeatherInstance {
                    position: [p.x, p.y, p.z],
                    yaw,
                    roll: 0.09,
                    scale: [0.85 + p.size * 0.25, 0.78 + p.size * 0.45, 1.0],
                    alpha: p.alpha,
                });
            }
        } else if mode == EffectivePrecipitation::Snow && visible_particles > 0 {
            if daylight_changed {
                self.snow_tint = lerp_rgb(SNOW_NIGHT_COLOR, SNOW_DAY_COLOR, daylight);
            }
            for p in &self.pool.particles[..limit] {
                if !p.visible {
                    continue;
                }
                self.snow_instances.push(WeatherInstance {
                    position: [p.x, p.y, p.z],
                    yaw: 0.0,
                    roll: p.spin,
                    scale: [p.size, p.size, p.size],
                    alpha: p.alpha,
                });
            }
        }

        if active_splashes > 0 {
            if daylight_changed {
                self.splash_tint = lerp_rgb(SPLASH_NIGHT_COLOR, SPLASH_DAY_COLOR, daylight);
            }
            let splash_alpha_scale = 0.78 * weather_blend.max(0.25);
            for s in &self.pool.splashes {
                if !s.active {
                    continue;
                }
                let t = 1.0 - s.life / s.max_life.max(0.001);
                let sc = s.scale * (0.7 + t * 0.75);
                self.splash_instances.push(WeatherInstance {
                    position: [s.x, s.y, s.z],
                    yaw: 0.0,
                    roll: 0.0,
                    scale: [sc, sc, sc],
                    alpha: (1.0 - t) * splash_alpha_scale,
                });
            }
        }

        WeatherFrameStats {
            mode,
            visible_particles,
            active_splashes,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emits_rain_instances_and_procedural_sprites() {
        let mut sys = WeatherSystem::new(128, 32);
        let stats = sys.update(
            0.016,
            WeatherType::Rain,
            1.0,
            "Plains",
            false,
            0.8,
            [0.0, 24.0, 0.0],
            [0.0, 25.6, 0.0],
            Some(|_, _| 20.0_f32),
        );
        assert_eq!(stats.mode, EffectivePrecipitation::Rain);
        assert!(!sys.rain_instances.is_empty());
        assert_eq!(generate_rain_streak_rgba().len(), 16 * 32 * 4);
        assert_eq!(generate_snowflake_rgba().len(), 16 * 16 * 4);
    }
}
