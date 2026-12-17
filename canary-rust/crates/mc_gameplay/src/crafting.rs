//! Complete pure Rust crafting, smelting, brewing, smithing, and inventory management engine
//! ported 1:1 from `src/game/crafting.ts` (1,486 lines).

use std::collections::BTreeMap;

use crate::block_id::{BlockId, InventorySlot, ItemMeta, item_max_durability, item_max_stack};

pub const HOTBAR_SIZE: usize = 9;
pub const INVENTORY_SIZE: usize = 36;

/// One crafting table / 2x2 inventory recipe (shaped or shapeless).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CraftingRecipe {
    pub id: &'static str,
    pub output: BlockId,
    pub output_count: u32,
    pub requires_table: bool,
    pub shapeless: bool,
    pub width: usize,
    pub height: usize,
    /// Row-major `width * height` pattern (`BlockId::AIR` means empty cell).
    pub pattern: &'static [BlockId],
}

/// Furnace smelting recipe.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SmeltRecipe {
    pub input: BlockId,
    pub output: BlockId,
    pub xp: u32,
}

/// Brewing stand recipe (`base + reagent -> output`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BrewRecipe {
    pub base: BlockId,
    pub reagent: BlockId,
    pub output: BlockId,
}

/// Smithing table upgrade recipe (`base + addition -> output`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SmithingRecipe {
    pub base: BlockId,
    pub addition: BlockId,
    pub output: BlockId,
}

const A: BlockId = BlockId::AIR;

