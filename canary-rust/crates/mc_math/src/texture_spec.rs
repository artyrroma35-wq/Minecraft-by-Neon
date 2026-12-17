//! Port of `src/game/textureSpec.ts`.
//!
//! Compile-time atlas UV bounds (half-texel inset) and calibrated PBR roughness
//! & metalness lookup tables per atlas tile slot.

pub const ATLAS_GRID: usize = 16;
pub const TILE_PX: usize = 32;
pub const ATLAS_PX: usize = ATLAS_GRID * TILE_PX;

/// R Canary procedural 8K / Ultra Canary 16K atlas target constants.
pub const CANARY_ATLAS_8K_PX: u32 = 8192;
pub const ULTRA_CANARY_ATLAS_16K_PX: u32 = 16384;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TileUvRect {
    pub u0: f32,
    pub v0: f32,
    pub u1: f32,
    pub v1: f32,
}

/// Computes half-texel-inset UV bounds for a tile inside the 16x16 atlas at compile time.
#[must_use]
#[inline(always)]
pub const fn compute_tile_uv_rect(tile_index: usize) -> TileUvRect {
    let col = (tile_index % ATLAS_GRID) as f32;
    let row = (tile_index / ATLAS_GRID) as f32;
    let grid = ATLAS_GRID as f32;
    let pad = 0.5 / (ATLAS_PX as f32);
    let u0 = col / grid + pad;
    let u1 = (col + 1.0) / grid - pad;
    let v1 = 1.0 - row / grid - pad;
    let v0 = 1.0 - (row + 1.0) / grid + pad;
    TileUvRect { u0, v0, u1, v1 }
}

/// Calibrated PBR roughness table indexed by atlas tile slot (0..=255).
#[must_use]
#[inline(always)]
pub const fn get_tile_base_roughness(tile_index: u8) -> f32 {
    match tile_index {
        11 => 0.08, // Water
        18 | 24 | 62 | 76 | 109 | 110 | 116 | 127 => 0.20, // Ice, Glass, Portal, Beacon, Amethyst, Conduit, Slime
        48 | 72 | 74 | 75 | 114 => 0.24, // Lava, Emerald/Gold/Diamond blocks, SeaLantern
        73 | 120 | 79 | 80 | 124 | 125 => 0.28, // Iron/Netherite blocks, Rails, Hopper
        33 | 58 | 59 | 69 | 78 | 119 | 112 => 0.34, // Obsidian, Enchant, Lantern, Anvil, Smithing, SculkSensor
        32 | 57 | 77 | 83 | 113 | 87 | 92 | 121 | 94 | 95 | 96 => 0.42, // Emissives & Redstone active
        115 => 0.56, // Prismarine
        56 | 61 | 86 | 122 | 111 => 0.64, // LampOff, NetherBricks, Dust, RepeaterOff, Sculk
        13 | 14 | 15 | 63 | 67 | 85 => 0.68, // Ores
        20 | 21 | 39 | 40 | 41 | 8 | 30 | 42 | 43 | 55 | 60 | 81 | 82 => 0.78, // Woods & Crafting
        3 | 4 | 12 | 16 | 19 | 22 | 23 | 34 | 35 | 70 | 84 | 93 | 97 | 108 | 117 | 118 | 123 | 126 => 0.87, // Stones
        2 | 10 | 36 | 44 | 64 | 68 | 88 => 0.91, // Soils & Sand
        25 | 37 | 38 | 45 | 46 | 47 | 65 | 66 => 0.95, // Wool, Bed, Snow, Cobweb
        _ => 0.90,
    }
}

/// Calibrated PBR metalness table indexed by atlas tile slot (0..=255).
#[must_use]
#[inline(always)]
pub const fn get_tile_base_metalness(tile_index: u8) -> f32 {
    match tile_index {
        73 | 74 | 120 => 0.84, // IronBlock, GoldBlock, NetheriteBlock
        78 | 124 | 125 | 119 => 0.72, // Anvil, Hopper, SmithingTop
        79 | 80 | 69 => 0.64, // Rails, Lantern
        72 | 75 | 109 => 0.44, // Emerald/Diamond/Amethyst blocks
        76 | 116 | 114 | 14 | 15 | 118 => 0.26, // Beacon, Conduit, SeaLantern, Gold/Iron Ore, Debris
        13 | 67 | 63 | 85 => 0.22, // Diamond/Emerald/Quartz/Redstone Ore
        33 | 58 | 59 | 96 | 94 => 0.16, // Obsidian, Enchant, DragonEgg, PortalEye
        39 | 22 | 61 | 81 | 89 => 0.08, // ChestFront, FurnaceFront, NetherBricks, JukeboxTop, Button
        _ => 0.0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uv_rects_stay_strictly_inside_tile_cells() {
        for idx in 0..256 {
            let r = compute_tile_uv_rect(idx);
            assert!(r.u0 > 0.0 && r.u1 < 1.0 && r.u0 < r.u1);
            assert!(r.v0 > 0.0 && r.v1 < 1.0 && r.v0 < r.v1);
        }
        assert!(get_tile_base_roughness(11) < 0.1);
        assert!(get_tile_base_metalness(73) > 0.8);
    }
}
