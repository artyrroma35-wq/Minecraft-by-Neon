//! Pure Rust ViewModel port of `src/components/DebugOverlay.tsx` — Java F3-style
//! telemetry lines + rolling frame-time sparkline state.

use mc_gameplay::difficulty::{get_difficulty_config, DifficultyId};
use mc_gameplay::gamerules::{list_non_default_game_rules, GameRulesState};
use mc_simulation::world_presets::{get_world_preset_config, WorldPresetId};
use mc_telemetry::debug_hud::compute_chunk_coords;
use mc_telemetry::i18n::{t_biome, t_dimension, t_time};
use mc_telemetry::perf_sparkline::{
    build_frame_sparkline_summary, push_frame_time_sample, FrameSparklineSummary,
    DEFAULT_SPARKLINE_CAPACITY,
};

#[derive(Debug, Clone)]
pub struct DebugPerfStats {
    pub avg_frame_ms: f64,
    pub fps: f64,
    pub draw_calls: u32,
    pub triangles: u64,
    pub near_chunks: u32,
    pub worker_pool_size: u32,
    pub worker_pending: u32,
    pub worker_queued: u32,
    pub render_distance: u32,
    pub pixel_ratio: f64,
}

#[derive(Debug, Clone)]
pub struct DebugHudInput {
    pub creative: bool,
    pub difficulty: DifficultyId,
    pub world_preset: WorldPresetId,
    pub game_rules: GameRulesState,
    pub fps: u32,
    pub frame_time_ms: f64,
    pub render_backend: String,
    pub render_backend_label: String,
    pub is_software_renderer: bool,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub facing: String,
    pub heading_deg: f64,
    pub third_person: bool,
    pub fov: u32,
    pub dimension: String,
    pub biome: String,
    pub day_count: u32,
    pub time_label: String,
    pub weather: String,
    pub seed: String,
    pub undo_depth: usize,
    pub graphics_quality: String,
    pub shader_mode: String,
    pub color_grade: String,
    pub render_distance: u32,
    pub target_block_name: Option<String>,
    pub target_block_pos: Option<(i32, i32, i32)>,
    pub target_mob: Option<(String, f64, f64, f64)>,
    pub advancements_unlocked: u32,
    pub advancements_total: u32,
    pub blocks_mined: u64,
    pub blocks_placed: u64,
}

#[derive(Debug, Clone)]
pub struct DebugOverlayView {
    pub left_lines: Vec<String>,
    pub right_lines: Vec<String>,
    pub top_offset_px: u16,
    pub sparkline: FrameSparklineSummary,
}

#[derive(Debug, Default, Clone)]
pub struct DebugOverlayController {
    frame_samples: Vec<f64>,
}

impl DebugOverlayController {
    pub fn record_frame_ms(&mut self, frame_ms: f64) {
        if frame_ms > 0.0 && frame_ms.is_finite() {
            self.frame_samples =
                push_frame_time_sample(&self.frame_samples, frame_ms, DEFAULT_SPARKLINE_CAPACITY);
        }
    }

