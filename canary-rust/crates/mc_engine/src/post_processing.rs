//! Pure Rust RenderPipeline post-processing uniform & filmic grading evaluator
//! (Selective HDR Bloom parameters, Mie sun corona, underwater light curtains,
//! filmic split-toning, vibrance, contrast, warmth, vignette, and triangular dithering).
//! Ported 1:1 from `src/engine/postProcessing.ts`.

use mc_math::shader_pack::ShaderPackRuntimeParams;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PostProcessUniforms {
    pub sun_screen_pos: [f32; 2],
    pub vibrant_strength: f32,
    pub v2_strength: f32,
    pub god_rays_strength: f32,
    pub god_rays_color: [f32; 3],
    pub warmth_tint: [f32; 3],
    pub shadow_tint: [f32; 3],
    pub highlight_tint: [f32; 3],
    pub vibrance: f32,
    pub contrast: f32,
    pub underwater: f32,
    pub time: f32,
    pub bloom_strength: f32,
    pub bloom_threshold: f32,
    pub bloom_radius: f32,
}

impl Default for PostProcessUniforms {
    fn default() -> Self {
        Self {
            sun_screen_pos: [0.5, 0.5],
            vibrant_strength: 1.0,
            v2_strength: 1.0,
            god_rays_strength: 0.0,
            god_rays_color: [1.0, 0.78, 0.45],
            warmth_tint: [1.0, 1.0, 1.0],
            shadow_tint: [0.92, 0.96, 1.08],
            highlight_tint: [1.06, 1.02, 0.94],
            vibrance: 0.28,
            contrast: 1.08,
            underwater: 0.0,
            time: 0.0,
            bloom_strength: 0.36,
            bloom_threshold: 1.06,
            bloom_radius: 0.58,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RenderPassStats {
    pub calls: u32,
    pub triangles: u32,
}

#[derive(Debug, Clone)]
pub struct ShaderPostPipeline {
    pub is_software_gl: bool,
    pub pipeline_ready: bool,
    pub pipeline_failed: bool,
    pub enabled: bool,
    pub exposure: f32,
    pub uniforms: PostProcessUniforms,
    last_stats: RenderPassStats,
}

impl ShaderPostPipeline {
    #[must_use]
    pub fn new(is_software_gl: bool) -> Self {
        Self {
            is_software_gl,
            pipeline_ready: false,
            pipeline_failed: false,
            enabled: true,
            exposure: 1.0,
            uniforms: PostProcessUniforms::default(),
            last_stats: RenderPassStats {
                calls: 0,
                triangles: 0,
            },
        }
    }

    pub fn init_pipeline(&mut self) {
        if self.is_software_gl || self.pipeline_ready || self.pipeline_failed {
            return;
        }
        self.pipeline_ready = true;
    }

    pub fn set_enabled(&mut self, enabled: bool) {
        self.enabled = enabled;
    }

    #[must_use]
    pub const fn uses_post_pipeline(&self) -> bool {
        self.enabled && !self.is_software_gl && self.pipeline_ready && !self.pipeline_failed
    }

    pub fn update(
        &mut self,
        params: &ShaderPackRuntimeParams,
        sun_screen_x: f32,
        sun_screen_y: f32,
        god_rays_strength: f32,
        elapsed_time: f32,
    ) {
        self.enabled = params.enabled;
        let next_exp = params.exposure as f32;
        if (next_exp - self.exposure).abs() > 1e-4 {
            self.exposure = next_exp;
        }
        if !params.enabled {
            return;
        }

        self.uniforms.bloom_strength = if params.bloom_strength > 0.002 {
            params.bloom_strength as f32
        } else {
            0.0
        };
        self.uniforms.bloom_threshold = params.bloom_threshold as f32;
        self.uniforms.bloom_radius = params.bloom_radius as f32;
        self.uniforms.sun_screen_pos = [sun_screen_x, sun_screen_y];
        self.uniforms.vibrant_strength = params.vibrant_strength as f32;
        self.uniforms.v2_strength = params.v2_strength as f32;
        self.uniforms.god_rays_strength = god_rays_strength;
        self.uniforms.god_rays_color = [
            params.god_rays_color[0] as f32,
            params.god_rays_color[1] as f32,
            params.god_rays_color[2] as f32,
        ];
        self.uniforms.warmth_tint = [
            params.warmth_tint[0] as f32,
            params.warmth_tint[1] as f32,
            params.warmth_tint[2] as f32,
        ];
        self.uniforms.shadow_tint = [
            params.shadow_tint[0] as f32,
            params.shadow_tint[1] as f32,
            params.shadow_tint[2] as f32,
        ];
        self.uniforms.highlight_tint = [
            params.highlight_tint[0] as f32,
            params.highlight_tint[1] as f32,
            params.highlight_tint[2] as f32,
        ];
        self.uniforms.vibrance = params.vibrance as f32;
        self.uniforms.contrast = params.contrast as f32;
        self.uniforms.underwater = params.underwater_grade as f32;
        self.uniforms.time = elapsed_time;
    }

    pub fn record_render_stats(&mut self, calls: u32, triangles: u32) {
        self.last_stats = RenderPassStats { calls, triangles };
    }

    #[must_use]
    pub const fn last_render_stats(&self) -> RenderPassStats {
        self.last_stats
    }

    pub fn dispose(&mut self) {
        self.pipeline_ready = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_math::shader_pack::{GraphicsQuality, ShaderMode, ShaderPackInput, compute_shader_pack_params};
    use mc_math::waypoint_nav::DimensionId;

    #[test]
    fn updates_uniforms_and_respects_software_gl_bypass() {
        let mut sw = ShaderPostPipeline::new(true);
        sw.init_pipeline();
        assert!(!sw.uses_post_pipeline());

        let mut hw = ShaderPostPipeline::new(false);
        hw.init_pipeline();
        assert!(hw.uses_post_pipeline());
        let params = compute_shader_pack_params(ShaderPackInput {
            enabled: true,
            mode: Some(ShaderMode::Vibrant),
            quality: GraphicsQuality::High,
            dimension: DimensionId::Overworld,
            daylight: 0.9,
            twilight: 0.1,
            weather_blend: 0.0,
            underwater: false,
        });
        hw.update(&params, 0.4, 0.7, 0.5, 12.5);
        assert!((hw.uniforms.sun_screen_pos[0] - 0.4).abs() < 1e-6);
        assert!(hw.uniforms.bloom_strength > 0.0);
    }
}
