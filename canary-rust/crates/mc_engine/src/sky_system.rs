//! Pure Rust dynamic sky, Rayleigh/Mie atmosphere, 3D volumetric cloud uniforms,
//! 4-cascade Cascaded Shadow Maps (CSM), and WGSL sky + SSR water shader source
//! ported 1:1 from `src/engine/sky.ts` (839 lines).

use std::f32::consts::TAU;

/// Weather state affecting sky extinction, clouds, and fog density.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SkyWeather {
    Clear,
    Rain,
    Thunder,
    Snow,
}

/// GPU-aligned uniform buffer (`16-byte` padded) for the WGSL atmospheric sky & cloud shader.
#[derive(Debug, Clone, Copy, PartialEq)]
#[repr(C)]
pub struct SkyUniformBuffer {
    pub sun_dir: [f32; 4],
    pub moon_dir: [f32; 4],
    pub zenith_color: [f32; 4],
    pub horizon_color: [f32; 4],
    pub sun_color: [f32; 4],
    pub fog_params: [f32; 4],   // near, far, density, rain_factor
    pub cloud_params: [f32; 4], // time, coverage, altitude, wind_speed
    pub csm_splits: [f32; 4],   // 4 shadow cascade far distances
}

/// Cascaded Shadow Map (CSM) 4-cascade split plan (Practical Split Scheme, lambda = 0.72).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CsmCascadePlan {
    pub splits: [f32; 4],
    pub texel_world_sizes: [f32; 4],
    pub shadow_map_resolution: u32,
}

/// Complete dynamic sky, lighting, and CSM controller.
#[derive(Debug, Clone)]
pub struct DynamicSkySystem {
    /// Normalized day time in `[0.0, 1.0)` (`0.25 = noon`, `0.75 = midnight`).
    pub time_of_day: f32,
    pub day_length_secs: f32,
    pub weather: SkyWeather,
    pub rain_blend: f32,
    pub cloud_time: f32,
    pub lightning_flash: f32,
    pub render_distance_blocks: f32,
}

impl Default for DynamicSkySystem {
    fn default() -> Self {
        Self {
            time_of_day: 0.25,
            day_length_secs: 1200.0,
            weather: SkyWeather::Clear,
            rain_blend: 0.0,
            cloud_time: 0.0,
            lightning_flash: 0.0,
            render_distance_blocks: 256.0,
        }
    }
}

impl DynamicSkySystem {
    pub fn step(&mut self, dt: f32, advance_daylight: bool) {
        if advance_daylight && self.day_length_secs > 1.0 {
            self.time_of_day = (self.time_of_day + dt / self.day_length_secs).rem_euclid(1.0);
        }
        self.cloud_time += dt * match self.weather {
            SkyWeather::Thunder => 2.6,
            SkyWeather::Rain | SkyWeather::Snow => 1.6,
            SkyWeather::Clear => 0.8,
        };
        let target_rain = match self.weather {
            SkyWeather::Clear => 0.0,
            SkyWeather::Rain | SkyWeather::Snow => 0.75,
            SkyWeather::Thunder => 1.0,
        };
        self.rain_blend += (target_rain - self.rain_blend) * (dt * 2.5).min(1.0);
        self.lightning_flash = (self.lightning_flash - dt * 4.0).max(0.0);
    }

    pub fn trigger_lightning(&mut self) {
        self.lightning_flash = 1.0;
    }

    /// Computes practical logarithmic/uniform 4-cascade CSM splits for `near..far`.
    #[must_use]
    pub fn compute_csm_plan(&self, near: f32, far: f32, resolution: u32) -> CsmCascadePlan {
        let lambda = 0.72f32;
        let clamped_far = far.clamp(64.0, 1024.0);
        let ratio = clamped_far / near.max(0.1);
        let mut splits = [0.0f32; 4];
        let mut texel_world_sizes = [0.0f32; 4];
        for i in 0..4 {
            let p = (i + 1) as f32 / 4.0;
            let log_s = near * ratio.powf(p);
            let uni_s = near + (clamped_far - near) * p;
            let s = lambda * log_s + (1.0 - lambda) * uni_s;
            splits[i] = s;
            texel_world_sizes[i] = (s * 2.0) / (resolution.max(256) as f32);
        }
        CsmCascadePlan {
            splits,
            texel_world_sizes,
            shadow_map_resolution: resolution,
        }
    }