/// Full crafting recipe catalog covering wood, tools, armor, functional blocks, redstone, rails,
/// beacons, vehicles, food, and endgame items.
pub const RECIPES: &[CraftingRecipe] = &[
    // Planks & Sticks
    CraftingRecipe {
        id: "oak_planks",
        output: BlockId::OAK_PLANKS,
        output_count: 4,
        requires_table: false,
        shapeless: true,
        width: 1,
        height: 1,
        pattern: &[BlockId::OAK_LOG],
    },
    CraftingRecipe {
        id: "birch_planks",
        output: BlockId::OAK_PLANKS,
        output_count: 4,
        requires_table: false,
        shapeless: true,
        width: 1,
        height: 1,
        pattern: &[BlockId::BIRCH_LOG],
    },
    CraftingRecipe {
        id: "spruce_planks",
        output: BlockId::OAK_PLANKS,
        output_count: 4,
        requires_table: false,
        shapeless: true,
        width: 1,
        height: 1,
        pattern: &[BlockId::SPRUCE_LOG],
    },
    CraftingRecipe {
        id: "sticks",
        output: BlockId::STICK,
        output_count: 4,
        requires_table: false,
        shapeless: false,
        width: 1,
        height: 2,
        pattern: &[BlockId::OAK_PLANKS, BlockId::OAK_PLANKS],
    },
    CraftingRecipe {
        id: "crafting_table",
        output: BlockId::CRAFTING_TABLE,
        output_count: 1,
        requires_table: false,
        shapeless: false,
        width: 2,
        height: 2,
        pattern: &[
            BlockId::OAK_PLANKS,
            BlockId::OAK_PLANKS,
            BlockId::OAK_PLANKS,
            BlockId::OAK_PLANKS,
        ],
    },
    CraftingRecipe {
        id: "torch",
        output: BlockId::TORCH,
        output_count: 4,
        requires_table: false,
        shapeless: false,
        width: 1,
        height: 2,
        pattern: &[BlockId::COAL, BlockId::STICK],
    },
    CraftingRecipe {
        id: "redstone_torch",
        output: BlockId::REDSTONE_TORCH,
        output_count: 1,
        requires_table: false,
        shapeless: false,
        width: 1,
        height: 2,
        pattern: &[BlockId::REDSTONE_DUST, BlockId::STICK],
    },
    // Functional blocks
    CraftingRecipe {
        id: "furnace",
        output: BlockId::FURNACE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::COBBLESTONE, BlockId::COBBLESTONE, BlockId::COBBLESTONE,
            BlockId::COBBLESTONE, A,                    BlockId::COBBLESTONE,
            BlockId::COBBLESTONE, BlockId::COBBLESTONE, BlockId::COBBLESTONE,
        ],
    },
    CraftingRecipe {
        id: "chest",
        output: BlockId::CHEST,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::OAK_PLANKS, BlockId::OAK_PLANKS, BlockId::OAK_PLANKS,
            BlockId::OAK_PLANKS, A,                   BlockId::OAK_PLANKS,
            BlockId::OAK_PLANKS, BlockId::OAK_PLANKS, BlockId::OAK_PLANKS,
        ],
    },
    CraftingRecipe {
        id: "smithing_table",
        output: BlockId::SMITHING_TABLE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 2,
        height: 3,
        pattern: &[
            BlockId::IRON_INGOT, BlockId::IRON_INGOT,
            BlockId::OAK_PLANKS, BlockId::OAK_PLANKS,
            BlockId::OAK_PLANKS, BlockId::OAK_PLANKS,
        ],
    },
    CraftingRecipe {
        id: "anvil",
        output: BlockId::ANVIL,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::IRON_BLOCK, BlockId::IRON_BLOCK, BlockId::IRON_BLOCK,
            A,                   BlockId::IRON_INGOT, A,
            BlockId::IRON_INGOT, BlockId::IRON_INGOT, BlockId::IRON_INGOT,
        ],
    },
    CraftingRecipe {
        id: "enchanting_table",
        output: BlockId::ENCHANTING_TABLE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            A,                BlockId::DIAMOND,  A,
            BlockId::DIAMOND, BlockId::OBSIDIAN, BlockId::DIAMOND,
            BlockId::OBSIDIAN, BlockId::OBSIDIAN, BlockId::OBSIDIAN,
        ],
    },
    CraftingRecipe {
        id: "beacon",
        output: BlockId::BEACON,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::GLASS,    BlockId::GLASS,       BlockId::GLASS,
            BlockId::GLASS,    BlockId::NETHER_STAR, BlockId::GLASS,
            BlockId::OBSIDIAN, BlockId::OBSIDIAN,    BlockId::OBSIDIAN,
        ],
    },
    CraftingRecipe {
        id: "tnt",
        output: BlockId::TNT,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::GUNPOWDER, BlockId::SAND,      BlockId::GUNPOWDER,
            BlockId::SAND,      BlockId::GUNPOWDER, BlockId::SAND,
            BlockId::GUNPOWDER, BlockId::SAND,      BlockId::GUNPOWDER,
        ],
    },
    // Pickaxes
    CraftingRecipe {
        id: "wood_pickaxe",
        output: BlockId::WOOD_PICKAXE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::OAK_PLANKS, BlockId::OAK_PLANKS, BlockId::OAK_PLANKS,
            A,                   BlockId::STICK,      A,
            A,                   BlockId::STICK,      A,
        ],
    },
    CraftingRecipe {
        id: "stone_pickaxe",
        output: BlockId::STONE_PICKAXE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::COBBLESTONE, BlockId::COBBLESTONE, BlockId::COBBLESTONE,
            A,                    BlockId::STICK,       A,
            A,                    BlockId::STICK,       A,
        ],
    },
    CraftingRecipe {
        id: "iron_pickaxe",
        output: BlockId::IRON_PICKAXE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::IRON_INGOT, BlockId::IRON_INGOT, BlockId::IRON_INGOT,
            A,                   BlockId::STICK,      A,
            A,                   BlockId::STICK,      A,
        ],
    },
    CraftingRecipe {
        id: "diamond_pickaxe",
        output: BlockId::DIAMOND_PICKAXE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::DIAMOND, BlockId::DIAMOND, BlockId::DIAMOND,
            A,                BlockId::STICK,   A,
            A,                BlockId::STICK,   A,
        ],
    },
    // Swords
    CraftingRecipe {
        id: "wood_sword",
        output: BlockId::WOOD_SWORD,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 1,
        height: 3,
        pattern: &[BlockId::OAK_PLANKS, BlockId::OAK_PLANKS, BlockId::STICK],
    },
    CraftingRecipe {
        id: "stone_sword",
        output: BlockId::STONE_SWORD,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 1,
        height: 3,
        pattern: &[BlockId::COBBLESTONE, BlockId::COBBLESTONE, BlockId::STICK],
    },
    CraftingRecipe {
        id: "iron_sword",
        output: BlockId::IRON_SWORD,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 1,
        height: 3,
        pattern: &[BlockId::IRON_INGOT, BlockId::IRON_INGOT, BlockId::STICK],
    },
    CraftingRecipe {
        id: "diamond_sword",
        output: BlockId::DIAMOND_SWORD,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 1,
        height: 3,
        pattern: &[BlockId::DIAMOND, BlockId::DIAMOND, BlockId::STICK],
    },
    // Axes & Shovels
    CraftingRecipe {
        id: "iron_axe",
        output: BlockId::IRON_AXE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 2,
        height: 3,
        pattern: &[
            BlockId::IRON_INGOT, BlockId::IRON_INGOT,
            BlockId::IRON_INGOT, BlockId::STICK,
            A,                   BlockId::STICK,
        ],
    },
    CraftingRecipe {
        id: "diamond_axe",
        output: BlockId::DIAMOND_AXE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 2,
        height: 3,
        pattern: &[
            BlockId::DIAMOND, BlockId::DIAMOND,
            BlockId::DIAMOND, BlockId::STICK,
            A,                BlockId::STICK,
        ],
    },
    CraftingRecipe {
        id: "iron_shovel",
        output: BlockId::IRON_SHOVEL,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 1,
        height: 3,
        pattern: &[BlockId::IRON_INGOT, BlockId::STICK, BlockId::STICK],
    },
    CraftingRecipe {
        id: "diamond_shovel",
        output: BlockId::DIAMOND_SHOVEL,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 1,
        height: 3,
        pattern: &[BlockId::DIAMOND, BlockId::STICK, BlockId::STICK],
    },
    // Ranged & Defense
    CraftingRecipe {
        id: "bow",
        output: BlockId::BOW,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            A,              BlockId::STICK, BlockId::SPIDER_STRING,
            BlockId::STICK, A,              BlockId::SPIDER_STRING,
            A,              BlockId::STICK, BlockId::SPIDER_STRING,
        ],
    },
    CraftingRecipe {
        id: "arrow",
        output: BlockId::ARROW,
        output_count: 4,
        requires_table: true,
        shapeless: false,
        width: 1,
        height: 3,
        pattern: &[BlockId::IRON_INGOT, BlockId::STICK, BlockId::FEATHER],
    },
    CraftingRecipe {
        id: "shield",
        output: BlockId::SHIELD,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::OAK_PLANKS, BlockId::IRON_INGOT, BlockId::OAK_PLANKS,
            BlockId::OAK_PLANKS, BlockId::OAK_PLANKS, BlockId::OAK_PLANKS,
            A,                   BlockId::OAK_PLANKS, A,
        ],
    },
    // Armor (Iron & Diamond)
    CraftingRecipe {
        id: "iron_helmet",
        output: BlockId::IRON_HELMET,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 2,
        pattern: &[
            BlockId::IRON_INGOT, BlockId::IRON_INGOT, BlockId::IRON_INGOT,
            BlockId::IRON_INGOT, A,                   BlockId::IRON_INGOT,
        ],
    },
    CraftingRecipe {
        id: "iron_chestplate",
        output: BlockId::IRON_CHESTPLATE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::IRON_INGOT, A,                   BlockId::IRON_INGOT,
            BlockId::IRON_INGOT, BlockId::IRON_INGOT, BlockId::IRON_INGOT,
            BlockId::IRON_INGOT, BlockId::IRON_INGOT, BlockId::IRON_INGOT,
        ],
    },
    CraftingRecipe {
        id: "diamond_helmet",
        output: BlockId::DIAMOND_HELMET,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 2,
        pattern: &[
            BlockId::DIAMOND, BlockId::DIAMOND, BlockId::DIAMOND,
            BlockId::DIAMOND, A,                BlockId::DIAMOND,
        ],
    },
    CraftingRecipe {
        id: "diamond_chestplate",
        output: BlockId::DIAMOND_CHESTPLATE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::DIAMOND, A,                BlockId::DIAMOND,
            BlockId::DIAMOND, BlockId::DIAMOND, BlockId::DIAMOND,
            BlockId::DIAMOND, BlockId::DIAMOND, BlockId::DIAMOND,
        ],
    },
    // Food & Endgame
    CraftingRecipe {
        id: "bread",
        output: BlockId::BREAD,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 1,
        pattern: &[BlockId::WHEAT, BlockId::WHEAT, BlockId::WHEAT],
    },
    CraftingRecipe {
        id: "golden_apple",
        output: BlockId::GOLDEN_APPLE,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::GOLD_INGOT, BlockId::GOLD_INGOT, BlockId::GOLD_INGOT,
            BlockId::GOLD_INGOT, BlockId::APPLE,      BlockId::GOLD_INGOT,
            BlockId::GOLD_INGOT, BlockId::GOLD_INGOT, BlockId::GOLD_INGOT,
        ],
    },
    CraftingRecipe {
        id: "eye_of_ender",
        output: BlockId::EYE_OF_ENDER,
        output_count: 1,
        requires_table: false,
        shapeless: true,
        width: 2,
        height: 1,
        pattern: &[BlockId::ENDER_PEARL, BlockId::BLAZE_ROD],
    },
    CraftingRecipe {
        id: "netherite_ingot",
        output: BlockId::NETHERITE_INGOT,
        output_count: 1,
        requires_table: true,
        shapeless: true,
        width: 2,
        height: 2,
        pattern: &[
            BlockId::NETHERITE_SCRAP,
            BlockId::NETHERITE_SCRAP,
            BlockId::GOLD_INGOT,
            BlockId::GOLD_INGOT,
        ],
    },
    // Redstone & Mechanisms
    CraftingRecipe {
        id: "piston",
        output: BlockId::PISTON,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::OAK_PLANKS,  BlockId::OAK_PLANKS,    BlockId::OAK_PLANKS,
            BlockId::COBBLESTONE, BlockId::IRON_INGOT,    BlockId::COBBLESTONE,
            BlockId::COBBLESTONE, BlockId::REDSTONE_DUST, BlockId::COBBLESTONE,
        ],
    },
    CraftingRecipe {
        id: "sticky_piston",
        output: BlockId::STICKY_PISTON,
        output_count: 1,
        requires_table: false,
        shapeless: false,
        width: 1,
        height: 2,
        pattern: &[BlockId::SLIMEBALL, BlockId::PISTON],
    },
    CraftingRecipe {
        id: "redstone_repeater",
        output: BlockId::REDSTONE_REPEATER,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 2,
        pattern: &[
            BlockId::REDSTONE_TORCH, BlockId::REDSTONE_DUST, BlockId::REDSTONE_TORCH,
            BlockId::STONE,          BlockId::STONE,         BlockId::STONE,
        ],
    },
    CraftingRecipe {
        id: "redstone_lamp",
        output: BlockId::REDSTONE_LAMP_OFF,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            A,                      BlockId::REDSTONE_DUST, A,
            BlockId::REDSTONE_DUST, BlockId::GLOWSTONE,     BlockId::REDSTONE_DUST,
            A,                      BlockId::REDSTONE_DUST, A,
        ],
    },
    CraftingRecipe {
        id: "rail",
        output: BlockId::RAIL,
        output_count: 16,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::IRON_INGOT, A,              BlockId::IRON_INGOT,
            BlockId::IRON_INGOT, BlockId::STICK, BlockId::IRON_INGOT,
            BlockId::IRON_INGOT, A,              BlockId::IRON_INGOT,
        ],
    },
    CraftingRecipe {
        id: "powered_rail",
        output: BlockId::POWERED_RAIL,
        output_count: 6,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::GOLD_INGOT, A,                      BlockId::GOLD_INGOT,
            BlockId::GOLD_INGOT, BlockId::STICK,         BlockId::GOLD_INGOT,
            BlockId::GOLD_INGOT, BlockId::REDSTONE_DUST, BlockId::GOLD_INGOT,
        ],
    },
    CraftingRecipe {
        id: "hopper",
        output: BlockId::HOPPER,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::IRON_INGOT, A,                   BlockId::IRON_INGOT,
            BlockId::IRON_INGOT, BlockId::CHEST,      BlockId::IRON_INGOT,
            A,                   BlockId::IRON_INGOT, A,
        ],
    },
    CraftingRecipe {
        id: "iron_block",
        output: BlockId::IRON_BLOCK,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::IRON_INGOT, BlockId::IRON_INGOT, BlockId::IRON_INGOT,
            BlockId::IRON_INGOT, BlockId::IRON_INGOT, BlockId::IRON_INGOT,
            BlockId::IRON_INGOT, BlockId::IRON_INGOT, BlockId::IRON_INGOT,
        ],
    },
    CraftingRecipe {
        id: "diamond_block",
        output: BlockId::DIAMOND_BLOCK,
        output_count: 1,
        requires_table: true,
        shapeless: false,
        width: 3,
        height: 3,
        pattern: &[
            BlockId::DIAMOND, BlockId::DIAMOND, BlockId::DIAMOND,
            BlockId::DIAMOND, BlockId::DIAMOND, BlockId::DIAMOND,
            BlockId::DIAMOND, BlockId::DIAMOND, BlockId::DIAMOND,
        ],
    },
];

