//! Shared bit-exact `BlockId` constants and `const fn` item/block metadata helpers
//! matching `src/game/blocks.ts` numeric IDs bit-for-bit across all Rust Canary crates.

/// Compact `u16` block/item ID matching TS Stable `BlockId` numeric values bit-for-bit.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[repr(transparent)]
pub struct BlockId(pub u16);

impl BlockId {
    // Core terrain & construction blocks (0..40)
    pub const AIR: Self = Self(0);
    pub const GRASS: Self = Self(1);
    pub const DIRT: Self = Self(2);
    pub const STONE: Self = Self(3);
    pub const COBBLESTONE: Self = Self(4);
    pub const OAK_LOG: Self = Self(5);
    pub const OAK_LEAVES: Self = Self(6);
    pub const OAK_PLANKS: Self = Self(7);
    pub const SAND: Self = Self(8);
    pub const WATER: Self = Self(9);
    pub const BEDROCK: Self = Self(10);
    pub const COAL_ORE: Self = Self(11);
    pub const IRON_ORE: Self = Self(12);
    pub const GOLD_ORE: Self = Self(13);
    pub const DIAMOND_ORE: Self = Self(14);
    pub const GLASS: Self = Self(15);
    pub const BRICKS: Self = Self(16);
    pub const CRAFTING_TABLE: Self = Self(17);
    pub const FURNACE: Self = Self(18);
    pub const SNOW: Self = Self(19);
    pub const ICE: Self = Self(20);
    pub const BIRCH_LOG: Self = Self(21);
    pub const BIRCH_LEAVES: Self = Self(22);
    pub const CACTUS: Self = Self(23);
    pub const TALL_GRASS: Self = Self(24);
    pub const FLOWER_RED: Self = Self(25);
    pub const FLOWER_YELLOW: Self = Self(26);
    pub const BOOKSHELF: Self = Self(27);
    pub const TNT: Self = Self(28);
    pub const GLOWSTONE: Self = Self(29);
    pub const OBSIDIAN: Self = Self(30);
    pub const SANDSTONE: Self = Self(31);
    pub const TORCH: Self = Self(32);
    pub const GRAVEL: Self = Self(33);
    pub const WOOL_WHITE: Self = Self(34);
    pub const WOOL_RED: Self = Self(35);
    pub const WOOL_BLUE: Self = Self(36);
    pub const BED: Self = Self(37);
    pub const CHEST: Self = Self(38);
    pub const DOOR_CLOSED: Self = Self(39);
    pub const DOOR_OPEN: Self = Self(40);

    // Farming, liquids, custom shapes & redstone/magic blocks (41..56)
    pub const FARMLAND: Self = Self(41);
    pub const WHEAT_STAGE_0: Self = Self(42);
    pub const WHEAT_STAGE_1: Self = Self(43);
    pub const WHEAT_STAGE_2: Self = Self(44);
    pub const LAVA: Self = Self(45);
    pub const OAK_SLAB: Self = Self(46);
    pub const COBBLE_SLAB: Self = Self(47);
    pub const OAK_STAIRS: Self = Self(48);
    pub const COBBLE_STAIRS: Self = Self(49);
    pub const OAK_FENCE: Self = Self(50);
    pub const LADDER: Self = Self(51);
    pub const REDSTONE_LAMP_OFF: Self = Self(52);
    pub const REDSTONE_LAMP_ON: Self = Self(53);
    pub const ENCHANTING_TABLE: Self = Self(54);
    pub const LEVER_OFF: Self = Self(55);
    pub const LEVER_ON: Self = Self(56);

    // Nether, Taiga, Swamp & Village blocks (57..68)
    pub const NETHERRACK: Self = Self(57);
    pub const SOUL_SAND: Self = Self(58);
    pub const NETHER_BRICKS: Self = Self(59);
    pub const QUARTZ_ORE: Self = Self(60);
    pub const NETHER_PORTAL: Self = Self(61);
    pub const EMERALD_ORE: Self = Self(62);
    pub const SPRUCE_LOG: Self = Self(63);
    pub const SPRUCE_LEAVES: Self = Self(64);
    pub const LANTERN: Self = Self(65);
    pub const HAY_BALE: Self = Self(66);
    pub const MOSSY_COBBLE: Self = Self(67);
    pub const EMERALD_BLOCK: Self = Self(68);

    // Beacon, Campfire, Anvil, Rails, Jukebox & Dungeons (69..82)
    pub const IRON_BLOCK: Self = Self(69);
    pub const GOLD_BLOCK: Self = Self(70);
    pub const DIAMOND_BLOCK: Self = Self(71);
    pub const BEACON: Self = Self(72);
    pub const CAMPFIRE: Self = Self(73);
    pub const ANVIL: Self = Self(74);
    pub const RAIL: Self = Self(75);
    pub const POWERED_RAIL: Self = Self(76);
    pub const JUKEBOX: Self = Self(77);
    pub const COBWEB: Self = Self(78);
    pub const MOSS_BLOCK: Self = Self(79);
    pub const GLOW_VINES: Self = Self(80);
    pub const CHISELED_SANDSTONE: Self = Self(81);
    pub const PRESSURE_PLATE: Self = Self(82);

