import { TILE } from './blocks';

export const ATLAS_GRID = 16;
export const TILE_PX = 32;
export const ATLAS_PX = ATLAS_GRID * TILE_PX; // 512x512 power-of-two Faithful-32+ voxel atlas (256 slots)

export interface TileUVRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/**
 * Computes half-texel-inset UV bounds for a tile inside the 16x16 atlas so adjacent
 * tiles never bleed across seams under NearestFilter or grazing angles.
 */
export function computeTileUVRect(tileIndex: number): TileUVRect {
  const col = tileIndex % ATLAS_GRID;
  const row = Math.floor(tileIndex / ATLAS_GRID);
  const pad = 0.5 / ATLAS_PX;
  const u0 = col / ATLAS_GRID + pad;
  const u1 = (col + 1) / ATLAS_GRID - pad;
  // Canvas Y=0 is top; WebGL V=1 is top
  const v1 = 1 - row / ATLAS_GRID - pad;
  const v0 = 1 - (row + 1) / ATLAS_GRID + pad;
  return { u0, v0, u1, v1 };
}

/**
 * Returns calibrated PBR base roughness (0..1) per atlas tile so matte organics
 * (dirt, wool, leaves, snow, soul sand) stay soft while obsidian, ice, glass,
 * emerald, glowstone, lantern, and metallic ore seams catch sunlit & studio glints.
 */
export function getTileBaseRoughness(tileIndex: number): number {
  switch (tileIndex) {
    case TILE.WATER:
      return 0.08;
    case TILE.ICE:
    case TILE.GLASS:
    case TILE.NETHER_PORTAL:
    case TILE.BEACON:
    case TILE.AMETHYST_BLOCK:
    case TILE.AMETHYST_CLUSTER:
    case TILE.CONDUIT:
    case TILE.SLIME_BLOCK:
      return 0.20;
    case TILE.LAVA:
    case TILE.EMERALD_BLOCK:
    case TILE.DIAMOND_BLOCK:
    case TILE.GOLD_BLOCK:
    case TILE.SEA_LANTERN:
      return 0.24;
    case TILE.IRON_BLOCK:
    case TILE.NETHERITE_BLOCK:
    case TILE.RAIL:
    case TILE.POWERED_RAIL:
    case TILE.HOPPER_TOP:
    case TILE.HOPPER_SIDE:
      return 0.28;
    case TILE.OBSIDIAN:
    case TILE.ENCHANT_TOP:
    case TILE.ENCHANT_SIDE:
    case TILE.LANTERN:
    case TILE.ANVIL:
    case TILE.SMITHING_TOP:
    case TILE.SCULK_SENSOR:
      return 0.34;
    case TILE.GLOWSTONE:
    case TILE.REDSTONE_LAMP_ON:
    case TILE.CAMPFIRE:
    case TILE.GLOW_VINES:
    case TILE.GLOW_BERRIES:
    case TILE.REDSTONE_DUST_ON:
    case TILE.REDSTONE_TORCH:
    case TILE.REPEATER_ON:
    case TILE.END_PORTAL_EYE:
    case TILE.END_PORTAL:
    case TILE.DRAGON_EGG:
      return 0.42;
    case TILE.PRISMARINE:
      return 0.56;
    case TILE.REDSTONE_LAMP_OFF:
    case TILE.NETHER_BRICKS:
    case TILE.REDSTONE_DUST:
    case TILE.REPEATER_OFF:
    case TILE.SCULK_BLOCK:
      return 0.64;
    case TILE.DIAMOND_ORE:
    case TILE.EMERALD_ORE:
    case TILE.GOLD_ORE:
    case TILE.IRON_ORE:
    case TILE.QUARTZ_ORE:
    case TILE.REDSTONE_ORE:
      return 0.68;
    case TILE.CHEST_FRONT:
    case TILE.CHEST_TOP:
    case TILE.CHEST_SIDE:
    case TILE.CRAFTING_TOP:
    case TILE.CRAFTING_SIDE:
    case TILE.OAK_PLANKS:
    case TILE.BOOKSHELF_SIDE:
    case TILE.DOOR_CLOSED:
    case TILE.DOOR_OPEN:
    case TILE.LADDER:
    case TILE.LEVER:
    case TILE.JUKEBOX_TOP:
    case TILE.JUKEBOX_SIDE:
      return 0.78;
    case TILE.STONE:
    case TILE.DEEPSLATE:
    case TILE.BLACKSTONE:
    case TILE.GILDED_BLACKSTONE:
    case TILE.ANCIENT_DEBRIS_SIDE:
    case TILE.ANCIENT_DEBRIS_TOP:
    case TILE.OBSERVER_FRONT:
    case TILE.OBSERVER_SIDE:
    case TILE.DISPENSER_FRONT:
    case TILE.COBBLESTONE:
    case TILE.MOSSY_COBBLE:
    case TILE.BRICKS:
    case TILE.FURNACE_FRONT:
    case TILE.FURNACE_SIDE:
    case TILE.FURNACE_TOP:
    case TILE.SANDSTONE_SIDE:
    case TILE.SANDSTONE_TOP:
    case TILE.CHISELED_SANDSTONE:
    case TILE.PRESSURE_PLATE:
    case TILE.COAL_ORE:
    case TILE.BEDROCK:
    case TILE.NETHERRACK:
    case TILE.END_STONE:
    case TILE.PURPUR:
    case TILE.END_PORTAL_FRAME_TOP:
    case TILE.END_PORTAL_FRAME_SIDE:
      return 0.87;
    case TILE.FARMLAND:
    case TILE.HAY_SIDE:
    case TILE.HAY_TOP:
    case TILE.SOUL_SAND:
    case TILE.MOSS_BLOCK:
    case TILE.SAND:
    case TILE.DIRT:
    case TILE.GRAVEL:
      return 0.91;
    case TILE.WOOL_WHITE:
    case TILE.WOOL_RED:
    case TILE.WOOL_BLUE:
    case TILE.BED_TOP:
    case TILE.BED_SIDE:
    case TILE.SNOW:
    case TILE.SNOW_SIDE:
    case TILE.COBWEB:
      return 0.95;
    default:
      return 0.90;
  }
}