pub const SMELT_RECIPES: &[SmeltRecipe] = &[
    SmeltRecipe { input: BlockId::IRON_ORE, output: BlockId::IRON_INGOT, xp: 4 },
    SmeltRecipe { input: BlockId::GOLD_ORE, output: BlockId::GOLD_INGOT, xp: 6 },
    SmeltRecipe { input: BlockId::ANCIENT_DEBRIS, output: BlockId::NETHERITE_SCRAP, xp: 15 },
    SmeltRecipe { input: BlockId::SAND, output: BlockId::GLASS, xp: 2 },
    SmeltRecipe { input: BlockId::COBBLESTONE, output: BlockId::STONE, xp: 2 },
    SmeltRecipe { input: BlockId::OAK_LOG, output: BlockId::COAL, xp: 2 },
    SmeltRecipe { input: BlockId::RAW_PORKCHOP, output: BlockId::COOKED_PORKCHOP, xp: 3 },
    SmeltRecipe { input: BlockId::RAW_BEEF, output: BlockId::COOKED_BEEF, xp: 3 },
    SmeltRecipe { input: BlockId::RAW_CHICKEN, output: BlockId::COOKED_CHICKEN, xp: 3 },
    SmeltRecipe { input: BlockId::RAW_FISH, output: BlockId::COOKED_FISH, xp: 3 },
];

