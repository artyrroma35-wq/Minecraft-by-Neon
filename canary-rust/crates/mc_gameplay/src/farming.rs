//! Port of `src/game/farming.ts`.
//!
//! Farmland tilling & 4-block water hydration checks, wheat crop growth & Fortune
//! harvest rolls, passive mob breeding food rules, fishing loot table, and liquid
//! water/lava chemistry (Obsidian / Cobblestone).

use crate::block_id::BlockId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BreedableMobKind {
    Cow,
    Sheep,
    Pig,
    Chicken,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CropHarvestResult {
    pub wheat_count: u32,
    pub seed_count: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FishingCatch {
    pub id: BlockId,
    pub count: u32,
    pub label: &'static str,
}

#[must_use]
#[inline(always)]
pub const fn is_wheat_crop_block(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::WHEAT_STAGE_0 | BlockId::WHEAT_STAGE_1 | BlockId::WHEAT_STAGE_2
    )
}

#[must_use]
#[inline(always)]
pub const fn is_hoe_item(id: BlockId) -> bool {
    matches!(id, BlockId::WOOD_HOE | BlockId::STONE_HOE | BlockId::IRON_HOE)
}

#[must_use]
#[inline(always)]
pub const fn can_till_block(id: BlockId, block_above: BlockId) -> bool {
    matches!(id, BlockId::GRASS | BlockId::DIRT) && matches!(block_above, BlockId::AIR)
}

#[must_use]
#[inline(always)]
pub const fn get_next_wheat_stage(id: BlockId) -> Option<BlockId> {
    match id {
        BlockId::WHEAT_STAGE_0 => Some(BlockId::WHEAT_STAGE_1),
        BlockId::WHEAT_STAGE_1 => Some(BlockId::WHEAT_STAGE_2),
        _ => None,
    }
}

/// Checks whether a farmland coordinate is hydrated by Water within 4 blocks horizontally (`dy in 0..=1`).
#[must_use]
pub fn is_farmland_hydrated<G>(mut get_block: G, wx: i32, wy: i32, wz: i32) -> bool
where
    G: FnMut(i32, i32, i32) -> BlockId,
{
    for dz in -4..=4 {
        for dx in -4..=4 {
            for dy in 0..=1 {
                if get_block(wx + dx, wy + dy, wz + dz) == BlockId::WATER {
                    return true;
                }
            }
        }
    }
    false
}

/// Computes harvest drops when breaking a wheat crop block with optional Fortune bonus.
#[must_use]
pub fn roll_crop_harvest<R>(
    crop_id: BlockId,
    fortune_bonus: u32,
    mut rng: R,
) -> CropHarvestResult
where
    R: FnMut() -> f64,
{
    if crop_id == BlockId::WHEAT_STAGE_2 {
        let r = rng().clamp(0.0, 0.999_999_999);
        let base_seeds = 1 + (r * 3.0).floor() as u32;
        return CropHarvestResult {
            wheat_count: 1 + fortune_bonus,
            seed_count: base_seeds + fortune_bonus,
        };
    }
    CropHarvestResult {
        wheat_count: 0,
        seed_count: 1,
    }
}

/// Returns the preferred breeding food for passive farm mobs.
#[must_use]
pub fn get_breeding_food_for_mob(kind: &str) -> Option<BlockId> {
    match kind {
        "cow" | "sheep" => Some(BlockId::WHEAT),
        "pig" => Some(BlockId::APPLE),
        "chicken" => Some(BlockId::WHEAT_SEEDS),
        _ => None,
    }
}

#[must_use]
#[inline]
pub fn can_breed_mob_with_item(kind: &str, item_id: BlockId) -> bool {
    get_breeding_food_for_mob(kind) == Some(item_id)
}

/// Fishing catch loot table when casting a Fishing Rod into Water.
#[must_use]
pub fn roll_fishing_catch<R>(mut rng: R) -> FishingCatch
where
    R: FnMut() -> f64,
{
    let roll = rng();
    if roll < 0.72 {
        FishingCatch {
            id: BlockId::RAW_FISH,
            count: 1,
            label: "Raw Fish",
        }
    } else if roll < 0.85 {
        FishingCatch {
            id: BlockId::LEATHER,
            count: 1,
            label: "Old Leather",
        }
    } else if roll < 0.94 {
        FishingCatch {
            id: BlockId::BONE,
            count: 2,
            label: "Sunken Bones",
        }
    } else {
        FishingCatch {
            id: BlockId::GOLD_INGOT,
            count: 1,
            label: "Sunken Gold Ingot",
        }
    }
}

/// Resolves Water/Lava contact chemistry (`Obsidian` or `Cobblestone`).
#[must_use]
#[inline(always)]
pub const fn resolve_liquid_reaction(placed: BlockId, neighbor: BlockId) -> Option<BlockId> {
    match (placed, neighbor) {
        (BlockId::WATER, BlockId::LAVA) => Some(BlockId::OBSIDIAN),
        (BlockId::LAVA, BlockId::WATER) => Some(BlockId::COBBLESTONE),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn farming_hydration_harvest_breeding_and_liquids_work() {
        assert!(can_till_block(BlockId::GRASS, BlockId::AIR));
        assert!(!can_till_block(BlockId::GRASS, BlockId::WATER));
        assert_eq!(get_next_wheat_stage(BlockId::WHEAT_STAGE_0), Some(BlockId::WHEAT_STAGE_1));
        assert_eq!(get_next_wheat_stage(BlockId::WHEAT_STAGE_2), None);

        assert!(is_farmland_hydrated(
            |x, y, z| if x == 4 && y == 10 && z == -4 { BlockId::WATER } else { BlockId::AIR },
            0,
            10,
            0
        ));

        let ripe = roll_crop_harvest(BlockId::WHEAT_STAGE_2, 2, || 0.9);
        assert_eq!(ripe, CropHarvestResult { wheat_count: 3, seed_count: 5 });

        assert!(can_breed_mob_with_item("cow", BlockId::WHEAT));
        assert!(can_breed_mob_with_item("pig", BlockId::APPLE));
        assert_eq!(roll_fishing_catch(|| 0.99).id, BlockId::GOLD_INGOT);
        assert_eq!(resolve_liquid_reaction(BlockId::WATER, BlockId::LAVA), Some(BlockId::OBSIDIAN));
        assert_eq!(resolve_liquid_reaction(BlockId::LAVA, BlockId::WATER), Some(BlockId::COBBLESTONE));
    }
}