    // Redstone Engineering & Pistons (83..91)
    pub const REDSTONE_ORE: Self = Self(83);
    pub const REDSTONE_DUST: Self = Self(84);
    pub const STONE_BUTTON: Self = Self(85);
    pub const STONE_BUTTON_PRESSED: Self = Self(86);
    pub const PRESSURE_PLATE_PRESSED: Self = Self(87);
    pub const PISTON: Self = Self(88);
    pub const STICKY_PISTON: Self = Self(89);
    pub const PISTON_HEAD: Self = Self(90);
    pub const REDSTONE_TORCH: Self = Self(91);

    // The End Dimension (92..97)
    pub const END_STONE: Self = Self(92);
    pub const END_PORTAL_FRAME: Self = Self(93);
    pub const END_PORTAL_FRAME_EYE: Self = Self(94);
    pub const END_PORTAL: Self = Self(95);
    pub const DRAGON_EGG: Self = Self(96);
    pub const PURPUR_BLOCK: Self = Self(97);

    // Non-block items & tools (100..122)
    pub const STICK: Self = Self(100);
    pub const COAL: Self = Self(101);
    pub const IRON_INGOT: Self = Self(102);
    pub const GOLD_INGOT: Self = Self(103);
    pub const DIAMOND: Self = Self(104);
    pub const APPLE: Self = Self(105);
    pub const RAW_PORKCHOP: Self = Self(106);
    pub const COOKED_PORKCHOP: Self = Self(107);
    pub const ARROW: Self = Self(108);
    pub const WOOD_PICKAXE: Self = Self(110);
    pub const STONE_PICKAXE: Self = Self(111);
    pub const IRON_PICKAXE: Self = Self(112);
    pub const DIAMOND_PICKAXE: Self = Self(113);
    pub const WOOD_AXE: Self = Self(114);
    pub const STONE_AXE: Self = Self(115);
    pub const WOOD_SHOVEL: Self = Self(116);
    pub const STONE_SHOVEL: Self = Self(117);
    pub const WOOD_SWORD: Self = Self(118);
    pub const STONE_SWORD: Self = Self(119);
    pub const IRON_SWORD: Self = Self(120);
    pub const DIAMOND_SWORD: Self = Self(121);
    pub const BOW: Self = Self(122);

    // Armor items (130..145)
    pub const LEATHER_HELMET: Self = Self(130);
    pub const LEATHER_CHESTPLATE: Self = Self(131);
    pub const LEATHER_LEGGINGS: Self = Self(132);
    pub const LEATHER_BOOTS: Self = Self(133);
    pub const IRON_HELMET: Self = Self(134);
    pub const IRON_CHESTPLATE: Self = Self(135);
    pub const IRON_LEGGINGS: Self = Self(136);
    pub const IRON_BOOTS: Self = Self(137);
    pub const GOLD_HELMET: Self = Self(138);
    pub const GOLD_CHESTPLATE: Self = Self(139);
    pub const GOLD_LEGGINGS: Self = Self(140);
    pub const GOLD_BOOTS: Self = Self(141);
    pub const DIAMOND_HELMET: Self = Self(142);
    pub const DIAMOND_CHESTPLATE: Self = Self(143);
    pub const DIAMOND_LEGGINGS: Self = Self(144);
    pub const DIAMOND_BOOTS: Self = Self(145);

    // Mob loot items (150..155)
    pub const LEATHER: Self = Self(150);
    pub const RAW_BEEF: Self = Self(151);
    pub const ROTTEN_FLESH: Self = Self(152);
    pub const BONE: Self = Self(153);
    pub const GUNPOWDER: Self = Self(154);
    pub const COOKED_BEEF: Self = Self(155);

    // Extended tools, farming, fishing, buckets & potions (160..184)
    pub const WOOD_HOE: Self = Self(160);
    pub const STONE_HOE: Self = Self(161);
    pub const IRON_HOE: Self = Self(162);
    pub const IRON_AXE: Self = Self(163);
    pub const IRON_SHOVEL: Self = Self(164);
    pub const DIAMOND_AXE: Self = Self(165);
    pub const DIAMOND_SHOVEL: Self = Self(166);
    pub const SHIELD: Self = Self(167);
    pub const FISHING_ROD: Self = Self(168);
    pub const WHEAT_SEEDS: Self = Self(169);
    pub const WHEAT: Self = Self(170);
    pub const BREAD: Self = Self(171);
    pub const RAW_FISH: Self = Self(172);
    pub const COOKED_FISH: Self = Self(173);
    pub const RAW_CHICKEN: Self = Self(174);
    pub const COOKED_CHICKEN: Self = Self(175);
    pub const FEATHER: Self = Self(176);
    pub const SPIDER_STRING: Self = Self(177);
    pub const BUCKET_EMPTY: Self = Self(178);
    pub const WATER_BUCKET: Self = Self(179);
    pub const LAVA_BUCKET: Self = Self(180);
    pub const POTION_HEALING: Self = Self(181);
    pub const POTION_SWIFTNESS: Self = Self(182);
    pub const POTION_REGEN: Self = Self(183);
    pub const POTION_FIRE_RES: Self = Self(184);