pub const FUEL_PRIORITY: &[BlockId] = &[
    BlockId::COAL,
    BlockId::OAK_PLANKS,
    BlockId::OAK_LOG,
    BlockId::BIRCH_LOG,
    BlockId::SPRUCE_LOG,
    BlockId::STICK,
];

pub const BREW_RECIPES: &[BrewRecipe] = &[
    BrewRecipe {
        base: BlockId::WATER_BUCKET,
        reagent: BlockId::GOLDEN_APPLE,
        output: BlockId::POTION_HEALING,
    },
    BrewRecipe {
        base: BlockId::WATER_BUCKET,
        reagent: BlockId::FEATHER,
        output: BlockId::POTION_SWIFTNESS,
    },
    BrewRecipe {
        base: BlockId::WATER_BUCKET,
        reagent: BlockId::GLOW_BERRIES,
        output: BlockId::POTION_REGEN,
    },
    BrewRecipe {
        base: BlockId::WATER_BUCKET,
        reagent: BlockId::BLAZE_ROD,
        output: BlockId::POTION_FIRE_RES,
    },
];

pub const SMITHING_RECIPES: &[SmithingRecipe] = &[
    SmithingRecipe { base: BlockId::DIAMOND_PICKAXE, addition: BlockId::NETHERITE_INGOT, output: BlockId::NETHERITE_PICKAXE },
    SmithingRecipe { base: BlockId::DIAMOND_SWORD, addition: BlockId::NETHERITE_INGOT, output: BlockId::NETHERITE_SWORD },
    SmithingRecipe { base: BlockId::DIAMOND_AXE, addition: BlockId::NETHERITE_INGOT, output: BlockId::NETHERITE_AXE },
    SmithingRecipe { base: BlockId::DIAMOND_SHOVEL, addition: BlockId::NETHERITE_INGOT, output: BlockId::NETHERITE_SHOVEL },
    SmithingRecipe { base: BlockId::DIAMOND_HELMET, addition: BlockId::NETHERITE_INGOT, output: BlockId::NETHERITE_HELMET },
    SmithingRecipe { base: BlockId::DIAMOND_CHESTPLATE, addition: BlockId::NETHERITE_INGOT, output: BlockId::NETHERITE_CHESTPLATE },
    SmithingRecipe { base: BlockId::DIAMOND_LEGGINGS, addition: BlockId::NETHERITE_INGOT, output: BlockId::NETHERITE_LEGGINGS },
    SmithingRecipe { base: BlockId::DIAMOND_BOOTS, addition: BlockId::NETHERITE_INGOT, output: BlockId::NETHERITE_BOOTS },
];

