//! Pure Rust world generation presets (Default, Amplified, Superflat, Skyblock, Neo Archipelago).
//! Ported 1:1 from `src/game/worldPresets.ts`.

use mc_gameplay::block_id::BlockId;

pub const SUPERFLAT_SURFACE_Y: i32 = 6;
pub const SKYBLOCK_SPAWN_ISLAND_Y: i32 = 26;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum WorldPresetId {
    Default,
    Amplified,
    Superflat,
    Skyblock,
    NeoArchipelago,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorldPresetConfig {
    pub id: WorldPresetId,
    pub label_ru: &'static str,
    pub short_ru: &'static str,
    pub label_en: &'static str,
    pub description_ru: &'static str,
    pub accent_color: &'static str,
    pub default_spawn_y: i32,
}

pub const WORLD_PRESET_ORDER: [WorldPresetId; 5] = [
    WorldPresetId::Default,
    WorldPresetId::Amplified,
    WorldPresetId::Superflat,
    WorldPresetId::Skyblock,
    WorldPresetId::NeoArchipelago,
];

#[must_use]
pub const fn get_world_preset_config(id: WorldPresetId) -> WorldPresetConfig {
    match id {
        WorldPresetId::Default => WorldPresetConfig {
            id,
            label_ru: "Обычный мир",
            short_ru: "Обычный",
            label_en: "Default",
            description_ru: "Классические биомы, горы, океаны, пещеры и деревни",
            accent_color: "#4ade80",
            default_spawn_y: 28,
        },
        WorldPresetId::Amplified => WorldPresetConfig {
            id,
            label_ru: "Усиленный рельеф",
            short_ru: "Усиленный",
            label_en: "Amplified",
            description_ru: "Гигантские скалы, глубокие каньоны и заснеженные вершины",
            accent_color: "#38bdf8",
            default_spawn_y: 42,
        },
        WorldPresetId::Superflat => WorldPresetConfig {
            id,
            label_ru: "Суперплоский",
            short_ru: "Плоский",
            label_en: "Superflat",
            description_ru: "Идеально ровная равнина для строительства и редстоуна",
            accent_color: "#facc15",
            default_spawn_y: 8,
        },
        WorldPresetId::Skyblock => WorldPresetConfig {
            id,
            label_ru: "Скайблок (Небо)",
            short_ru: "Скайблок",
            label_en: "Skyblock",
            description_ru: "Парящие острова над бездной — строй мосты между биомами",
            accent_color: "#c084fc",
            default_spawn_y: 28,
        },
        WorldPresetId::NeoArchipelago => WorldPresetConfig {
            id,
            label_ru: "Нео-Архипелаг",
            short_ru: "Архипелаг",
            label_en: "Neo Archipelago",
            description_ru: "Тропические острова, бирюзовые лагуны и живописные утёсы",
            accent_color: "#2dd4bf",
            default_spawn_y: 22,
        },
    }
}

#[must_use]
pub const fn cycle_world_preset(current: WorldPresetId) -> WorldPresetId {
    match current {
        WorldPresetId::Default => WorldPresetId::Amplified,
        WorldPresetId::Amplified => WorldPresetId::Superflat,
        WorldPresetId::Superflat => WorldPresetId::Skyblock,
        WorldPresetId::Skyblock => WorldPresetId::NeoArchipelago,
        WorldPresetId::NeoArchipelago => WorldPresetId::Default,
    }
}

#[must_use]
pub fn parse_world_preset_token(raw: &str) -> Option<WorldPresetId> {
    match raw.trim().to_lowercase().as_str() {
        "default" | "normal" | "classic" | "обычный" => Some(WorldPresetId::Default),
        "amplified" | "mountains" | "усиленный" | "горы" => Some(WorldPresetId::Amplified),
        "superflat" | "flat" | "плоский" | "суперплоский" => Some(WorldPresetId::Superflat),
        "skyblock" | "sky" | "islands" | "скайблок" | "небо" => Some(WorldPresetId::Skyblock),
        "neo_archipelago" | "archipelago" | "neo" | "архипелаг" | "нео" => {
            Some(WorldPresetId::NeoArchipelago)
        }
        _ => None,
    }
}

#[inline]
#[must_use]
pub const fn get_superflat_block_at_y(y: i32) -> BlockId {
    if y < 0 || y > SUPERFLAT_SURFACE_Y {
        return BlockId::AIR;
    }
    if y == 0 {
        return BlockId::BEDROCK;
    }
    if y <= 2 {
        return BlockId::STONE;
    }
    if y <= 5 {
        return BlockId::DIRT;
    }
    BlockId::GRASS
}

#[inline]
#[must_use]
pub fn apply_amplified_relief(base_height: i32, sea_level: i32, chunk_height: i32) -> i32 {
    let delta = f64::from(base_height - sea_level);
    let boosted = f64::from(sea_level) + delta * 1.65 + if delta > 3.0 { 6.0 } else { 0.0 };
    (boosted.round() as i32).clamp(5, chunk_height - 5)
}

#[inline]
#[must_use]
pub fn compute_neo_archipelago_height(
    wx: i32,
    wz: i32,
    island_noise: f64,
    ridge_noise: f64,
    sea_level: i32,
    chunk_height: i32,
) -> i32 {
    let dist_origin = f64::from(wx).hypot(f64::from(wz));
    let origin_boost = (1.0 - dist_origin / 22.0).max(0.0);
    let combined = island_noise * 1.15 + ridge_noise * 0.45 + origin_boost * 0.82;

    if combined < 0.06 {
        let depth = (((0.06 - combined) * 14.0).round() as i32).clamp(2, 7);
        return (sea_level - depth).max(4);
    }
    let elevation = (combined - 0.06).powf(1.15) * 24.0
        + if ridge_noise > 0.35 { (ridge_noise - 0.35) * 18.0 } else { 0.0 };
    ((f64::from(sea_level + 1) + elevation).round() as i32).clamp(sea_level + 1, chunk_height - 6)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SkyblockIslandSpec {
    pub cx: i32,
    pub cz: i32,
    pub top_y: i32,
    pub radius: i32,
    pub depth: i32,
    pub top_block: BlockId,
    pub sub_block: BlockId,
    pub core_block: BlockId,
    pub has_tree: bool,
}

pub const SKYBLOCK_STARTER_ISLAND: SkyblockIslandSpec = SkyblockIslandSpec {
    cx: 0,
    cz: 0,
    top_y: SKYBLOCK_SPAWN_ISLAND_Y,
    radius: 5,
    depth: 5,
    top_block: BlockId::GRASS,
    sub_block: BlockId::DIRT,
    core_block: BlockId::STONE,
    has_tree: true,
};

#[must_use]
pub fn get_skyblock_island_for_column(wx: i32, wz: i32) -> Option<SkyblockIslandSpec> {
    if f64::from(wx).hypot(f64::from(wz)) <= f64::from(SKYBLOCK_STARTER_ISLAND.radius) + 0.35 {
        return Some(SKYBLOCK_STARTER_ISLAND);
    }
    const CELL_SIZE: i32 = 28;
    let gx = (f64::from(wx) / f64::from(CELL_SIZE)).round() as i32;
    let gz = (f64::from(wz) / f64::from(CELL_SIZE)).round() as i32;
    if gx == 0 && gz == 0 {
        return None;
    }
    let h = gx
        .wrapping_mul(374_761_393)
        .wrapping_add(gz.wrapping_mul(668_265_263))
        .wrapping_mul(1_274_126_177) as u32;
    if (h & 0xff) > 140 {
        return None;
    }
    let offset_x = ((h >> 8) % 9) as i32 - 4;
    let offset_z = ((h >> 12) % 9) as i32 - 4;
    let cx = gx * CELL_SIZE + offset_x;
    let cz = gz * CELL_SIZE + offset_z;
    let radius = 3 + ((h >> 16) % 3) as i32;
    if f64::from(wx - cx).hypot(f64::from(wz - cz)) > f64::from(radius) + 0.35 {
        return None;
    }
    let top_y = 22 + ((h >> 20) % 16) as i32;
    let depth = 3 + ((h >> 24) % 3) as i32;
    let (top_block, sub_block, core_block, has_tree) = match (h >> 26) % 4 {
        0 => (BlockId::GRASS, BlockId::DIRT, BlockId::IRON_ORE, true),
        1 => (BlockId::SAND, BlockId::SANDSTONE, BlockId::GOLD_ORE, false),
        2 => (BlockId::SNOW, BlockId::STONE, BlockId::DIAMOND_ORE, true),
        _ => (BlockId::NETHERRACK, BlockId::SOUL_SAND, BlockId::GLOWSTONE, false),
    };
    Some(SkyblockIslandSpec {
        cx,
        cz,
        top_y,
        radius,
        depth,
        top_block,
        sub_block,
        core_block,
        has_tree,
    })
}

#[must_use]
pub fn compute_skyblock_column_bounds(island: &SkyblockIslandSpec, wx: i32, wz: i32) -> Option<(i32, i32)> {
    let dist = f64::from(wx - island.cx).hypot(f64::from(wz - island.cz));
    if dist > f64::from(island.radius) + 0.25 {
        return None;
    }
    let norm = (dist / (f64::from(island.radius) + 0.25).max(1.0)).min(1.0);
    let thickness = ((f64::from(island.depth) * (1.0 - norm * norm * 0.85)).round() as i32).max(1);
    Some(((island.top_y - thickness + 1).max(2), island.top_y))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starter_skyblock_island_at_origin() {
        let isl = get_skyblock_island_for_column(0, 0).expect("starter island");
        assert_eq!(isl.top_y, SKYBLOCK_SPAWN_ISLAND_Y);
        let (bot, top) = compute_skyblock_column_bounds(&isl, 0, 0).unwrap();
        assert_eq!(top, 26);
        assert_eq!(bot, 22);
    }
}
