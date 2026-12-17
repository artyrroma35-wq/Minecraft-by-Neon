//! Pure Rust 3D Geo-World Marker System: floating place billboards, pulsing sky-beams,
//! golden GPS tracking beacon, and elevated route ribbons.
//! Ported 1:1 from `src/engine/systems/geoMarkers.ts`.

use std::collections::HashSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GeoArchetype {
    Landmark,
    Skyscraper,
    Worship,
    Civic,
    Arena,
    Park,
    Cafe,
    Transit,
    Residential,
}

impl GeoArchetype {
    #[must_use]
    pub const fn height(self) -> i32 {
        match self {
            Self::Skyscraper => 18,
            Self::Landmark => 14,
            Self::Worship | Self::Arena => 12,
            Self::Civic => 10,
            Self::Transit => 7,
            Self::Cafe | Self::Residential => 6,
            Self::Park => 3,
        }
    }

    #[must_use]
    pub const fn label_ru(self) -> &'static str {
        match self {
            Self::Landmark => "Достопримечательность",
            Self::Skyscraper => "Небоскрёб",
            Self::Worship => "Храм",
            Self::Civic => "Общественное здание",
            Self::Arena => "Стадион",
            Self::Park => "Парк",
            Self::Cafe => "Кафе",
            Self::Transit => "Станция",
            Self::Residential => "Жилой квартал",
        }
    }

    #[must_use]
    pub const fn is_major(self) -> bool {
        matches!(
            self,
            Self::Landmark | Self::Skyscraper | Self::Worship | Self::Civic | Self::Arena
        )
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct GeoWorldPlace {
    pub id: String,
    pub name: String,
    pub archetype: GeoArchetype,
    pub x: i32,
    pub z: i32,
    pub color: String,
    pub rating: Option<f32>,
    pub distance_meters: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GeoPlaceVisual {
    pub place: GeoWorldPlace,
    pub position: [f64; 3],
    pub base_y: f64,
    pub discovered: bool,
    pub title_display: String,
    pub subtitle_display: String,
    pub beam_height: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GpsTrackedBeam {
    pub visible: bool,
    pub position: [f64; 3],
    pub rot_y: f64,
}

#[derive(Debug, Clone, Default)]
pub struct GeoPlaceMarkerSystem {
    pub visible: bool,
    pub visuals: Vec<GeoPlaceVisual>,
    pub tracked_beam: Option<GpsTrackedBeam>,
    pub tracked_place_id: Option<String>,
    pub route_ribbon_points: Vec<[f64; 3]>,
    pub elapsed_time: f64,
}

impl GeoPlaceMarkerSystem {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_visible(&mut self, visible: bool) {
        self.visible = visible;
    }

    pub fn update(&mut self, dt: f64) {
        if !self.visible {
            return;
        }
        self.elapsed_time += dt;
        let t = self.elapsed_time;
        for (i, v) in self.visuals.iter_mut().enumerate() {
            v.position[1] = v.base_y + (t * 1.6 + i as f64 * 0.9).sin() * 0.24;
        }
        if let Some(ref mut beam) = self.tracked_beam
            && beam.visible
        {
            beam.rot_y += dt * 1.1;
        }
    }

    pub fn set_tracked_place(&mut self, place_id: Option<&str>) {
        self.tracked_place_id = place_id.map(String::from);
        let Some(ref mut beam) = self.tracked_beam else {
            return;
        };
        let Some(pid) = place_id else {
            beam.visible = false;
            return;
        };
        if let Some(target) = self.visuals.iter().find(|v| v.place.id == pid) {
            beam.position = [
                f64::from(target.place.x) + 0.5,
                target.base_y + 12.0,
                f64::from(target.place.z) + 0.5,
            ];
            beam.visible = true;
        } else {
            beam.visible = false;
        }
    }

    pub fn mark_place_discovered(&mut self, place_id: &str) {
        if let Some(v) = self.visuals.iter_mut().find(|item| item.place.id == place_id) {
            if v.discovered {
                return;
            }
            v.discovered = true;
            v.title_display = format_sign_title(&v.place.name, true);
        }
    }

    pub fn clear(&mut self) {
        self.visuals.clear();
        self.tracked_beam = None;
        self.route_ribbon_points.clear();
    }

    pub fn rebuild<F>(
        &mut self,
        places: &[GeoWorldPlace],
        route_points: &[(i32, i32)],
        sea_level: i32,
        visible: bool,
        discovered_ids: &HashSet<String>,
        tracked_place_id: Option<&str>,
        get_surface_height: F,
    ) where
        F: Fn(i32, i32) -> i32,
    {
        self.clear();
        self.visible = visible;

        for place in places {
            let surf_y = get_surface_height(place.x, place.z).max(sea_level + 1);
            let struct_h = place.archetype.height();
            let discovered = discovered_ids.contains(&place.id);
            let base_y = f64::from(surf_y + struct_h) + 3.0;
            let beam_height = if place.archetype.is_major() {
                Some(if place.archetype == GeoArchetype::Landmark {
                    32.0
                } else {
                    24.0
                })
            } else {
                None
            };
            self.visuals.push(GeoPlaceVisual {
                title_display: format_sign_title(&place.name, discovered),
                subtitle_display: format_sign_subtitle(place),
                place: place.clone(),
                position: [f64::from(place.x) + 0.5, base_y, f64::from(place.z) + 0.5],
                base_y,
                discovered,
                beam_height,
            });
        }

        self.tracked_beam = Some(GpsTrackedBeam {
            visible: false,
            position: [0.0; 3],
            rot_y: 0.0,
        });

        if route_points.len() >= 2 {
            for &(rx, rz) in route_points {
                let surf_y = get_surface_height(rx, rz).max(sea_level + 1);
                self.route_ribbon_points.push([
                    f64::from(rx) + 0.5,
                    f64::from(surf_y) + 1.35,
                    f64::from(rz) + 0.5,
                ]);
            }
        }

        if let Some(pid) = tracked_place_id {
            self.set_tracked_place(Some(pid));
        }
    }
}

#[must_use]
pub fn format_sign_title(name: &str, discovered: bool) -> String {
    let raw = if discovered {
        format!("✓ {name}")
    } else {
        name.to_string()
    };
    let mut chars = raw.chars();
    let collected: String = chars.by_ref().take(25).collect();
    if chars.next().is_some() {
        format!("{collected}…")
    } else {
        raw
    }
}

#[must_use]
pub fn format_sign_subtitle(place: &GeoWorldPlace) -> String {
    let rating = place
        .rating
        .map(|r| format!("★ {r:.1} · "))
        .unwrap_or_default();
    let dist = if place.distance_meters > 0 {
        format!("{} м", place.distance_meters)
    } else {
        "рядом".to_string()
    };
    format!("{rating}{} · {dist}", place.archetype.label_ru())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_geo_markers_tracks_gps_and_marks_discovered() {
        let mut sys = GeoPlaceMarkerSystem::new();
        let places = vec![GeoWorldPlace {
            id: "p1".to_string(),
            name: "Красная площадь".to_string(),
            archetype: GeoArchetype::Landmark,
            x: 12,
            z: -8,
            color: "#f59e0b".to_string(),
            rating: Some(4.9),
            distance_meters: 240,
        }];
        sys.rebuild(
            &places,
            &[(0, 0), (12, -8)],
            20,
            true,
            &HashSet::new(),
            Some("p1"),
            |_, _| 22,
        );
        assert_eq!(sys.visuals.len(), 1);
        assert!(sys.tracked_beam.unwrap().visible);
        assert_eq!(sys.route_ribbon_points.len(), 2);

        sys.mark_place_discovered("p1");
        assert!(sys.visuals[0].discovered);
        assert!(sys.visuals[0].title_display.starts_with("✓ "));
    }
}
