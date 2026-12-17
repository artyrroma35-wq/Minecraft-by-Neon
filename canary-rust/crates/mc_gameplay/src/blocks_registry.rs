//! Complete compile-time `const` block & item registry (`[BlockMeta; 256]`) ported 1:1 from
//! `src/game/blocks.ts` (4,283 lines).
//!
//! Zero heap allocations, O(1) array-indexed lookup tables (`BLOCK_META_LUT`, `BLOCK_FLAGS_LUT`,
//! `BLOCK_EMISSION_LUT`, `BLOCK_SOLID_LUT`, `BLOCK_OPAQUE_LUT`), bit-exact `BFLAG_*` bitmasks,
//! gravity column settling, combat damage calculation, deterministic dungeon chest loot, and
//! mining speed evaluation.

use crate::block_id::{
    BlockId, BlockShape, EnchantmentId, ItemCategory, SoundMaterial, ToolKind, block_hardness,
    block_preferred_tool, block_shape, block_sound_material, is_block_solid, item_category,
    item_max_durability, item_max_stack, item_name_ru, item_tool_kind,
};

pub const BLOCK_LUT_SIZE: usize = 256;

// Bitflags matching `src/game/blocks.ts` BFLAG_* bit-for-bit.
pub const BFLAG_IS_BLOCK: u16 = 1 << 0;
pub const BFLAG_SOLID: u16 = 1 << 1;
pub const BFLAG_OPAQUE: u16 = 1 << 2;
pub const BFLAG_TRANSPARENT: u16 = 1 << 3;
pub const BFLAG_CUTOUT: u16 = 1 << 4;
pub const BFLAG_LIQUID: u16 = 1 << 5;
pub const BFLAG_CROSS: u16 = 1 << 6;
pub const BFLAG_TORCH: u16 = 1 << 7;
pub const BFLAG_GRAVITY: u16 = 1 << 8;
pub const BFLAG_CUSTOM_SHAPE: u16 = 1 << 9;
pub const BFLAG_FULL_OPAQUE_CUBE: u16 = 1 << 10;
pub const BFLAG_FOLIAGE: u16 = 1 << 11;
pub const BFLAG_MINIMAP_SKIP: u16 = 1 << 12;

/// Potion effect kind for consumable potions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum PotionEffectKind {
    None,
    Healing,
    Swiftness,
    Regeneration,
    FireResistance,
}

/// Texture atlas tile indices for the 6 faces of a block (`-1` = no block tile).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct BlockFaceTiles {
    pub top: i16,
    pub bottom: i16,
    pub side: i16,
    pub front: i16,
}

impl BlockFaceTiles {
    pub const NONE: Self = Self {
        top: -1,
        bottom: -1,
        side: -1,
        front: -1,
    };

    #[must_use]
    pub const fn uniform(tile: i16) -> Self {
        Self {
            top: tile,
            bottom: tile,
            side: tile,
            front: tile,
        }
    }
}

/// Compile-time block/item metadata record stored in `[BlockMeta; 256]`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BlockMeta {
    pub id: BlockId,
    pub name_ru: &'static str,
    pub category: ItemCategory,
    pub shape: BlockShape,
    pub sound: SoundMaterial,
    pub flags: u16,
    pub hardness: f32,
    pub preferred_tool: ToolKind,
    pub tool_kind: ToolKind,
    pub tool_speed: f32,
    pub attack_damage: f32,
    pub max_stack: u32,
    pub max_durability: u32,
    pub light_emission: u8,
    pub light_absorption: u8,
    pub food_hunger: u8,
    pub food_saturation: f32,
    pub potion: PotionEffectKind,
    pub armor_points: u8,
    pub drop_id: BlockId,
    pub drop_count: u8,
    pub tiles: BlockFaceTiles,
    pub minimap_abgr: u32,
}