/// Creates a 36-slot starter inventory for survival or creative mode.
#[must_use]
pub fn create_starter_inventory(creative: bool) -> Vec<Option<InventorySlot>> {
    let mut slots: Vec<Option<InventorySlot>> = vec![None; INVENTORY_SIZE];
    if creative {
        let hotbar = [
            (BlockId::GRASS, 64),
            (BlockId::STONE, 64),
            (BlockId::OAK_PLANKS, 64),
            (BlockId::GLASS, 64),
            (BlockId::TORCH, 64),
            (BlockId::TNT, 64),
            (BlockId::DIAMOND_PICKAXE, 1),
            (BlockId::DIAMOND_SWORD, 1),
            (BlockId::FIREWORK_ROCKET, 64),
        ];
        for (i, &(id, count)) in hotbar.iter().enumerate() {
            slots[i] = Some(make_item_slot(id, count));
        }
    } else {
        slots[0] = Some(make_item_slot(BlockId::WOOD_PICKAXE, 1));
        slots[1] = Some(make_item_slot(BlockId::WOOD_SWORD, 1));
        slots[2] = Some(make_item_slot(BlockId::TORCH, 12));
        slots[3] = Some(make_item_slot(BlockId::BREAD, 4));
    }
    slots
}

#[must_use]
pub fn make_item_slot(id: BlockId, count: u32) -> InventorySlot {
    let max_dur = item_max_durability(id);
    if max_dur > 0 {
        InventorySlot::with_meta(
            id,
            count.min(item_max_stack(id)),
            ItemMeta {
                durability: Some(max_dur),
                max_durability: Some(max_dur),
                ..ItemMeta::default()
            },
        )
    } else {
        InventorySlot::new(id, count.min(item_max_stack(id)))
    }
}

