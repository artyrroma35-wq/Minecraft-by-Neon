//! Port of `src/game/graphicsMath.ts`.
//!
//! Pure deterministic PBR Sobel normal generation, voxel vertex shading & skylight/foliage
//! tinting, sky/Nether Rayleigh-Mie atmosphere palettes, Beer-Lambert spectral water
//! transmittance, Snell's Window, Schlick Fresnel, and collision-free 32-bit chunk keys.

/// Linear RGB triplet.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RgbTuple {
    pub r: f64,
    pub g: f64,
    pub b: f64,
}

impl RgbTuple {
    #[must_use]
    #[inline(always)]
    pub const fn new(r: f64, g: f64, b: f64) -> Self {
        Self { r, g, b }
    }
}

/// Complete procedural sky & aerial-perspective atmosphere palette.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SkyAtmospherePalette {
    pub zenith: RgbTuple,
    pub horizon: RgbTuple,
    pub sun_glow: RgbTuple,
    pub fog: RgbTuple,
    pub glow_strength: f64,
}

const CHUNK_OFFSET: i32 = 32_768;

/// Packs signed chunk coordinates `[-32768, 32767]` into a single collision-free `u32` key.
#[must_use]
#[inline(always)]
pub const fn fast_chunk_key(cx: i32, cz: i32) -> u32 {
    let ux = (cx.wrapping_add(CHUNK_OFFSET) as u32) & 0xffff;
    let uz = (cz.wrapping_add(CHUNK_OFFSET) as u32) & 0xffff;
    (ux << 16) | uz
}

/// Packs 4 chunk coordinate pairs simultaneously.
/// Uses `core::simd::Simd` (`portable_simd`) ONLY when compiled with `nightly` feature;
/// otherwise runs zero-overhead pure stable Rust 1.100.1.
#[must_use]
#[inline(always)]
pub fn fast_chunk_key_x4(cx: [i32; 4], cz: [i32; 4]) -> [u32; 4] {
    #[cfg(feature = "nightly")]
    {
        use core::simd::{Simd, num::SimdInt};
        let offset = Simd::splat(CHUNK_OFFSET);
        let mask = Simd::splat(0xffffu32);
        let ux = (Simd::from_array(cx) + offset).cast::<u32>() & mask;
        let uz = (Simd::from_array(cz) + offset).cast::<u32>() & mask;
        ((ux << Simd::splat(16)) | uz).to_array()
    }
    #[cfg(not(feature = "nightly"))]
    {
        [
            fast_chunk_key(cx[0], cz[0]),
            fast_chunk_key(cx[1], cz[1]),
            fast_chunk_key(cx[2], cz[2]),
            fast_chunk_key(cx[3], cz[3]),
        ]
    }
}

/// Computes a tangent-space normal RGB byte triple `[r, g, b]` from 4 adjacent
/// grayscale height samples (`0..=255`) using central finite differences.
#[must_use]
#[inline]
pub fn compute_sobel_normal(h_l: f64, h_r: f64, h_u: f64, h_d: f64, strength: f64) -> [u8; 3] {
    let dx = ((h_l - h_r) / 255.0) * strength;
    let dy = ((h_d - h_u) / 255.0) * strength;
    let dz = 1.0;
    let inv_len = (dx * dx + dy * dy + dz * dz).sqrt().recip();
    let nx = dx * inv_len;
    let ny = dy * inv_len;
    let nz = dz * inv_len;

    let r = ((nx * 0.5 + 0.5) * 255.0).round().clamp(0.0, 255.0) as u8;
    let g = ((ny * 0.5 + 0.5) * 255.0).round().clamp(0.0, 255.0) as u8;
    let b = ((nz * 0.5 + 0.5) * 255.0).round().clamp(128.0, 255.0) as u8;
    [r, g, b]
}

#[inline(always)]
fn hash2_int(x: i32, z: i32) -> f64 {
    let mut n = (x.wrapping_mul(374_761_393).wrapping_add(z.wrapping_mul(668_265_263))) as u32;
    n ^= n >> 13;
    n = n.wrapping_mul(1_274_126_177);
    f64::from(n ^ (n >> 16)) / 4_294_967_296.0
}