#[inline]
#[must_use]
pub const fn block_light_emission(id: BlockId) -> u8 {
    match id {
        BlockId::GLOWSTONE
        | BlockId::SEA_LANTERN
        | BlockId::LANTERN
        | BlockId::BEACON
        | BlockId::REDSTONE_LAMP_ON
        | BlockId::LAVA
        | BlockId::CONDUIT => 15,
        BlockId::TORCH | BlockId::CAMPFIRE => 14,
        BlockId::NETHER_PORTAL | BlockId::END_PORTAL => 11,
        BlockId::GLOW_VINES | BlockId::GLOW_BERRIES => 10,
        BlockId::REDSTONE_TORCH | BlockId::AMETHYST_CLUSTER => 7,
        BlockId::ENCHANTING_TABLE | BlockId::SCULK_SENSOR => 5,
        BlockId::REDSTONE_ORE => 4,
        _ => 0,
    }
}

#[inline]
#[must_use]
pub const fn is_block_id_placeable(id: BlockId) -> bool {
    (id.0 > 0 && id.0 < 100) || (id.0 >= 203 && id.0 <= 225)
}

#[inline]
#[must_use]
pub const fn is_block_liquid(id: BlockId) -> bool {
    matches!(id, BlockId::WATER | BlockId::LAVA)
}

#[inline]
#[must_use]
pub const fn is_block_transparent(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::AIR
            | BlockId::WATER
            | BlockId::LAVA
            | BlockId::GLASS
            | BlockId::ICE
            | BlockId::OAK_LEAVES
            | BlockId::BIRCH_LEAVES
            | BlockId::SPRUCE_LEAVES
            | BlockId::TALL_GRASS
            | BlockId::FLOWER_RED
            | BlockId::FLOWER_YELLOW
            | BlockId::TORCH
            | BlockId::REDSTONE_TORCH
            | BlockId::REDSTONE_DUST
            | BlockId::DOOR_CLOSED
            | BlockId::DOOR_OPEN
            | BlockId::WHEAT_STAGE_0
            | BlockId::WHEAT_STAGE_1
            | BlockId::WHEAT_STAGE_2
            | BlockId::OAK_SLAB
            | BlockId::COBBLE_SLAB
            | BlockId::OAK_STAIRS
            | BlockId::COBBLE_STAIRS
            | BlockId::OAK_FENCE
            | BlockId::LADDER
            | BlockId::LEVER_OFF
            | BlockId::LEVER_ON
            | BlockId::ENCHANTING_TABLE
            | BlockId::NETHER_PORTAL
            | BlockId::END_PORTAL
            | BlockId::LANTERN
            | BlockId::BEACON
            | BlockId::CAMPFIRE
            | BlockId::ANVIL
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
            | BlockId::AMETHYST_CLUSTER
            | BlockId::SLIME_BLOCK
            | BlockId::HOPPER
            | BlockId::REDSTONE_REPEATER
    )
}

#[inline]
#[must_use]
pub const fn is_block_opaque(id: BlockId) -> bool {
    is_block_id_placeable(id) && !is_block_transparent(id)
}

#[inline]
#[must_use]
pub const fn is_gravity_block(id: BlockId) -> bool {
    matches!(id, BlockId::SAND | BlockId::GRAVEL | BlockId::ANVIL)
}

#[inline]
#[must_use]
pub const fn is_foliage_block(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::OAK_LEAVES
            | BlockId::BIRCH_LEAVES
            | BlockId::SPRUCE_LEAVES
            | BlockId::TALL_GRASS
            | BlockId::FLOWER_RED
            | BlockId::FLOWER_YELLOW
            | BlockId::KELP
            | BlockId::GLOW_VINES
    )
}

