//! Pure Rust ViewModel port of `src/components/WorldMapModal.tsx` — interactive
//! world map coordinate picker, canvas-to-world projection, and waypoint management.

use mc_math::waypoint_nav::{map_canvas_to_world_coords, DimensionId, TrackedWaypointTarget};
use mc_telemetry::i18n::t_dimension;

pub const WORLD_MAP_RADIUS: i32 = 64;
pub const WORLD_MAP_CANVAS_W: f64 = 540.0;
pub const WORLD_MAP_CANVAS_H: f64 = 460.0;
pub const WAYPOINT_COLORS: [&str; 6] = [
    "#5c94b8", "#5a9649", "#e6c24a", "#c96f8b", "#d97a38", "#9673b8",
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MapMarker {
    pub id: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub dimension: String,
    pub color: String,
    pub is_landmark: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CanvasPoint {
    pub cx: f64,
    pub cy: f64,
}

#[derive(Debug, Clone)]
pub struct WorldMapModalState {
    pub dimension: String,
    pub sample_center_x: f64,
    pub sample_center_z: f64,
    pub wp_name: String,
    pub wp_color: String,
    pub hover_coords: Option<(i32, i32)>,
    pub picked_coords: Option<(i32, i32)>,
    pub tracked_waypoint_id: Option<String>,
    pub geo_place_name: Option<String>,
}

impl WorldMapModalState {
    #[must_use]
    pub fn new(dimension: impl Into<String>, player_x: f64, player_z: f64) -> Self {
        Self {
            dimension: dimension.into(),
            sample_center_x: player_x,
            sample_center_z: player_z,
            wp_name: String::new(),
            wp_color: WAYPOINT_COLORS[0].to_string(),
            hover_coords: None,
            picked_coords: None,
            tracked_waypoint_id: None,
            geo_place_name: None,
        }
    }

    #[must_use]
    pub fn title_ru(&self) -> String {
        let place = match (&self.geo_place_name, self.dimension.as_str()) {
            (Some(name), "overworld") => name.as_str(),
            _ => t_dimension(&self.dimension),
        };
        format!("Карта мира — {place}")
    }

    #[must_use]
    pub fn world_to_canvas(&self, wx: f64, wz: f64) -> CanvasPoint {
        let r = WORLD_MAP_RADIUS as f64;
        CanvasPoint {
            cx: ((wx - (self.sample_center_x - r)) / (r * 2.0)) * WORLD_MAP_CANVAS_W,
            cy: ((wz - (self.sample_center_z - r)) / (r * 2.0)) * WORLD_MAP_CANVAS_H,
        }
    }

    pub fn hover_normalized(&mut self, norm_x: f64, norm_y: f64) -> (i32, i32) {
        let (wx, wz) = map_canvas_to_world_coords(
            norm_x,
            norm_y,
            self.sample_center_x,
            self.sample_center_z,
            WORLD_MAP_RADIUS as f64,
        );
        self.hover_coords = Some((wx, wz));
        (wx, wz)
    }

    pub fn click_normalized(&mut self, norm_x: f64, norm_y: f64) -> (i32, i32) {
        let (wx, wz) = map_canvas_to_world_coords(
            norm_x,
            norm_y,
            self.sample_center_x,
            self.sample_center_z,
            WORLD_MAP_RADIUS as f64,
        );
        self.picked_coords = Some((wx, wz));
        (wx, wz)
    }

    /// Toggles compass navigation toward the given waypoint/landmark marker.
    pub fn toggle_track(&mut self, marker: &MapMarker) -> Option<TrackedWaypointTarget> {
        if self.tracked_waypoint_id.as_deref() == Some(marker.id.as_str()) {
            self.tracked_waypoint_id = None;
            None
        } else {
            self.tracked_waypoint_id = Some(marker.id.clone());
            let dim = match marker.dimension.as_str() {
                "nether" => DimensionId::Nether,
                "end" | "the_end" => DimensionId::TheEnd,
                _ => DimensionId::Overworld,
            };
            Some(TrackedWaypointTarget {
                id: marker.id.clone(),
                name: marker.name.clone(),
                x: marker.x as f64,
                y: marker.y as f64,
                z: marker.z as f64,
                dimension: dim,
                color: marker.color.clone(),
                is_landmark: marker.is_landmark,
            })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn projects_center_and_picks_coordinates() {
        let mut map = WorldMapModalState::new("overworld", 100.0, -50.0);
        let center = map.world_to_canvas(100.0, -50.0);
        assert!((center.cx - WORLD_MAP_CANVAS_W * 0.5).abs() < 1e-6);
        assert!((center.cy - WORLD_MAP_CANVAS_H * 0.5).abs() < 1e-6);

        let picked = map.click_normalized(0.5, 0.5);
        assert_eq!(picked, (100, -50));
    }
}
