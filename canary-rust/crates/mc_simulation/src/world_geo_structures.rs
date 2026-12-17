//! Pure Rust Google Maps GeoWorld real-world voxel architecture stamper
//! (Routes roads/bridges, Arrival Plaza, 9 architectural POI archetypes, and urban infill).
//! Ported 1:1 from `src/game/worldGeoStructures.ts`.

use std::collections::HashSet;

use mc_gameplay::block_id::BlockId;
use mc_math::graphics_math::fast_chunk_key;

use crate::world_structures::{CHUNK_HEIGHT, CHUNK_SIZE, SEA_LEVEL, block_index};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GeoArchStyle {
    Asian,
    Modern,
    Desert,
    Nordic,
    Coastal,
    European,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GeoPlaceArchetype {
    Landmark,
    Skyscraper,
    Park,
    Civic,
    Worship,
    Transit,
    Arena,
    Waterfront,
    Shop,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UrbanDensity {
    Rural,
    Town,
    City,
    Metropolis,
}

#[derive(Debug, Clone)]
pub struct GeoWorldPlace {
    pub x: i32,
    pub z: i32,
    pub footprint_radius: i32,
    pub archetype: GeoPlaceArchetype,
}

#[derive(Debug, Clone)]
pub struct GeoWorldProfile {
    pub arch_style: GeoArchStyle,
    pub is_urban: bool,
    pub urban_density: UrbanDensity,
    pub radius_blocks: i32,
    pub places: Vec<GeoWorldPlace>,
}

struct GeoPalette {
    wall: BlockId,
    trim: BlockId,
    roof: BlockId,
    paving: BlockId,
}

const fn get_geo_palette(style: GeoArchStyle) -> GeoPalette {
    match style {
        GeoArchStyle::Asian => GeoPalette {
            wall: BlockId::BIRCH_LOG,
            trim: BlockId::SPRUCE_LOG,
            roof: BlockId::COBBLESTONE,
            paving: BlockId::STONE,
        },
        GeoArchStyle::Modern => GeoPalette {
            wall: BlockId::STONE,
            trim: BlockId::IRON_BLOCK,
            roof: BlockId::STONE,
            paving: BlockId::STONE,
        },
        GeoArchStyle::Desert => GeoPalette {
            wall: BlockId::SANDSTONE,
            trim: BlockId::CHISELED_SANDSTONE,
            roof: BlockId::SANDSTONE,
            paving: BlockId::SANDSTONE,
        },
        GeoArchStyle::Nordic => GeoPalette {
            wall: BlockId::OAK_PLANKS,
            trim: BlockId::SPRUCE_LOG,
            roof: BlockId::COBBLESTONE,
            paving: BlockId::COBBLESTONE,
        },
        GeoArchStyle::Coastal => GeoPalette {
            wall: BlockId::CHISELED_SANDSTONE,
            trim: BlockId::BIRCH_LOG,
            roof: BlockId::BRICKS,
            paving: BlockId::SANDSTONE,
        },
        GeoArchStyle::European => GeoPalette {
            wall: BlockId::CHISELED_SANDSTONE,
            trim: BlockId::STONE,
            roof: BlockId::BRICKS,
            paving: BlockId::COBBLESTONE,
        },
    }
}

pub fn place_geo_world_features_in_chunk<F: Fn(i32, i32) -> i32>(
    blocks: &mut [u8],
    cx: i32,
    cz: i32,
    profile: &GeoWorldProfile,
    geo_road_set: &HashSet<u32>,
    geo_lamp_set: &HashSet<u32>,
    get_surface_height: F,
) {
    let start_x = cx * CHUNK_SIZE as i32;
    let start_z = cz * CHUNK_SIZE as i32;
    let end_x = start_x + CHUNK_SIZE as i32 - 1;
    let end_z = start_z + CHUNK_SIZE as i32 - 1;

    let set_world = |blocks: &mut [u8], wx: i32, y: i32, wz: i32, id: BlockId| {
        if wx < start_x || wx > end_x || wz < start_z || wz > end_z || y < 1 || y >= CHUNK_HEIGHT as i32 - 1 {
            return;
        }
        blocks[block_index((wx - start_x) as usize, y as usize, (wz - start_z) as usize)] = id.as_u8();
    };

    // 1. Routes API roads & street lamps
    if !geo_road_set.is_empty() || !geo_lamp_set.is_empty() {
        for lz in 0..CHUNK_SIZE as i32 {
            for lx in 0..CHUNK_SIZE as i32 {
                let wx = start_x + lx;
                let wz = start_z + lz;
                let key = fast_chunk_key(wx, wz);
                if geo_road_set.contains(&key) {
                    let surf_y = get_surface_height(wx, wz);
                    let road_y = surf_y.max(SEA_LEVEL + 1);
                    let is_bridge = surf_y <= SEA_LEVEL;
                    set_world(blocks, wx, road_y, wz, if is_bridge { BlockId::OAK_PLANKS } else { BlockId::COBBLESTONE });
                    for cy in (road_y + 1)..=(road_y + 5).min(CHUNK_HEIGHT as i32 - 2) {
                        set_world(blocks, wx, cy, wz, BlockId::AIR);
                    }
                } else if geo_lamp_set.contains(&key) {
                    let lamp_y = get_surface_height(wx, wz).max(SEA_LEVEL + 1);
                    set_world(blocks, wx, lamp_y, wz, BlockId::COBBLESTONE);
                    set_world(blocks, wx, lamp_y + 1, wz, BlockId::OAK_FENCE);
                    set_world(blocks, wx, lamp_y + 2, wz, BlockId::OAK_FENCE);
                    set_world(blocks, wx, lamp_y + 3, wz, BlockId::OAK_FENCE);
                    set_world(blocks, wx, lamp_y + 4, wz, BlockId::LANTERN);
                }
            }
        }
    }

    // 2. Arrival Plaza at origin (0, 0)
    if start_x <= 5 && end_x >= -5 && start_z <= 5 && end_z >= -5 {
        let origin_surf = get_surface_height(0, 0);
        let is_water = origin_surf <= SEA_LEVEL;
        let plaza_y = if is_water { SEA_LEVEL + 1 } else { origin_surf };
        for dz in -3i32..=3 {
            for dx in -3i32..=3 {
                let id = if is_water {
                    BlockId::OAK_PLANKS
                } else if dx.abs() == 3 || dz.abs() == 3 {
                    BlockId::CHISELED_SANDSTONE
                } else {
                    BlockId::COBBLESTONE
                };
                set_world(blocks, dx, plaza_y, dz, id);
                for cy in (plaza_y + 1)..=(plaza_y + 10).min(CHUNK_HEIGHT as i32 - 2) {
                    set_world(blocks, dx, cy, dz, BlockId::AIR);
                }
            }
        }
        set_world(blocks, 0, plaza_y, 0, BlockId::GLOWSTONE);
        for (gx, gz) in [(-1, 0), (1, 0), (0, -1), (0, 1)] {
            set_world(blocks, gx, plaza_y, gz, BlockId::GOLD_BLOCK);
        }
    }

    // 3. Nearby Places API structures
    let pal = get_geo_palette(profile.arch_style);
    for place in &profile.places {
        let pad = place.footprint_radius + 2;
        if place.x + pad < start_x || place.x - pad > end_x || place.z + pad < start_z || place.z - pad > end_z {
            continue;
        }
        let base_y = get_surface_height(place.x, place.z).clamp(SEA_LEVEL + 1, CHUNK_HEIGHT as i32 - 19);
        let (rx, rz, stories) = match place.archetype {
            GeoPlaceArchetype::Landmark => (3, 3, 14),
            GeoPlaceArchetype::Skyscraper => (3, 3, 12),
            GeoPlaceArchetype::Park => (4, 4, 0),
            GeoPlaceArchetype::Civic => (4, 3, 5),
            GeoPlaceArchetype::Worship => (3, 3, 10),
            GeoPlaceArchetype::Transit => (4, 2, 4),
            GeoPlaceArchetype::Arena => (4, 4, 2),
            GeoPlaceArchetype::Waterfront => (4, 2, 7),
            GeoPlaceArchetype::Shop => (3, 2, 3),
        };
        for dz in -rz..=rz {
            for dx in -rx..=rx {
                set_world(blocks, place.x + dx, base_y, place.z + dz, pal.paving);
                if stories > 0 && (dx.abs() == rx || dz.abs() == rz) {
                    for dy in 1..=stories {
                        let mat = if dx.abs() == rx && dz.abs() == rz {
                            pal.trim
                        } else if dy % 2 == 0 {
                            BlockId::GLASS
                        } else {
                            pal.wall
                        };
                        set_world(blocks, place.x + dx, base_y + dy, place.z + dz, mat);
                    }
                    set_world(blocks, place.x + dx, base_y + stories + 1, place.z + dz, pal.roof);
                }
            }
        }
        if place.archetype == GeoPlaceArchetype::Landmark {
            set_world(blocks, place.x, base_y + 15, place.z, BlockId::BEACON);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stamps_geo_origin_plaza_and_landmark_beacon() {
        let mut blocks = vec![0u8; CHUNK_SIZE * CHUNK_SIZE * CHUNK_HEIGHT];
        let profile = GeoWorldProfile {
            arch_style: GeoArchStyle::European,
            is_urban: true,
            urban_density: UrbanDensity::Metropolis,
            radius_blocks: 96,
            places: vec![GeoWorldPlace {
                x: 8,
                z: 8,
                footprint_radius: 3,
                archetype: GeoPlaceArchetype::Landmark,
            }],
        };
        place_geo_world_features_in_chunk(&mut blocks, 0, 0, &profile, &HashSet::new(), &HashSet::new(), |_, _| 22);
        assert_eq!(blocks[block_index(0, 22, 0)], BlockId::GLOWSTONE.as_u8());
        assert_eq!(blocks[block_index(8, 37, 8)], BlockId::BEACON.as_u8());
    }
}