/// Zero-allocation voxel vertex tint computation writing `[r, g, b]` directly into `out`.
#[inline(always)]
#[allow(clippy::too_many_arguments)]
pub fn compute_voxel_vertex_tint_into(
    out: &mut [f32; 3],
    face_shade: f64,
    ao: f64,
    is_top: bool,
    is_bottom: bool,
    wx: i32,
    wz: i32,
    is_foliage: bool,
    is_emissive: bool,
    sky_light: i32,
    is_nether: bool,
) {
    if is_emissive {
        out[0] = 1.1;
        out[1] = 1.05;
        out[2] = 0.98;
        return;
    }

    let sky_norm = if sky_light <= 0 {
        0.0
    } else if sky_light >= 15 {
        1.0
    } else {
        f64::from(sky_light) * (1.0 / 15.0)
    };
    let sky_factor = if is_nether {
        0.62 + sky_norm * 0.24
    } else {
        0.36 + sky_norm * sky_norm * 0.64
    };

    let base = face_shade * ao * sky_factor;
    let shadow_cool = (1.0 - ao) * 0.085;
    let warm_top = if is_top { 0.028 * ao * sky_norm } else { 0.0 };
    let cool_bottom = if is_bottom { 0.04 } else { 0.0 };

    let (mut r, mut g, mut b) = if is_nether {
        (
            base * (1.14 + warm_top),
            base * (0.86 - shadow_cool * 0.35),
            base * (0.8 - shadow_cool * 0.45),
        )
    } else {
        (
            base * (1.0 + warm_top - shadow_cool * 0.7 - cool_bottom * 0.8),
            base * (1.0 + warm_top * 0.4 - shadow_cool * 0.15 - cool_bottom * 0.2),
            base * (1.0 - warm_top * 0.7 + shadow_cool * 0.95 + cool_bottom * 0.65),
        )
    };

    if is_foliage {
        let cx = wx >> 2;
        let cz = wz >> 2;
        let patch = (hash2_int(cx, cz) - 0.5) * 0.08;
        let fine = (hash2_int(wx, wz) - 0.5) * 0.03;
        let delta = patch + fine;
        r *= 1.0 + delta * 0.95;
        g *= 1.0 + delta * 0.55;
        b *= 1.0 - delta * 0.65;
    }

    out[0] = r.clamp(0.14, 1.2) as f32;
    out[1] = g.clamp(0.14, 1.2) as f32;
    out[2] = b.clamp(0.14, 1.2) as f32;
}

/// Computes warm-sun / cool-shadow directional voxel vertex tinting.
#[must_use]
#[inline]
#[allow(clippy::too_many_arguments)]
pub fn compute_voxel_vertex_tint(
    face_shade: f64,
    ao: f64,
    is_top: bool,
    is_bottom: bool,
    wx: i32,
    wz: i32,
    is_foliage: bool,
    is_emissive: bool,
    sky_light: i32,
    is_nether: bool,
) -> [f32; 3] {
    let mut out = [0.0f32; 3];
    compute_voxel_vertex_tint_into(
        &mut out,
        face_shade,
        ao,
        is_top,
        is_bottom,
        wx,
        wz,
        is_foliage,
        is_emissive,
        sky_light,
        is_nether,
    );
    out
}

#[inline(always)]
fn lerp_num(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}

#[inline(always)]
fn lerp_rgb(a: RgbTuple, b: RgbTuple, t: f64) -> RgbTuple {
    let c = t.clamp(0.0, 1.0);
    RgbTuple {
        r: lerp_num(a.r, b.r, c),
        g: lerp_num(a.g, b.g, c),
        b: lerp_num(a.b, b.b, c),
    }
}

const ZENITH_DAY: RgbTuple = RgbTuple::new(0.072, 0.185, 0.625);
const HORIZON_DAY: RgbTuple = RgbTuple::new(0.355, 0.585, 0.935);
const ZENITH_SUNSET: RgbTuple = RgbTuple::new(0.052, 0.195, 0.278);
const HORIZON_SUNSET: RgbTuple = RgbTuple::new(0.855, 0.195, 0.042);
const ZENITH_NIGHT: RgbTuple = RgbTuple::new(0.001, 0.002, 0.006);
const HORIZON_NIGHT: RgbTuple = RgbTuple::new(0.005, 0.010, 0.026);
const RAIN_ZENITH: RgbTuple = RgbTuple::new(0.070, 0.082, 0.132);
const RAIN_HORIZON: RgbTuple = RgbTuple::new(0.162, 0.182, 0.260);
const SNOW_ZENITH: RgbTuple = RgbTuple::new(0.140, 0.172, 0.238);
const SNOW_HORIZON: RgbTuple = RgbTuple::new(0.245, 0.285, 0.375);
const DRY_RAIN_ZENITH: RgbTuple = RgbTuple::new(0.150, 0.335, 0.320);
const DRY_RAIN_HORIZON: RgbTuple = RgbTuple::new(0.455, 0.435, 0.335);
const DRY_RAIN_GLOW: RgbTuple = RgbTuple::new(0.68, 0.44, 0.24);
const SUN_GLOW_DAY: RgbTuple = RgbTuple::new(1.0, 0.90, 0.64);
const SUN_GLOW_SUNSET: RgbTuple = RgbTuple::new(1.0, 0.30, 0.038);

