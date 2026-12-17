//! Port of `src/game/renderPerf.ts`.
//!
//! Truthful sliding-window FPS/frame-time tracker using an O(1) `VecDeque` ring buffer,
//! backend metadata resolution, responsive HUD layout density, and badge formatting.

use std::collections::VecDeque;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RenderBackendKind {
    WebGpu,
    WebGl2,
}

impl RenderBackendKind {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::WebGpu => "WebGPU",
            Self::WebGl2 => "WebGL2",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderBackendInfo {
    pub kind: RenderBackendKind,
    pub is_webgpu: bool,
    pub is_software: bool,
    pub adapter_label: String,
    pub badge_label: String,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TruthfulPerfSample {
    pub fps: u32,
    pub frame_time_ms: f64,
    pub sample_count: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HudLayoutProfile {
    pub is_mobile: bool,
    pub compact_top_bar: bool,
    pub show_verbose_world_meta: bool,
    pub show_corner_minimap_by_default: bool,
    pub show_inline_chat_history: bool,
}

#[derive(Debug, Clone, Copy)]
pub struct RenderBackendInput<'a> {
    pub is_webgpu_backend: bool,
    pub is_software: bool,
    pub adapter_description: Option<&'a str>,
}

/// Resolves the truthful active rendering backend without ever spoofing WebGPU on WebGL2 fallback.
#[must_use]
pub fn resolve_render_backend_info(input: RenderBackendInput<'_>) -> RenderBackendInfo {
    let is_webgpu = input.is_webgpu_backend;
    let kind = if is_webgpu {
        RenderBackendKind::WebGpu
    } else {
        RenderBackendKind::WebGl2
    };
    let cleaned = input.adapter_description.unwrap_or("").trim();
    let adapter_label = if !cleaned.is_empty() {
        cleaned.to_owned()
    } else if is_webgpu {
        "WebGPU Hardware Adapter".to_owned()
    } else if input.is_software {
        "WebGL2 Software (SwiftShader)".to_owned()
    } else {
        "WebGL2 Fallback".to_owned()
    };
    let badge_label = if input.is_software && !is_webgpu {
        "WebGL2 SW".to_owned()
    } else {
        kind.as_str().to_owned()
    };

    RenderBackendInfo {
        kind,
        is_webgpu,
        is_software: input.is_software,
        adapter_label,
        badge_label,
    }
}

/// Truthful sliding-window FPS & frame-time meter backed by O(1) `VecDeque` eviction.
#[derive(Debug, Clone)]
pub struct TruthfulFpsTracker {
    window_ms: f64,
    timestamps: VecDeque<f64>,
    last_sample: TruthfulPerfSample,
}

impl TruthfulFpsTracker {
    #[must_use]
    pub fn new(window_ms: f64) -> Self {
        Self {
            window_ms: window_ms.max(200.0),
            timestamps: VecDeque::with_capacity(128),
            last_sample: TruthfulPerfSample {
                fps: 0,
                frame_time_ms: 0.0,
                sample_count: 0,
            },
        }
    }

    /// Records a rendered frame timestamp (in ms). Resets cleanly on non-monotonic jumps
    /// or large tab-switch pauses (`> 4500 ms`).
    pub fn record_frame(&mut self, now_ms: f64) -> TruthfulPerfSample {
        if !now_ms.is_finite() {
            return self.last_sample;
        }

        if let Some(&prev) = self.timestamps.back() {
            let delta = now_ms - prev;
            if delta <= 0.0 || delta > 4500.0 {
                self.timestamps.clear();
                self.timestamps.push_back(now_ms);
                self.last_sample = TruthfulPerfSample {
                    fps: 0,
                    frame_time_ms: 0.0,
                    sample_count: 1,
                };
                return self.last_sample;
            }
        }

        self.timestamps.push_back(now_ms);

        let cutoff = now_ms - self.window_ms;
        while self.timestamps.len() > 2 {
            if let Some(&front) = self.timestamps.front() {
                if front < cutoff {
                    self.timestamps.pop_front();
                    continue;
                }
            }
            break;
        }

        let count = self.timestamps.len();
        if count < 2 {
            self.last_sample = TruthfulPerfSample {
                fps: 0,
                frame_time_ms: 0.0,
                sample_count: count,
            };
            return self.last_sample;
        }

        let elapsed_ms = self.timestamps[count - 1] - self.timestamps[0];
        let intervals = (count - 1) as f64;
        if elapsed_ms <= 0.0 {
            self.last_sample = TruthfulPerfSample {
                fps: 0,
                frame_time_ms: 0.0,
                sample_count: count,
            };
            return self.last_sample;
        }

        let avg_frame_ms = elapsed_ms / intervals;
        let raw_fps = (intervals * 1000.0) / elapsed_ms;

        self.last_sample = TruthfulPerfSample {
            fps: raw_fps.round().max(0.0) as u32,
            frame_time_ms: (avg_frame_ms * 10.0).round() / 10.0,
            sample_count: count,
        };
        self.last_sample
    }

    #[must_use]
    pub const fn snapshot(&self) -> TruthfulPerfSample {
        self.last_sample
    }

    pub fn reset(&mut self) {
        self.timestamps.clear();
        self.last_sample = TruthfulPerfSample {
            fps: 0,
            frame_time_ms: 0.0,
            sample_count: 0,
        };
    }
}

/// Computes responsive HUD layout density for desktop vs mobile viewports.
#[must_use]
pub const fn resolve_hud_layout_profile(viewport_width: u32, is_touch_device: bool) -> HudLayoutProfile {
    let is_mobile = viewport_width < 640 || (is_touch_device && viewport_width < 820);
    HudLayoutProfile {
        is_mobile,
        compact_top_bar: is_mobile,
        show_verbose_world_meta: !is_mobile,
        show_corner_minimap_by_default: !is_mobile,
        show_inline_chat_history: !is_mobile,
    }
}

/// Formats compact HUD performance readout, e.g. `"60 FPS · WebGPU"`.
#[must_use]
pub fn format_perf_badge_text(fps: f64, backend: &RenderBackendInfo) -> String {
    if fps > 0.0 {
        format!("{} FPS · {}", fps.round() as u64, backend.kind.as_str())
    } else {
        format!("— FPS · {}", backend.kind.as_str())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracker_measures_steady_60fps_and_resets_after_pause() {
        let mut tracker = TruthfulFpsTracker::new(500.0);
        let mut sample = tracker.snapshot();
        for i in 0..35 {
            sample = tracker.record_frame(f64::from(i) * (1000.0 / 60.0));
        }
        assert_eq!(sample.fps, 60);
        assert!((sample.frame_time_ms - 16.7).abs() <= 0.1);

        let after_pause = tracker.record_frame(10_000.0);
        assert_eq!(after_pause.sample_count, 1);
        assert_eq!(after_pause.fps, 0);
    }

    #[test]
    fn resolves_backend_and_mobile_layout() {
        let sw = resolve_render_backend_info(RenderBackendInput {
            is_webgpu_backend: false,
            is_software: true,
            adapter_description: None,
        });
        assert_eq!(sw.badge_label, "WebGL2 SW");
        assert_eq!(format_perf_badge_text(60.0, &sw), "60 FPS · WebGL2");
        assert!(resolve_hud_layout_profile(390, true).is_mobile);
        assert!(!resolve_hud_layout_profile(1440, false).is_mobile);
    }
}