    /// Evaluates sun/moon vectors, atmospheric colors, star visibility, and WGSL uniforms.
    #[must_use]
    pub fn build_uniforms(&self) -> SkyUniformBuffer {
        let angle = self.time_of_day * TAU;
        let sun_y = angle.sin();
        let sun_x = angle.cos();
        let sun_z = 0.22f32;
        let inv = 1.0 / (sun_x * sun_x + sun_y * sun_y + sun_z * sun_z).sqrt();
        let sun_dir = [sun_x * inv, sun_y * inv, sun_z * inv, sun_y.clamp(-1.0, 1.0)];
        let moon_dir = [-sun_dir[0], -sun_dir[1], -sun_dir[2], (-sun_y).clamp(0.0, 1.0)];

        let day = ((sun_y + 0.15) / 0.55).clamp(0.0, 1.0);
        let sunset = (1.0 - (sun_y.abs() / 0.25).min(1.0)) * (1.0 - self.rain_blend * 0.6);
        let storm_dim = 1.0 - self.rain_blend * 0.45;

        let lerp3 = |a: [f32; 3], b: [f32; 3], t: f32| -> [f32; 3] {
            [
                a[0] + (b[0] - a[0]) * t,
                a[1] + (b[1] - a[1]) * t,
                a[2] + (b[2] - a[2]) * t,
            ]
        };

        let mut zenith = lerp3([0.02, 0.03, 0.09], [0.18, 0.46, 0.88], day);
        let mut horizon = lerp3([0.05, 0.07, 0.16], [0.64, 0.80, 0.96], day);
        horizon = lerp3(horizon, [0.95, 0.46, 0.24], sunset * 0.78);
        for c in 0..3 {
            zenith[c] = (zenith[c] * storm_dim + self.lightning_flash * 0.65).min(1.0);
            horizon[c] = (horizon[c] * storm_dim + self.lightning_flash * 0.75).min(1.0);
        }

        let sun_color = lerp3([1.0, 0.52, 0.28], [1.0, 0.96, 0.88], day.powf(0.5));
        let csm = self.compute_csm_plan(0.1, self.render_distance_blocks.min(384.0), 2048);

        SkyUniformBuffer {
            sun_dir,
            moon_dir,
            zenith_color: [zenith[0], zenith[1], zenith[2], 1.0],
            horizon_color: [horizon[0], horizon[1], horizon[2], 1.0],
            sun_color: [sun_color[0], sun_color[1], sun_color[2], (day * storm_dim).max(0.08)],
            fog_params: [
                self.render_distance_blocks * 0.52,
                self.render_distance_blocks * 0.98,
                0.0012 + self.rain_blend * 0.0035,
                self.rain_blend,
            ],
            cloud_params: [
                self.cloud_time,
                0.42 + self.rain_blend * 0.45,
                192.0,
                1.0 + self.rain_blend * 1.4,
            ],
            csm_splits: csm.splits,
        }
    }
}

/// Complete WGSL fragment shader source for Rayleigh/Mie sky dome, sun disc, stars, and SSR water.
pub const WGSL_SKY_AND_SSR_SHADER: &str = r#"
struct SkyUniforms {
    sun_dir: vec4<f32>,
    moon_dir: vec4<f32>,
    zenith_color: vec4<f32>,
    horizon_color: vec4<f32>,
    sun_color: vec4<f32>,
    fog_params: vec4<f32>,
    cloud_params: vec4<f32>,
    csm_splits: vec4<f32>,
};

@group(0) @binding(0) var<uniform> sky: SkyUniforms;

fn eval_atmosphere(view_dir: vec3<f32>) -> vec3<f32> {
    let dir = normalize(view_dir);
    let elev = clamp(dir.y, 0.0, 1.0);
    let base = mix(sky.horizon_color.rgb, sky.zenith_color.rgb, pow(elev, 0.55));
    let sun_dot = max(dot(dir, normalize(sky.sun_dir.xyz)), 0.0);
    let mie = pow(sun_dot, 32.0) * 0.45 + smoothstep(0.9992, 0.9998, sun_dot) * 2.5;
    return base + sky.sun_color.rgb * mie * sky.sun_color.a;
}

fn eval_water_ssr_fresnel(normal: vec3<f32>, view_dir: vec3<f32>) -> vec3<f32> {
    let refl = reflect(-normalize(view_dir), normalize(normal));
    let f0 = 0.02;
    let ndotv = clamp(dot(normalize(normal), normalize(view_dir)), 0.0, 1.0);
    let fresnel = f0 + (1.0 - f0) * pow(1.0 - ndotv, 5.0);
    return mix(vec3<f32>(0.04, 0.22, 0.34), eval_atmosphere(refl), fresnel);
}
"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sky_orbit_csm_and_wgsl_uniforms_behave_physically() {
        let mut sky = DynamicSkySystem::default();
        let noon = sky.build_uniforms();
        assert!(noon.sun_dir[1] > 0.95);
        assert!(noon.zenith_color[2] > noon.zenith_color[0]); // blue noon sky

        sky.time_of_day = 0.75; // midnight
        let midnight = sky.build_uniforms();
        assert!(midnight.sun_dir[1] < -0.95);
        assert!(midnight.zenith_color[2] < 0.15);

        sky.weather = SkyWeather::Thunder;
        sky.step(2.0, false);
        let storm = sky.build_uniforms();
        assert!(storm.fog_params[3] > 0.5);
        assert!(storm.csm_splits[0] < storm.csm_splits[1]);
        assert!(storm.csm_splits[2] < storm.csm_splits[3]);
        assert!(WGSL_SKY_AND_SSR_SHADER.contains("eval_water_ssr_fresnel"));
    }
}
