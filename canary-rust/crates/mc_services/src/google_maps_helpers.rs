//! Pure Rust port of `src/services/googleMapsHelpers.ts` — Google Maps quota
//! detection, lat/lng to Minecraft seed conversion, and Russian geo formatting.

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LatLngPoint {
    pub lat: f64,
    pub lng: f64,
}

/// Detects whether an API error status or message indicates Google Maps quota exhaustion.
#[must_use]
pub fn is_maps_quota_error(status_code: Option<u16>, status_str: Option<&str>, message: &str) -> bool {
    if status_code == Some(429) {
        return true;
    }
    if matches!(status_str, Some("RESOURCE_EXHAUSTED" | "OVER_QUERY_LIMIT")) {
        return true;
    }
    if message.contains("RESOURCE_EXHAUSTED")
        || message.contains("OVER_QUERY_LIMIT")
        || message.contains("OverQuotaMapError")
        || message.contains("QuotaExceededError")
    {
        return true;
    }
    // Word-boundary check for `429`
    message
        .split(|c: char| !c.is_ascii_alphanumeric())
        .any(|tok| tok == "429")
}

/// Converts WGS-84 coordinates and an optional place label into a deterministic Minecraft seed.
#[must_use]
pub fn coords_to_minecraft_seed(lat: f64, lng: f64, label: Option<&str>) -> String {
    let lat_num = if lat.is_finite() { lat } else { 0.0 };
    let lng_num = if lng.is_finite() { lng } else { 0.0 };
    let lat_digits = format!("{:.2}", lat_num.abs()).replace('.', "");
    let lng_digits = format!("{:.2}", lng_num.abs()).replace('.', "");
    let lat_tag = format!("{lat_digits}{}", if lat_num >= 0.0 { 'N' } else { 'S' });
    let lng_tag = format!("{lng_digits}{}", if lng_num >= 0.0 { 'E' } else { 'W' });

    let clean_label: String = label
        .unwrap_or("")
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .map(|c| c.to_ascii_uppercase())
        .take(10)
        .collect();

    let base = if clean_label.is_empty() {
        format!("GEO-{lat_tag}-{lng_tag}")
    } else {
        format!("GEO-{clean_label}-{lat_tag}-{lng_tag}")
    };
    base.chars().take(32).collect()
}

/// Formats coordinates in Russian notation (`55.7558° с.ш., 37.6173° в.д.`).
#[must_use]
pub fn format_lat_lng_ru(lat: f64, lng: f64) -> String {
    let lat_dir = if lat >= 0.0 { "с.ш." } else { "ю.ш." };
    let lng_dir = if lng >= 0.0 { "в.д." } else { "з.д." };
    format!("{:.4}° {lat_dir}, {:.4}° {lng_dir}", lat.abs(), lng.abs())
}

#[must_use]
pub fn format_distance_meters(meters: Option<f64>) -> String {
    let Some(m) = meters else {
        return "—".to_string();
    };
    if !m.is_finite() || m < 0.0 {
        return "—".to_string();
    }
    if m < 1000.0 {
        return format!("{} м", m.round() as u64);
    }
    let km = m / 1000.0;
    if km >= 100.0 {
        format!("{} км", km.round() as u64)
    } else {
        format!("{km:.1} км")
    }
}

#[must_use]
pub fn format_duration_seconds(seconds: Option<f64>) -> String {
    let Some(s) = seconds else {
        return "—".to_string();
    };
    if !s.is_finite() || s < 0.0 {
        return "—".to_string();
    }
    let total_minutes = ((s / 60.0).round() as u64).max(1);
    if total_minutes < 60 {
        return format!("{total_minutes} мин");
    }
    let hours = total_minutes / 60;
    let mins = total_minutes % 60;
    if mins > 0 {
        format!("{hours} ч {mins} мин")
    } else {
        format!("{hours} ч")
    }
}

/// Parses a Google Routes API duration string like `"1234s"` or `"45.5s"` into seconds.
#[must_use]
pub fn parse_route_duration_str(duration: &str) -> Option<f64> {
    let num_str = duration.strip_suffix('s')?;
    let val = num_str.parse::<f64>().ok()?;
    if val.is_finite() && val >= 0.0 {
        Some(val)
    } else {
        None
    }
}

#[must_use]
pub fn sanitize_maps_waypoint_name(label: &str, lat: f64, lng: f64) -> String {
    let trimmed: String = label.trim().chars().take(40).collect();
    if !trimmed.is_empty() {
        trimmed
    } else {
        format!("Точка {lat:.2}, {lng:.2}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_coords_and_formats_ru() {
        assert_eq!(
            coords_to_minecraft_seed(55.7558, 37.6173, Some("Moscow")),
            "GEO-MOSCOW-5576N-3762E"
        );
        assert_eq!(
            format_lat_lng_ru(55.7558, -37.6173),
            "55.7558° с.ш., 37.6173° з.д."
        );
        assert_eq!(format_distance_meters(Some(1500.0)), "1.5 км");
        assert_eq!(format_duration_seconds(Some(5400.0)), "1 ч 30 мин");
        assert_eq!(parse_route_duration_str("320.5s"), Some(320.5));
        assert!(is_maps_quota_error(None, None, "HTTP 429 error"));
    }
}