/**
 * Returns calibrated PBR base metalness (0..1) per atlas tile so metallic ores,
 * forged iron/gold/netherite blocks, lanterns, and anvils gleam realistically while
 * dielectric ice, glass, stone, wood, sand, and snow stay strictly non-metallic.
 */
export function getTileBaseMetalness(tileIndex: number): number {
  switch (tileIndex) {
    case TILE.IRON_BLOCK:
    case TILE.GOLD_BLOCK:
    case TILE.NETHERITE_BLOCK:
      return 0.84;
    case TILE.ANVIL:
    case TILE.HOPPER_TOP:
    case TILE.HOPPER_SIDE:
    case TILE.SMITHING_TOP:
      return 0.72;
    case TILE.RAIL:
    case TILE.POWERED_RAIL:
    case TILE.LANTERN:
      return 0.64;
    case TILE.EMERALD_BLOCK:
    case TILE.DIAMOND_BLOCK:
    case TILE.AMETHYST_BLOCK:
      return 0.44;
    case TILE.BEACON:
    case TILE.CONDUIT:
    case TILE.SEA_LANTERN:
      return 0.26;
    case TILE.GOLD_ORE:
    case TILE.IRON_ORE:
    case TILE.GILDED_BLACKSTONE:
    case TILE.ANCIENT_DEBRIS_SIDE:
    case TILE.ANCIENT_DEBRIS_TOP:
      return 0.26;
    case TILE.DIAMOND_ORE:
    case TILE.EMERALD_ORE:
    case TILE.QUARTZ_ORE:
    case TILE.REDSTONE_ORE:
      return 0.22;
    case TILE.PISTON_SIDE:
    case TILE.PISTON_BOTTOM:
      return 0.28;
    case TILE.OBSIDIAN:
    case TILE.ENCHANT_TOP:
    case TILE.DRAGON_EGG:
    case TILE.END_PORTAL_EYE:
    case TILE.ENCHANT_SIDE:
      return 0.16;
    case TILE.CHEST_FRONT:
    case TILE.FURNACE_FRONT:
    case TILE.NETHER_BRICKS:
    case TILE.JUKEBOX_TOP:
    case TILE.STONE_BUTTON:
      return 0.08;
    default:
      return 0.0;
  }
}
