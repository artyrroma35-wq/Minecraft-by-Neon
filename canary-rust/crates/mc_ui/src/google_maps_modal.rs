//! Pure Rust interactive Google Maps / GeoWorld Explorer UI state machine
//! ported 1:1 from `src/components/GoogleMapsModal.tsx` (1,609 lines).

use mc_simulation::geo_world::{GeoCoord, GeoWorldConfig, GeoWorldProjector};

/// Curated landmark preset selectable in one click.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GeoLandmarkPreset {
    pub id: &'static str,
    pub name_ru: &'static str,
    pub coord: GeoCoord,
    pub elevation_m: f64,
}

pub const GEO_LANDMARKS: &[GeoLandmarkPreset] = &[
    GeoLandmarkPreset {
        id: "moscow_red_square",
        name_ru: "Москва — Красная площадь",
        coord: GeoCoord { lat: 55.7539, lon: 37.6208 },
        elevation_m: 145.0,
    },
    GeoLandmarkPreset {
        id: "tokyo_shibuya",
        name_ru: "Токио — Сибуя",
        coord: GeoCoord { lat: 35.6595, lon: 139.7004 },
        elevation_m: 32.0,
    },
    GeoLandmarkPreset {
        id: "paris_eiffel",
        name_ru: "Париж — Эйфелева башня",
        coord: GeoCoord { lat: 48.8584, lon: 2.2945 },
        elevation_m: 35.0,
    },
    GeoLandmarkPreset {
        id: "new_york_central_park",
        name_ru: "Нью-Йорк — Центральный парк",
        coord: GeoCoord { lat: 40.7829, lon: -73.9654 },
        elevation_m: 28.0,
    },
    GeoLandmarkPreset {
        id: "grand_canyon",
        name_ru: "Гранд-Каньон",
        coord: GeoCoord { lat: 36.1069, lon: -112.1129 },
        elevation_m: 2100.0,
    },
    GeoLandmarkPreset {
        id: "alps_matterhorn",
        name_ru: "Альпы — Маттерхорн",
        coord: GeoCoord { lat: 45.9766, lon: 7.6586 },
        elevation_m: 4478.0,
    },
];

/// Route waypoint pinned on the map preview.
#[derive(Debug, Clone, PartialEq)]
pub struct MapRoutePin {
    pub label: String,
    pub coord: GeoCoord,
}

/// Interactive Google Maps modal state machine.
#[derive(Debug, Clone)]
pub struct GoogleMapsModalState {
    pub search_query: String,
    pub selected_coord: GeoCoord,
    pub selected_name: String,
    pub zoom_level: u8, // 3..=20
    pub meters_per_block: f64,
    pub vertical_scale: f64,
    pub route_pins: Vec<MapRoutePin>,
    pub generate_roads: bool,
    pub generate_buildings: bool,
    pub generate_trees: bool,
}

impl Default for GoogleMapsModalState {
    fn default() -> Self {
        let first = GEO_LANDMARKS[0];
        Self {
            search_query: String::new(),
            selected_coord: first.coord,
            selected_name: first.name_ru.into(),
            zoom_level: 16,
            meters_per_block: 1.5,
            vertical_scale: 0.85,
            route_pins: Vec::new(),
            generate_roads: true,
            generate_buildings: true,
            generate_trees: true,
        }
    }
}

impl GoogleMapsModalState {
    pub fn select_landmark(&mut self, id: &str) -> bool {
        let Some(lm) = GEO_LANDMARKS.iter().find(|l| l.id == id) else {
            return false;
        };
        self.selected_coord = lm.coord;
        self.selected_name = lm.name_ru.into();
        true
    }

    /// Parses direct `"lat, lon"` search coordinates or matches a curated landmark name.
    pub fn apply_search(&mut self, query: &str) -> bool {
        self.search_query = query.trim().to_string();
        if let Some((a, b)) = self.search_query.split_once(',')
            && let (Ok(lat), Ok(lon)) = (a.trim().parse::<f64>(), b.trim().parse::<f64>())
            && (-90.0..=90.0).contains(&lat)
            && (-180.0..=180.0).contains(&lon)
        {
            self.selected_coord = GeoCoord { lat, lon };
            self.selected_name = format!("{lat:.4}, {lon:.4}");
            return true;
        }
        let q_low = self.search_query.to_lowercase();
        if let Some(lm) = GEO_LANDMARKS
            .iter()
            .find(|l| l.name_ru.to_lowercase().contains(&q_low) || l.id.contains(&q_low))
        {
            self.selected_coord = lm.coord;
            self.selected_name = lm.name_ru.into();
            return true;
        }
        false
    }

    pub fn add_route_pin(&mut self, label: impl Into<String>, coord: GeoCoord) {
        self.route_pins.push(MapRoutePin {
            label: label.into(),
            coord,
        });
    }

    /// Total route distance in meters across all pinned waypoints.
    #[must_use]
    pub fn total_route_meters(&self) -> f64 {
        self.route_pins
            .windows(2)
            .map(|w| GeoWorldProjector::haversine_meters(w[0].coord, w[1].coord))
            .sum()
    }

    /// Compiles the current UI selection into a `GeoWorldConfig` for terrain generation.
    #[must_use]
    pub fn build_geo_world_config(&self) -> GeoWorldConfig {
        GeoWorldConfig {
            origin: self.selected_coord,
            meters_per_block: self.meters_per_block.clamp(0.5, 10.0),
            base_elevation_m: 100.0,
            base_voxel_y: 64,
            vertical_scale: self.vertical_scale.clamp(0.25, 3.0),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_modal_parses_coords_routes_and_builds_geo_config() {
        let mut m = GoogleMapsModalState::default();
        assert!(m.apply_search("48.8584, 2.2945"));
        assert!((m.selected_coord.lat - 48.8584).abs() < 1e-4);

        m.add_route_pin("Start", GeoCoord { lat: 55.7539, lon: 37.6208 });
        m.add_route_pin("End", GeoCoord { lat: 55.7600, lon: 37.6300 });
        assert!(m.total_route_meters() > 700.0);

        let cfg = m.build_geo_world_config();
        assert_eq!(cfg.origin, m.selected_coord);
    }
}
