//! Port of `src/game/acoustics.ts`.
//!
//! Sound Physics Remastered-style 14-ray 3D voxel acoustic environment prober,
//! line-of-sight wall occlusion + air absorption tracer, deterministic true-stereo
//! Impulse Response synthesizer (extended up to 655.35 kHz for R v1.1 Ultra Canary!),
//! and local world emitter scanner (campfire, water, lava).

use crate::spatial_audio::{SpatialListener, SpatialSource};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AcousticDimension {
    Overworld,
    Nether,
    TheEnd,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AcousticZoneId {
    Outdoor,
    Forest,
    WoodRoom,
    StoneCave,
    DeepCavern,
    Nether,
    End,
    Underwater,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IrPreset {
    Outdoor,
    Room,
    Cave,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct AcousticProfile {
    pub zone: AcousticZoneId,
    pub label_ru: &'static str,
    pub enclosure: f64,
    pub avg_reflect_dist: f64,
    pub stone_ratio: f64,
    pub wood_ratio: f64,
    pub foliage_ratio: f64,
    pub outdoor_reverb_send: f64,
    pub room_reverb_send: f64,
    pub cave_reverb_send: f64,
    pub master_lpf_hz: f64,
    pub cave_ambience_gain: f64,
    pub dimension_drone_gain: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SoundOcclusionResult {
    pub occlusion_factor: f64,
    pub filter_hz: u32,
    pub gain_mul: f64,
    pub barrier_weight: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EmitterPos {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub dist: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct NearbyWorldEmitters {
    pub campfire: Option<EmitterPos>,
    pub water: Option<EmitterPos>,
    pub lava: Option<EmitterPos>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TrueStereoIr {
    pub left: Vec<f32>,
    pub right: Vec<f32>,
    pub length: usize,
}

#[must_use]
pub const fn acoustic_zone_label_ru(zone: AcousticZoneId) -> &'static str {
    match zone {
        AcousticZoneId::Outdoor => "Открытый воздух",
        AcousticZoneId::Forest => "Лесная крона",
        AcousticZoneId::WoodRoom => "Помещение",
        AcousticZoneId::StoneCave => "Каменная пещера",
        AcousticZoneId::DeepCavern => "Глубокий грот",
        AcousticZoneId::Nether => "Незер (эхо)",
        AcousticZoneId::End => "Край (пустота)",
        AcousticZoneId::Underwater => "Под водой",
    }
}

const PROBE_DIRS: [[f64; 3]; 14] = [
    [1.0, 0.0, 0.0],
    [-1.0, 0.0, 0.0],
    [0.0, 0.0, 1.0],
    [0.0, 0.0, -1.0],
    [0.707, 0.0, 0.707],
    [-0.707, 0.0, 0.707],
    [0.707, 0.0, -0.707],
    [-0.707, 0.0, -0.707],
    [0.577, 0.577, 0.577],
    [-0.577, 0.577, 0.577],
    [0.577, 0.577, -0.577],
    [-0.577, 0.577, -0.577],
    [0.0, 1.0, 0.0],
    [0.0, -1.0, 0.0],
];

// BlockId numeric constants matching src/game/blocks.ts
const AIR: u16 = 0;
const WATER: u16 = 9;
const GLASS: u16 = 15;
const LAVA: u16 = 45;
const CAMPFIRE: u16 = 73;

#[inline(always)]
const fn is_wood_material(id: u16) -> bool {
    matches!(id, 5 | 7 | 17 | 20 | 27 | 38 | 39 | 40 | 46 | 48 | 50 | 63 | 77 | 124)
}

#[inline(always)]
const fn is_foliage_material(id: u16) -> bool {
    matches!(id, 6 | 21 | 64 | 79)
}

#[inline(always)]
const fn is_reflective_stone(id: u16) -> bool {
    matches!(
        id,
        3 | 4 | 10 | 11 | 12 | 13 | 14 | 16 | 18 | 30 | 31 | 47 | 49 | 56 | 58 | 59 | 62 | 67
            | 74 | 81 | 83 | 93 | 98 | 100 | 101 | 106 | 113 | 114
    )
}

#[inline(always)]
fn block_acoustic_barrier_weight<S: FnMut(u16) -> bool>(id: u16, is_solid: &mut S) -> f64 {
    if !is_solid(id) {
        return 0.0;
    }
    if id == GLASS || is_foliage_material(id) {
        0.28
    } else if is_wood_material(id) {
        0.58
    } else if is_reflective_stone(id) {
        1.0
    } else {
        0.78
    }
}

/// Real-time 14-ray 3D voxel acoustic environment prober.
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn probe_voxel_acoustics<G, S>(
    px: f64,
    py: f64,
    pz: f64,
    dimension: AcousticDimension,
    underwater: bool,
    mut get_block: G,
    mut is_solid: S,
    max_dist: i32,
) -> AcousticProfile
where
    G: FnMut(i32, i32, i32) -> u16,
    S: FnMut(u16) -> bool,
{
    if underwater {
        return AcousticProfile {
            zone: AcousticZoneId::Underwater,
            label_ru: acoustic_zone_label_ru(AcousticZoneId::Underwater),
            enclosure: 1.0,
            avg_reflect_dist: 3.5,
            stone_ratio: 0.0,
            wood_ratio: 0.0,
            foliage_ratio: 0.0,
            outdoor_reverb_send: 0.05,
            room_reverb_send: 0.25,
            cave_reverb_send: 0.35,
            master_lpf_hz: 420.0,
            cave_ambience_gain: 0.0,
            dimension_drone_gain: 0.0,
        };
    }

    let max_d = max_dist.max(3);
    let mut hits = 0u32;
    let mut upper_hits = 0u32;
    let mut total_dist = 0.0;
    let mut stone_hits = 0u32;
    let mut wood_hits = 0u32;
    let mut foliage_hits = 0u32;

    for [dx, dy, dz] in PROBE_DIRS {
        let mut hit_dist = max_d;
        let mut hit_block = AIR;
        for step in 1..=max_d {
            let s = f64::from(step);
            let b = get_block(
                (px + dx * s).floor() as i32,
                (py + dy * s).floor() as i32,
                (pz + dz * s).floor() as i32,
            );
            if b != AIR && b != WATER && b != LAVA && (is_solid(b) || is_foliage_material(b)) {
                hit_dist = step;
                hit_block = b;
                break;
            }
        }
        total_dist += f64::from(hit_dist);
        if hit_block != AIR {
            hits += 1;
            if dy > 0.2 {
                upper_hits += 1;
            }
            if is_reflective_stone(hit_block) {
                stone_hits += 1;
            } else if is_wood_material(hit_block) {
                wood_hits += 1;
            } else if is_foliage_material(hit_block) {
                foliage_hits += 1;
            }
        }
    }

    let ray_count = PROBE_DIRS.len() as f64;
    let hit_frac = f64::from(hits) / ray_count;
    let avg_reflect_dist = total_dist / ray_count;
    let solid_total = f64::from(hits.max(1));
    let stone_ratio = f64::from(stone_hits) / solid_total;
    let wood_ratio = f64::from(wood_hits) / solid_total;
    let foliage_ratio = f64::from(foliage_hits) / solid_total;

    let dist_factor = (1.0 - (avg_reflect_dist - 2.0) / (f64::from(max_d) - 2.0)).clamp(0.0, 1.0);
    let roof_closed = if upper_hits >= 3 {
        1.0
    } else {
        f64::from(upper_hits) / 3.0
    };
    let enclosure = (hit_frac * 0.58 + dist_factor * 0.24 + roof_closed * 0.18).clamp(0.0, 1.0);

    if dimension == AcousticDimension::Nether {
        return AcousticProfile {
            zone: AcousticZoneId::Nether,
            label_ru: acoustic_zone_label_ru(AcousticZoneId::Nether),
            enclosure: enclosure.max(0.55),
            avg_reflect_dist,
            stone_ratio: stone_ratio.max(0.6),
            wood_ratio,
            foliage_ratio,
            outdoor_reverb_send: 0.08,
            room_reverb_send: 0.14,
            cave_reverb_send: (0.42 + enclosure * 0.32).clamp(0.35, 0.78),
            master_lpf_hz: 18500.0,
            cave_ambience_gain: 0.18,
            dimension_drone_gain: 0.22,
        };
    }

    if dimension == AcousticDimension::TheEnd {
        return AcousticProfile {
            zone: AcousticZoneId::End,
            label_ru: acoustic_zone_label_ru(AcousticZoneId::End),
            enclosure: 0.25,
            avg_reflect_dist,
            stone_ratio,
            wood_ratio,
            foliage_ratio,
            outdoor_reverb_send: 0.2,
            room_reverb_send: 0.08,
            cave_reverb_send: 0.48,
            master_lpf_hz: 20000.0,
            cave_ambience_gain: 0.08,
            dimension_drone_gain: 0.2,
        };
    }

    let zone = if enclosure >= 0.58 && (stone_ratio >= 0.42 || py < 18.0) {
        if py < 16.0 || avg_reflect_dist >= 5.2 {
            AcousticZoneId::DeepCavern
        } else {
            AcousticZoneId::StoneCave
        }
    } else if enclosure >= 0.52 && (wood_ratio >= 0.28 || upper_hits >= 4) {
        AcousticZoneId::WoodRoom
    } else if foliage_ratio >= 0.28 && hits >= 4 {
        AcousticZoneId::Forest
    } else {
        AcousticZoneId::Outdoor
    };

    let (outdoor_reverb_send, room_reverb_send, cave_reverb_send, cave_ambience_gain) = match zone {
        AcousticZoneId::DeepCavern => (
            0.02,
            0.12,
            (0.55 + enclosure * 0.3).clamp(0.55, 0.85),
            (0.16 + (1.0 - (py / 22.0).min(1.0)) * 0.18).clamp(0.12, 0.34),
        ),
        AcousticZoneId::StoneCave => (
            0.04,
            0.18,
            (0.38 + stone_ratio * 0.34).clamp(0.35, 0.72),
            (0.1 + enclosure * 0.14).clamp(0.08, 0.24),
        ),
        AcousticZoneId::WoodRoom => (0.04, (0.28 + enclosure * 0.28).clamp(0.26, 0.56), 0.04, 0.0),
        AcousticZoneId::Forest => (0.22, 0.1, 0.03, 0.0),
        _ => (
            (0.11 + hit_frac * 0.12).clamp(0.1, 0.24),
            (enclosure * 0.16).clamp(0.0, 0.16),
            (stone_ratio * enclosure * 0.28).clamp(0.0, 0.24),
            0.0,
        ),
    };

    AcousticProfile {
        zone,
        label_ru: acoustic_zone_label_ru(zone),
        enclosure,
        avg_reflect_dist,
        stone_ratio,
        wood_ratio,
        foliage_ratio,
        outdoor_reverb_send,
        room_reverb_send,
        cave_reverb_send,
        master_lpf_hz: 20000.0,
        cave_ambience_gain,
        dimension_drone_gain: 0.0,
    }
}

/// Traces wall occlusion muffling and high-frequency distance air absorption.
#[must_use]
pub fn trace_sound_occlusion<G, S>(
    listener: SpatialListener,
    source: SpatialSource,
    mut get_block: Option<G>,
    mut is_solid: S,
    max_distance: f64,
) -> SoundOcclusionResult
where
    G: FnMut(i32, i32, i32) -> u16,
    S: FnMut(u16) -> bool,
{
    let dx = source.x - listener.x;
    let dy = source.y - listener.y;
    let dz = source.z - listener.z;
    let dist = (dx * dx + dy * dy + dz * dz).sqrt();
    let dist_ratio = (dist / max_distance.max(1.0)).clamp(0.0, 1.0);
    let air_hz = 18500.0 * 0.26f64.powf(dist_ratio * dist_ratio);

    let Some(ref mut world) = get_block else {
        return SoundOcclusionResult {
            occlusion_factor: 0.0,
            filter_hz: air_hz.round() as u32,
            gain_mul: 1.0,
            barrier_weight: 0.0,
        };
    };
    if dist < 1.35 {
        return SoundOcclusionResult {
            occlusion_factor: 0.0,
            filter_hz: air_hz.round() as u32,
            gain_mul: 1.0,
            barrier_weight: 0.0,
        };
    }

    let steps = (((dist - 1.1) / 0.75).floor() as usize).clamp(2, 28);
    let mut barrier_weight = 0.0;
    let mut last: Option<(i32, i32, i32)> = None;

    for i in 1..=steps {
        let t = (i as f64) / ((steps + 1) as f64);
        let pos = (
            (listener.x + dx * t).floor() as i32,
            (listener.y + dy * t).floor() as i32,
            (listener.z + dz * t).floor() as i32,
        );
        if last == Some(pos) {
            continue;
        }
        last = Some(pos);
        let w = block_acoustic_barrier_weight(world(pos.0, pos.1, pos.2), &mut is_solid);
        if w > 0.0 {
            barrier_weight += w;
            if barrier_weight >= 4.0 {
                break;
            }
        }
    }

    let occlusion_factor = (barrier_weight / 3.0).clamp(0.0, 1.0);
    let occlusion_hz = 18500.0 * (460.0_f64 / 18500.0).powf(occlusion_factor);
    let filter_hz = air_hz.min(occlusion_hz).max(420.0).round() as u32;
    let gain_mul = (1.0 - occlusion_factor * 0.64).clamp(0.3, 1.0);

    SoundOcclusionResult {
        occlusion_factor,
        filter_hz,
        gain_mul,
        barrier_weight,
    }
}

/// Generates deterministic, studio-quality true-stereo Impulse Response buffers.
/// Supports standard rates up to 192 kHz (R Canary) and 655.35 kHz (R v1.1 Ultra Canary).
#[must_use]
pub fn generate_true_stereo_ir(sample_rate: u32, preset: IrPreset) -> TrueStereoIr {
    let sr = sample_rate.clamp(8_000, 655_350);
    let (duration_sec, decay_rate, pre_delay_ms, damping, mut seed): (f64, f64, f64, f64, u32) =
        match preset {
            IrPreset::Cave => (2.35, 2.35, 22.0, 0.34, 0x517c_c1b7),
            IrPreset::Room => (0.85, 6.2, 7.0, 0.55, 0x02f6_e2b1),
            IrPreset::Outdoor => (0.55, 8.5, 14.0, 0.25, 0x9e37_79b9),
        };
    let length = ((f64::from(sr) * duration_sec).floor() as usize).max(128);
    let mut left = vec![0.0f32; length];
    let mut right = vec![0.0f32; length];

    let mut next_rand = || -> f64 {
        seed = seed.wrapping_add(0x6d2b_79f5);
        let mut t = (seed ^ (seed >> 15)).wrapping_mul(1 | seed);
        t = (t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t))) ^ t;
        (f64::from(t ^ (t >> 14)) / 4_294_967_296.0) * 2.0 - 1.0
    };

    let taps: &[(f64, f32, f32)] = match preset {
        IrPreset::Cave => &[
            (0.018, 0.52, 0.35),
            (0.031, 0.32, 0.58),
            (0.049, 0.44, 0.26),
            (0.068, 0.22, 0.46),
            (0.095, 0.36, 0.31),
            (0.132, 0.25, 0.34),
        ],
        IrPreset::Room => &[
            (0.008, 0.58, 0.38),
            (0.015, 0.34, 0.54),
            (0.024, 0.42, 0.28),
            (0.037, 0.24, 0.36),
            (0.052, 0.22, 0.19),
        ],
        IrPreset::Outdoor => &[
            (0.016, 0.34, 0.22),
            (0.034, 0.18, 0.30),
            (0.058, 0.16, 0.14),
        ],
    };

    for &(time_sec, g_l, g_r) in taps {
        let idx = ((time_sec * f64::from(sr)).floor() as usize).min(length - 1);
        left[idx] += g_l;
        right[idx] += g_r;
    }

    let pre_delay_samples = ((pre_delay_ms / 1000.0) * f64::from(sr)).floor() as usize;
    let fade_denom = (f64::from(sr) * 0.022).max(1.0);
    let mut lp_l = 0.0f64;
    let mut lp_r = 0.0f64;

    for i in pre_delay_samples..length {
        let dt_samples = (i - pre_delay_samples) as f64;
        let t = dt_samples / f64::from(sr);
        let env = (-decay_rate * t).exp() * (dt_samples / fade_denom).min(1.0);
        let alpha = (1.0 - damping - (t / duration_sec) * 0.45).clamp(0.08, 0.85);
        lp_l += alpha * (next_rand() - lp_l);
        lp_r += alpha * (next_rand() - lp_r);
        left[i] += (lp_l * env * 0.42) as f32;
        right[i] += (lp_r * env * 0.42) as f32;
    }

    let mut peak = 0.0f32;
    for i in 0..length {
        peak = peak.max(left[i].abs()).max(right[i].abs());
    }
    if peak > 0.0001 {
        let scale = 0.72 / peak;
        for i in 0..length {
            left[i] *= scale;
            right[i] *= scale;
        }
    }

    TrueStereoIr { left, right, length }
}

/// Scans a local cube around the player for nearest Campfire, Water, and Lava emitters.
#[must_use]
pub fn scan_nearby_world_emitters<G>(
    px: f64,
    py: f64,
    pz: f64,
    mut get_block: G,
    radius: i32,
) -> NearbyWorldEmitters
where
    G: FnMut(i32, i32, i32) -> u16,
{
    let cx = px.floor() as i32;
    let cy = py.floor() as i32;
    let cz = pz.floor() as i32;
    let mut out = NearbyWorldEmitters::default();

    for dy in -2..=2 {
        let y = cy + dy;
        for dz in -radius..=radius {
            let z = cz + dz;
            for dx in -radius..=radius {
                let x = cx + dx;
                let b = get_block(x, y, z);
                if b != CAMPFIRE && b != WATER && b != LAVA {
                    continue;
                }
                let ex = f64::from(x) + 0.5;
                let ey = f64::from(y) + 0.5;
                let ez = f64::from(z) + 0.5;
                let dist = ((ex - px).powi(2) + (ey - py).powi(2) + (ez - pz).powi(2)).sqrt();
                let cand = EmitterPos { x: ex, y: ey, z: ez, dist };
                match b {
                    CAMPFIRE if out.campfire.is_none_or(|c| dist < c.dist) => out.campfire = Some(cand),
                    WATER if out.water.is_none_or(|c| dist < c.dist) => out.water = Some(cand),
                    LAVA if out.lava.is_none_or(|c| dist < c.dist) => out.lava = Some(cand),
                    _ => {}
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probes_cave_occludes_walls_and_synthesizes_normalized_ir() {
        let cave = probe_voxel_acoustics(
            0.0,
            10.0,
            0.0,
            AcousticDimension::Overworld,
            false,
            |_, _, _| 3, // Stone everywhere
            |b| b != AIR,
            14,
        );
        assert_eq!(cave.zone, AcousticZoneId::DeepCavern);
        assert!(cave.cave_reverb_send > 0.55);

        let occ = trace_sound_occlusion(
            SpatialListener { x: 0.0, y: 10.0, z: 0.0, yaw: 0.0 },
            SpatialSource { x: 6.0, y: 10.0, z: 0.0 },
            Some(|x, _, _| if x == 3 { 3 } else { AIR }),
            |b| b != AIR,
            32.0,
        );
        assert!(occ.occlusion_factor > 0.2 && occ.filter_hz < 10_000);

        let ir = generate_true_stereo_ir(48_000, IrPreset::Room);
        assert_eq!(ir.length, ir.left.len());
        let peak = ir.left.iter().chain(ir.right.iter()).fold(0.0f32, |m, v| m.max(v.abs()));
        assert!((peak - 0.72).abs() < 1e-4);
    }
}