/// Computes Rayleigh/Mie zenith, horizon, sun-glow, and fog colors across day, sunset,
/// night, rain, snowfall, and arid dry-rain conditions.
#[must_use]
pub fn compute_sky_atmosphere(
    sun_sin: f64,
    weather_blend: f64,
    snow_mood_blend: f64,
    dry_rain_blend: f64,
) -> SkyAtmospherePalette {
    let daylight = ((sun_sin + 0.18) / 0.58).clamp(0.0, 1.0);
    let tw = (sun_sin - 0.04) * 3.4;
    let twilight = (-(tw * tw)).exp();
    let weather = weather_blend.clamp(0.0, 1.0);
    let snow = snow_mood_blend.clamp(0.0, 1.0);
    let dry_rain = dry_rain_blend.clamp(0.0, 1.0);
    let clear_factor = 1.0 - weather;

    let mut zenith = lerp_rgb(ZENITH_NIGHT, ZENITH_DAY, daylight);
    let mut horizon = lerp_rgb(HORIZON_NIGHT, HORIZON_DAY, daylight);

    let twilight_weight = twilight * 0.92 * (0.28 + 0.72 * clear_factor);
    zenith = lerp_rgb(zenith, ZENITH_SUNSET, twilight_weight * 0.84);
    horizon = lerp_rgb(horizon, HORIZON_SUNSET, twilight_weight);

    if weather > 0.001 {
        let mut w_zenith = lerp_rgb(RAIN_ZENITH, SNOW_ZENITH, snow);
        let mut w_horizon = lerp_rgb(RAIN_HORIZON, SNOW_HORIZON, snow);
        if dry_rain > 0.001 {
            w_zenith = lerp_rgb(w_zenith, DRY_RAIN_ZENITH, dry_rain);
            w_horizon = lerp_rgb(w_horizon, DRY_RAIN_HORIZON, dry_rain);
        }
        let day_scale = 0.14 + daylight * 0.86;
        let scaled_w_zenith = RgbTuple::new(
            w_zenith.r * day_scale,
            w_zenith.g * day_scale,
            w_zenith.b * day_scale,
        );
        let scaled_w_horizon = RgbTuple::new(
            w_horizon.r * day_scale,
            w_horizon.g * day_scale,
            w_horizon.b * day_scale,
        );
        let w_amt = (weather * (0.64 + daylight * 0.30)).min(1.0);
        zenith = lerp_rgb(zenith, scaled_w_zenith, w_amt);
        horizon = lerp_rgb(horizon, scaled_w_horizon, w_amt);
    }

    let mut sun_glow = lerp_rgb(SUN_GLOW_DAY, SUN_GLOW_SUNSET, twilight);
    if dry_rain > 0.001 && weather > 0.001 {
        sun_glow = lerp_rgb(sun_glow, DRY_RAIN_GLOW, dry_rain * weather * 0.75);
    }
    let glow_strength =
        ((0.32 + twilight * 0.64) * daylight * (clear_factor + dry_rain * weather * 0.35)).max(0.0);

    let fog = lerp_rgb(horizon, zenith, 0.14);

    SkyAtmospherePalette {
        zenith,
        horizon,
        sun_glow,
        fog,
        glow_strength,
    }
}

/// Computes biome-specific Nether underworld atmosphere palettes.
#[must_use]
pub fn compute_nether_atmosphere(biome: Option<&str>) -> SkyAtmospherePalette {
    if biome == Some("Soul Valley") {
        return SkyAtmospherePalette {
            zenith: RgbTuple::new(0.045, 0.145, 0.165),
            horizon: RgbTuple::new(0.118, 0.295, 0.305),
            sun_glow: RgbTuple::new(0.42, 0.88, 0.94),
            fog: RgbTuple::new(0.105, 0.275, 0.285),
            glow_strength: 0.22,
        };
    }
    SkyAtmospherePalette {
        zenith: RgbTuple::new(0.13, 0.028, 0.032),
        horizon: RgbTuple::new(0.34, 0.075, 0.055),
        sun_glow: RgbTuple::new(0.96, 0.34, 0.11),
        fog: RgbTuple::new(0.27, 0.058, 0.048),
        glow_strength: 0.18,
    }
}

