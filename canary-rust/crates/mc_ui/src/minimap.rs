//! Pure Rust ViewModel port of `src/components/Minimap.tsx` — 84×84px minimap
//! terrain pixel cache tracker, mob/player blip projection, and player arrow heading.

pub const MINIMAP_CANVAS_PX: f32 = 84.0;
pub const MINIMAP_GRID_SIDE: usize = 21;
pub const MINIMAP_CELL_COUNT: usize = MINIMAP_GRID_SIDE * MINIMAP_GRID_SIDE;
pub const MINIMAP_REFRESH_MS: u32 = 220;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MinimapBlipInput {
    pub dx: f32,
    pub dz: f32,
    pub hostile: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MinimapPlayerInput {
    pub dx: f32,
    pub dz: f32,
    pub color: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProjectedMinimapBlip {
    pub px: i32,
    pub py: i32,
    pub fill_color: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectedMinimapPlayer {
    pub px: i32,
    pub py: i32,
    pub color: String,
}

#[derive(Debug, Clone)]
pub struct MinimapFrame {
    pub terrain_dirty: bool,
    pub arrow_angle_rad: f32,
    pub mobs: Vec<ProjectedMinimapBlip>,
    pub players: Vec<ProjectedMinimapPlayer>,
}

#[derive(Debug, Default, Clone)]
pub struct MinimapRendererState {
    last_terrain_version: i64,
}

impl MinimapRendererState {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            last_terrain_version: -1,
        }
    }

    /// Projects entities and computes terrain cache invalidation for the 84×84px minimap.
    pub fn build_frame(
        &mut self,
        terrain_version: i64,
        yaw_rad: f32,
        mobs: &[MinimapBlipInput],
        players: &[MinimapPlayerInput],
    ) -> MinimapFrame {
        let terrain_dirty = terrain_version != self.last_terrain_version;
        if terrain_dirty {
            self.last_terrain_version = terrain_version;
        }

        let half_px = MINIMAP_CANVAS_PX * 0.5;
        let span = half_px - 5.0;

        let projected_mobs = mobs
            .iter()
            .map(|m| ProjectedMinimapBlip {
                px: (half_px + m.dx * span).round() as i32,
                py: (half_px + m.dz * span).round() as i32,
                fill_color: if m.hostile { "#d44545" } else { "#7ec850" },
            })
            .collect();

        let projected_players = players
            .iter()
            .map(|p| {
                let cx = p.dx.clamp(-1.0, 1.0);
                let cz = p.dz.clamp(-1.0, 1.0);
                ProjectedMinimapPlayer {
                    px: (half_px + cx * span).round() as i32,
                    py: (half_px + cz * span).round() as i32,
                    color: if p.color.is_empty() {
                        "#d4d4d4".to_string()
                    } else {
                        p.color.clone()
                    },
                }
            })
            .collect();

        let fx = -yaw_rad.sin();
        let fz = -yaw_rad.cos();
        let arrow_angle_rad = fz.atan2(fx);

        MinimapFrame {
            terrain_dirty,
            arrow_angle_rad,
            mobs: projected_mobs,
            players: projected_players,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caches_terrain_version_and_projects_blips() {
        let mut mm = MinimapRendererState::new();
        let f1 = mm.build_frame(
            1,
            0.0,
            &[MinimapBlipInput {
                dx: 0.5,
                dz: -0.5,
                hostile: true,
            }],
            &[],
        );
        assert!(f1.terrain_dirty);
        assert_eq!(f1.mobs[0].fill_color, "#d44545");

        let f2 = mm.build_frame(1, 0.0, &[], &[]);
        assert!(!f2.terrain_dirty);
    }
}
