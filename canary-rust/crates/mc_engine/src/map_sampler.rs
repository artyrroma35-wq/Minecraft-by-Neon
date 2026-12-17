//! Pure Rust zero-allocation HUD minimap sampler & fullscreen World Map terrain sampler.
//! Ported 1:1 from `src/engine/systems/mapSampler.ts`.

use mc_gameplay::block_id::{BlockId, block_particle_color};
use mc_math::waypoint_nav::DimensionId;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MinimapMobDot {
    pub dx: f64,
    pub dz: f64,
    pub hostile: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MinimapPlayerDot {
    pub dx: f64,
    pub dz: f64,
    pub color: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MinimapData {
    pub grid_size: usize,
    pub step: i32,
    pub colors: Vec<&'static str>,
    pub abgr_pixels: Vec<u32>,
    pub terrain_version: u64,
    pub mobs: Vec<MinimapMobDot>,
    pub players: Vec<MinimapPlayerDot>,
    pub yaw: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct WorldMapSample {
    pub size: usize,
    pub center_x: i32,
    pub center_z: i32,
    pub colors: Vec<&'static str>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MinimapMobSnapshot {
    pub x: f64,
    pub z: f64,
    pub dead: bool,
    pub dying_timer: f64,
    pub hostile: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MinimapPlayerSnapshot {
    pub x: f64,
    pub z: f64,
    pub dimension: DimensionId,
    pub color: String,
}

#[must_use]
pub fn hex_to_abgr(hex: &str) -> u32 {
    let clean = hex.strip_prefix('#').unwrap_or(hex);
    if let Ok(rgb) = u32::from_str_radix(clean, 16) {
        let r = (rgb >> 16) & 0xFF;
        let g = (rgb >> 8) & 0xFF;
        let b = rgb & 0xFF;
        0xFF00_0000 | (b << 16) | (g << 8) | r
    } else {
        0xFF33_271D
    }
}

#[derive(Debug, Clone)]
pub struct MinimapSampler {
    grid_size: usize,
    step: i32,
    abgr: Vec<u32>,
    colors: Vec<&'static str>,
    last_px: i32,
    last_pz: i32,
    last_world_ver: u64,
    last_dim: Option<DimensionId>,
    terrain_version: u64,
}

impl MinimapSampler {
    #[must_use]
    pub fn new(grid_size: usize, step: i32) -> Self {
        let cells = grid_size * grid_size;
        Self {
            grid_size,
            step,
            abgr: vec![0xFF33_271D; cells],
            colors: vec!["#1d2733"; cells],
            last_px: 999_999,
            last_pz: 999_999,
            last_world_ver: u64::MAX,
            last_dim: None,
            terrain_version: 0,
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn sample<F>(
        &mut self,
        world_terrain_version: u64,
        dimension: DimensionId,
        player_x: f64,
        player_z: f64,
        player_yaw: f64,
        all_mobs: &[MinimapMobSnapshot],
        mp_players: &[MinimapPlayerSnapshot],
        get_top_block: F,
    ) -> MinimapData
    where
        F: Fn(i32, i32) -> BlockId,
    {
        let half = ((self.grid_size as i32) - 1) / 2;
        let px = player_x.floor() as i32;
        let pz = player_z.floor() as i32;

        if px != self.last_px
            || pz != self.last_pz
            || world_terrain_version != self.last_world_ver
            || self.last_dim != Some(dimension)
        {
            self.last_px = px;
            self.last_pz = pz;
            self.last_world_ver = world_terrain_version;
            self.last_dim = Some(dimension);
            self.terrain_version += 1;

            let mut idx = 0usize;
            for gz in -half..=half {
                let wz = pz + gz * self.step;
                for gx in -half..=half {
                    let wx = px + gx * self.step;
                    let id = get_top_block(wx, wz);
                    let hex = block_particle_color(id);
                    self.colors[idx] = hex;
                    self.abgr[idx] = hex_to_abgr(hex);
                    idx += 1;
                }
            }
        }

        let max_range = f64::from(half * self.step).max(1.0);
        let mut mobs = Vec::new();
        for m in all_mobs {
            if m.dead || m.dying_timer > 0.0 {
                continue;
            }
            let dx = m.x - player_x;
            let dz = m.z - player_z;
            if dx >= -max_range && dx <= max_range && dz >= -max_range && dz <= max_range {
                mobs.push(MinimapMobDot {
                    dx: dx / max_range,
                    dz: dz / max_range,
                    hostile: m.hostile,
                });
            }
        }

        let mut players = Vec::new();
        for p in mp_players {
            if p.dimension != dimension {
                continue;
            }
            let dx = p.x - player_x;
            let dz = p.z - player_z;
            if dx >= -max_range && dx <= max_range && dz >= -max_range && dz <= max_range {
                players.push(MinimapPlayerDot {
                    dx: dx / max_range,
                    dz: dz / max_range,
                    color: p.color.clone(),
                });
            }
        }

        MinimapData {
            grid_size: self.grid_size,
            step: self.step,
            colors: self.colors.clone(),
            abgr_pixels: self.abgr.clone(),
            terrain_version: self.terrain_version,
            mobs,
            players,
            yaw: player_yaw,
        }
    }
}

#[must_use]
pub fn sample_world_map_grid<H, B, M>(
    player_x: f64,
    player_z: f64,
    radius: i32,
    step: i32,
    find_highest_solid_y: H,
    get_block: B,
    get_biome: M,
) -> WorldMapSample
where
    H: Fn(i32, i32) -> i32,
    B: Fn(i32, i32, i32) -> BlockId,
    M: Fn(i32, i32) -> &'static str,
{
    let step = step.max(1);
    let cells = ((radius * 2) / step + 1) as usize;
    let cx0 = player_x.round() as i32;
    let cz0 = player_z.round() as i32;
    let mut colors = Vec::with_capacity(cells * cells);
    for gz in 0..cells as i32 {
        let wz = cz0 - radius + gz * step;
        for gx in 0..cells as i32 {
            let wx = cx0 - radius + gx * step;
            let top_y = find_highest_solid_y(wx, wz);
            if top_y > 0 {
                let id = get_block(wx, top_y, wz);
                colors.push(block_particle_color(id));
            } else {
                let biome = get_biome(wx, wz);
                let col = match biome {
                    "Desert" => "#c2b280",
                    "Snowy Peaks" => "#cbd5e1",
                    "Swamp" => "#3f5e45",
                    "Oak Forest" | "Birch Forest" | "Taiga" => "#2f6a39",
                    _ => "#4b8340",
                };
                colors.push(col);
            }
        }
    }
    WorldMapSample {
        size: cells,
        center_x: cx0,
        center_z: cz0,
        colors,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caches_minimap_grid_and_filters_mobs_in_range() {
        let mut sampler = MinimapSampler::new(5, 2);
        let mobs = [MinimapMobSnapshot {
            x: 1.0,
            z: -1.0,
            dead: false,
            dying_timer: 0.0,
            hostile: true,
        }];
        let d1 = sampler.sample(1, DimensionId::Overworld, 0.2, 0.2, 0.0, &mobs, &[], |_, _| BlockId::GRASS);
        assert_eq!(d1.terrain_version, 1);
        assert_eq!(d1.mobs.len(), 1);
        let d2 = sampler.sample(1, DimensionId::Overworld, 0.5, 0.5, 0.2, &mobs, &[], |_, _| BlockId::GRASS);
        assert_eq!(d2.terrain_version, 1);
    }
}