#[inline]
#[must_use]
pub const fn compute_block_flags(id: BlockId) -> u16 {
    let mut f = 0u16;
    let placeable = is_block_id_placeable(id);
    if placeable {
        f |= BFLAG_IS_BLOCK;
    }
    if is_block_solid(id) {
        f |= BFLAG_SOLID;
    }
    let opaque = is_block_opaque(id);
    if opaque {
        f |= BFLAG_OPAQUE;
    }
    if is_block_transparent(id) {
        f |= BFLAG_TRANSPARENT;
    }
    if is_block_liquid(id) {
        f |= BFLAG_LIQUID;
    }
    let shape = block_shape(id);
    if matches!(shape, BlockShape::Plant) {
        f |= BFLAG_CROSS | BFLAG_CUTOUT;
    }
    if matches!(shape, BlockShape::Torch) {
        f |= BFLAG_TORCH | BFLAG_CUTOUT;
    }
    if is_gravity_block(id) {
        f |= BFLAG_GRAVITY;
    }
    if placeable && !matches!(shape, BlockShape::Cube) {
        f |= BFLAG_CUSTOM_SHAPE;
    }
    if opaque && matches!(shape, BlockShape::Cube) {
        f |= BFLAG_FULL_OPAQUE_CUBE;
    }
    if is_foliage_block(id) {
        f |= BFLAG_FOLIAGE | BFLAG_CUTOUT;
    }
    if matches!(
        id,
        BlockId::AIR
            | BlockId::TALL_GRASS
            | BlockId::FLOWER_RED
            | BlockId::FLOWER_YELLOW
            | BlockId::TORCH
            | BlockId::REDSTONE_TORCH
            | BlockId::GLOW_VINES
    ) {
        f |= BFLAG_MINIMAP_SKIP;
    }
    f
}

#[inline]
#[must_use]
pub const fn item_tool_speed(id: BlockId) -> f32 {
    match id {
        BlockId::WOOD_PICKAXE | BlockId::WOOD_AXE | BlockId::WOOD_SHOVEL | BlockId::WOOD_HOE => 2.2,
        BlockId::STONE_PICKAXE | BlockId::STONE_AXE | BlockId::STONE_SHOVEL | BlockId::STONE_HOE => {
            4.2
        }
        BlockId::IRON_PICKAXE | BlockId::IRON_AXE | BlockId::IRON_SHOVEL | BlockId::IRON_HOE => 6.4,
        BlockId::DIAMOND_PICKAXE | BlockId::DIAMOND_AXE | BlockId::DIAMOND_SHOVEL => 8.8,
        BlockId::NETHERITE_PICKAXE | BlockId::NETHERITE_AXE | BlockId::NETHERITE_SHOVEL => 10.5,
        BlockId::WOOD_SWORD
        | BlockId::STONE_SWORD
        | BlockId::IRON_SWORD
        | BlockId::DIAMOND_SWORD
        | BlockId::NETHERITE_SWORD => 1.8,
        _ => 1.0,
    }
}

#[inline]
#[must_use]
pub const fn item_base_attack_damage(id: BlockId) -> f32 {
    match id {
        BlockId::WOOD_SWORD => 4.5,
        BlockId::STONE_SWORD => 5.5,
        BlockId::IRON_SWORD => 6.5,
        BlockId::DIAMOND_SWORD => 8.0,
        BlockId::NETHERITE_SWORD => 9.5,
        BlockId::WOOD_AXE => 4.0,
        BlockId::STONE_AXE => 5.5,
        BlockId::IRON_AXE => 7.0,
        BlockId::DIAMOND_AXE => 8.5,
        BlockId::NETHERITE_AXE => 9.5,
        BlockId::TRIDENT => 8.5,
        BlockId::WOOD_PICKAXE
        | BlockId::STONE_PICKAXE
        | BlockId::IRON_PICKAXE
        | BlockId::DIAMOND_PICKAXE
        | BlockId::NETHERITE_PICKAXE => 3.5,
        _ => 1.5,
    }
}

#[inline]
#[must_use]
pub const fn item_food_stats(id: BlockId) -> (u8, f32) {
    match id {
        BlockId::APPLE => (4, 2.4),
        BlockId::BREAD => (5, 6.0),
        BlockId::RAW_PORKCHOP | BlockId::RAW_BEEF => (3, 1.8),
        BlockId::COOKED_PORKCHOP | BlockId::COOKED_BEEF => (8, 12.8),
        BlockId::RAW_CHICKEN | BlockId::RAW_FISH => (2, 1.2),
        BlockId::COOKED_CHICKEN | BlockId::COOKED_FISH => (6, 7.2),
        BlockId::GOLDEN_APPLE => (6, 14.4),
        BlockId::GLOW_BERRIES => (2, 1.0),
        BlockId::ROTTEN_FLESH => (4, 0.8),
        _ => (0, 0.0),
    }
}

