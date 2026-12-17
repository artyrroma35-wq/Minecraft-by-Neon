//! Pure Rust deterministic Overworld surface landmarks (Explorer Cabin, Village Trading Post,
//! Ruined Nether Portal, Desert Pyramid, Stronghold Sanctuary, Pillager Outpost, Shipwreck,
//! Ocean Monument) & underground dungeons (Mineshaft, Lush Caves, Amethyst Geodes, Ancient City).
//! Ported 1:1 from `src/game/worldStructures.ts`.

use mc_gameplay::block_id::BlockId;
use mc_math::noise::SeededNoise;

use crate::end_dimension::{STRONGHOLD_PORTAL_X, STRONGHOLD_PORTAL_Z};

pub const CHUNK_SIZE: usize = 16;
pub const CHUNK_HEIGHT: usize = 64;
pub const SEA_LEVEL: i32 = 18;

#[inline]
#[must_use]
pub const fn block_index(lx: usize, y: usize, lz: usize) -> usize {
    (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx
}

#[inline]
#[must_use]
pub const fn world_to_chunk(coord: i32) -> i32 {
    coord.div_euclid(CHUNK_SIZE as i32)
}

#[inline]
#[must_use]
pub const fn world_to_local(coord: i32) -> i32 {
    coord.rem_euclid(CHUNK_SIZE as i32)
}

#[inline]
fn set_local(blocks: &mut [u8], lx: i32, y: i32, lz: i32, id: BlockId) {
    if lx < 0 || lx >= CHUNK_SIZE as i32 || lz < 0 || lz >= CHUNK_SIZE as i32 || y < 1 || y >= CHUNK_HEIGHT as i32 - 1 {
        return;
    }
    blocks[block_index(lx as usize, y as usize, lz as usize)] = id.as_u8();
}

pub fn build_desert_pyramid(blocks: &mut [u8], base_y: i32) {
    for lz in 1..=14 {
        for lx in 1..=14 {
            for fy in (base_y - 8).max(2)..=base_y {
                set_local(blocks, lx, fy, lz, BlockId::SANDSTONE);
            }
            for cy in (base_y + 1)..=(base_y + 9).min(CHUNK_HEIGHT as i32 - 2) {
                set_local(blocks, lx, cy, lz, BlockId::AIR);
            }
        }
    }
    for layer in 0..6 {
        let min = 2 + layer;
        let max = 13 - layer;
        for lz in min..=max {
            for lx in min..=max {
                let on_border = lx == min || lx == max || lz == min || lz == max;
                if on_border || layer == 5 {
                    let is_trim = layer == 2 && (lx == 7 || lx == 8 || lz == 7 || lz == 8);
                    set_local(blocks, lx, base_y + 1 + layer, lz, if is_trim { BlockId::CHISELED_SANDSTONE } else { BlockId::SANDSTONE });
                } else {
                    set_local(blocks, lx, base_y + 1 + layer, lz, BlockId::AIR);
                }
            }
        }
    }
    for (lx, lz) in [(7, 7), (8, 7), (7, 8), (8, 8)] {
        set_local(blocks, lx, base_y + 7, lz, BlockId::CHISELED_SANDSTONE);
    }
    for tx in [1, 11] {
        for dy in 1..=7 {
            for dz in 0..4 {
                for dx in 0..4 {
                    let on_wall = dx == 0 || dx == 3 || dz == 0 || dz == 3;
                    if !on_wall && dy < 7 {
                        continue;
                    }
                    let is_glyph = dy == 4 && (dx == 1 || dx == 2) && dz == 3;
                    let is_slit = dy == 5 && dx == 1 && dz == 3;
                    let id = if is_slit {
                        BlockId::AIR
                    } else if is_glyph {
                        BlockId::CHISELED_SANDSTONE
                    } else {
                        BlockId::SANDSTONE
                    };
                    set_local(blocks, tx + dx, base_y + dy, 11 + dz, id);
                }
            }
        }
        set_local(blocks, tx + 1, base_y + 8, 12, BlockId::LANTERN);
    }
    for dy in 1..=3 {
        for (lx, lz) in [(7, 13), (8, 13), (7, 12), (8, 12)] {
            set_local(blocks, lx, base_y + dy, lz, BlockId::AIR);
        }
    }
    set_local(blocks, 7, base_y, 7, BlockId::WOOL_BLUE);
    for (lx, lz) in [(5, 5), (10, 5), (5, 10), (10, 10)] {
        set_local(blocks, lx, base_y + 2, lz, BlockId::TORCH);
    }
    let vault_y = (base_y - 5).max(5);
    for y in vault_y..base_y {
        for lz in 6..=8 {
            for lx in 6..=8 {
                set_local(blocks, lx, y, lz, BlockId::AIR);
            }
        }
    }
    for (ax, az) in [(5, 7), (9, 7), (7, 5), (7, 9)] {
        set_local(blocks, ax, vault_y, az, BlockId::CHEST);
        set_local(blocks, ax, vault_y + 1, az, BlockId::AIR);
    }
    for lz in 6..=8 {
        for lx in 6..=8 {
            set_local(blocks, lx, vault_y - 1, lz, BlockId::TNT);
        }
    }
    set_local(blocks, 7, vault_y, 7, BlockId::PRESSURE_PLATE);
}

pub fn place_structures_in_chunk(
    blocks: &mut [u8],
    cx: i32,
    cz: i32,
    heights: &[i16],
    biomes: &[&str],
    detail_noise: &SeededNoise,
) {
    // 1. Explorer Wooden Cabin in (-3, 2)
    if cx == -3 && cz == 2 {
        let base_y = i32::from(heights[8 * CHUNK_SIZE + 8]).max(SEA_LEVEL + 2);
        let (x0, z0) = (5, 5);
        for dz in 0..6 {
            for dx in 0..6 {
                for y in (base_y - 4).max(2)..=base_y {
                    set_local(blocks, x0 + dx, y, z0 + dz, if y == base_y { BlockId::OAK_PLANKS } else { BlockId::COBBLESTONE });
                }
                for y in (base_y + 1)..(CHUNK_HEIGHT as i32 - 1) {
                    set_local(blocks, x0 + dx, y, z0 + dz, BlockId::AIR);
                }
            }
        }
        for dy in 1..=3 {
            for dz in 0..6 {
                for dx in 0..6 {
                    let on_x = dx == 0 || dx == 5;
                    let on_z = dz == 0 || dz == 5;
                    if !on_x && !on_z { continue; }
                    let is_door = dz == 5 && dx == 2 && (dy == 1 || dy == 2);
                    let is_window = dy == 2 && ((on_x && (dz == 2 || dz == 3)) || (dz == 0 && (dx == 2 || dx == 3)));
                    let id = if is_door {
                        if dy == 1 { BlockId::DOOR_CLOSED } else { BlockId::AIR }
                    } else if on_x && on_z {
                        BlockId::OAK_LOG
                    } else if is_window {
                        BlockId::GLASS
                    } else {
                        BlockId::OAK_PLANKS
                    };
                    set_local(blocks, x0 + dx, base_y + dy, z0 + dz, id);
                }
            }
        }
        for dz in 0..6 {
            for dx in 0..6 {
                set_local(blocks, x0 + dx, base_y + 4, z0 + dz, BlockId::OAK_LOG);
            }
        }
        set_local(blocks, x0 + 1, base_y + 1, z0 + 1, BlockId::CHEST);
        set_local(blocks, x0 + 2, base_y + 1, z0 + 1, BlockId::FURNACE);
        set_local(blocks, x0 + 3, base_y + 1, z0 + 1, BlockId::CRAFTING_TABLE);
        set_local(blocks, x0 + 4, base_y + 1, z0 + 1, BlockId::BED);
        set_local(blocks, x0 + 4, base_y + 1, z0 + 4, BlockId::JUKEBOX);
        set_local(blocks, x0 + 1, base_y + 1, z0 + 7, BlockId::CAMPFIRE);
        return;
    }

    // 1b. Village Trading Post in (3, -2)
    if cx == 3 && cz == -2 {
        let base_y = i32::from(heights[7 * CHUNK_SIZE + 8]).max(SEA_LEVEL + 2);
        let (x0, z0) = (5, 5);
        for dz in 0..6 {
            for dx in 0..6 {
                set_local(blocks, x0 + dx, base_y, z0 + dz, BlockId::COBBLESTONE);
                set_local(blocks, x0 + dx, base_y + 4, z0 + dz, BlockId::OAK_PLANKS);
            }
        }
        set_local(blocks, x0 + 1, base_y + 1, z0 + 1, BlockId::CHEST);
        set_local(blocks, x0 + 2, base_y + 1, z0 + 1, BlockId::ANVIL);
        set_local(blocks, x0 + 4, base_y + 1, z0 + 1, BlockId::EMERALD_BLOCK);
        return;
    }

    // 1c. Ruined Nether Portal in (-2, -4)
    if cx == -2 && cz == -4 {
        let base_y = i32::from(heights[8 * CHUNK_SIZE + 8]).max(SEA_LEVEL + 2);
        for dx in 6..=9 {
            set_local(blocks, dx, base_y + 1, 8, BlockId::OBSIDIAN);
            set_local(blocks, dx, base_y + 5, 8, BlockId::OBSIDIAN);
        }
        for dy in 2..=4 {
            set_local(blocks, 6, base_y + dy, 8, BlockId::OBSIDIAN);
            set_local(blocks, 9, base_y + dy, 8, BlockId::OBSIDIAN);
        }
        set_local(blocks, 8, base_y + 1, 10, BlockId::CHEST);
        return;
    }

    // 1d. Desert Pyramid in (2, 2)
    if cx == 2 && cz == 2 {
        let base_y = i32::from(heights[8 * CHUNK_SIZE + 8]).clamp(SEA_LEVEL + 3, CHUNK_HEIGHT as i32 - 16);
        build_desert_pyramid(blocks, base_y);
        return;
    }

    // 1e. Stronghold End Portal Sanctuary
    if cx == world_to_chunk(STRONGHOLD_PORTAL_X) && cz == world_to_chunk(STRONGHOLD_PORTAL_Z) {
        let lc_x = world_to_local(STRONGHOLD_PORTAL_X);
        let lc_z = world_to_local(STRONGHOLD_PORTAL_Z);
        let base_y = i32::from(heights[(lc_z as usize) * CHUNK_SIZE + lc_x as usize])
            .clamp(SEA_LEVEL + 2, CHUNK_HEIGHT as i32 - 12);
        for d in -1..=1 {
            set_local(blocks, lc_x + d, base_y + 1, lc_z - 2, BlockId::END_PORTAL_FRAME_EYE);
            set_local(blocks, lc_x - 2, base_y + 1, lc_z + d, BlockId::END_PORTAL_FRAME_EYE);
            set_local(blocks, lc_x + 2, base_y + 1, lc_z + d, BlockId::END_PORTAL_FRAME_EYE);
            set_local(blocks, lc_x + d, base_y + 1, lc_z + 2, BlockId::END_PORTAL_FRAME);
        }
        set_local(blocks, lc_x - 3, base_y + 1, lc_z + 3, BlockId::CHEST);
        return;
    }

    // 1f/1g/1h. Watchtower, Shipwreck, Ocean Monument
    if cx == 2 && cz == -3 {
        let base_y = i32::from(heights[14 * CHUNK_SIZE + 6]).clamp(SEA_LEVEL + 2, CHUNK_HEIGHT as i32 - 14);
        set_local(blocks, 6, base_y + 9, 11, BlockId::CHEST);
        set_local(blocks, 7, base_y + 9, 11, BlockId::SMITHING_TABLE);
        return;
    }
    if cx == 1 && cz == 1 {
        set_local(blocks, 6, 15, 11, BlockId::CHEST);
        set_local(blocks, 10, 15, 11, BlockId::SEA_LANTERN);
        return;
    }
    if cx == -3 && cz == -3 {
        set_local(blocks, 8, 12, 8, BlockId::GOLD_BLOCK);
        set_local(blocks, 10, 12, 8, BlockId::CONDUIT);
        return;
    }

    // 2. Procedural Outer Landmarks
    if cx.abs() <= 2 && cz.abs() <= 2 {
        return;
    }
    let struct_hash = detail_noise.coord_hash(cx * 17 + 3, 91, cz * 19 - 7);
    if struct_hash < 0.94 {
        return;
    }
    let center_idx = 8 * CHUNK_SIZE + 8;
    let base_y = i32::from(heights[center_idx]);
    let biome = biomes[center_idx];
    if base_y <= SEA_LEVEL + 1 || base_y >= CHUNK_HEIGHT as i32 - 15 {
        return;
    }
    if biome == "Desert" {
        build_desert_pyramid(blocks, base_y);
    } else if matches!(biome, "Plains" | "Oak Forest" | "Birch Forest" | "Taiga") {
        set_local(blocks, 8, base_y + 1, 7, BlockId::CHEST);
        set_local(blocks, 7, base_y + 2, 7, BlockId::LANTERN);
    }
}

pub fn place_underground_dungeons_in_chunk(
    blocks: &mut [u8],
    cx: i32,
    cz: i32,
    heights: &[i16],
    detail_noise: &SeededNoise,
) {
    // 1. Abandoned Mineshaft in (0, 1) and (1, 1)
    if (cx == 0 || cx == 1) && cz == 1 {
        let floor_y = 11;
        for lx in 0..CHUNK_SIZE as i32 {
            for lz in 7..=9 {
                set_local(blocks, lx, floor_y, lz, BlockId::OAK_PLANKS);
                for dy in 1..=3 {
                    set_local(blocks, lx, floor_y + dy, lz, BlockId::AIR);
                }
            }
            set_local(blocks, lx, floor_y + 1, 8, if lx % 5 == 0 { BlockId::POWERED_RAIL } else { BlockId::RAIL });
        }
        set_local(blocks, if cx == 0 { 4 } else { 13 }, floor_y + 1, 7, BlockId::CHEST);
    }

    // 2. Lush Caves
    let is_fixed_lush = (cx == -1 && cz == 1) || (cx == 2 && cz == -1);
    let lush_hash = detail_noise.coord_hash(cx * 23 + 7, 53, cz * 29 - 11);
    if is_fixed_lush || (cx.abs() >= 2 && lush_hash > 0.78) {
        let inv_rx2 = 1.0 / (5.6_f32 * 5.6);
        let inv_ry2 = 1.0 / (3.8_f32 * 3.8);
        for dz in -6..=6_i32 {
            for dx in -6..=6_i32 {
                let lx = 8 + dx;
                let lz = 8 + dz;
                if !(1..15).contains(&lx) || !(1..15).contains(&lz) { continue; }
                let surf_y = i32::from(heights[(lz as usize) * CHUNK_SIZE + lx as usize]);
                if surf_y < 20 { continue; }
                let h_term = ((dx * dx + dz * dz) as f32) * inv_rx2;
                for dy in -4..=4_i32 {
                    let y = 13 + dy;
                    if y < 4 || y >= surf_y - 3 { continue; }
                    let nd = h_term + ((dy * dy) as f32) * inv_ry2;
                    if nd < 0.85 {
                        set_local(blocks, lx, y, lz, if y <= 10 { BlockId::WATER } else { BlockId::AIR });
                    } else if nd < 1.18 {
                        set_local(blocks, lx, y, lz, BlockId::MOSS_BLOCK);
                    }
                }
            }
        }
    }

    // 3. Hollow Amethyst Geodes
    let is_fixed_geode = (cx == 0 && cz == -1) || (cx == -2 && cz == 0);
    let geo_hash = detail_noise.coord_hash(cx * 37 + 11, 89, cz * 41 - 17);
    if is_fixed_geode || geo_hash > 0.84 {
        for dy in -4..=4_i32 {
            for dz in -4..=4_i32 {
                for dx in -4..=4_i32 {
                    let d2 = (dx * dx + dy * dy + dz * dz) as f32;
                    if d2 > 4.2 * 4.2 { continue; }
                    let id = if d2 > 3.2 * 3.2 {
                        BlockId::OBSIDIAN
                    } else if d2 > 2.2 * 2.2 {
                        BlockId::AMETHYST_BLOCK
                    } else {
                        BlockId::AIR
                    };
                    set_local(blocks, 8 + dx, 10 + dy, 8 + dz, id);
                }
            }
        }
        set_local(blocks, 8, 9, 8, BlockId::AMETHYST_CLUSTER);
    }

    // 4. Deep Dark Ancient City Sanctuary in (-3, 1)
    if cx == -3 && cz == 1 {
        let floor_y = 6;
        for dz in 2..=14 {
            for dx in 2..=14 {
                for y in (floor_y + 1)..=(floor_y + 7) {
                    set_local(blocks, dx, y, dz, BlockId::AIR);
                }
                let is_sculk = (dx + dz) % 2 == 0 || ((5..=11).contains(&dx) && (5..=11).contains(&dz));
                set_local(blocks, dx, floor_y, dz, if is_sculk { BlockId::SCULK_BLOCK } else { BlockId::DEEPSLATE });
                set_local(blocks, dx, floor_y + 8, dz, BlockId::DEEPSLATE);
            }
        }
        set_local(blocks, 5, floor_y + 1, 8, BlockId::SCULK_SENSOR);
        set_local(blocks, 8, floor_y + 1, 6, BlockId::CHEST);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desert_pyramid_stamps_vault_tnt_and_chests() {
        let mut blocks = vec![0u8; CHUNK_SIZE * CHUNK_SIZE * CHUNK_HEIGHT];
        build_desert_pyramid(&mut blocks, 25);
        assert_eq!(blocks[block_index(7, 20, 7)], BlockId::PRESSURE_PLATE.as_u8());
        assert_eq!(blocks[block_index(7, 19, 7)], BlockId::TNT.as_u8());
        assert_eq!(blocks[block_index(5, 20, 7)], BlockId::CHEST.as_u8());
    }
}
