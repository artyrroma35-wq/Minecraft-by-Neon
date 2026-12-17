//! Port of `src/game/shaderPack.ts`.
//!
//! Calibrated BSL, Vibrant Visuals, Neo 2.0, and Graphics V2 Ultra PBR/POM shader
//! parameter solver, volumetric God Ray camera alignment, and living biome atmosphere
//! particle simulation (fireflies, Nether embers, Soul Valley ash, End spores, underwater motes).

use crate::distant_horizons::LodBiome;
use crate::waypoint_nav::DimensionId;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShaderMode {
    Off,
    Standard,
    Vibrant,
    Neo,
    V2,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GraphicsQuality {
    UltraLite,
    Low,
    Medium,
    High,
    Ultra,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BiomeAtmosphereKind {
    Fireflies,
    NetherAsh,
    SoulAsh,
    SunMotes,
    EndSpores,
    UnderwaterMotes,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ShaderPackInput {
    pub enabled: bool,
    pub mode: Option<ShaderMode>,
    pub quality: GraphicsQuality,
    pub dimension: DimensionId,
    pub daylight: f64,
    pub twilight: f64,
    pub weather_blend: f64,
    pub underwater: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ShaderPackRuntimeParams {
    pub enabled: bool,
    pub mode: ShaderMode,
    pub vibrant_strength: f64,
    pub neo_strength: f64,
    pub v2_strength: f64,
    pub pom_depth: f64,
    pub bloom_strength: f64,
    pub bloom_threshold: f64,
    pub bloom_radius: f64,
    pub god_rays_base_strength: f64,
    pub god_rays_decay: f64,
    pub god_rays_density: f64,
    pub god_rays_weight: f64,
    pub god_rays_color: [f64; 3],
    pub caustics_intensity: f64,
    pub underwater_grade: f64,
    pub emissive_boost: f64,
    pub sun_disk_hdr_scale: f64,
    pub exposure: f64,
    pub warmth_tint: [f64; 3],
    pub vibrance: f64,
    pub contrast: f64,
    pub clarity_strength: f64,
    pub aerial_scatter: f64,
    pub sky_bounce_strength: f64,
    pub pixel_specular_strength: f64,
    pub water_reflection_strength: f64,
    pub shadow_tint: [f64; 3],
    pub highlight_tint: [f64; 3],
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GodRayAlignmentResult {
    pub alignment: f64,
    pub strength: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AtmosphereParticle {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub phase: f64,
    pub speed: f64,
    pub size: f64,
    pub variant: f64,
    pub r: f64,
    pub g: f64,
    pub b: f64,
    pub alpha: f64,
}

#[must_use]
#[inline(always)]
pub const fn cycle_shader_mode(current: ShaderMode) -> ShaderMode {
    match current {
        ShaderMode::Off => ShaderMode::Standard,
        ShaderMode::Standard => ShaderMode::Vibrant,
        ShaderMode::Vibrant => ShaderMode::Neo,
        ShaderMode::Neo => ShaderMode::V2,
        ShaderMode::V2 => ShaderMode::Off,
    }
}

#[inline(always)]
const fn quality_bloom_scale(q: GraphicsQuality) -> f64 {
    match q {
        GraphicsQuality::UltraLite => 0.0,
        GraphicsQuality::Low => 0.72,
        GraphicsQuality::Medium => 0.88,
        GraphicsQuality::High => 1.0,
        GraphicsQuality::Ultra => 1.16,
    }
}

#[inline(always)]
fn clamp01(v: f64) -> f64 {
    v.clamp(0.0, 1.0)
}

#[inline(always)]
fn lerp(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}

/// Computes calibrated BSL / Vibrant Visuals / Neo 2.0 / Graphics V2 shader parameters.
#[must_use]
pub fn compute_shader_pack_params(input: ShaderPackInput) -> ShaderPackRuntimeParams {
    let effective_mode = if !input.enabled || input.mode == Some(ShaderMode::Off) {
        ShaderMode::Off
    } else {
        input.mode.unwrap_or(ShaderMode::Standard)
    };

    if effective_mode == ShaderMode::Off {
        return ShaderPackRuntimeParams {
            enabled: false,
            mode: ShaderMode::Off,
            vibrant_strength: 0.0,
            neo_strength: 0.0,
            v2_strength: 0.0,
            pom_depth: 0.0,
            bloom_strength: 0.0,
            bloom_threshold: 1.0,
            bloom_radius: 0.0,
            god_rays_base_strength: 0.0,
            god_rays_decay: 0.94,
            god_rays_density: 0.85,
            god_rays_weight: 0.25,
            god_rays_color: [1.0, 0.92, 0.78],
            caustics_intensity: 0.0,
            underwater_grade: 0.0,
            emissive_boost: 1.15,
            sun_disk_hdr_scale: 1.0,
            exposure: 1.08,
            warmth_tint: [1.0, 1.0, 1.0],
            vibrance: 0.0,
            contrast: 1.0,
            clarity_strength: 0.0,
            aerial_scatter: 0.0,
            sky_bounce_strength: 0.0,
            pixel_specular_strength: 0.0,
            water_reflection_strength: 0.0,
            shadow_tint: [1.0, 1.0, 1.0],
            highlight_tint: [1.0, 1.0, 1.0],
        };
    }

    let is_v2 = effective_mode == ShaderMode::V2;
    let is_neo = effective_mode == ShaderMode::Neo || is_v2;
    let is_vibrant = effective_mode == ShaderMode::Vibrant || is_neo;
    let vibrant_strength = if is_vibrant { 1.0 } else { 0.0 };
    let neo_strength = if is_neo { 1.0 } else { 0.0 };
    let v2_strength = if is_v2 { 1.0 } else { 0.0 };
    let pom_depth = if is_v2 {
        match input.quality {
            GraphicsQuality::UltraLite => 0.0,
            GraphicsQuality::Low => 0.018,
            _ => 0.036,
        }
    } else if is_neo {
        0.014
    } else {
        0.0
    };

    let daylight = clamp01(input.daylight);
    let twilight = clamp01(input.twilight);
    let weather = clamp01(input.weather_blend);
    let q_scale = quality_bloom_scale(input.quality);

    if input.dimension == DimensionId::Nether {
        return ShaderPackRuntimeParams {
            enabled: true,
            mode: effective_mode,
            vibrant_strength,
            neo_strength,
            v2_strength,
            pom_depth,
            bloom_strength: (if is_v2 { 0.86 } else if is_neo { 0.78 } else if is_vibrant { 0.74 } else { 0.62 }) * q_scale,
            bloom_threshold: if is_vibrant { 0.72 } else { 0.78 },
            bloom_radius: if is_vibrant { 0.72 } else { 0.64 },
            god_rays_base_strength: 0.0,
            god_rays_decay: 0.93,
            god_rays_density: 0.8,
            god_rays_weight: 0.25,
            god_rays_color: [1.0, 0.45, 0.16],
            caustics_intensity: 0.0,
            underwater_grade: 0.0,
            emissive_boost: if is_vibrant { 2.45 } else { 2.15 },
            sun_disk_hdr_scale: 1.0,
            exposure: if is_vibrant { 1.08 } else { 1.06 },
            warmth_tint: if is_vibrant { [1.08, 0.94, 0.87] } else { [1.05, 0.96, 0.9] },
            vibrance: if is_vibrant { 0.26 } else { 0.06 },
            contrast: if is_vibrant { 1.09 } else { 1.02 },
            clarity_strength: if is_vibrant { 0.22 } else { 0.0 },
            aerial_scatter: if is_vibrant { 0.52 } else { 0.12 },
            sky_bounce_strength: if is_vibrant { 0.28 } else { 0.08 },
            pixel_specular_strength: if is_vibrant { 0.82 } else { 0.22 },
            water_reflection_strength: if is_vibrant { 0.75 } else { 0.25 },
            shadow_tint: if is_vibrant { [1.04, 0.88, 0.94] } else { [1.0, 1.0, 1.0] },
            highlight_tint: if is_vibrant { [1.14, 0.96, 0.84] } else { [1.0, 1.0, 1.0] },
        };
    }

    if input.dimension == DimensionId::TheEnd {
        return ShaderPackRuntimeParams {
            enabled: true,
            mode: effective_mode,
            vibrant_strength,
            neo_strength,
            v2_strength,
            pom_depth,
            bloom_strength: (if is_v2 { 0.90 } else if is_neo { 0.82 } else if is_vibrant { 0.78 } else { 0.66 }) * q_scale,
            bloom_threshold: if is_vibrant { 0.70 } else { 0.76 },
            bloom_radius: if is_v2 { 0.78 } else if is_vibrant { 0.74 } else { 0.68 },
            god_rays_base_strength: 0.0,
            god_rays_decay: 0.93,
            god_rays_density: 0.8,
            god_rays_weight: 0.25,
            god_rays_color: [0.76, 0.46, 1.0],
            caustics_intensity: 0.0,
            underwater_grade: 0.0,
            emissive_boost: if is_v2 { 2.75 } else if is_vibrant { 2.5 } else { 2.2 },
            sun_disk_hdr_scale: 1.0,
            exposure: if is_vibrant { 1.1 } else { 1.08 },
            warmth_tint: if is_vibrant { [0.98, 0.94, 1.09] } else { [0.98, 0.96, 1.05] },
            vibrance: if is_v2 { 0.34 } else if is_vibrant { 0.28 } else { 0.06 },
            contrast: if is_v2 { 1.12 } else if is_vibrant { 1.09 } else { 1.02 },
            clarity_strength: if is_v2 { 0.30 } else if is_vibrant { 0.22 } else { 0.0 },
            aerial_scatter: if is_v2 { 0.58 } else if is_vibrant { 0.48 } else { 0.12 },
            sky_bounce_strength: if is_v2 { 0.42 } else if is_vibrant { 0.34 } else { 0.08 },
            pixel_specular_strength: if is_v2 { 0.95 } else if is_vibrant { 0.85 } else { 0.22 },
            water_reflection_strength: if is_v2 { 0.88 } else if is_vibrant { 0.8 } else { 0.25 },
            shadow_tint: if is_vibrant { [0.94, 0.9, 1.12] } else { [1.0, 1.0, 1.0] },
            highlight_tint: if is_vibrant { [1.08, 0.96, 1.12] } else { [1.0, 1.0, 1.0] },
        };
    }

    let night_factor = clamp01(1.0 - daylight * 1.45);
    let clear_sky = 1.0 - weather * 0.82;
    let base_bloom = if is_v2 {
        lerp(0.22, 0.54, night_factor) + twilight * 0.12
    } else if is_vibrant {
        lerp(0.18, 0.48, night_factor) + twilight * 0.08
    } else {
        lerp(0.20, 0.46, night_factor) + twilight * 0.06
    };
    let bloom_threshold = if is_v2 {
        lerp(1.52, 0.92, night_factor)
    } else if is_vibrant {
        lerp(1.56, 0.98, night_factor)
    } else {
        lerp(1.44, 0.92, night_factor)
    };
    let max_nt = night_factor.max(twilight);
    let bloom_radius = if is_v2 {
        lerp(0.58, 0.76, max_nt)
    } else if is_vibrant {
        lerp(0.52, 0.68, max_nt)
    } else {
        lerp(0.50, 0.64, max_nt)
    };

    let god_rays_base = if input.underwater {
        0.0
    } else {
        (twilight * (if is_v2 { 0.94 } else if is_vibrant { 0.82 } else { 0.74 })
            + daylight * (1.0 - twilight) * (if is_v2 { 0.34 } else if is_vibrant { 0.24 } else { 0.22 }))
            * clear_sky
    };

    let god_rays_color = if is_v2 {
        [1.0, lerp(0.89, 0.54, twilight), lerp(0.62, 0.18, twilight)]
    } else if is_vibrant {
        [1.0, lerp(0.90, 0.58, twilight), lerp(0.68, 0.22, twilight)]
    } else {
        [1.0, lerp(0.92, 0.66, twilight), lerp(0.76, 0.32, twilight)]
    };

    let sun_water_light = (daylight * 0.88 + twilight * 0.38).max(0.24) * (1.0 - weather * 0.42);
    let caustics_base = if input.underwater {
        clamp01(
            (if is_v2 || is_vibrant { 1.0 } else { 0.95 }) * sun_water_light
                + if is_v2 { 0.34 } else if is_vibrant { 0.28 } else { 0.22 },
        )
    } else {
        clamp01((if is_v2 { 0.96 } else if is_vibrant { 0.84 } else { 0.68 }) * sun_water_light)
    };

    let warmth_tint = if input.underwater {
        if is_vibrant { [0.76, 1.05, 1.16] } else { [0.84, 1.02, 1.1] }
    } else {
        [
            1.0 + twilight * (if is_v2 { 0.12 } else if is_vibrant { 0.10 } else { 0.07 }) - night_factor * 0.04,
            1.0 + twilight * (if is_v2 { 0.025 } else if is_vibrant { 0.02 } else { 0.01 }) - night_factor * 0.01,
            1.0 - twilight * (if is_v2 { 0.095 } else if is_vibrant { 0.08 } else { 0.06 })
                + night_factor * (if is_v2 { 0.10 } else if is_vibrant { 0.08 } else { 0.06 }),
        ]
    };

    let shadow_tint = if is_vibrant {
        if input.underwater {
            [0.74, 0.96, 1.14]
        } else {
            [
                lerp(if is_v2 { 0.88 } else { 0.90 }, 0.84, night_factor) + twilight * 0.08,
                lerp(if is_v2 { 0.95 } else { 0.96 }, 0.92, night_factor) - twilight * 0.03,
                lerp(if is_v2 { 1.14 } else { 1.10 }, 1.18, night_factor) - twilight * 0.03,
            ]
        }
    } else {
        [1.0, 1.0, 1.0]
    };

    let highlight_tint = if is_vibrant {
        if input.underwater {
            [0.88, 1.08, 1.14]
        } else {
            [
                lerp(if is_v2 { 1.09 } else { 1.06 }, 0.96, night_factor) + twilight * 0.12,
                lerp(if is_v2 { 1.03 } else { 1.02 }, 0.99, night_factor) - twilight * 0.03,
                lerp(if is_v2 { 0.91 } else { 0.93 }, 1.08, night_factor) - twilight * 0.12,
            ]
        }
    } else {
        [1.0, 1.0, 1.0]
    };

    ShaderPackRuntimeParams {
        enabled: true,
        mode: effective_mode,
        vibrant_strength,
        neo_strength,
        v2_strength,
        pom_depth,
        bloom_strength: base_bloom * (if is_v2 { 1.14 } else if is_neo { 1.06 } else { 1.0 }) * q_scale,
        bloom_threshold: if is_v2 {
            bloom_threshold
        } else if is_neo {
            bloom_threshold.max(lerp(1.52, 0.94, night_factor))
        } else {
            bloom_threshold
        },
        bloom_radius: if is_v2 { bloom_radius } else if is_neo { bloom_radius + 0.04 } else { bloom_radius },
        god_rays_base_strength: if is_v2 {
            (god_rays_base * 1.24).min(1.0)
        } else if is_neo {
            (god_rays_base * 1.15).min(0.95)
        } else {
            god_rays_base
        },
        god_rays_decay: lerp(0.944, 0.962, twilight),
        god_rays_density: lerp(0.88, 0.95, twilight),
        god_rays_weight: lerp(
            if is_v2 { 0.28 } else if is_vibrant { 0.24 } else { 0.22 },
            if is_v2 { 0.38 } else if is_vibrant { 0.34 } else { 0.30 },
            twilight,
        ),
        god_rays_color,
        caustics_intensity: if is_v2 {
            (caustics_base * 1.14).min(1.0)
        } else if is_neo {
            (caustics_base * 1.08).min(1.0)
        } else {
            caustics_base
        },
        underwater_grade: if input.underwater { 1.0 } else { 0.0 },
        emissive_boost: if is_v2 {
            lerp(2.45, 3.0, night_factor)
        } else if is_neo {
            lerp(2.25, 2.75, night_factor)
        } else if is_vibrant {
            lerp(2.1, 2.55, night_factor)
        } else {
            lerp(1.9, 2.25, night_factor)
        },
        sun_disk_hdr_scale: if is_v2 {
            lerp(2.7, 3.3, twilight)
        } else if is_neo {
            lerp(2.45, 3.0, twilight)
        } else if is_vibrant {
            lerp(2.35, 2.85, twilight)
        } else {
            lerp(2.25, 2.75, twilight)
        },
        exposure: if input.underwater {
            if is_vibrant { 1.0 } else { 0.98 }
        } else if is_v2 {
            lerp(0.99, 0.97, night_factor)
        } else if is_vibrant {
            lerp(0.98, 0.96, night_factor)
        } else {
            lerp(1.0, 0.98, night_factor)
        },
        warmth_tint,
        vibrance: if is_v2 {
            if input.underwater { 0.18 } else { lerp(0.14, 0.08, weather) }
        } else if is_neo {
            if input.underwater { 0.16 } else { lerp(0.12, 0.06, weather) }
        } else if is_vibrant {
            if input.underwater { 0.14 } else { lerp(0.10, 0.05, weather) }
        } else {
            0.04
        },
        contrast: if is_v2 {
            lerp(1.06, 1.03, weather)
        } else if is_neo {
            lerp(1.05, 1.02, weather)
        } else if is_vibrant {
            lerp(1.04, 1.02, weather)
        } else {
            1.01
        },
        clarity_strength: if is_v2 { 0.24 } else if is_neo { 0.20 } else if is_vibrant { 0.16 } else { 0.0 },
        aerial_scatter: if is_v2 {
            lerp(0.68, 0.46, night_factor) * (1.0 - weather * 0.24)
        } else if is_neo {
            lerp(0.54, 0.40, night_factor) * (1.0 - weather * 0.28)
        } else if is_vibrant {
            lerp(0.46, 0.34, night_factor) * (1.0 - weather * 0.3)
        } else {
            0.12
        },
        sky_bounce_strength: if is_v2 {
            lerp(0.62, 0.40, night_factor)
        } else if is_neo {
            lerp(0.50, 0.34, night_factor)
        } else if is_vibrant {
            lerp(0.44, 0.28, night_factor)
        } else {
            0.12
        },
        pixel_specular_strength: if is_v2 {
            lerp(1.05, 0.64, night_factor)
        } else if is_neo {
            lerp(0.94, 0.58, night_factor)
        } else if is_vibrant {
            lerp(0.88, 0.52, night_factor)
        } else {
            0.22
        },
        water_reflection_strength: if is_v2 {
            lerp(0.98, 0.78, weather)
        } else if is_neo {
            lerp(0.96, 0.74, weather)
        } else if is_vibrant {
            lerp(0.92, 0.68, weather)
        } else {
            0.28
        },
        shadow_tint,
        highlight_tint,
    }
}

#[must_use]
pub fn compute_god_ray_alignment(
    cam_forward: [f64; 3],
    sun_dir: [f64; 3],
    base_strength: f64,
) -> GodRayAlignmentResult {
    if base_strength <= 0.001 {
        return GodRayAlignmentResult {
            alignment: 0.0,
            strength: 0.0,
        };
    }
    let f_len = (cam_forward[0] * cam_forward[0]
        + cam_forward[1] * cam_forward[1]
        + cam_forward[2] * cam_forward[2])
        .sqrt();
    let s_len = (sun_dir[0] * sun_dir[0] + sun_dir[1] * sun_dir[1] + sun_dir[2] * sun_dir[2]).sqrt();
    let denom = (if f_len == 0.0 { 1.0 } else { f_len }) * (if s_len == 0.0 { 1.0 } else { s_len });
    let dot = (cam_forward[0] * sun_dir[0]
        + cam_forward[1] * sun_dir[1]
        + cam_forward[2] * sun_dir[2])
        / denom;
    let raw = clamp01((dot - 0.05) / 0.95);
    let alignment = raw * raw * (3.0 - 2.0 * raw);
    let strength = if dot > 0.0 {
        clamp01(base_strength * (0.2 + 0.8 * alignment))
    } else {
        0.0
    };
    GodRayAlignmentResult { alignment, strength }
}

#[must_use]
pub fn select_biome_atmosphere(
    dimension: DimensionId,
    biome: LodBiome,
    daylight: f64,
    weather_blend: f64,
    underwater: bool,
) -> BiomeAtmosphereKind {
    match dimension {
        DimensionId::Nether => {
            if biome == LodBiome::SoulValley {
                BiomeAtmosphereKind::SoulAsh
            } else {
                BiomeAtmosphereKind::NetherAsh
            }
        }
        DimensionId::TheEnd => BiomeAtmosphereKind::EndSpores,
        DimensionId::Overworld => {
            if underwater {
                BiomeAtmosphereKind::UnderwaterMotes
            } else if weather_blend >= 0.65 {
                BiomeAtmosphereKind::None
            } else if daylight < 0.34 && !matches!(biome, LodBiome::Desert | LodBiome::SnowyPeaks) {
                BiomeAtmosphereKind::Fireflies
            } else {
                BiomeAtmosphereKind::None
            }
        }
    }
}

const BOX_HALF_XZ: f64 = 15.0;
const BOX_HALF_Y: f64 = 7.5;

#[inline(always)]
fn wrap_coord(val: f64, anchor: f64, half_span: f64) -> f64 {
    let span = half_span * 2.0;
    let mut d = val - anchor;
    if d > half_span {
        d -= ((d - half_span) / span).ceil() * span;
    } else if d < -half_span {
        d += ((-half_span - d) / span).ceil() * span;
    }
    anchor + d
}

#[must_use]
pub fn create_atmosphere_particle_pool<R: FnMut() -> f64>(
    count: usize,
    anchor: [f64; 3],
    mut rng: R,
) -> Vec<AtmosphereParticle> {
    let mut pool = Vec::with_capacity(count);
    for _ in 0..count {
        pool.push(AtmosphereParticle {
            x: anchor[0] + (rng() * 2.0 - 1.0) * BOX_HALF_XZ,
            y: anchor[1] + (rng() * 2.0 - 1.0) * BOX_HALF_Y,
            z: anchor[2] + (rng() * 2.0 - 1.0) * BOX_HALF_XZ,
            vx: (rng() - 0.5) * 0.4,
            vy: (rng() - 0.5) * 0.25,
            vz: (rng() - 0.5) * 0.4,
            phase: rng() * std::f64::consts::TAU,
            speed: 0.65 + rng() * 0.9,
            size: 0.7 + rng() * 0.8,
            variant: rng(),
            r: 1.0,
            g: 1.0,
            b: 1.0,
            alpha: 0.0,
        });
    }
    pool
}

/// Advances living biome atmosphere particles in-place (zero allocations).
pub fn step_atmosphere_particles(
    pool: &mut [AtmosphereParticle],
    dt: f64,
    anchor: [f64; 3],
    kind: BiomeAtmosphereKind,
    twilight: f64,
) {
    let step_dt = dt.clamp(0.0, 0.1);
    let y_center = if kind == BiomeAtmosphereKind::Fireflies {
        anchor[1] + 1.8
    } else {
        anchor[1] + 1.0
    };
    let y_half = if kind == BiomeAtmosphereKind::Fireflies {
        3.0
    } else {
        BOX_HALF_Y
    };
    let xz_half = if kind == BiomeAtmosphereKind::Fireflies {
        12.5
    } else {
        BOX_HALF_XZ
    };

    for p in pool.iter_mut() {
        p.phase += step_dt * p.speed * 2.1;
        match kind {
            BiomeAtmosphereKind::None => {
                p.alpha = (p.alpha - step_dt * 2.5).max(0.0);
                continue;
            }
            BiomeAtmosphereKind::Fireflies => {
                p.vx = (p.phase * 0.9 + p.variant * 6.28).sin() * 0.55;
                p.vy = (p.phase * 1.35 + p.variant * 12.0).sin() * 0.28;
                p.vz = (p.phase * 0.8 + p.variant * 9.42).cos() * 0.55;
                let pulse = 0.16 + 0.84 * (0.5 + 0.5 * (p.phase * 1.55).sin()).powf(1.8);
                if p.variant > 0.48 {
                    p.r = 1.42;
                    p.g = 1.38;
                    p.b = 0.82;
                } else {
                    p.r = 1.18;
                    p.g = 1.44;
                    p.b = 0.62;
                }
                p.alpha = lerp(p.alpha, pulse * 0.9, (step_dt * 6.0).min(1.0));
            }
            BiomeAtmosphereKind::SoulAsh => {
                p.vx = (p.phase * 0.55 + p.variant * 8.0).sin() * 0.42 + 0.18;
                p.vy = -0.18 + (p.phase * 0.85).sin() * 0.14;
                p.vz = (p.phase * 0.52 + p.variant * 5.5).cos() * 0.42;
                let shimmer = 0.65 + 0.35 * (p.phase * 1.9).sin();
                let is_cyan = p.variant > 0.42;
                p.r = (if is_cyan { 0.74 } else { 0.82 }) * shimmer;
                p.g = (if is_cyan { 1.24 } else { 0.96 }) * shimmer;
                p.b = (if is_cyan { 1.32 } else { 1.02 }) * shimmer;
                p.alpha = lerp(p.alpha, 0.74, (step_dt * 5.0).min(1.0));
            }
            BiomeAtmosphereKind::NetherAsh => {
                let is_ember = p.variant > 0.38;
                p.vx = (p.phase * 0.7 + p.variant * 8.0).sin() * 0.65 + 0.25;
                p.vy = if is_ember {
                    0.95 + p.speed * 0.65
                } else {
                    0.32 + p.speed * 0.25
                };
                p.vz = (p.phase * 0.65 + p.variant * 5.0).cos() * 0.65;
                if is_ember {
                    let flicker = 0.65 + 0.35 * (p.phase * 3.1).sin();
                    p.r = 1.85 * flicker;
                    p.g = (0.68 + p.variant * 0.34) * flicker;
                    p.b = 0.16 * flicker;
                    p.alpha = lerp(p.alpha, 0.9, (step_dt * 6.0).min(1.0));
                } else {
                    p.r = 0.58;
                    p.g = 0.46;
                    p.b = 0.42;
                    p.alpha = lerp(p.alpha, 0.54, (step_dt * 5.0).min(1.0));
                }
            }
            BiomeAtmosphereKind::SunMotes => {
                p.vx = (p.phase * 0.42 + p.variant * 6.28).sin() * 0.24 + 0.12;
                p.vy = (p.phase * 0.55 + p.variant * 4.0).cos() * 0.14 + 0.04;
                p.vz = (p.phase * 0.38 + p.variant * 9.0).cos() * 0.24;
                let glint = 0.35 + 0.65 * (0.5 + 0.5 * (p.phase * 1.1).sin()).powi(2);
                p.r = lerp(1.15, 1.48, twilight);
                p.g = lerp(1.06, 1.08, twilight);
                p.b = lerp(0.78, 0.54, twilight);
                p.alpha = lerp(p.alpha, glint * lerp(0.42, 0.68, twilight), (step_dt * 4.0).min(1.0));
            }
            BiomeAtmosphereKind::EndSpores => {
                p.vx = (p.phase * 0.5 + p.variant * 10.0).sin() * 0.35;
                p.vy = (p.phase * 0.65 + p.variant * 7.0).sin() * 0.22 + 0.08;
                p.vz = (p.phase * 0.48 + p.variant * 6.0).cos() * 0.35;
                let shimmer = 0.4 + 0.6 * (0.5 + 0.5 * (p.phase * 1.5).sin());
                let is_cyan = p.variant > 0.72;
                p.r = if is_cyan { 0.52 } else { 1.35 };
                p.g = if is_cyan { 1.35 } else { 0.55 };
                p.b = 1.75;
                p.alpha = lerp(p.alpha, shimmer * 0.85, (step_dt * 5.0).min(1.0));
            }
            BiomeAtmosphereKind::UnderwaterMotes => {
                p.vx = (p.phase * 0.8 + p.variant * 6.0).sin() * 0.2;
                p.vy = 0.25 + p.speed * 0.18;
                p.vz = (p.phase * 0.75 + p.variant * 4.0).cos() * 0.2;
                let sparkle = 0.45 + 0.55 * (0.5 + 0.5 * (p.phase * 1.9).sin());
                p.r = 0.55;
                p.g = 1.15;
                p.b = 1.28;
                p.alpha = lerp(p.alpha, sparkle * 0.68, (step_dt * 5.0).min(1.0));
            }
        }

        p.x = wrap_coord(p.x + p.vx * step_dt, anchor[0], xz_half);
        p.y = wrap_coord(p.y + p.vy * step_dt, y_center, y_half);
        p.z = wrap_coord(p.z + p.vz * step_dt, anchor[2], xz_half);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shader_modes_cycle_and_compute_v2_pom() {
        assert_eq!(cycle_shader_mode(ShaderMode::V2), ShaderMode::Off);
        let p = compute_shader_pack_params(ShaderPackInput {
            enabled: true,
            mode: Some(ShaderMode::V2),
            quality: GraphicsQuality::Ultra,
            dimension: DimensionId::Overworld,
            daylight: 0.9,
            twilight: 0.7,
            weather_blend: 0.0,
            underwater: false,
        });
        assert!(p.enabled && p.v2_strength == 1.0 && p.pom_depth > 0.03);
        let ray = compute_god_ray_alignment([0.0, 0.2, -1.0], [0.0, 0.2, -1.0], p.god_rays_base_strength);
        assert!(ray.strength > 0.5);

        let mut pool = create_atmosphere_particle_pool(16, [0.0, 20.0, 0.0], || 0.5);
        step_atmosphere_particles(&mut pool, 0.016, [0.0, 20.0, 0.0], BiomeAtmosphereKind::Fireflies, 0.5);
        assert!(pool[0].alpha > 0.0);
    }
}