    // Endgame, Nether, Trading & Vehicles (185..202)
    pub const EMERALD: Self = Self(185);
    pub const QUARTZ: Self = Self(186);
    pub const FLINT_AND_STEEL: Self = Self(187);
    pub const ENDER_PEARL: Self = Self(188);
    pub const GOLDEN_APPLE: Self = Self(189);
    pub const BLAZE_ROD: Self = Self(190);
    pub const BOAT: Self = Self(191);
    pub const NETHER_STAR: Self = Self(192);
    pub const MINECART: Self = Self(193);
    pub const SPYGLASS: Self = Self(194);
    pub const SADDLE: Self = Self(195);
    pub const DISC_CAT: Self = Self(196);
    pub const DISC_STAL: Self = Self(197);
    pub const DISC_PIGSTEP: Self = Self(198);
    pub const SLIMEBALL: Self = Self(199);
    pub const EYE_OF_ENDER: Self = Self(200);
    pub const ELYTRA: Self = Self(201);
    pub const FIREWORK_ROCKET: Self = Self(202);

    // Expansions 1-5 (203..242)
    pub const DEEPSLATE: Self = Self(203);
    pub const AMETHYST_BLOCK: Self = Self(204);
    pub const AMETHYST_CLUSTER: Self = Self(205);
    pub const SCULK_BLOCK: Self = Self(206);
    pub const SCULK_SENSOR: Self = Self(207);
    pub const GLOW_BERRIES: Self = Self(208);
    pub const PRISMARINE: Self = Self(209);
    pub const SEA_LANTERN: Self = Self(210);
    pub const CORAL_RED: Self = Self(211);
    pub const CORAL_BLUE: Self = Self(212);
    pub const KELP: Self = Self(213);
    pub const CONDUIT: Self = Self(214);
    pub const ANCIENT_DEBRIS: Self = Self(215);
    pub const BLACKSTONE: Self = Self(216);
    pub const GILDED_BLACKSTONE: Self = Self(217);
    pub const SMITHING_TABLE: Self = Self(218);
    pub const NETHERITE_BLOCK: Self = Self(219);
    pub const REDSTONE_REPEATER: Self = Self(220);
    pub const REDSTONE_OBSERVER: Self = Self(221);
    pub const HOPPER: Self = Self(222);
    pub const DISPENSER: Self = Self(223);
    pub const NOTE_BLOCK: Self = Self(224);
    pub const SLIME_BLOCK: Self = Self(225);
    pub const AMETHYST_SHARD: Self = Self(226);
    pub const TRIDENT: Self = Self(227);
    pub const HEART_OF_THE_SEA: Self = Self(228);
    pub const NETHERITE_SCRAP: Self = Self(229);
    pub const NETHERITE_INGOT: Self = Self(230);
    pub const NETHERITE_PICKAXE: Self = Self(231);
    pub const NETHERITE_SWORD: Self = Self(232);
    pub const NETHERITE_AXE: Self = Self(233);
    pub const NETHERITE_SHOVEL: Self = Self(234);
    pub const NETHERITE_HELMET: Self = Self(235);
    pub const NETHERITE_CHESTPLATE: Self = Self(236);
    pub const NETHERITE_LEGGINGS: Self = Self(237);
    pub const NETHERITE_BOOTS: Self = Self(238);
    pub const CROSSBOW: Self = Self(239);
    pub const TOTEM_OF_UNDYING: Self = Self(240);
    pub const OMINOUS_BANNER: Self = Self(241);
    pub const SCULK_ECHO_SHARD: Self = Self(242);

    #[inline]
    #[must_use]
    pub const fn as_u8(self) -> u8 {
        self.0 as u8
    }