/// Counts total items of `id` across all slots.
#[must_use]
pub fn count_item_in_inventory(slots: &[Option<InventorySlot>], id: BlockId) -> u32 {
    slots
        .iter()
        .flatten()
        .filter(|s| s.id == id)
        .map(|s| s.count)
        .sum()
}

/// Checks if at least 1 unit of `id` can fit into `slots`.
#[must_use]
pub fn can_accept_item_in_inventory(slots: &[Option<InventorySlot>], id: BlockId) -> bool {
    let max_stack = item_max_stack(id);
    slots.iter().any(|slot| match slot {
        None => true,
        Some(s) => s.id == id && s.meta.is_none() && s.count < max_stack,
    })
}

/// Adds up to `count` items into `slots`, returning the leftover count that did not fit.
pub fn add_item_to_inventory(
    slots: &mut [Option<InventorySlot>],
    id: BlockId,
    count: u32,
) -> u32 {
    if count == 0 || id == BlockId::AIR {
        return 0;
    }
    let max_stack = item_max_stack(id);
    let mut remaining = count;

    if max_stack > 1 {
        for slot in slots.iter_mut() {
            if remaining == 0 {
                break;
            }
            if let Some(s) = slot
                && s.id == id
                && s.meta.is_none()
                && s.count < max_stack
            {
                let add = remaining.min(max_stack - s.count);
                s.count += add;
                remaining -= add;
            }
        }
    }

    for slot in slots.iter_mut() {
        if remaining == 0 {
            break;
        }
        if slot.is_none() {
            let add = remaining.min(max_stack);
            *slot = Some(make_item_slot(id, add));
            remaining -= add;
        }
    }
    remaining
}

/// Removes exactly `count` items of `id` from `slots`; returns `false` without mutating if insufficient.
pub fn remove_items_from_inventory(
    slots: &mut [Option<InventorySlot>],
    id: BlockId,
    count: u32,
) -> bool {
    if count_item_in_inventory(slots, id) < count {
        return false;
    }
    let mut rem = count;
    for slot in slots.iter_mut() {
        if rem == 0 {
            break;
        }
        if let Some(s) = slot
            && s.id == id
        {
            let take = rem.min(s.count);
            s.count -= take;
            rem -= take;
            if s.count == 0 {
                *slot = None;
            }
        }
    }
    true
}