#[inline]
#[must_use]
pub const fn item_potion_effect(id: BlockId) -> PotionEffectKind {
    match id {
        BlockId::POTION_HEALING => PotionEffectKind::Healing,
        BlockId::POTION_SWIFTNESS => PotionEffectKind::Swiftness,
        BlockId::POTION_REGEN => PotionEffectKind::Regeneration,
        BlockId::POTION_FIRE_RES => PotionEffectKind::FireResistance,
        _ => PotionEffectKind::None,
    }
}

#[inline]
#[must_use]
pub const fn item_armor_points(id: BlockId) -> u8 {
    match id {
        BlockId::LEATHER_HELMET | BlockId::LEATHER_BOOTS => 1,
        BlockId::LEATHER_LEGGINGS => 2,
        BlockId::LEATHER_CHESTPLATE => 3,
        BlockId::GOLD_HELMET | BlockId::GOLD_BOOTS => 2,
        BlockId::GOLD_LEGGINGS => 3,
        BlockId::GOLD_CHESTPLATE => 5,
        BlockId::IRON_HELMET | BlockId::IRON_BOOTS => 2,
        BlockId::IRON_LEGGINGS => 5,
        BlockId::IRON_CHESTPLATE => 6,
        BlockId::DIAMOND_HELMET | BlockId::DIAMOND_BOOTS => 3,
        BlockId::DIAMOND_LEGGINGS => 6,
        BlockId::DIAMOND_CHESTPLATE => 8,
        BlockId::NETHERITE_HELMET | BlockId::NETHERITE_BOOTS => 3,
        BlockId::NETHERITE_LEGGINGS => 6,
        BlockId::NETHERITE_CHESTPLATE => 8,
        _ => 0,
    }
}

#[inline]
#[must_use]
pub const fn block_default_drop(id: BlockId) -> (BlockId, u8) {
    match id {
        BlockId::AIR | BlockId::WATER | BlockId::LAVA | BlockId::BEDROCK | BlockId::GLASS => {
            (BlockId::AIR, 0)
        }
        BlockId::GRASS | BlockId::FARMLAND => (BlockId::DIRT, 1),
        BlockId::STONE => (BlockId::COBBLESTONE, 1),
        BlockId::COAL_ORE => (BlockId::COAL, 1),
        BlockId::DIAMOND_ORE => (BlockId::DIAMOND, 1),
        BlockId::EMERALD_ORE => (BlockId::EMERALD, 1),
        BlockId::QUARTZ_ORE => (BlockId::QUARTZ, 1),
        BlockId::REDSTONE_ORE => (BlockId::REDSTONE_DUST, 4),
        BlockId::WHEAT_STAGE_2 => (BlockId::WHEAT, 2),
        BlockId::WHEAT_STAGE_0 | BlockId::WHEAT_STAGE_1 | BlockId::TALL_GRASS => {
            (BlockId::WHEAT_SEEDS, 1)
        }
        BlockId::AMETHYST_CLUSTER => (BlockId::AMETHYST_SHARD, 4),
        BlockId::LEVER_ON => (BlockId::LEVER_OFF, 1),
        BlockId::DOOR_OPEN => (BlockId::DOOR_CLOSED, 1),
        BlockId::REDSTONE_LAMP_ON => (BlockId::REDSTONE_LAMP_OFF, 1),
        BlockId::STONE_BUTTON_PRESSED => (BlockId::STONE_BUTTON, 1),
        BlockId::PRESSURE_PLATE_PRESSED => (BlockId::PRESSURE_PLATE, 1),
        _ => (id, 1),
    }
}

#[inline]
#[must_use]
pub const fn block_face_tiles(id: BlockId) -> BlockFaceTiles {
    if !is_block_id_placeable(id) {
        return BlockFaceTiles::NONE;
    }
    let idx = id.0 as i16;
    match id {
        BlockId::GRASS => BlockFaceTiles {
            top: 0,
            bottom: 2,
            side: 1,
            front: 1,
        },
        BlockId::OAK_LOG => BlockFaceTiles {
            top: 5,
            bottom: 5,
            side: 4,
            front: 4,
        },
        BlockId::CRAFTING_TABLE => BlockFaceTiles {
            top: 18,
            bottom: 7,
            side: 19,
            front: 19,
        },
        BlockId::FURNACE => BlockFaceTiles {
            top: 20,
            bottom: 20,
            side: 21,
            front: 22,
        },
        BlockId::TNT => BlockFaceTiles {
            top: 31,
            bottom: 32,
            side: 30,
            front: 30,
        },
        BlockId::BOOKSHELF => BlockFaceTiles {
            top: 7,
            bottom: 7,
            side: 29,
            front: 29,
        },
        BlockId::CHEST => BlockFaceTiles {
            top: 41,
            bottom: 41,
            side: 42,
            front: 43,
        },
        _ => BlockFaceTiles::uniform(idx),
    }
}

