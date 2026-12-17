//! Pure Rust single-draw-call living biome atmosphere particle renderer
//! (luminous fireflies, Nether embers, Soul ash, sunbeam motes, End spores, underwater motes).
//! Ported 1:1 from `src/engine/atmosphereParticles.ts`.

use mc_math::distant_horizons::LodBiome;
use mc_math::shader_pack::{
    AtmosphereParticle, BiomeAtmosphereKind, create_atmosphere_particle_pool,
    select_biome_atmosphere, step_atmosphere_particles,
};
use mc_math::waypoint_nav::DimensionId;

pub const PARTICLE_COUNT: usize = 135;

#[derive(Debug, Clone)]
pub struct BiomeAtmosphereSystem {
    pool: Vec<AtmosphereParticle>,
    pub positions: Vec<[f32; 3]>,
    pub colors: Vec<[f32; 3]>,
    pub sizes: Vec<f32>,
    pub alphas: Vec<f32>,
    pub scale_mult: f32,
    pub visible: bool,
    current_kind: BiomeAtmosphereKind,
    active_count: usize,
    faded_out: bool,
}

impl Default for BiomeAtmosphereSystem {
    fn default() -> Self {
        Self::new()
    }
}

impl BiomeAtmosphereSystem {
    #[must_use]
    pub fn new() -> Self {
        let mut seed: u32 = 0x51A7_C0DE;
        let rng = || {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            f64::from(seed) / f64::from(u32::MAX)
        };
        Self {
            pool: create_atmosphere_particle_pool(PARTICLE_COUNT, [0.0, 26.0, 0.0], rng),
            positions: vec![[0.0; 3]; PARTICLE_COUNT],
            colors: vec![[0.0; 3]; PARTICLE_COUNT],
            sizes: vec![0.0; PARTICLE_COUNT],
            alphas: vec![0.0; PARTICLE_COUNT],
            scale_mult: 1.0,
            visible: false,
            current_kind: BiomeAtmosphereKind::None,
            active_count: PARTICLE_COUNT,
            faded_out: false,
        }
    }

    pub fn set_density_scale(&mut self, scale: f32) {
        self.active_count = ((PARTICLE_COUNT as f32 * scale).round() as usize)
            .clamp(36, PARTICLE_COUNT);
    }

    #[must_use]
    pub const fn active_kind(&self) -> BiomeAtmosphereKind {
        self.current_kind
    }

    #[must_use]
    pub const fn active_count(&self) -> usize {
        self.active_count
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update(
        &mut self,
        dt: f64,
        enabled: bool,
        dimension: DimensionId,
        biome: LodBiome,
        daylight: f64,
        twilight: f64,
        weather_blend: f64,
        underwater: bool,
        anchor: [f64; 3],
    ) {
        let kind = if enabled {
            select_biome_atmosphere(dimension, biome, daylight, weather_blend, underwater)
        } else {
            BiomeAtmosphereKind::None
        };
        self.current_kind = kind;

        if !enabled {
            self.visible = false;
            return;
        }
        if kind != BiomeAtmosphereKind::None {
            self.faded_out = false;
        } else if self.faded_out {
            self.visible = false;
            return;
        }
        if dt <= 0.0 {
            return;
        }

        step_atmosphere_particles(&mut self.pool, dt, anchor, kind, twilight);

        self.scale_mult = match kind {
            BiomeAtmosphereKind::Fireflies => 0.42,
            BiomeAtmosphereKind::NetherAsh | BiomeAtmosphereKind::SoulAsh => 0.72,
            BiomeAtmosphereKind::EndSpores => 0.78,
            BiomeAtmosphereKind::UnderwaterMotes => 0.65,
            _ => 0.58,
        };

        let mut max_alpha = 0.0_f64;
        for i in 0..self.active_count {
            let p = &self.pool[i];
            self.positions[i] = [p.x as f32, p.y as f32, p.z as f32];
            self.colors[i] = [p.r as f32, p.g as f32, p.b as f32];
            self.sizes[i] = p.size as f32;
            self.alphas[i] = p.alpha as f32;
            if p.alpha > max_alpha {
                max_alpha = p.alpha;
            }
        }

        if kind == BiomeAtmosphereKind::None && max_alpha < 0.005 {
            self.faded_out = true;
            self.visible = false;
            return;
        }
        self.visible = true;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn activates_fireflies_at_night_in_forest() {
        let mut sys = BiomeAtmosphereSystem::new();
        sys.update(
            0.05,
            true,
            DimensionId::Overworld,
            LodBiome::OakForest,
            0.1,
            0.2,
            0.0,
            false,
            [0.0, 26.0, 0.0],
        );
        assert_eq!(sys.active_kind(), BiomeAtmosphereKind::Fireflies);
        assert!(sys.visible);
        assert!((sys.scale_mult - 0.42).abs() < 1e-6);
    }
}