/// Consumes `amount` items from a specific slot index.
pub fn consume_slot_item(
    slots: &mut [Option<InventorySlot>],
    slot_index: usize,
    amount: u32,
) -> bool {
    let Some(slot) = slots.get_mut(slot_index) else {
        return false;
    };
    let Some(stack) = slot else {
        return false;
    };
    if stack.count < amount {
        return false;
    }
    stack.count -= amount;
    if stack.count == 0 {
        *slot = None;
    }
    true
}

/// Extracts ingredient totals for a recipe.
#[must_use]
pub fn get_recipe_ingredients(recipe: &CraftingRecipe) -> BTreeMap<BlockId, u32> {
    let mut map = BTreeMap::new();
    for &id in recipe.pattern {
        if id != BlockId::AIR {
            *map.entry(id).or_insert(0) += 1;
        }
    }
    map
}

/// Matches a `grid_size x grid_size` crafting grid (2 or 3) against `RECIPES`.
#[must_use]
pub fn find_matching_recipe(
    grid: &[BlockId],
    grid_size: usize,
    has_table: bool,
) -> Option<&'static CraftingRecipe> {
    if grid.len() != grid_size * grid_size {
        return None;
    }
    let mut min_x = grid_size;
    let mut min_y = grid_size;
    let mut max_x = 0usize;
    let mut max_y = 0usize;
    let mut non_empty = BTreeMap::<BlockId, u32>::new();

    for y in 0..grid_size {
        for x in 0..grid_size {
            let id = grid[y * grid_size + x];
            if id != BlockId::AIR {
                min_x = min_x.min(x);
                min_y = min_y.min(y);
                max_x = max_x.max(x);
                max_y = max_y.max(y);
                *non_empty.entry(id).or_insert(0) += 1;
            }
        }
    }
    if non_empty.is_empty() {
        return None;
    }
    let box_w = max_x - min_x + 1;
    let box_h = max_y - min_y + 1;

    for recipe in RECIPES {
        if recipe.requires_table && !has_table {
            continue;
        }
        if recipe.shapeless {
            if get_recipe_ingredients(recipe) == non_empty {
                return Some(recipe);
            }
        } else if recipe.width == box_w && recipe.height == box_h {
            let mut exact = true;
            let mut mirrored = true;
            for ry in 0..box_h {
                for rx in 0..box_w {
                    let cell = grid[(min_y + ry) * grid_size + (min_x + rx)];
                    let p_norm = recipe.pattern[ry * box_w + rx];
                    let p_flip = recipe.pattern[ry * box_w + (box_w - 1 - rx)];
                    if cell != p_norm {
                        exact = false;
                    }
                    if cell != p_flip {
                        mirrored = false;
                    }
                }
            }
            if exact || mirrored {
                return Some(recipe);
            }
        }
    }
    None
}

/// Checks whether the player can quick-craft `recipe` from `slots`.
#[must_use]
pub fn can_quick_craft(
    slots: &[Option<InventorySlot>],
    recipe: &CraftingRecipe,
    has_table: bool,
) -> bool {
    if recipe.requires_table && !has_table {
        return false;
    }
    if !can_accept_item_in_inventory(slots, recipe.output) {
        return false;
    }
    get_recipe_ingredients(recipe)
        .into_iter()
        .all(|(id, need)| count_item_in_inventory(slots, id) >= need)
}

/// Executes a quick-craft transaction atomically.
pub fn quick_craft_recipe(
    slots: &mut [Option<InventorySlot>],
    recipe: &CraftingRecipe,
    has_table: bool,
) -> bool {
    if !can_quick_craft(slots, recipe, has_table) {
        return false;
    }
    for (id, need) in get_recipe_ingredients(recipe) {
        let _ = remove_items_from_inventory(slots, id, need);
    }
    let _ = add_item_to_inventory(slots, recipe.output, recipe.output_count);
    true
}

/// Finds the highest-priority fuel item available in `slots`.
#[must_use]
pub fn find_available_fuel(
    slots: &[Option<InventorySlot>],
    exclude_input: Option<BlockId>,
) -> Option<BlockId> {
    for &fuel in FUEL_PRIORITY {
        let needed = if exclude_input == Some(fuel) { 2 } else { 1 };
        if count_item_in_inventory(slots, fuel) >= needed {
            return Some(fuel);
        }
    }
    None
}