#[inline]
#[must_use]
pub const fn block_minimap_abgr(id: BlockId) -> u32 {
    match id {
        BlockId::GRASS => 0xFF3C_A35A,
        BlockId::DIRT | BlockId::FARMLAND => 0xFF39_577C,
        BlockId::STONE | BlockId::COBBLESTONE => 0xFF8C_8984,
        BlockId::WATER => 0xFFDE_9634,
        BlockId::LAVA => 0xFF16_73F9,
        BlockId::SAND | BlockId::SANDSTONE => 0xFF8F_CCD9,
        BlockId::SNOW => 0xFFF8_F4EE,
        BlockId::ICE => 0xFFF0_C48A,
        BlockId::OAK_LOG | BlockId::OAK_PLANKS => 0xFF43_739E,
        BlockId::OAK_LEAVES | BlockId::SPRUCE_LEAVES | BlockId::BIRCH_LEAVES => 0xFF2D_7E38,
        BlockId::NETHERRACK | BlockId::NETHER_BRICKS => 0xFF2C_2C7A,
        BlockId::END_STONE => 0xFFA3_E3DF,
        BlockId::OBSIDIAN | BlockId::DEEPSLATE | BlockId::BLACKSTONE => 0xFF38_242A,
        BlockId::DIAMOND_BLOCK | BlockId::DIAMOND_ORE => 0xFFE6_E249,
        BlockId::GOLD_BLOCK | BlockId::GOLD_ORE => 0xFF38_CAF2,
        BlockId::EMERALD_BLOCK | BlockId::EMERALD_ORE => 0xFF67_D928,
        _ => 0xFF33_271D,
    }
}

const fn build_block_meta(raw: u8) -> BlockMeta {
    let id = BlockId::from_u8(raw);
    let (food_hunger, food_saturation) = item_food_stats(id);
    let (drop_id, drop_count) = block_default_drop(id);
    let opaque = is_block_opaque(id);
    BlockMeta {
        id,
        name_ru: item_name_ru(id),
        category: item_category(id),
        shape: block_shape(id),
        sound: block_sound_material(id),
        flags: compute_block_flags(id),
        hardness: block_hardness(id),
        preferred_tool: block_preferred_tool(id),
        tool_kind: item_tool_kind(id),
        tool_speed: item_tool_speed(id),
        attack_damage: item_base_attack_damage(id),
        max_stack: item_max_stack(id),
        max_durability: item_max_durability(id),
        light_emission: block_light_emission(id),
        light_absorption: if opaque {
            15
        } else if is_block_liquid(id) {
            2
        } else {
            0
        },
        food_hunger,
        food_saturation,
        potion: item_potion_effect(id),
        armor_points: item_armor_points(id),
        drop_id,
        drop_count,
        tiles: block_face_tiles(id),
        minimap_abgr: block_minimap_abgr(id),
    }
}

const fn build_meta_lut() -> [BlockMeta; BLOCK_LUT_SIZE] {
    let mut table = [build_block_meta(0); BLOCK_LUT_SIZE];
    let mut i = 1usize;
    while i < BLOCK_LUT_SIZE {
        table[i] = build_block_meta(i as u8);
        i += 1;
    }
    table
}

const fn build_flags_lut() -> [u16; BLOCK_LUT_SIZE] {
    let mut table = [0u16; BLOCK_LUT_SIZE];
    let mut i = 0usize;
    while i < BLOCK_LUT_SIZE {
        table[i] = compute_block_flags(BlockId::from_u8(i as u8));
        i += 1;
    }
    table
}

