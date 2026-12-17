//! Pure Rust Vibrant Visuals PBR/TSL terrain material uniform bundle & optical evaluators:
//! Beer-Lambert RGB water/submerged absorption, Schlick Fresnel (F0=0.02),
//! Snell's Window critical cone (48.6 deg), wind sway phase, and rain wetness calibration.
//! Ported 1:1 from `src/engine/systems/terrainMaterials.ts`.

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TerrainShaderUniforms {
    pub water_time: f32,
    pub sway_enabled: f32,
    pub caustics_intensity: f32,
    pub water_level: f32,
    pub underwater: f32,
    pub shader_pack: f32,
    pub vibrant_strength: f32,
    pub v2_strength: f32,
    pub pom_depth: f32,
    pub sky_bounce: f32,
    pub aerial_scatter: f32,
    pub pixel_specular: f32,
    pub water_reflection: f32,
    pub sky_zenith_color: [f32; 3],
    pub sky_horizon_color: [f32; 3],
    pub sun_glow_color: [f32; 3],
    pub wetness: f32,
    pub sun_dir: [f32; 3],
}

impl Default for TerrainShaderUniforms {
    fn default() -> Self {
        Self {
            water_time: 0.0,
            sway_enabled: 1.0,
            caustics_intensity: 0.65,
            water_level: 20.0,
            underwater: 0.0,
            shader_pack: 1.0,
            vibrant_strength: 1.0,
            v2_strength: 1.0,
            pom_depth: 0.032,
            sky_bounce: 1.0,
            aerial_scatter: 0.85,
            pixel_specular: 0.9,
            water_reflection: 0.85,
            sky_zenith_color: [0.22, 0.48, 0.88],
            sky_horizon_color: [0.68, 0.84, 0.96],
            sun_glow_color: [1.0, 0.88, 0.65],
            wetness: 0.0,
            sun_dir: [0.4, 0.85, 0.34],
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MaterialPipelineConfig {
    pub name: &'static str,
    pub alpha_test: f32,
    pub transparent: bool,
    pub depth_write: bool,
    pub double_sided: bool,
    pub base_roughness: f32,
    pub base_metalness: f32,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TerrainMaterialBundle {
    pub opaque: MaterialPipelineConfig,
    pub cutout: MaterialPipelineConfig,
    pub water: MaterialPipelineConfig,
    pub drop_block_opaque: MaterialPipelineConfig,
    pub drop_block_cutout: MaterialPipelineConfig,
}

#[must_use]
pub const fn create_terrain_material_bundle() -> TerrainMaterialBundle {
    TerrainMaterialBundle {
        opaque: MaterialPipelineConfig {
            name: "terrain_opaque_pbr_pom",
            alpha_test: 0.0,
            transparent: false,
            depth_write: true,
            double_sided: false,
            base_roughness: 1.0,
            base_metalness: 1.0,
        },
        cutout: MaterialPipelineConfig {
            name: "terrain_cutout_foliage_sss",
            alpha_test: 0.45,
            transparent: false,
            depth_write: true,
            double_sided: true,
            base_roughness: 1.0,
            base_metalness: 1.0,
        },
        water: MaterialPipelineConfig {
            name: "terrain_water_fresnel_beer",
            alpha_test: 0.0,
            transparent: true,
            depth_write: false,
            double_sided: true,
            base_roughness: 0.08,
            base_metalness: 0.08,
        },
        drop_block_opaque: MaterialPipelineConfig {
            name: "drop_block_opaque",
            alpha_test: 0.0,
            transparent: false,
            depth_write: true,
            double_sided: false,
            base_roughness: 1.0,
            base_metalness: 1.0,
        },
        drop_block_cutout: MaterialPipelineConfig {
            name: "drop_block_cutout",
            alpha_test: 0.45,
            transparent: true,
            depth_write: true,
            double_sided: false,
            base_roughness: 1.0,
            base_metalness: 1.0,
        },
    }
}

/// Physical Beer-Lambert water transmittance `(R=0.35, G=0.14, B=0.08)` per optical meter.
#[must_use]
#[inline]
pub fn evaluate_beer_lambert_water(optical_depth_m: f32) -> [f32; 3] {
    let d = optical_depth_m.clamp(0.25, 7.5);
    [(-0.35 * d).exp(), (-0.14 * d).exp(), (-0.08 * d).exp()]
}

/// Physical Schlick Fresnel (`F0 = 0.02`) for air-water interface.
#[must_use]
#[inline]
pub fn evaluate_water_fresnel(n_dot_v: f32) -> f32 {
    let cos_t = n_dot_v.clamp(0.0, 1.0);
    0.02 + 0.98 * (1.0 - cos_t).powi(5)
}

/// Evaluates underwater Snell's Window transmittance mask (48.6° critical angle, cos ≈ 0.661).
#[must_use]
#[inline]
pub fn evaluate_snell_window_mask(cos_angle: f32) -> f32 {
    let t = ((cos_angle.clamp(0.0, 1.0) - 0.58) / (0.70 - 0.58)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Generates a 32x32 soft radial contact shadow RGBA8 texture for dropped items.
#[must_use]
pub fn generate_drop_shadow_rgba() -> Vec<u8> {
    let mut out = vec![0u8; 32 * 32 * 4];
    for y in 0..32usize {
        for x in 0..32usize {
            let dx = x as f32 - 16.0;
            let dy = y as f32 - 16.0;
            let dist = dx.hypot(dy);
            let t = ((dist - 2.0) / 13.0).clamp(0.0, 1.0);
            let alpha = ((1.0 - t) * 0.42 * 255.0).round() as u8;
            let idx = (y * 32 + x) * 4;
            out[idx + 3] = alpha;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_physical_water_optics_and_materials() {
        let bundle = create_terrain_material_bundle();
        assert!(bundle.water.transparent);
        assert!(!bundle.water.depth_write);
        let trans = evaluate_beer_lambert_water(3.0);
        assert!(trans[0] < trans[1] && trans[1] < trans[2]);
        assert!((evaluate_water_fresnel(1.0) - 0.02).abs() < 1e-6);
        assert!(evaluate_snell_window_mask(0.8) > 0.99);
        assert!(evaluate_snell_window_mask(0.4) < 0.01);
        assert_eq!(generate_drop_shadow_rgba().len(), 32 * 32 * 4);
    }
}