/// Checks if a furnace smelt recipe can execute.
#[must_use]
pub fn can_smelt_recipe(slots: &[Option<InventorySlot>], recipe: &SmeltRecipe) -> bool {
    count_item_in_inventory(slots, recipe.input) >= 1
        && find_available_fuel(slots, Some(recipe.input)).is_some()
        && can_accept_item_in_inventory(slots, recipe.output)
}

/// Executes a single furnace smelt, returning the fuel item consumed.
pub fn smelt_recipe_once(
    slots: &mut [Option<InventorySlot>],
    recipe: &SmeltRecipe,
) -> Option<BlockId> {
    if !can_smelt_recipe(slots, recipe) {
        return None;
    }
    let fuel = find_available_fuel(slots, Some(recipe.input))?;
    let _ = remove_items_from_inventory(slots, recipe.input, 1);
    let _ = remove_items_from_inventory(slots, fuel, 1);
    let _ = add_item_to_inventory(slots, recipe.output, 1);
    Some(fuel)
}

/// Finds a matching smithing upgrade recipe.
#[must_use]
pub fn find_smithing_recipe(base: BlockId, addition: BlockId) -> Option<&'static SmithingRecipe> {
    SMITHING_RECIPES
        .iter()
        .find(|r| r.base == base && r.addition == addition)
}

/// Finds a matching brewing recipe.
#[must_use]
pub fn find_brew_recipe(base: BlockId, reagent: BlockId) -> Option<&'static BrewRecipe> {
    BREW_RECIPES
        .iter()
        .find(|r| r.base == base && r.reagent == reagent)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shaped_mirrored_and_shapeless_recipes_match() {
        // 3x3 diamond pickaxe
        let grid = [
            BlockId::DIAMOND, BlockId::DIAMOND, BlockId::DIAMOND,
            A,                BlockId::STICK,   A,
            A,                BlockId::STICK,   A,
        ];
        let r = find_matching_recipe(&grid, 3, true).expect("diamond pickaxe");
        assert_eq!(r.output, BlockId::DIAMOND_PICKAXE);

        // Mirrored iron axe
        let axe = [
            BlockId::IRON_INGOT, BlockId::IRON_INGOT, A,
            BlockId::STICK,      BlockId::IRON_INGOT, A,
            BlockId::STICK,      A,                   A,
        ];
        let r_axe = find_matching_recipe(&axe, 3, true).expect("mirrored iron axe");
        assert_eq!(r_axe.output, BlockId::IRON_AXE);

        // 2x2 shapeless Eye of Ender
        let eye = [BlockId::BLAZE_ROD, A, A, BlockId::ENDER_PEARL];
        let r_eye = find_matching_recipe(&eye, 2, false).expect("eye of ender");
        assert_eq!(r_eye.output, BlockId::EYE_OF_ENDER);
    }

    #[test]
    fn quick_craft_and_smelting_update_inventory_atomically() {
        let mut inv = vec![None; INVENTORY_SIZE];
        add_item_to_inventory(&mut inv, BlockId::OAK_LOG, 2);
        add_item_to_inventory(&mut inv, BlockId::IRON_ORE, 2);
        add_item_to_inventory(&mut inv, BlockId::COAL, 2);

        let planks = RECIPES.iter().find(|r| r.id == "oak_planks").unwrap();
        assert!(quick_craft_recipe(&mut inv, planks, false));
        assert_eq!(count_item_in_inventory(&inv, BlockId::OAK_PLANKS), 4);

        let iron_smelt = SMELT_RECIPES.iter().find(|r| r.input == BlockId::IRON_ORE).unwrap();
        let fuel = smelt_recipe_once(&mut inv, iron_smelt).expect("smelt iron");
        assert_eq!(fuel, BlockId::COAL);
        assert_eq!(count_item_in_inventory(&inv, BlockId::IRON_INGOT), 1);

        let smith = find_smithing_recipe(BlockId::DIAMOND_SWORD, BlockId::NETHERITE_INGOT)
            .expect("netherite sword");
        assert_eq!(smith.output, BlockId::NETHERITE_SWORD);
    }
}