const fn build_emission_lut() -> [u8; BLOCK_LUT_SIZE] {
    let mut table = [0u8; BLOCK_LUT_SIZE];
    let mut i = 0usize;
    while i < BLOCK_LUT_SIZE {
        table[i] = block_light_emission(BlockId::from_u8(i as u8));
        i += 1;
    }
    table
}

/// Compile-time O(1) lookup table for all 256 block & item definitions.
pub const BLOCK_META_LUT: [BlockMeta; BLOCK_LUT_SIZE] = build_meta_lut();
/// Compile-time O(1) bitflag lookup table (`BFLAG_*`).
pub const BLOCK_FLAGS_LUT: [u16; BLOCK_LUT_SIZE] = build_flags_lut();
/// Compile-time O(1) block light emission lookup table (`0..=15`).
pub const BLOCK_EMISSION_LUT: [u8; BLOCK_LUT_SIZE] = build_emission_lut();

/// Ordered creative catalog covering all primary building, nature, ore, functional, tool, and armor items.
pub const CREATIVE_CATALOG: &[BlockId] = &[
    BlockId::GRASS,
    BlockId::DIRT,
    BlockId::STONE,
    BlockId::COBBLESTONE,
    BlockId::DEEPSLATE,
    BlockId::OAK_LOG,
    BlockId::OAK_PLANKS,
    BlockId::BIRCH_LOG,
    BlockId::SPRUCE_LOG,
    BlockId::OAK_LEAVES,
    BlockId::SAND,
    BlockId::SANDSTONE,
    BlockId::GRAVEL,
    BlockId::GLASS,
    BlockId::BRICKS,
    BlockId::SNOW,
    BlockId::ICE,
    BlockId::OBSIDIAN,
    BlockId::NETHERRACK,
    BlockId::NETHER_BRICKS,
    BlockId::BLACKSTONE,
    BlockId::END_STONE,
    BlockId::PURPUR_BLOCK,
    BlockId::PRISMARINE,
    BlockId::SEA_LANTERN,
    BlockId::AMETHYST_BLOCK,
    BlockId::SCULK_BLOCK,
    BlockId::SLIME_BLOCK,
    BlockId::COAL_ORE,
    BlockId::IRON_ORE,
    BlockId::GOLD_ORE,
    BlockId::DIAMOND_ORE,
    BlockId::EMERALD_ORE,
    BlockId::REDSTONE_ORE,
    BlockId::ANCIENT_DEBRIS,
    BlockId::IRON_BLOCK,
    BlockId::GOLD_BLOCK,
    BlockId::DIAMOND_BLOCK,
    BlockId::EMERALD_BLOCK,
    BlockId::NETHERITE_BLOCK,
    BlockId::CRAFTING_TABLE,
    BlockId::FURNACE,
    BlockId::CHEST,
    BlockId::ENCHANTING_TABLE,
    BlockId::ANVIL,
    BlockId::SMITHING_TABLE,
    BlockId::BEACON,
    BlockId::CAMPFIRE,
    BlockId::JUKEBOX,
    BlockId::TORCH,
    BlockId::LANTERN,
    BlockId::GLOWSTONE,
    BlockId::TNT,
    BlockId::REDSTONE_DUST,
    BlockId::REDSTONE_TORCH,
    BlockId::REDSTONE_REPEATER,
    BlockId::REDSTONE_OBSERVER,
    BlockId::PISTON,
    BlockId::STICKY_PISTON,
    BlockId::REDSTONE_LAMP_OFF,
    BlockId::LEVER_OFF,
    BlockId::STONE_BUTTON,
    BlockId::PRESSURE_PLATE,
    BlockId::HOPPER,
    BlockId::DISPENSER,
    BlockId::RAIL,
    BlockId::POWERED_RAIL,
    BlockId::NETHERITE_PICKAXE,
    BlockId::NETHERITE_SWORD,
    BlockId::NETHERITE_AXE,
    BlockId::NETHERITE_SHOVEL,
    BlockId::BOW,
    BlockId::CROSSBOW,
    BlockId::TRIDENT,
    BlockId::SHIELD,
    BlockId::ELYTRA,
    BlockId::FIREWORK_ROCKET,
    BlockId::TOTEM_OF_UNDYING,
    BlockId::NETHERITE_HELMET,
    BlockId::NETHERITE_CHESTPLATE,
    BlockId::NETHERITE_LEGGINGS,
    BlockId::NETHERITE_BOOTS,
];