    #[must_use]
    pub fn build_view(
        &self,
        hud: &DebugHudInput,
        perf: Option<&DebugPerfStats>,
        has_tracked_waypoint: bool,
        has_status_effects: bool,
    ) -> DebugOverlayView {
        let chunk = compute_chunk_coords(hud.x, hud.z);
        let bx = hud.x.floor() as i32;
        let by = hud.y.floor() as i32;
        let bz = hud.z.floor() as i32;
        let diff_cfg = get_difficulty_config(hud.difficulty);
        let preset_cfg = get_world_preset_config(hud.world_preset);
        let custom_rules = list_non_default_game_rules(hud.game_rules);

        let live_fps = if hud.fps > 0 {
            hud.fps
        } else {
            perf.map(|p| p.fps.round() as u32).unwrap_or(0)
        };
        let live_ms = if hud.frame_time_ms > 0.0 {
            hud.frame_time_ms
        } else {
            perf.map(|p| p.avg_frame_ms).unwrap_or(0.0)
        };
        let backend_badge = format!(
            "{}{}",
            hud.render_backend,
            if hud.is_software_renderer { " · SW" } else { "" }
        );
        let weather_ru = match hud.weather.as_str() {
            "rain" => "Дождь",
            "snow" => "Снег",
            _ => "Ясно",
        };

        let left_lines = vec![
            format!(
                "Minecraft v3.2.0 ({} · {})",
                if hud.creative { "Творческий" } else { "Выживание" },
                diff_cfg.label_ru
            ),
            if live_fps > 0 {
                format!(
                    "{live_fps} FPS ({live_ms:.1} ms) · {backend_badge}{}",
                    perf.map(|p| format!(" · DPR {:.2}", p.pixel_ratio))
                        .unwrap_or_default()
                )
            } else {
                format!("FPS: измерение... · {backend_badge}")
            },
            format!("XYZ: {:.1} / {:.1} / {:.1}", hud.x, hud.y, hud.z),
            format!(
                "Блок: {bx} {by} {bz} · Чанк: {}, {} [{} {}]",
                chunk.cx, chunk.cz, chunk.local_x, chunk.local_z
            ),
            format!(
                "Направление: {} ({}°) · Камера: {} · FOV {}°",
                hud.facing,
                hud.heading_deg.round() as i32,
                if hud.third_person { "3-е лицо" } else { "1-е лицо" },
                hud.fov
            ),
            format!(
                "Измерение: {} · Тип: {} · Биом: {}",
                t_dimension(&hud.dimension),
                preset_cfg.label_ru,
                t_biome(&hud.biome)
            ),
            format!(
                "Время: День {} ({}) · Погода: {weather_ru}",
                hud.day_count,
                t_time(&hud.time_label)
            ),
            format!(
                "Сид: {}{}{}",
                hud.seed,
                if hud.undo_depth > 0 {
                    format!(" · Undo: {}", hud.undo_depth)
                } else {
                    String::new()
                },
                if !custom_rules.is_empty() {
                    format!(" · Правила: {}", custom_rules.join(", "))
                } else {
                    String::new()
                }
            ),
        ];

        let right_lines = vec![
            format!(
                "{} · Качество: {} · Шейдеры: {} · LUT: {}",
                hud.render_backend_label,
                hud.graphics_quality.to_ascii_uppercase(),
                hud.shader_mode,
                hud.color_grade
            ),
            perf.map(|p| format!("Draw Calls: {} · Треугольники: {}", p.draw_calls, p.triangles))
                .unwrap_or_else(|| "Draw Calls: —".to_string()),
            perf.map(|p| {
                format!(
                    "Чанки: {} · Дальность: {} (100% чистые)",
                    p.near_chunks, p.render_distance
                )
            })
            .unwrap_or_else(|| format!("Дальность прорисовки: {}", hud.render_distance)),
            perf.map(|p| {
                format!(
                    "Web Workers: {} · В работе: {} · Очередь: {}",
                    p.worker_pool_size, p.worker_pending, p.worker_queued
                )
            })
            .unwrap_or_else(|| "Web Workers: —".to_string()),
            match &hud.target_block_name {
                Some(name) => format!(
                    "Блок в прицеле: {name}{}",
                    hud.target_block_pos
                        .map(|(tx, ty, tz)| format!(" ({tx}, {ty}, {tz})"))
                        .unwrap_or_default()
                ),
                None => "Блок в прицеле: Воздух".to_string(),
            },
            match &hud.target_mob {
                Some((name, hp, max_hp, dist)) => format!(
                    "Существо: {name} ({}/{} HP · {dist:.1}м)",
                    hp.ceil() as i32,
                    max_hp.ceil() as i32
                ),
                None => format!(
                    "Цели: {}/{} · Добыто: {} · Построено: {}",
                    hud.advancements_unlocked,
                    hud.advancements_total,
                    hud.blocks_mined,
                    hud.blocks_placed
                ),
            },
            "J Журнал · K Команды · F4 Камера · F1 HUD · F2 Снимок · F3 Отладка · L Цели"
                .to_string(),
        ];

        let top_offset_px = if has_tracked_waypoint && has_status_effects {
            138
        } else if has_tracked_waypoint || has_status_effects {
            108
        } else {
            80
        };

        DebugOverlayView {
            left_lines,
            right_lines,
            top_offset_px,
            sparkline: build_frame_sparkline_summary(&self.frame_samples),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_gameplay::gamerules::DEFAULT_GAME_RULES;

    #[test]
    fn formats_f3_lines_and_top_offset() {
        let mut ctrl = DebugOverlayController::default();
        ctrl.record_frame_ms(16.6);
        let view = ctrl.build_view(
            &DebugHudInput {
                creative: false,
                difficulty: DifficultyId::Normal,
                world_preset: WorldPresetId::Default,
                game_rules: DEFAULT_GAME_RULES,
                fps: 60,
                frame_time_ms: 16.6,
                render_backend: "WebGPU".into(),
                render_backend_label: "WebGPU".into(),
                is_software_renderer: false,
                x: 16.5,
                y: 64.0,
                z: -3.2,
                facing: "N".into(),
                heading_deg: 0.0,
                third_person: false,
                fov: 75,
                dimension: "overworld".into(),
                biome: "plains".into(),
                day_count: 1,
                time_label: "day".into(),
                weather: "clear".into(),
                seed: "42".into(),
                undo_depth: 0,
                graphics_quality: "high".into(),
                shader_mode: "neo".into(),
                color_grade: "natural".into(),
                render_distance: 12,
                target_block_name: None,
                target_block_pos: None,
                target_mob: None,
                advancements_unlocked: 2,
                advancements_total: 12,
                blocks_mined: 10,
                blocks_placed: 5,
            },
            None,
            true,
            true,
        );
        assert_eq!(view.left_lines.len(), 8);
        assert_eq!(view.right_lines.len(), 7);
        assert_eq!(view.top_offset_px, 138);
    }
}
