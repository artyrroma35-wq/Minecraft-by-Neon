//! Port of `src/game/photoMode.ts`.
//!
//! Photo Mode FOV clamping, normalized `[0..1)` solar clock wrapping, and Russian
//! time-of-day phase labeling.

pub const PHOTO_MIN_FOV: i32 = 30;
pub const PHOTO_MAX_FOV: i32 = 110;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PhotoClock {
    pub clock: String,
    pub phase_ru: &'static str,
}

#[must_use]
#[inline]
pub fn clamp_photo_fov(fov: f64) -> i32 {
    if !fov.is_finite() {
        return 72;
    }
    (fov.round() as i32).clamp(PHOTO_MIN_FOV, PHOTO_MAX_FOV)
}

#[must_use]
#[inline]
pub fn normalize_photo_time(t: f64) -> f64 {
    if !t.is_finite() {
        return 0.22;
    }
    let m = t.rem_euclid(1.0);
    (m * 1000.0).round() / 1000.0
}

/// Formats normalized `[0..1)` time-of-day (`0.0 = 06:00`, `0.25 = 12:00`, `0.5 = 18:00`)
/// into `HH:MM` and its Russian phase label.
#[must_use]
pub fn format_photo_clock(time_of_day: f64) -> PhotoClock {
    let norm = normalize_photo_time(time_of_day);
    let total_minutes = (((norm * 24.0 + 6.0).rem_euclid(24.0)) * 60.0).floor() as u32;
    let hours = (total_minutes / 60) % 24;
    let minutes = total_minutes % 60;
    let clock = format!("{hours:02}:{minutes:02}");

    let phase_ru = if norm < 0.08 {
        "Рассвет"
    } else if norm < 0.42 {
        "День"
    } else if norm < 0.55 {
        "Закат"
    } else if norm >= 0.94 {
        "Предрассвет"
    } else {
        "Ночь"
    };

    PhotoClock { clock, phase_ru }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_fov_and_formats_all_day_phases() {
        assert_eq!(clamp_photo_fov(f64::NAN), 72);
        assert_eq!(clamp_photo_fov(10.0), PHOTO_MIN_FOV);
        assert_eq!(clamp_photo_fov(150.0), PHOTO_MAX_FOV);

        assert_eq!(
            format_photo_clock(0.0),
            PhotoClock { clock: "06:00".into(), phase_ru: "Рассвет" }
        );
        assert_eq!(
            format_photo_clock(0.25),
            PhotoClock { clock: "12:00".into(), phase_ru: "День" }
        );
        assert_eq!(
            format_photo_clock(0.5),
            PhotoClock { clock: "18:00".into(), phase_ru: "Закат" }
        );
        assert_eq!(
            format_photo_clock(0.75),
            PhotoClock { clock: "00:00".into(), phase_ru: "Ночь" }
        );
        assert_eq!(
            format_photo_clock(0.95),
            PhotoClock { clock: "04:47".into(), phase_ru: "Предрассвет" }
        );
    }
}