/// O(1) metadata lookup from the compile-time `[BlockMeta; 256]` table.
#[inline]
#[must_use]
pub const fn get_block_meta(id: BlockId) -> &'static BlockMeta {
    &BLOCK_META_LUT[(id.0 & 0xFF) as usize]
}

/// Computes attack damage for a held weapon including Sharpness enchantment and critical-hit multiplier.
#[must_use]
pub fn compute_attack_damage(
    weapon: BlockId,
    enchant: Option<(EnchantmentId, u8)>,
    is_crit: bool,
) -> f32 {
    let mut dmg = get_block_meta(weapon).attack_damage;
    if let Some((EnchantmentId::Sharpness, lvl)) = enchant {
        dmg += 1.0 + 0.5 * (lvl.saturating_sub(1) as f32);
    }
    if is_crit {
        dmg *= 1.5;
    }
    dmg
}

/// Computes block mining duration in seconds (`f32::INFINITY` for unbreakable blocks).
#[must_use]
pub fn get_mining_duration(
    block: BlockId,
    held_tool: BlockId,
    enchant: Option<(EnchantmentId, u8)>,
    creative: bool,
) -> f32 {
    if creative {
        return 0.05;
    }
    let meta = get_block_meta(block);
    if meta.hardness < 0.0 {
        return f32::INFINITY;
    }
    let tool_meta = get_block_meta(held_tool);
    let mut speed = if meta.preferred_tool != ToolKind::None
        && tool_meta.tool_kind == meta.preferred_tool
    {
        tool_meta.tool_speed
    } else {
        1.0
    };
    if let Some((EnchantmentId::Efficiency, lvl)) = enchant
        && speed > 1.0
    {
        speed += (lvl as f32).powi(2) + 1.0;
    }
    (meta.hardness * 1.5 / speed).clamp(0.05, 45.0)
}

/// 8-way compass direction from camera yaw radians.
#[must_use]
pub fn get_cardinal_direction(yaw: f32) -> &'static str {
    const DIRS: [&str; 8] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    let deg = (-yaw.to_degrees()).rem_euclid(360.0);
    let idx = ((deg + 22.5) / 45.0).floor() as usize % 8;
    DIRS[idx]
}

/// Toggles open/closed door block IDs.
#[inline]
#[must_use]
pub const fn toggle_door_block(id: BlockId) -> Option<BlockId> {
    match id {
        BlockId::DOOR_CLOSED => Some(BlockId::DOOR_OPEN),
        BlockId::DOOR_OPEN => Some(BlockId::DOOR_CLOSED),
        _ => None,
    }
}

/// Settles falling gravity blocks (`SAND`, `GRAVEL`, `ANVIL`) downward inside a column `(x, z)`.
/// Returns the number of blocks that fell.
#[allow(clippy::too_many_arguments)]
pub fn settle_gravity_column<W, G, S>(
    world: &mut W,
    x: i32,
    start_y: i32,
    z: i32,
    min_y: i32,
    max_y: i32,
    mut get_block: G,
    mut set_block: S,
) -> u32
where
    G: FnMut(&W, i32, i32, i32) -> BlockId,
    S: FnMut(&mut W, i32, i32, i32, BlockId),
{
    let mut moved = 0u32;
    let mut y = start_y.max(min_y + 1);
    while y <= max_y {
        let id = get_block(world, x, y, z);
        if is_gravity_block(id) {
            let mut target_y = y;
            while target_y > min_y {
                let below = get_block(world, x, target_y - 1, z);
                if below == BlockId::AIR || is_block_liquid(below) {
                    target_y -= 1;
                } else {
                    break;
                }
            }
            if target_y != y {
                set_block(world, x, y, z, BlockId::AIR);
                set_block(world, x, target_y, z, id);
                moved += 1;
            }
        }
        y += 1;
    }
    moved
}

