//! Pure Rust ViewModel port of `src/components/FurnaceModal.tsx` — fuel
//! detection, smelt recipe catalog, availability sorting, and readiness badges.

use mc_gameplay::block_id::{item_name_ru, BlockId, InventorySlot};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SmeltRecipe {
    pub id: &'static str,
    pub input: BlockId,
    pub output_id: BlockId,
    pub output_count: u32,
}

pub const FURNACE_FUEL_IDS: [BlockId; 6] = [
    BlockId::COAL,
    BlockId::OAK_PLANKS,
    BlockId::OAK_LOG,
    BlockId::BIRCH_LOG,
    BlockId::SPRUCE_LOG,
    BlockId::STICK,
];

pub const SMELT_RECIPES: [SmeltRecipe; 8] = [
    SmeltRecipe { id: "smelt_iron", input: BlockId::IRON_ORE, output_id: BlockId::IRON_INGOT, output_count: 1 },
    SmeltRecipe { id: "smelt_gold", input: BlockId::GOLD_ORE, output_id: BlockId::GOLD_INGOT, output_count: 1 },
    SmeltRecipe { id: "smelt_glass", input: BlockId::SAND, output_id: BlockId::GLASS, output_count: 1 },
    SmeltRecipe { id: "smelt_stone", input: BlockId::COBBLESTONE, output_id: BlockId::STONE, output_count: 1 },
    SmeltRecipe { id: "smelt_beef", input: BlockId::RAW_BEEF, output_id: BlockId::COOKED_BEEF, output_count: 1 },
    SmeltRecipe { id: "smelt_pork", input: BlockId::RAW_PORKCHOP, output_id: BlockId::COOKED_PORKCHOP, output_count: 1 },
    SmeltRecipe { id: "smelt_fish", input: BlockId::RAW_FISH, output_id: BlockId::COOKED_FISH, output_count: 1 },
    SmeltRecipe { id: "smelt_debris", input: BlockId::ANCIENT_DEBRIS, output_id: BlockId::NETHERITE_SCRAP, output_count: 1 },
];

#[must_use]
pub fn count_item_in_inventory(inventory: &[Option<InventorySlot>], id: BlockId) -> u32 {
    inventory
        .iter()
        .flatten()
        .filter(|s| s.id == id)
        .map(|s| s.count)
        .sum()
}

#[must_use]
pub fn find_available_fuel(inventory: &[Option<InventorySlot>]) -> Option<BlockId> {
    FURNACE_FUEL_IDS
        .iter()
        .copied()
        .find(|&fuel| count_item_in_inventory(inventory, fuel) > 0)
}

#[must_use]
pub fn can_smelt_recipe(inventory: &[Option<InventorySlot>], recipe: &SmeltRecipe) -> bool {
    find_available_fuel(inventory).is_some() && count_item_in_inventory(inventory, recipe.input) >= 1
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FurnaceRecipeRowView {
    pub recipe: SmeltRecipe,
    pub ready: bool,
    pub input_count: u32,
    pub input_name_ru: &'static str,
    pub output_name_ru: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FurnaceModalView {
    pub fuel_id: Option<BlockId>,
    pub fuel_count: u32,
    pub ready_count: usize,
    pub recipes: Vec<FurnaceRecipeRowView>,
}

#[must_use]
pub fn build_furnace_modal_view(inventory: &[Option<InventorySlot>]) -> FurnaceModalView {
    let fuel_id = find_available_fuel(inventory);
    let fuel_count = fuel_id.map_or(0, |id| count_item_in_inventory(inventory, id));
    let mut recipes: Vec<FurnaceRecipeRowView> = SMELT_RECIPES
        .iter()
        .map(|&recipe| {
            let ready = can_smelt_recipe(inventory, &recipe);
            FurnaceRecipeRowView {
                recipe,
                ready,
                input_count: count_item_in_inventory(inventory, recipe.input),
                input_name_ru: item_name_ru(recipe.input),
                output_name_ru: item_name_ru(recipe.output_id),
            }
        })
        .collect();
    recipes.sort_by_key(|row| if row.ready { 0u8 } else { 1u8 });
    let ready_count = recipes.iter().filter(|r| r.ready).count();
    FurnaceModalView {
        fuel_id,
        fuel_count,
        ready_count,
        recipes,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorts_ready_smelt_recipes_first() {
        let inv = vec![
            Some(InventorySlot::new(BlockId::COAL, 4)),
            Some(InventorySlot::new(BlockId::SAND, 8)),
        ];
        let view = build_furnace_modal_view(&inv);
        assert_eq!(view.fuel_id, Some(BlockId::COAL));
        assert_eq!(view.ready_count, 1);
        assert!(view.recipes[0].ready);
        assert_eq!(view.recipes[0].recipe.id, "smelt_glass");
    }
}
