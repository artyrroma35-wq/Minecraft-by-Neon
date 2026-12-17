//! Pure Rust Neo Remaster color grading profiles, OptiFine-style dynamic handheld lighting,
//! and pooled night-sky shooting star kinematics.
//! Ported 1:1 from `src/game/neoRemaster.ts`.

use std::f64::consts::{PI, TAU};

use mc_gameplay::block_id::BlockId;
use mc_math::shader_pack::ShaderPackRuntimeParams;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ColorGradeId {
    Neo,
    Golden,
    Nordic,
    Retro,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ColorGradeConfig {
    pub id: ColorGradeId,
    pub label_ru: &'static str,
    pub short_ru: &'static str,
    pub label_en: &'static str,
    pub accent_color: &'static str,
    pub warmth_mul: [f32; 3],
    pub shadow_mul: [f32; 3],
    pub highlight_mul: [f32; 3],
    pub vibrance_delta: f32,
    pub contrast_delta: f32,
    pub exposure_delta: f32,
}

#[must_use]
pub const fn get_color_grade_config(id: ColorGradeId) -> ColorGradeConfig {
    match id {
        ColorGradeId::Neo => ColorGradeConfig {
            id,
            label_ru: "Neo Cinema",
            short_ru: "Neo",
            label_en: "Neo Cinema",
            accent_color: "#38bdf8",
            warmth_mul: [1.02, 1.01, 1.03],
            shadow_mul: [0.94, 0.98, 1.07],
            highlight_mul: [1.05, 1.02, 0.96],
            vibrance_delta: 0.06,
            contrast_delta: 0.03,
            exposure_delta: 0.02,
        },
        ColorGradeId::Golden => ColorGradeConfig {
            id,
            label_ru: "Золотой час",
            short_ru: "Золотой",
            label_en: "Golden Hour",
            accent_color: "#f59e0b",
            warmth_mul: [1.11, 1.01, 0.87],
            shadow_mul: [1.04, 0.94, 0.90],
            highlight_mul: [1.12, 1.02, 0.86],
            vibrance_delta: 0.09,
            contrast_delta: 0.04,
            exposure_delta: 0.01,
        },
        ColorGradeId::Nordic => ColorGradeConfig {
            id,
            label_ru: "Нордический холод",
            short_ru: "Нордик",
            label_en: "Nordic Crisp",
            accent_color: "#67e8f9",
            warmth_mul: [0.92, 1.01, 1.11],
            shadow_mul: [0.87, 0.96, 1.13],
            highlight_mul: [0.98, 1.04, 1.08],
            vibrance_delta: 0.02,
            contrast_delta: 0.05,
            exposure_delta: 0.0,
        },
        ColorGradeId::Retro => ColorGradeConfig {
            id,
            label_ru: "Ностальгия Alpha",
            short_ru: "Alpha",
            label_en: "Alpha Retro",
            accent_color: "#4ade80",
            warmth_mul: [1.0, 1.07, 0.94],
            shadow_mul: [0.96, 1.02, 0.96],
            highlight_mul: [1.02, 1.06, 0.94],
            vibrance_delta: 0.14,
            contrast_delta: 0.02,
            exposure_delta: 0.03,
        },
    }
}

#[must_use]
pub const fn cycle_color_grade(current: ColorGradeId) -> ColorGradeId {
    match current {
        ColorGradeId::Neo => ColorGradeId::Golden,
        ColorGradeId::Golden => ColorGradeId::Nordic,
        ColorGradeId::Nordic => ColorGradeId::Retro,
        ColorGradeId::Retro => ColorGradeId::Neo,
    }
}

#[must_use]
pub fn parse_color_grade_token(raw: &str) -> Option<ColorGradeId> {
    match raw.trim().to_lowercase().as_str() {
        "neo" | "cinema" | "default" | "нео" => Some(ColorGradeId::Neo),
        "golden" | "gold" | "sunset" | "золотой" | "закат" => Some(ColorGradeId::Golden),
        "nordic" | "cold" | "ice" | "нордик" | "холод" => Some(ColorGradeId::Nordic),
        "retro" | "alpha" | "classic" | "альфа" | "ретро" => Some(ColorGradeId::Retro),
        _ => None,
    }
}

#[must_use]
pub fn apply_color_grade_to_shader_params(
    mut base: ShaderPackRuntimeParams,
    grade: ColorGradeId,
) -> ShaderPackRuntimeParams {
    if !base.enabled {
        return base;
    }
    let cfg = get_color_grade_config(grade);
    for i in 0..3 {
        base.warmth_tint[i] *= f64::from(cfg.warmth_mul[i]);
        base.shadow_tint[i] *= f64::from(cfg.shadow_mul[i]);
        base.highlight_tint[i] *= f64::from(cfg.highlight_mul[i]);
    }
    base.vibrance = (base.vibrance + f64::from(cfg.vibrance_delta)).clamp(0.0, 0.55);
    base.contrast = (base.contrast + f64::from(cfg.contrast_delta)).clamp(0.95, 1.22);
    base.exposure = (base.exposure + f64::from(cfg.exposure_delta)).clamp(0.88, 1.22);
    base
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HandheldLightSpec {
    pub active: bool,
    pub color_hex: u32,
    pub intensity: f64,
    pub distance: f32,
    pub label_ru: &'static str,
}

const fn handheld_light_entry(id: BlockId) -> Option<(u32, f64, f32, f64, &'static str)> {
    match id {
        BlockId::TORCH => Some((0xffb347, 2.35, 15.0, 0.14, "Факел")),
        BlockId::LANTERN => Some((0xffc864, 2.65, 17.0, 0.05, "Фонарь")),
        BlockId::CAMPFIRE => Some((0xff8c38, 2.5, 16.0, 0.18, "Костёр")),
        BlockId::GLOWSTONE => Some((0xffe28a, 2.9, 18.0, 0.03, "Светокамень")),
        BlockId::LAVA_BUCKET => Some((0xff5a1f, 2.75, 16.0, 0.12, "Ведро лавы")),
        BlockId::BEACON => Some((0x74f2ff, 3.1, 20.0, 0.04, "Маяк")),
        BlockId::SEA_LANTERN => Some((0x8ef5f0, 2.7, 18.0, 0.04, "Морской фонарь")),
        BlockId::CONDUIT => Some((0x38e2ff, 2.9, 19.0, 0.06, "Морской проводник")),
        BlockId::REDSTONE_TORCH => Some((0xff3b3b, 1.55, 11.0, 0.08, "Редстоун-факел")),
        BlockId::REDSTONE_LAMP_ON => Some((0xffd078, 2.6, 17.0, 0.02, "Лампа редстоуна")),
        BlockId::AMETHYST_CLUSTER => Some((0xc084fc, 1.85, 13.0, 0.06, "Аметист")),
        BlockId::BLAZE_ROD => Some((0xffb02e, 2.1, 14.0, 0.1, "Огненный стержень")),
        BlockId::GLOW_VINES => Some((0xffd166, 2.2, 15.0, 0.07, "Светящиеся лианы")),
        _ => None,
    }
}

#[must_use]
pub fn compute_handheld_light_spec(
    main_hand: Option<BlockId>,
    off_hand: Option<BlockId>,
    time_sec: f64,
) -> HandheldLightSpec {
    let a = main_hand.and_then(handheld_light_entry);
    let b = off_hand.and_then(handheld_light_entry);
    let chosen = match (a, b) {
        (Some(ea), Some(eb)) => if ea.1 >= eb.1 { Some(ea) } else { Some(eb) },
        (Some(ea), None) => Some(ea),
        (None, Some(eb)) => Some(eb),
        (None, None) => None,
    };
    let Some((color_hex, base_intensity, distance, flicker, label_ru)) = chosen else {
        return HandheldLightSpec {
            active: false,
            color_hex: 0xffb454,
            intensity: 0.0,
            distance: 15.0,
            label_ru: "",
        };
    };
    let wave = (time_sec * 8.4).sin() * 0.55
        + (time_sec * 17.3 + 1.4).sin() * 0.3
        + (time_sec * 29.1).cos() * 0.15;
    HandheldLightSpec {
        active: true,
        color_hex,
        intensity: (base_intensity * (1.0 + wave * flicker)).max(0.4),
        distance,
        label_ru,
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ShootingStar {
    pub active: bool,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub age: f64,
    pub max_age: f64,
    pub tail_length: f64,
}

#[must_use]
pub fn create_shooting_star_pool(count: usize) -> Vec<ShootingStar> {
    vec![
        ShootingStar {
            active: false,
            x: 0.0,
            y: 260.0,
            z: 0.0,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            age: 0.0,
            max_age: 1.0,
            tail_length: 26.0,
        };
        count
    ]
}

pub fn step_shooting_stars<R: FnMut() -> f64>(
    pool: &mut [ShootingStar],
    dt: f64,
    night_factor: f64,
    mut rng: R,
) {
    let step_dt = dt.clamp(0.0, 0.1);
    for s in pool {
        if s.active {
            s.age += step_dt;
            s.x += s.vx * step_dt;
            s.y += s.vy * step_dt;
            s.z += s.vz * step_dt;
            if s.age >= s.max_age || night_factor < 0.15 {
                s.active = false;
            }
            continue;
        }
        if night_factor > 0.35 && rng() < step_dt * 0.18 * night_factor {
            let az = rng() * TAU;
            let radius = 380.0 + rng() * 90.0;
            let start_y = 175.0 + rng() * 140.0;
            let speed = 155.0 + rng() * 90.0;
            let travel = az + PI * (0.45 + rng() * 0.4);
            s.active = true;
            s.x = az.cos() * radius;
            s.y = start_y;
            s.z = az.sin() * radius;
            s.vx = travel.cos() * speed;
            s.vy = -(28.0 + rng() * 34.0);
            s.vz = travel.sin() * speed;
            s.age = 0.0;
            s.max_age = 0.75 + rng() * 0.65;
            s.tail_length = 24.0 + rng() * 18.0;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chooses_brighter_offhand_light_source() {
        let light = compute_handheld_light_spec(Some(BlockId::TORCH), Some(BlockId::BEACON), 1.0);
        assert!(light.active);
        assert_eq!(light.label_ru, "Маяк");
    }
}