/// Physical Beer-Lambert spectral depth transmittance for water.
#[must_use]
#[inline(always)]
pub fn compute_beer_lambert_transmittance(depth_meters: f64) -> RgbTuple {
    let d = depth_meters.max(0.0);
    RgbTuple {
        r: (-d * 0.35).exp(),
        g: (-d * 0.14).exp(),
        b: (-d * 0.08).exp(),
    }
}

/// Computes Snell's Window refraction factor for underwater upward viewing.
#[must_use]
#[inline(always)]
pub fn compute_snells_window_factor(cos_theta: f64) -> f64 {
    const EDGE0: f64 = 0.61;
    const EDGE1: f64 = 0.71;
    let t = ((cos_theta - EDGE0) / (EDGE1 - EDGE0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Physical Schlick Fresnel reflectance for dielectric water surface (`f0 = 0.02` default).
#[must_use]
#[inline(always)]
pub fn compute_water_schlick_fresnel(cos_theta: f64, f0: f64) -> f64 {
    let c = cos_theta.clamp(0.0, 1.0);
    let inv = 1.0 - c;
    let inv5 = inv * inv * inv * inv * inv;
    f0 + (1.0 - f0) * inv5
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fast_chunk_key_is_collision_free_across_signs() {
        assert_ne!(fast_chunk_key(-1, 0), fast_chunk_key(1, 0));
        assert_ne!(fast_chunk_key(0, -1), fast_chunk_key(0, 1));
        assert_eq!(fast_chunk_key(-32_768, -32_768), 0);
        assert_eq!(fast_chunk_key(32_767, 32_767), u32::MAX);

        let batch = fast_chunk_key_x4([-32_768, -1, 0, 32_767], [-32_768, 5, -7, 32_767]);
        assert_eq!(
            batch,
            [
                fast_chunk_key(-32_768, -32_768),
                fast_chunk_key(-1, 5),
                fast_chunk_key(0, -7),
                fast_chunk_key(32_767, 32_767),
            ]
        );
    }

    #[test]
    fn sobel_flat_normal_points_straight_up() {
        assert_eq!(compute_sobel_normal(128.0, 128.0, 128.0, 128.0, 2.6), [128, 128, 255]);
    }

    #[test]
    fn voxel_vertex_tint_handles_emissive_caves_and_nether() {
        assert_eq!(
            compute_voxel_vertex_tint(0.8, 0.7, true, false, 0, 0, false, true, 0, false),
            [1.1, 1.05, 0.98]
        );
        let sunlit = compute_voxel_vertex_tint(1.0, 1.0, true, false, 10, 10, false, false, 15, false);
        let cave = compute_voxel_vertex_tint(1.0, 1.0, true, false, 10, 10, false, false, 0, false);
        assert!(sunlit[0] > cave[0] * 2.0);

        let nether = compute_voxel_vertex_tint(1.0, 1.0, true, false, 0, 0, false, false, 10, true);
        assert!(nether[0] > nether[2]);
    }

    #[test]
    fn optics_and_atmospheres_obey_physical_invariants() {
        let day = compute_sky_atmosphere(0.9, 0.0, 0.0, 0.0);
        let night = compute_sky_atmosphere(-0.6, 0.0, 0.0, 0.0);
        assert!(day.zenith.b > night.zenith.b * 50.0);

        let soul = compute_nether_atmosphere(Some("Soul Valley"));
        let wastes = compute_nether_atmosphere(Some("Nether Wastes"));
        assert!(soul.fog.b > wastes.fog.b);
        assert!(wastes.fog.r > soul.fog.r);

        let shallow = compute_beer_lambert_transmittance(1.0);
        let deep = compute_beer_lambert_transmittance(10.0);
        assert!(shallow.b > shallow.r);
        assert!(deep.b > deep.r);
        assert!(shallow.r > deep.r);

        assert_eq!(compute_snells_window_factor(0.5), 0.0);
        assert_eq!(compute_snells_window_factor(0.8), 1.0);
        assert!((compute_water_schlick_fresnel(1.0, 0.02) - 0.02).abs() < 1e-12);
        assert!((compute_water_schlick_fresnel(0.0, 0.02) - 1.0).abs() < 1e-12);
    }
}