    #[inline]
    #[must_use]
    pub const fn from_u8(raw: u8) -> Self {
        Self(raw as u16)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ToolKind {
    None,
    Pickaxe,
    Axe,
    Shovel,
    Sword,
    Hoe,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ItemCategory {
    Building,
    Nature,
    Ores,
    Functional,
    Tools,
    Armor,
    Materials,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BlockShape {
    Cube,
    Slab,
    Stairs,
    Fence,
    Ladder,
    Lever,
    Enchant,
    Lantern,
    Portal,
    Beacon,
    Campfire,
    Anvil,
    Rail,
    Plate,
    Button,
    Dust,
    Plant,
    Torch,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SoundMaterial {
    Stone,
    Wood,
    Grass,
    Sand,
    Glass,
    Snow,
    Metal,
    Water,
    Cloth,
}

/// Pure Rust enchantment ID matching `src/game/enchanting.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum EnchantmentId {
    Efficiency,
    Sharpness,
    Unbreaking,
    Protection,
    Fortune,
}

/// Optional per-stack metadata (durability, custom anvil name, enchantment).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ItemMeta {
    pub durability: Option<u32>,
    pub max_durability: Option<u32>,
    pub enchant: Option<(EnchantmentId, u8)>,
    pub custom_name: Option<String>,
}

/// One inventory or chest slot.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InventorySlot {
    pub id: BlockId,
    pub count: u32,
    pub meta: Option<ItemMeta>,
}

impl InventorySlot {
    #[must_use]
    pub const fn new(id: BlockId, count: u32) -> Self {
        Self {
            id,
            count,
            meta: None,
        }
    }

    #[must_use]
    pub fn with_meta(id: BlockId, count: u32, meta: ItemMeta) -> Self {
        Self {
            id,
            count,
            meta: Some(meta),
        }
    }
}

/// Returns `true` if `id` is solid for collision & block support.
#[inline]
#[must_use]
pub const fn is_block_solid(id: BlockId) -> bool {
    !matches!(
        id,
        BlockId::AIR
            | BlockId::WATER
            | BlockId::LAVA
            | BlockId::TALL_GRASS
            | BlockId::FLOWER_RED
            | BlockId::FLOWER_YELLOW
            | BlockId::TORCH
            | BlockId::REDSTONE_TORCH
            | BlockId::REDSTONE_DUST
            | BlockId::DOOR_OPEN
            | BlockId::WHEAT_STAGE_0
            | BlockId::WHEAT_STAGE_1
            | BlockId::WHEAT_STAGE_2
            | BlockId::LADDER
            | BlockId::LEVER_OFF
            | BlockId::LEVER_ON
            | BlockId::NETHER_PORTAL
            | BlockId::END_PORTAL
            | BlockId::RAIL
            | BlockId::POWERED_RAIL
            | BlockId::COBWEB
            | BlockId::GLOW_VINES
            | BlockId::PRESSURE_PLATE
            | BlockId::PRESSURE_PLATE_PRESSED
            | BlockId::STONE_BUTTON
            | BlockId::STONE_BUTTON_PRESSED
            | BlockId::CORAL_RED
            | BlockId::CORAL_BLUE
            | BlockId::KELP
            | BlockId::GLOW_BERRIES
    ) && (id.0 < 100 || (id.0 >= 203 && id.0 <= 225))
}

/// Returns the block's collision shape (used by physics & mesher).
#[inline]
#[must_use]
pub const fn block_shape(id: BlockId) -> BlockShape {
    match id {
        BlockId::OAK_SLAB | BlockId::COBBLE_SLAB => BlockShape::Slab,
        BlockId::OAK_STAIRS | BlockId::COBBLE_STAIRS => BlockShape::Stairs,
        BlockId::OAK_FENCE => BlockShape::Fence,
        BlockId::LADDER => BlockShape::Ladder,
        BlockId::LEVER_OFF | BlockId::LEVER_ON => BlockShape::Lever,
        BlockId::ENCHANTING_TABLE => BlockShape::Enchant,
        BlockId::LANTERN => BlockShape::Lantern,
        BlockId::NETHER_PORTAL | BlockId::END_PORTAL => BlockShape::Portal,
        BlockId::BEACON => BlockShape::Beacon,
        BlockId::CAMPFIRE => BlockShape::Campfire,
        BlockId::ANVIL => BlockShape::Anvil,
        BlockId::RAIL | BlockId::POWERED_RAIL => BlockShape::Rail,
        BlockId::PRESSURE_PLATE | BlockId::PRESSURE_PLATE_PRESSED => BlockShape::Plate,
        BlockId::STONE_BUTTON | BlockId::STONE_BUTTON_PRESSED => BlockShape::Button,
        BlockId::REDSTONE_DUST => BlockShape::Dust,
        BlockId::TALL_GRASS
        | BlockId::FLOWER_RED
        | BlockId::FLOWER_YELLOW
        | BlockId::WHEAT_STAGE_0
        | BlockId::WHEAT_STAGE_1
        | BlockId::WHEAT_STAGE_2
        | BlockId::KELP
        | BlockId::CORAL_RED
        | BlockId::CORAL_BLUE => BlockShape::Plant,
        BlockId::TORCH | BlockId::REDSTONE_TORCH => BlockShape::Torch,
        _ => BlockShape::Cube,
    }
}

/// Returns max stack size matching `src/game/blocks.ts`.
#[inline]
#[must_use]
pub const fn item_max_stack(id: BlockId) -> u32 {
    match id {
        BlockId::WOOD_PICKAXE
        | BlockId::STONE_PICKAXE
        | BlockId::IRON_PICKAXE
        | BlockId::DIAMOND_PICKAXE
        | BlockId::NETHERITE_PICKAXE
        | BlockId::WOOD_AXE
        | BlockId::STONE_AXE
        | BlockId::IRON_AXE
        | BlockId::DIAMOND_AXE
        | BlockId::NETHERITE_AXE
        | BlockId::WOOD_SHOVEL
        | BlockId::STONE_SHOVEL
        | BlockId::IRON_SHOVEL
        | BlockId::DIAMOND_SHOVEL
        | BlockId::NETHERITE_SHOVEL
        | BlockId::WOOD_SWORD
        | BlockId::STONE_SWORD
        | BlockId::IRON_SWORD
        | BlockId::DIAMOND_SWORD
        | BlockId::NETHERITE_SWORD
        | BlockId::WOOD_HOE
        | BlockId::STONE_HOE
        | BlockId::IRON_HOE
        | BlockId::BOW
        | BlockId::CROSSBOW
        | BlockId::TRIDENT
        | BlockId::SHIELD
        | BlockId::FISHING_ROD
        | BlockId::FLINT_AND_STEEL
        | BlockId::SPYGLASS
        | BlockId::SADDLE
        | BlockId::BOAT
        | BlockId::MINECART
        | BlockId::ELYTRA
        | BlockId::TOTEM_OF_UNDYING
        | BlockId::DISC_CAT
        | BlockId::DISC_STAL
        | BlockId::DISC_PIGSTEP
        | BlockId::WATER_BUCKET
        | BlockId::LAVA_BUCKET
        | BlockId::POTION_HEALING
        | BlockId::POTION_SWIFTNESS
        | BlockId::POTION_REGEN
        | BlockId::POTION_FIRE_RES
        | BlockId::LEATHER_HELMET
        | BlockId::LEATHER_CHESTPLATE
        | BlockId::LEATHER_LEGGINGS
        | BlockId::LEATHER_BOOTS
        | BlockId::IRON_HELMET
        | BlockId::IRON_CHESTPLATE
        | BlockId::IRON_LEGGINGS
        | BlockId::IRON_BOOTS
        | BlockId::GOLD_HELMET
        | BlockId::GOLD_CHESTPLATE
        | BlockId::GOLD_LEGGINGS
        | BlockId::GOLD_BOOTS
        | BlockId::DIAMOND_HELMET
        | BlockId::DIAMOND_CHESTPLATE
        | BlockId::DIAMOND_LEGGINGS
        | BlockId::DIAMOND_BOOTS
        | BlockId::NETHERITE_HELMET
        | BlockId::NETHERITE_CHESTPLATE
        | BlockId::NETHERITE_LEGGINGS
        | BlockId::NETHERITE_BOOTS => 1,
        BlockId::BUCKET_EMPTY | BlockId::ENDER_PEARL | BlockId::EYE_OF_ENDER => 16,
        _ => 64,
    }
}

/// Returns base tool/armor durability (0 if non-durable).
#[inline]
#[must_use]
pub const fn item_max_durability(id: BlockId) -> u32 {
    match id {
        BlockId::WOOD_PICKAXE | BlockId::WOOD_AXE | BlockId::WOOD_SHOVEL | BlockId::WOOD_SWORD | BlockId::WOOD_HOE => 60,
        BlockId::STONE_PICKAXE | BlockId::STONE_AXE | BlockId::STONE_SHOVEL | BlockId::STONE_SWORD | BlockId::STONE_HOE => 132,
        BlockId::IRON_PICKAXE | BlockId::IRON_AXE | BlockId::IRON_SHOVEL | BlockId::IRON_SWORD | BlockId::IRON_HOE => 250,
        BlockId::DIAMOND_PICKAXE | BlockId::DIAMOND_AXE | BlockId::DIAMOND_SHOVEL | BlockId::DIAMOND_SWORD => 1561,
        BlockId::NETHERITE_PICKAXE | BlockId::NETHERITE_AXE | BlockId::NETHERITE_SHOVEL | BlockId::NETHERITE_SWORD => 2031,
        BlockId::BOW | BlockId::CROSSBOW => 384,
        BlockId::TRIDENT => 250,
        BlockId::SHIELD => 336,
        BlockId::FISHING_ROD | BlockId::FLINT_AND_STEEL => 64,
        BlockId::ELYTRA => 432,
        BlockId::LEATHER_HELMET | BlockId::LEATHER_CHESTPLATE | BlockId::LEATHER_LEGGINGS | BlockId::LEATHER_BOOTS => 80,
        BlockId::GOLD_HELMET | BlockId::GOLD_CHESTPLATE | BlockId::GOLD_LEGGINGS | BlockId::GOLD_BOOTS => 112,
        BlockId::IRON_HELMET | BlockId::IRON_CHESTPLATE | BlockId::IRON_LEGGINGS | BlockId::IRON_BOOTS => 240,
        BlockId::DIAMOND_HELMET | BlockId::DIAMOND_CHESTPLATE | BlockId::DIAMOND_LEGGINGS | BlockId::DIAMOND_BOOTS => 528,
        BlockId::NETHERITE_HELMET | BlockId::NETHERITE_CHESTPLATE | BlockId::NETHERITE_LEGGINGS | BlockId::NETHERITE_BOOTS => 620,
        _ => 0,
    }
}

/// Returns tool kind for an item.
#[inline]
#[must_use]
pub const fn item_tool_kind(id: BlockId) -> ToolKind {
    match id {
        BlockId::WOOD_PICKAXE
        | BlockId::STONE_PICKAXE
        | BlockId::IRON_PICKAXE
        | BlockId::DIAMOND_PICKAXE
        | BlockId::NETHERITE_PICKAXE => ToolKind::Pickaxe,
        BlockId::WOOD_AXE
        | BlockId::STONE_AXE
        | BlockId::IRON_AXE
        | BlockId::DIAMOND_AXE
        | BlockId::NETHERITE_AXE => ToolKind::Axe,
        BlockId::WOOD_SHOVEL
        | BlockId::STONE_SHOVEL
        | BlockId::IRON_SHOVEL
        | BlockId::DIAMOND_SHOVEL
        | BlockId::NETHERITE_SHOVEL => ToolKind::Shovel,
        BlockId::WOOD_SWORD
        | BlockId::STONE_SWORD
        | BlockId::IRON_SWORD
        | BlockId::DIAMOND_SWORD
        | BlockId::NETHERITE_SWORD => ToolKind::Sword,
        BlockId::WOOD_HOE | BlockId::STONE_HOE | BlockId::IRON_HOE => ToolKind::Hoe,
        _ => ToolKind::None,
    }
}

/// Returns preferred mining tool for a block.
#[inline]
#[must_use]
pub const fn block_preferred_tool(id: BlockId) -> ToolKind {
    match id {
        BlockId::STONE
        | BlockId::COBBLESTONE
        | BlockId::COAL_ORE
        | BlockId::IRON_ORE
        | BlockId::GOLD_ORE
        | BlockId::DIAMOND_ORE
        | BlockId::EMERALD_ORE
        | BlockId::REDSTONE_ORE
        | BlockId::QUARTZ_ORE
        | BlockId::OBSIDIAN
        | BlockId::BRICKS
        | BlockId::SANDSTONE
        | BlockId::CHISELED_SANDSTONE
        | BlockId::NETHERRACK
        | BlockId::NETHER_BRICKS
        | BlockId::FURNACE
        | BlockId::ANVIL
        | BlockId::ENCHANTING_TABLE
        | BlockId::IRON_BLOCK
        | BlockId::GOLD_BLOCK
        | BlockId::DIAMOND_BLOCK
        | BlockId::EMERALD_BLOCK
        | BlockId::END_STONE
        | BlockId::PURPUR_BLOCK
        | BlockId::DEEPSLATE
        | BlockId::BLACKSTONE
        | BlockId::GILDED_BLACKSTONE
        | BlockId::ANCIENT_DEBRIS
        | BlockId::NETHERITE_BLOCK
        | BlockId::PRISMARINE
        | BlockId::MOSSY_COBBLE
        | BlockId::COBBLE_SLAB
        | BlockId::COBBLE_STAIRS => ToolKind::Pickaxe,
        BlockId::OAK_LOG
        | BlockId::BIRCH_LOG
        | BlockId::SPRUCE_LOG
        | BlockId::OAK_PLANKS
        | BlockId::OAK_SLAB
        | BlockId::OAK_STAIRS
        | BlockId::OAK_FENCE
        | BlockId::CRAFTING_TABLE
        | BlockId::CHEST
        | BlockId::BOOKSHELF
        | BlockId::DOOR_CLOSED
        | BlockId::DOOR_OPEN
        | BlockId::CAMPFIRE
        | BlockId::JUKEBOX
        | BlockId::NOTE_BLOCK
        | BlockId::SMITHING_TABLE => ToolKind::Axe,
        BlockId::GRASS | BlockId::DIRT | BlockId::SAND | BlockId::GRAVEL | BlockId::SNOW | BlockId::SOUL_SAND | BlockId::FARMLAND => ToolKind::Shovel,
        BlockId::HAY_BALE | BlockId::MOSS_BLOCK | BlockId::SCULK_BLOCK => ToolKind::Hoe,
        BlockId::COBWEB => ToolKind::Sword,
        _ => ToolKind::None,
    }
}

/// Returns base block hardness (`< 0` means unbreakable like Bedrock).
#[inline]
#[must_use]
pub const fn block_hardness(id: BlockId) -> f32 {
    match id {
        BlockId::BEDROCK | BlockId::END_PORTAL_FRAME | BlockId::END_PORTAL_FRAME_EYE | BlockId::END_PORTAL => -1.0,
        BlockId::OBSIDIAN | BlockId::ANCIENT_DEBRIS | BlockId::NETHERITE_BLOCK => 12.0,
        BlockId::DIAMOND_ORE | BlockId::GOLD_ORE | BlockId::EMERALD_ORE | BlockId::DEEPSLATE => 3.0,
        BlockId::IRON_ORE | BlockId::COAL_ORE | BlockId::REDSTONE_ORE | BlockId::STONE | BlockId::COBBLESTONE => 2.0,
        BlockId::OAK_LOG | BlockId::BIRCH_LOG | BlockId::SPRUCE_LOG | BlockId::OAK_PLANKS => 1.6,
        BlockId::GRASS | BlockId::DIRT | BlockId::SAND | BlockId::GRAVEL => 0.7,
        BlockId::GLASS | BlockId::ICE | BlockId::GLOWSTONE | BlockId::SEA_LANTERN => 0.45,
        BlockId::TALL_GRASS | BlockId::FLOWER_RED | BlockId::FLOWER_YELLOW | BlockId::TORCH | BlockId::REDSTONE_DUST => 0.05,
        _ => 1.2,
    }
}

/// Returns item category matching `src/game/blocks.ts`.
#[inline]
#[must_use]
pub const fn item_category(id: BlockId) -> ItemCategory {
    if id.0 >= 130 && id.0 <= 145
        || matches!(
            id,
            BlockId::NETHERITE_HELMET
                | BlockId::NETHERITE_CHESTPLATE
                | BlockId::NETHERITE_LEGGINGS
                | BlockId::NETHERITE_BOOTS
                | BlockId::ELYTRA
        )
    {
        return ItemCategory::Armor;
    }
    if (id.0 >= 110 && id.0 <= 122)
        || (id.0 >= 160 && id.0 <= 168)
        || matches!(
            id,
            BlockId::NETHERITE_PICKAXE
                | BlockId::NETHERITE_SWORD
                | BlockId::NETHERITE_AXE
                | BlockId::NETHERITE_SHOVEL
                | BlockId::TRIDENT
                | BlockId::CROSSBOW
                | BlockId::FLINT_AND_STEEL
                | BlockId::SPYGLASS
        )
    {
        return ItemCategory::Tools;
    }
    if matches!(
        id,
        BlockId::COAL_ORE
            | BlockId::IRON_ORE
            | BlockId::GOLD_ORE
            | BlockId::DIAMOND_ORE
            | BlockId::EMERALD_ORE
            | BlockId::REDSTONE_ORE
            | BlockId::QUARTZ_ORE
            | BlockId::ANCIENT_DEBRIS
    ) {
        return ItemCategory::Ores;
    }
    if matches!(
        id,
        BlockId::CRAFTING_TABLE
            | BlockId::FURNACE
            | BlockId::CHEST
            | BlockId::BED
            | BlockId::ENCHANTING_TABLE
            | BlockId::ANVIL
            | BlockId::BEACON
            | BlockId::CAMPFIRE
            | BlockId::JUKEBOX
            | BlockId::SMITHING_TABLE
            | BlockId::TNT
            | BlockId::TORCH
            | BlockId::LANTERN
            | BlockId::PISTON
            | BlockId::STICKY_PISTON
            | BlockId::HOPPER
            | BlockId::DISPENSER
    ) {
        return ItemCategory::Functional;
    }
    if matches!(
        id,
        BlockId::GRASS
            | BlockId::DIRT
            | BlockId::SAND
            | BlockId::OAK_LOG
            | BlockId::OAK_LEAVES
            | BlockId::BIRCH_LOG
            | BlockId::BIRCH_LEAVES
            | BlockId::SPRUCE_LOG
            | BlockId::SPRUCE_LEAVES
            | BlockId::SNOW
            | BlockId::ICE
            | BlockId::CACTUS
            | BlockId::TALL_GRASS
            | BlockId::FLOWER_RED
            | BlockId::FLOWER_YELLOW
            | BlockId::MOSS_BLOCK
            | BlockId::GLOW_VINES
    ) {
        return ItemCategory::Nature;
    }
    if id.0 >= 100 && !(id.0 >= 203 && id.0 <= 225) {
        return ItemCategory::Materials;
    }
    ItemCategory::Building
}

/// Returns Russian display name for common blocks and items.
#[must_use]
pub const fn item_name_ru(id: BlockId) -> &'static str {
    match id {
        BlockId::AIR => "Воздух",
        BlockId::GRASS => "Трава",
        BlockId::DIRT => "Земля",
        BlockId::STONE => "Камень",
        BlockId::COBBLESTONE => "Булыжник",
        BlockId::OAK_LOG => "Дубовое бревно",
        BlockId::OAK_LEAVES => "Листва дуба",
        BlockId::OAK_PLANKS => "Дубовые доски",
        BlockId::SAND => "Песок",
        BlockId::WATER => "Вода",
        BlockId::BEDROCK => "Бедрок",
        BlockId::COAL_ORE => "Угольная руда",
        BlockId::IRON_ORE => "Железная руда",
        BlockId::GOLD_ORE => "Золотая руда",
        BlockId::DIAMOND_ORE => "Алмазная руда",
        BlockId::GLASS => "Стекло",
        BlockId::BRICKS => "Кирпичи",
        BlockId::CRAFTING_TABLE => "Верстак",
        BlockId::FURNACE => "Печь",
        BlockId::SNOW => "Снег",
        BlockId::ICE => "Лёд",
        BlockId::OBSIDIAN => "Обсидиан",
        BlockId::SANDSTONE => "Песчаник",
        BlockId::TORCH => "Факел",
        BlockId::CHEST => "Сундук",
        BlockId::LAVA => "Лава",
        BlockId::ANVIL => "Наковальня",
        BlockId::ENCHANTING_TABLE => "Стол зачарований",
        BlockId::BEACON => "Маяк",
        BlockId::TNT => "Динамит (ТНТ)",
        BlockId::DIAMOND => "Алмаз",
        BlockId::IRON_INGOT => "Железный слиток",
        BlockId::GOLD_INGOT => "Золотой слиток",
        BlockId::EMERALD => "Изумруд",
        BlockId::NETHERITE_INGOT => "Незеритовый слиток",
        BlockId::WOOD_PICKAXE => "Деревянная кирка",
        BlockId::STONE_PICKAXE => "Каменная кирка",
        BlockId::IRON_PICKAXE => "Железная кирка",
        BlockId::DIAMOND_PICKAXE => "Алмазная кирка",
        BlockId::NETHERITE_PICKAXE => "Незеритовая кирка",
        BlockId::WOOD_SWORD => "Деревянный меч",
        BlockId::STONE_SWORD => "Каменный меч",
        BlockId::IRON_SWORD => "Железный меч",
        BlockId::DIAMOND_SWORD => "Алмазный меч",
        BlockId::NETHERITE_SWORD => "Незеритовый меч",
        BlockId::BOW => "Лук",
        BlockId::SHIELD => "Щит",
        BlockId::ELYTRA => "Элитры",
        BlockId::BREAD => "Хлеб",
        BlockId::APPLE => "Яблоко",
        BlockId::GOLDEN_APPLE => "Золотое яблоко",
        BlockId::COOKED_BEEF => "Стейк",
        BlockId::COOKED_PORKCHOP => "Жареная свинина",
        BlockId::FIREWORK_ROCKET => "Фейерверк",
        BlockId::EYE_OF_ENDER => "Око Края",
        BlockId::DRAGON_EGG => "Яйцо дракона",
        BlockId::TOTEM_OF_UNDYING => "Тотем бессмертия",
        _ => "Блок / Предмет",
    }
}

/// Returns sound material category for particle bounce & audio dispatch.
#[inline]
#[must_use]
pub const fn block_sound_material(id: BlockId) -> SoundMaterial {
    match id {
        BlockId::OAK_LOG
        | BlockId::BIRCH_LOG
        | BlockId::SPRUCE_LOG
        | BlockId::OAK_PLANKS
        | BlockId::OAK_SLAB
        | BlockId::OAK_STAIRS
        | BlockId::OAK_FENCE
        | BlockId::CRAFTING_TABLE
        | BlockId::CHEST
        | BlockId::BOOKSHELF
        | BlockId::CAMPFIRE
        | BlockId::JUKEBOX
        | BlockId::DOOR_CLOSED
        | BlockId::DOOR_OPEN => SoundMaterial::Wood,
        BlockId::SAND | BlockId::GRAVEL | BlockId::SOUL_SAND => SoundMaterial::Sand,
        BlockId::SNOW => SoundMaterial::Snow,
        BlockId::GLASS | BlockId::ICE | BlockId::GLOWSTONE | BlockId::SEA_LANTERN | BlockId::BEACON => SoundMaterial::Glass,
        BlockId::GRASS | BlockId::DIRT | BlockId::OAK_LEAVES | BlockId::BIRCH_LEAVES | BlockId::SPRUCE_LEAVES | BlockId::MOSS_BLOCK => SoundMaterial::Grass,
        BlockId::IRON_BLOCK | BlockId::GOLD_BLOCK | BlockId::DIAMOND_BLOCK | BlockId::ANVIL | BlockId::NETHERITE_BLOCK => SoundMaterial::Metal,
        BlockId::WATER => SoundMaterial::Water,
        BlockId::WOOL_WHITE | BlockId::WOOL_RED | BlockId::WOOL_BLUE | BlockId::BED => SoundMaterial::Cloth,
        _ => SoundMaterial::Stone,
    }
}

/// Returns hex particle tint color for debris/dust emissions.
#[inline]
#[must_use]
pub const fn block_particle_color(id: BlockId) -> &'static str {
    match id {
        BlockId::GRASS | BlockId::OAK_LEAVES | BlockId::MOSS_BLOCK => "#5aa33c",
        BlockId::DIRT | BlockId::FARMLAND => "#7c5739",
        BlockId::SAND | BlockId::SANDSTONE => "#d9cc8f",
        BlockId::OAK_LOG | BlockId::OAK_PLANKS | BlockId::CHEST => "#9e7343",
        BlockId::DIAMOND_ORE | BlockId::DIAMOND_BLOCK => "#49e2e6",
        BlockId::GOLD_ORE | BlockId::GOLD_BLOCK => "#f2ca38",
        BlockId::EMERALD_ORE | BlockId::EMERALD_BLOCK => "#28d967",
        BlockId::REDSTONE_ORE | BlockId::TNT | BlockId::WOOL_RED => "#d13228",
        BlockId::OBSIDIAN | BlockId::DEEPSLATE | BlockId::BLACKSTONE => "#2a2438",
        BlockId::SNOW | BlockId::WOOL_WHITE => "#eef4f8",
        BlockId::WATER | BlockId::ICE | BlockId::WOOL_BLUE => "#4ea8de",
        BlockId::LAVA => "#f97316",
        BlockId::NETHERRACK | BlockId::NETHER_BRICKS => "#7a2c2c",
        BlockId::END_STONE => "#dfe3a3",
        BlockId::AMETHYST_BLOCK | BlockId::AMETHYST_CLUSTER => "#a855f7",
        _ => "#8b8f94",
    }
}
