//! Pure Rust ViewModel port of `src/components/GeoExplorerModal.tsx`.

use std::collections::HashSet;

#[derive(Debug, Clone, PartialEq)]
pub struct GeoExplorerPlaceItem {
    pub id: String,
    pub name: String,
    pub archetype_label_ru: String,
    pub distance_meters: u32,
    pub rating: Option<f32>,
    pub color: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GeoExplorerState {
    pub place_name: String,
    pub lat: f64,
    pub lng: f64,
    pub elevation_m: i32,
    pub arch_style_label_ru: String,
    pub weather_text: Option<String>,
    pub temperature_c: Option<f32>,
    pub route_summary: Option<String>,
    pub aerial_tour_active: bool,
    pub tracked_place_id: Option<String>,
    pub places: Vec<GeoExplorerPlaceItem>,
    pub discovered_ids: HashSet<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GeoPlaceRowView {
    pub id: String,
    pub display_title: String,
    pub archetype_label_ru: String,
    pub distance_label: String,
    pub rating_label: Option<String>,
    pub is_tracked: bool,
    pub is_discovered: bool,
}

impl GeoExplorerState {
    #[must_use]
    pub fn discovered_count(&self) -> usize {
        self.discovered_ids.len()
    }

    #[must_use]
    pub fn total_count(&self) -> usize {
        self.places.len()
    }

    #[must_use]
    pub fn tour_button_label(&self) -> &'static str {
        if self.aerial_tour_active {
            "Остановить тур"
        } else {
            "3D-облёт района"
        }
    }

    pub fn toggle_track_place(&mut self, place_id: &str) {
        if self.tracked_place_id.as_deref() == Some(place_id) {
            self.tracked_place_id = None;
        } else {
            self.tracked_place_id = Some(place_id.to_string());
        }
    }

    #[must_use]
    pub fn place_rows(&self) -> Vec<GeoPlaceRowView> {
        self.places
            .iter()
            .map(|p| {
                let is_discovered = self.discovered_ids.contains(&p.id);
                let is_tracked = self.tracked_place_id.as_deref() == Some(p.id.as_str());
                GeoPlaceRowView {
                    id: p.id.clone(),
                    display_title: if is_discovered {
                        format!("✓ {}", p.name)
                    } else {
                        p.name.clone()
                    },
                    archetype_label_ru: p.archetype_label_ru.clone(),
                    distance_label: format!("{} м", p.distance_meters),
                    rating_label: p.rating.map(|r| format!("★ {r:.1}")),
                    is_tracked,
                    is_discovered,
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracks_places_and_formats_discovery_prefix() {
        let mut geo = GeoExplorerState {
            place_name: "Москва".into(),
            lat: 55.7558,
            lng: 37.6173,
            elevation_m: 156,
            arch_style_label_ru: "Европейский".into(),
            weather_text: Some("Ясно".into()),
            temperature_c: Some(21.4),
            route_summary: None,
            aerial_tour_active: false,
            tracked_place_id: None,
            places: vec![GeoExplorerPlaceItem {
                id: "p1".into(),
                name: "Кремль".into(),
                archetype_label_ru: "Достопримечательность".into(),
                distance_meters: 120,
                rating: Some(4.9),
                color: "#ef4444".into(),
            }],
            discovered_ids: HashSet::from(["p1".to_string()]),
        };
        geo.toggle_track_place("p1");
        let rows = geo.place_rows();
        assert_eq!(rows[0].display_title, "✓ Кремль");
        assert!(rows[0].is_tracked);
    }
}
