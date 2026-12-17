//! Pure Rust dimension IDs, graphics presets, and Nether portal frame validation/ignition.
//! Ported 1:1 from `src/game/dimensions.ts`.

use mc_gameplay::block_id::BlockId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum DimensionId {
    Overworld,
    Nether,
    End,
}

impl DimensionId {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Overworld => "overworld",
            Self::Nether => "nether",
            Self::End => "end",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_lowercase().as_str() {
            "overworld" => Some(Self::Overworld),
            "nether" => Some(Self::Nether),
            "end" => Some(Self::End),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum GraphicsQuality {
    UltraLite,
    Low,
    Medium,
    High,
    Ultra,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GraphicsPresetConfig {
    pub quality: GraphicsQuality,
    pub label: &'static str,
    pub render_distance: u32,
    pub shadows: bool,
    pub shadow_map_size: u32,
    pub pixel_ratio_cap: f32,
    pub cloud_count: u32,
    pub foliage_sway: bool,
    pub water_reflections: bool,
    pub environment_intensity: f32,
    pub disable_shaders: bool,
    pub particle_density_cap: f32,
    pub disable_atmosphere_particles: bool,
}

#[must_use]
pub const fn get_graphics_preset_config(quality: GraphicsQuality) -> GraphicsPresetConfig {
    match quality {
        GraphicsQuality::UltraLite => GraphicsPresetConfig {
            quality,
            label: "Ultra Lite",
            render_distance: 2,
            shadows: false,
            shadow_map_size: 512,
            pixel_ratio_cap: 0.75,
            cloud_count: 0,
            foliage_sway: false,
            water_reflections: false,
            environment_intensity: 0.14,
            disable_shaders: true,
            particle_density_cap: 0.25,
            disable_atmosphere_particles: true,
        },
        GraphicsQuality::Low => GraphicsPresetConfig {
            quality,
            label: "Low",
            render_distance: 4,
            shadows: false,
            shadow_map_size: 1024,
            pixel_ratio_cap: 1.0,
            cloud_count: 16,
            foliage_sway: false,
            water_reflections: false,
            environment_intensity: 0.26,
            disable_shaders: false,
            particle_density_cap: 0.6,
            disable_atmosphere_particles: false,
        },
        GraphicsQuality::Medium => GraphicsPresetConfig {
            quality,
            label: "Medium",
            render_distance: 8,
            shadows: true,
            shadow_map_size: 1024,
            pixel_ratio_cap: 1.15,
            cloud_count: 28,
            foliage_sway: true,
            water_reflections: true,
            environment_intensity: 0.34,
            disable_shaders: false,
            particle_density_cap: 0.85,
            disable_atmosphere_particles: false,
        },
        GraphicsQuality::High => GraphicsPresetConfig {
            quality,
            label: "High",
            render_distance: 12,
            shadows: true,
            shadow_map_size: 1536,
            pixel_ratio_cap: 1.3,
            cloud_count: 40,
            foliage_sway: true,
            water_reflections: true,
            environment_intensity: 0.42,
            disable_shaders: false,
            particle_density_cap: 1.0,
            disable_atmosphere_particles: false,
        },
        GraphicsQuality::Ultra => GraphicsPresetConfig {
            quality,
            label: "Ultra",
            render_distance: 32,
            shadows: true,
            shadow_map_size: 1536,
            pixel_ratio_cap: 1.35,
            cloud_count: 54,
            foliage_sway: true,
            water_reflections: true,
            environment_intensity: 0.5,
            disable_shaders: false,
            particle_density_cap: 1.0,
            disable_atmosphere_particles: false,
        },
    }
}

pub trait PortalWorldAdapter {
    fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId;
    fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool;
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PortalIgnitionResult {
    pub ignited: bool,
    pub portal_blocks: u32,
    pub frame_built: bool,
    pub center: [f64; 3],
}

fn try_fill_existing_frame<W: PortalWorldAdapter>(
    world: &mut W,
    bx: i32,
    by: i32,
    bz: i32,
    along_x: bool,
) -> Option<PortalIgnitionResult> {
    let (dx, dz) = if along_x { (1, 0) } else { (0, 1) };
    for w in 1..=2 {
        if world.get_block(bx + dx * w, by, bz + dz * w) != BlockId::OBSIDIAN {
            return None;
        }
        if world.get_block(bx + dx * w, by + 4, bz + dz * w) != BlockId::OBSIDIAN {
            return None;
        }
    }
    for h in 1..=3 {
        if world.get_block(bx, by + h, bz) != BlockId::OBSIDIAN {
            return None;
        }
        if world.get_block(bx + dx * 3, by + h, bz + dz * 3) != BlockId::OBSIDIAN {
            return None;
        }
    }

    let mut count = 0u32;
    for h in 1..=3 {
        for w in 1..=2 {
            world.set_block(bx + dx * w, by + h, bz + dz * w, BlockId::NETHER_PORTAL);
            count += 1;
        }
    }
    Some(PortalIgnitionResult {
        ignited: true,
        portal_blocks: count,
        frame_built: false,
        center: [
            f64::from(bx) + f64::from(dx) * 1.5 + 0.5,
            f64::from(by + 2),
            f64::from(bz) + f64::from(dz) * 1.5 + 0.5,
        ],
    })
}

pub fn ignite_nether_portal_at<W: PortalWorldAdapter>(
    world: &mut W,
    ox: i32,
    oy: i32,
    oz: i32,
) -> PortalIgnitionResult {
    if world.get_block(ox, oy, oz) != BlockId::OBSIDIAN {
        return PortalIgnitionResult {
            ignited: false,
            portal_blocks: 0,
            frame_built: false,
            center: [f64::from(ox), f64::from(oy), f64::from(oz)],
        };
    }

    for along_x in [true, false] {
        let (dx, dz) = if along_x { (1, 0) } else { (0, 1) };
        for w_off in 0..=3 {
            for h_off in 0..=4 {
                if let Some(res) =
                    try_fill_existing_frame(world, ox - dx * w_off, oy - h_off, oz - dz * w_off, along_x)
                {
                    return res;
                }
            }
        }
    }

    let bx = ox - 1;
    let by = oy.clamp(2, 54);
    let bz = oz;
    for w in 0..=3 {
        for h in 0..=4 {
            let is_border = w == 0 || w == 3 || h == 0 || h == 4;
            world.set_block(
                bx + w,
                by + h,
                bz,
                if is_border { BlockId::OBSIDIAN } else { BlockId::NETHER_PORTAL },
            );
        }
    }

    PortalIgnitionResult {
        ignited: true,
        portal_blocks: 6,
        frame_built: true,
        center: [f64::from(bx + 2), f64::from(by + 2), f64::from(bz) + 0.5],
    }
}

pub fn build_arrival_portal<W: PortalWorldAdapter>(
    world: &mut W,
    cx: f64,
    cy: f64,
    cz: f64,
) -> [f64; 3] {
    let base_y = (cy.floor() as i32).clamp(12, 48);
    let bx = (cx.floor() as i32) - 2;
    let bz = cz.floor() as i32;

    for dz in -2..=2 {
        for dx in -1..=4 {
            let floor = if (0..=3).contains(&dx) && dz == 0 {
                BlockId::OBSIDIAN
            } else {
                BlockId::NETHER_BRICKS
            };
            world.set_block(bx + dx, base_y, bz + dz, floor);
            for dy in 1..=5 {
                world.set_block(bx + dx, base_y + dy, bz + dz, BlockId::AIR);
            }
        }
    }

    for w in 0..=3 {
        for h in 0..=4 {
            let is_border = w == 0 || w == 3 || h == 0 || h == 4;
            world.set_block(
                bx + w,
                base_y + h,
                bz,
                if is_border { BlockId::OBSIDIAN } else { BlockId::NETHER_PORTAL },
            );
        }
    }

    world.set_block(bx - 1, base_y + 1, bz + 2, BlockId::LANTERN);
    world.set_block(bx + 4, base_y + 1, bz + 2, BlockId::LANTERN);

    [f64::from(bx + 2), f64::from(base_y) + 1.05, f64::from(bz) + 2.2]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    struct MemWorld(HashMap<(i32, i32, i32), BlockId>);
    impl PortalWorldAdapter for MemWorld {
        fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId {
            self.0.get(&(x, y, z)).copied().unwrap_or(BlockId::AIR)
        }
        fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool {
            self.0.insert((x, y, z), id);
            true
        }
    }

    #[test]
    fn ignites_auto_arch_on_single_obsidian() {
        let mut w = MemWorld(HashMap::new());
        w.set_block(10, 20, 10, BlockId::OBSIDIAN);
        let res = ignite_nether_portal_at(&mut w, 10, 20, 10);
        assert!(res.ignited);
        assert!(res.frame_built);
        assert_eq!(res.portal_blocks, 6);
        assert_eq!(w.get_block(10, 22, 10), BlockId::NETHER_PORTAL);
    }
}