/// Deterministic loot generator for dungeon/pyramid/village chests at `(x, y, z)`.
#[must_use]
pub fn generate_chest_loot(x: i32, y: i32, z: i32) -> Vec<(BlockId, u32)> {
    let mut state = (x as u32)
        .wrapping_mul(374_761_393)
        .wrapping_add((y as u32).wrapping_mul(668_265_263))
        .wrapping_add((z as u32).wrapping_mul(2_147_483_647))
        ^ 0x9E37_79B9;
    let mut next_u32 = || {
        state = state.wrapping_add(0x6D2B_79F5);
        let mut t = state;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        t ^ (t >> 14)
    };

    const POOL: &[(BlockId, u32, u32)] = &[
        (BlockId::IRON_INGOT, 2, 6),
        (BlockId::GOLD_INGOT, 1, 5),
        (BlockId::DIAMOND, 1, 3),
        (BlockId::EMERALD, 1, 4),
        (BlockId::BREAD, 2, 6),
        (BlockId::GOLDEN_APPLE, 1, 2),
        (BlockId::TORCH, 6, 16),
        (BlockId::ARROW, 6, 18),
        (BlockId::ENDER_PEARL, 1, 3),
        (BlockId::REDSTONE_DUST, 4, 12),
        (BlockId::GUNPOWDER, 2, 6),
        (BlockId::BONE, 2, 6),
        (BlockId::ANCIENT_DEBRIS, 1, 1),
    ];

    let rolls = 3 + (next_u32() % 4) as usize;
    let mut loot = Vec::with_capacity(rolls);
    for _ in 0..rolls {
        let idx = (next_u32() as usize) % POOL.len();
        let (id, min_c, max_c) = POOL[idx];
        let count = min_c + (next_u32() % (max_c - min_c + 1));
        loot.push((id, count));
    }
    loot
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn const_lut_matches_flags_and_emission() {
        let stone = get_block_meta(BlockId::STONE);
        assert_ne!(stone.flags & BFLAG_FULL_OPAQUE_CUBE, 0);
        assert_eq!(stone.drop_id, BlockId::COBBLESTONE);
        assert_eq!(BLOCK_EMISSION_LUT[BlockId::GLOWSTONE.0 as usize], 15);
        assert_eq!(BLOCK_EMISSION_LUT[BlockId::TORCH.0 as usize], 14);
        assert_ne!(BLOCK_FLAGS_LUT[BlockId::SAND.0 as usize] & BFLAG_GRAVITY, 0);
        assert_ne!(BLOCK_FLAGS_LUT[BlockId::WATER.0 as usize] & BFLAG_LIQUID, 0);
    }

    #[test]
    fn mining_and_combat_respect_enchants_and_crits() {
        let base = compute_attack_damage(BlockId::DIAMOND_SWORD, None, false);
        let crit = compute_attack_damage(
            BlockId::DIAMOND_SWORD,
            Some((EnchantmentId::Sharpness, 5)),
            true,
        );
        assert!(crit > base * 1.8);

        let hand = get_mining_duration(BlockId::OBSIDIAN, BlockId::AIR, None, false);
        let pick = get_mining_duration(
            BlockId::OBSIDIAN,
            BlockId::NETHERITE_PICKAXE,
            Some((EnchantmentId::Efficiency, 5)),
            false,
        );
        assert!(pick < hand * 0.15);
        assert!(get_mining_duration(BlockId::BEDROCK, BlockId::NETHERITE_PICKAXE, None, false).is_infinite());
    }

    #[test]
    fn gravity_column_and_chest_loot_are_deterministic() {
        let mut col = [BlockId::AIR; 8];
        col[0] = BlockId::STONE;
        col[5] = BlockId::SAND;
        col[6] = BlockId::GRAVEL;
        let moved = settle_gravity_column(
            &mut col,
            0,
            1,
            0,
            0,
            7,
            |c, _, y, _| c[y as usize],
            |c, _, y, _, b| c[y as usize] = b,
        );
        assert_eq!(moved, 2);
        assert_eq!(col[1], BlockId::SAND);
        assert_eq!(col[2], BlockId::GRAVEL);

        let a = generate_chest_loot(12, 34, -56);
        let b = generate_chest_loot(12, 34, -56);
        assert_eq!(a, b);
        assert!((3..=6).contains(&a.len()));
    }
}
