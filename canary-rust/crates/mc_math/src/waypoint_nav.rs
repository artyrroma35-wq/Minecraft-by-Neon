//! Port of `src/game/waypointNav.ts`.
//!
//! Live HUD waypoint compass navigation, 8-way directional arrows, Russian metric
//! distance formatting, and normalized WorldMap canvas-to-world projection.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DimensionId {
    Overworld,
    Nether,
    TheEnd,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TrackedWaypointTarget {
    pub id: String,
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub dimension: DimensionId,
    pub color: String,
    pub is_landmark: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WaypointCoords {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct WaypointNavReadout {
    pub horizontal_dist: f64,
    pub vertical_delta: i32,
    /// Absolute compass bearing in degrees `[0..360)`, `0` = North (`-Z`), `90` = East (`+X`).
    pub bearing_deg: i32,
    /// Signed relative angle to player facing in `(-180..180]`.
    pub relative_deg: i32,
    /// 8-way directional arrow relative to where player is looking (`'★'` on arrival).
    pub arrow: &'static str,
    pub arrived: bool,
    pub distance_label: String,
    pub elevation_label: String,
}

const DIRECTION_ARROWS: [&str; 8] = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];

#[inline(always)]
fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// Formats block distances into compact Russian meters/kilometers (`"1.5 км"` / `"420 м"`).
#[must_use]
pub fn format_distance_meters(blocks: f64) -> String {
    let rounded = js_round(blocks).max(0.0) as u64;
    if rounded >= 1000 {
        format!("{:.1} км", (rounded as f64) / 1000.0)
    } else {
        format!("{rounded} м")
    }
}

/// Computes live HUD navigation guidance from player position & compass heading toward `target`.
#[must_use]
pub fn compute_waypoint_navigation(
    player_x: f64,
    player_y: f64,
    player_z: f64,
    heading_deg: f64,
    target: WaypointCoords,
    arrival_radius: f64,
) -> WaypointNavReadout {
    let dx = target.x - player_x;
    let dz = target.z - player_z;
    let dy = js_round(target.y - player_y) as i32;
    let horizontal_dist = dx.hypot(dz);

    let bearing_deg = ((dx.atan2(-dz).to_degrees()) + 360.0).rem_euclid(360.0);
    let norm_heading = heading_deg.rem_euclid(360.0);

    let mut relative_deg = (bearing_deg - norm_heading + 540.0).rem_euclid(360.0) - 180.0;
    if relative_deg <= -180.0 {
        relative_deg += 360.0;
    }

    let octant = (js_round((relative_deg + 360.0).rem_euclid(360.0) / 45.0) as usize) % 8;
    let arrived = horizontal_dist <= arrival_radius && dy.abs() <= 12;
    let arrow = if arrived { "★" } else { DIRECTION_ARROWS[octant] };

    let elevation_label = if dy >= 4 {
        format!("▲+{dy}")
    } else if dy <= -4 {
        format!("▼{dy}")
    } else {
        String::new()
    };

    WaypointNavReadout {
        horizontal_dist,
        vertical_delta: dy,
        bearing_deg: js_round(bearing_deg) as i32,
        relative_deg: js_round(relative_deg) as i32,
        arrow,
        arrived,
        distance_label: format_distance_meters(horizontal_dist),
        elevation_label,
    }
}

/// Converts a normalized `[0..1]` click/hover position on the WorldMap canvas to integer `(x, z)`.
#[must_use]
#[inline]
pub fn map_canvas_to_world_coords(
    norm_x: f64,
    norm_y: f64,
    center_x: f64,
    center_z: f64,
    radius: f64,
) -> (i32, i32) {
    let cx = norm_x.clamp(0.0, 1.0);
    let cy = norm_y.clamp(0.0, 1.0);
    (
        js_round(center_x - radius + cx * radius * 2.0) as i32,
        js_round(center_z - radius + cy * radius * 2.0) as i32,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_meters_and_kilometers() {
        assert_eq!(format_distance_meters(42.4), "42 м");
        assert_eq!(format_distance_meters(1540.0), "1.5 км");
    }

    #[test]
    fn computes_cardinal_arrows_elevation_and_arrival() {
        let north = compute_waypoint_navigation(
            0.0,
            20.0,
            0.0,
            0.0,
            WaypointCoords {
                x: 0.0,
                y: 28.0,
                z: -50.0,
            },
            5.5,
        );
        assert_eq!(north.arrow, "↑");
        assert_eq!(north.bearing_deg, 0);
        assert_eq!(north.elevation_label, "▲+8");
        assert!(!north.arrived);

        let right = compute_waypoint_navigation(
            0.0,
            20.0,
            0.0,
            0.0,
            WaypointCoords {
                x: 50.0,
                y: 10.0,
                z: 0.0,
            },
            5.5,
        );
        assert_eq!(right.arrow, "→");
        assert_eq!(right.elevation_label, "▼-10");

        let arrived = compute_waypoint_navigation(
            0.0,
            20.0,
            0.0,
            90.0,
            WaypointCoords {
                x: 2.0,
                y: 22.0,
                z: 1.0,
            },
            5.5,
        );
        assert!(arrived.arrived);
        assert_eq!(arrived.arrow, "★");
    }

    #[test]
    fn maps_world_canvas_corners_and_center() {
        assert_eq!(map_canvas_to_world_coords(0.5, 0.5, 100.0, -50.0, 64.0), (100, -50));
        assert_eq!(map_canvas_to_world_coords(0.0, 1.0, 0.0, 0.0, 32.0), (-32, 32));
    }
}
