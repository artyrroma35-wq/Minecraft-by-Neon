//! Pure Rust ViewModel port of `src/components/PhotoModeOverlay.tsx` — sun clock,
//! FOV slider bounds, weather/camera toggles, color grading LUTs, and 5-tier shaders.

use mc_math::shader_pack::ShaderMode;
use mc_simulation::neo_remaster::ColorGradeId;
use mc_telemetry::photo_mode::{format_photo_clock, PHOTO_MAX_FOV, PHOTO_MIN_FOV};

pub const COLOR_GRADE_ORDER: [ColorGradeId; 4] = [
    ColorGradeId::Neo,
    ColorGradeId::Golden,
    ColorGradeId::Nordic,
    ColorGradeId::Retro,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PhotoCameraView {
    First,
    Third,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PhotoWeather {
    Clear,
    Rain,
    Snow,
}

pub const PHOTO_SHADER_BUTTONS: [(ShaderMode, &str); 5] = [
    (ShaderMode::Off, "Выкл"),
    (ShaderMode::Standard, "BSL"),
    (ShaderMode::Vibrant, "Улучш."),
    (ShaderMode::Neo, "Кино"),
    (ShaderMode::V2, "Реализм"),
];

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PhotoModeOverlayState {
    pub time_of_day: f64,
    pub weather: PhotoWeather,
    pub fov: f64,
    pub camera_view: PhotoCameraView,
    pub shader_mode: ShaderMode,
    pub color_grade: ColorGradeId,
}

impl PhotoModeOverlayState {
    pub fn set_time_of_day(&mut self, value: f64) {
        self.time_of_day = value.clamp(0.0, 0.99);
    }

    pub fn set_fov(&mut self, value: f64) {
        self.fov = value.clamp(PHOTO_MIN_FOV as f64, PHOTO_MAX_FOV as f64);
    }

    pub fn toggle_camera_view(&mut self) {
        self.camera_view = match self.camera_view {
            PhotoCameraView::First => PhotoCameraView::Third,
            PhotoCameraView::Third => PhotoCameraView::First,
        };
    }

    #[must_use]
    pub fn formatted_clock(&self) -> String {
        let c = format_photo_clock(self.time_of_day);
        format!("{} ({})", c.clock, c.phase_ru)
    }

    #[must_use]
    pub const fn camera_label_ru(&self) -> &'static str {
        match self.camera_view {
            PhotoCameraView::First => "От 1-го лица [F5]",
            PhotoCameraView::Third => "От 3-го лица [F5]",
        }
    }

    #[must_use]
    pub const fn available_color_grades() -> &'static [ColorGradeId; 4] {
        &COLOR_GRADE_ORDER
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_fov_and_formats_sun_clock() {
        let mut st = PhotoModeOverlayState {
            time_of_day: 0.25,
            weather: PhotoWeather::Clear,
            fov: 75.0,
            camera_view: PhotoCameraView::First,
            shader_mode: ShaderMode::Neo,
            color_grade: ColorGradeId::Neo,
        };
        st.set_fov(200.0);
        assert_eq!(st.fov as i32, PHOTO_MAX_FOV);
        st.toggle_camera_view();
        assert_eq!(st.camera_view, PhotoCameraView::Third);
        assert!(!st.formatted_clock().is_empty());
    }
}
