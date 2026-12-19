import { BlockId, getItemDef } from './blocks';
import type { EnchantmentId } from './enchanting';

export interface ItemStack {
  id: BlockId;
  count: number;
  durability?: number;
  enchants?: Partial<Record<EnchantmentId, number>>;
  customName?: string;
}

export type InventorySlot = ItemStack | null;

export const HOTBAR_SIZE = 9;
export const INVENTORY_SIZE = 36; // 0..8 hotbar, 9..35 main inventory

export interface CraftingRecipe {
  id: string;
  name: string;
  /** Compact pattern rows where null is empty; e.g. 1x1, 2x2, or 3x3 */
  pattern: (BlockId | null)[][];
  /** If true, any ingredient arrangement with matching counts works */
  shapeless?: boolean;
  output: ItemStack;
  requiresTable: boolean;
}

const B = BlockId;

export const RECIPES: CraftingRecipe[] = [
  {
    id: 'planks_from_oak',
    name: 'Oak Planks',
    pattern: [[B.OakLog]],
    shapeless: true,
    output: { id: B.OakPlanks, count: 4 },
    requiresTable: false,
  },
  {
    id: 'planks_from_birch',
    name: 'Oak Planks (Birch)',
    pattern: [[B.BirchLog]],
    shapeless: true,
    output: { id: B.OakPlanks, count: 4 },
    requiresTable: false,
  },
  {
    id: 'planks_from_spruce',
    name: 'Oak Planks (Spruce)',
    pattern: [[B.SpruceLog]],
    shapeless: true,
    output: { id: B.OakPlanks, count: 4 },
    requiresTable: false,
  },
  {
    id: 'sticks',
    name: 'Sticks',
    pattern: [[B.OakPlanks], [B.OakPlanks]],
    output: { id: B.Stick, count: 4 },
    requiresTable: false,
  },
  {
    id: 'crafting_table',
    name: 'Crafting Table',
    pattern: [
      [B.OakPlanks, B.OakPlanks],
      [B.OakPlanks, B.OakPlanks],
    ],
    output: { id: B.CraftingTable, count: 1 },
    requiresTable: false,
  },
  {
    id: 'torches',
    name: 'Torches',
    pattern: [[B.Coal], [B.Stick]],
    output: { id: B.Torch, count: 4 },
    requiresTable: false,
  },
  {
    id: 'sandstone',
    name: 'Sandstone',
    pattern: [
      [B.Sand, B.Sand],
      [B.Sand, B.Sand],
    ],
    output: { id: B.Sandstone, count: 1 },
    requiresTable: false,
  },
  {
    id: 'furnace',
    name: 'Furnace',
    pattern: [
      [B.Cobblestone, B.Cobblestone, B.Cobblestone],
      [B.Cobblestone, null, B.Cobblestone],
      [B.Cobblestone, B.Cobblestone, B.Cobblestone],
    ],
    output: { id: B.Furnace, count: 1 },
    requiresTable: true,
  },
  {
    id: 'wood_pickaxe',
    name: 'Wooden Pickaxe',
    pattern: [
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
      [null, B.Stick, null],
      [null, B.Stick, null],
    ],
    output: { id: B.WoodPickaxe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'stone_pickaxe',
    name: 'Stone Pickaxe',
    pattern: [
      [B.Cobblestone, B.Cobblestone, B.Cobblestone],
      [null, B.Stick, null],
      [null, B.Stick, null],
    ],
    output: { id: B.StonePickaxe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'iron_pickaxe',
    name: 'Iron Pickaxe',
    pattern: [
      [B.IronIngot, B.IronIngot, B.IronIngot],
      [null, B.Stick, null],
      [null, B.Stick, null],
    ],
    output: { id: B.IronPickaxe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'diamond_pickaxe',
    name: 'Diamond Pickaxe',
    pattern: [
      [B.Diamond, B.Diamond, B.Diamond],
      [null, B.Stick, null],
      [null, B.Stick, null],
    ],
    output: { id: B.DiamondPickaxe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'wood_axe',
    name: 'Wooden Axe',
    pattern: [
      [B.OakPlanks, B.OakPlanks],
      [B.OakPlanks, B.Stick],
      [null, B.Stick],
    ],
    output: { id: B.WoodAxe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'stone_axe',
    name: 'Stone Axe',
    pattern: [
      [B.Cobblestone, B.Cobblestone],
      [B.Cobblestone, B.Stick],
      [null, B.Stick],
    ],
    output: { id: B.StoneAxe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'wood_shovel',
    name: 'Wooden Shovel',
    pattern: [[B.OakPlanks], [B.Stick], [B.Stick]],
    output: { id: B.WoodShovel, count: 1 },
    requiresTable: true,
  },
  {
    id: 'stone_shovel',
    name: 'Stone Shovel',
    pattern: [[B.Cobblestone], [B.Stick], [B.Stick]],
    output: { id: B.StoneShovel, count: 1 },
    requiresTable: true,
  },
  {
    id: 'wood_sword',
    name: 'Wooden Sword',
    pattern: [[B.OakPlanks], [B.OakPlanks], [B.Stick]],
    output: { id: B.WoodSword, count: 1 },
    requiresTable: true,
  },
  {
    id: 'stone_sword',
    name: 'Stone Sword',
    pattern: [[B.Cobblestone], [B.Cobblestone], [B.Stick]],
    output: { id: B.StoneSword, count: 1 },
    requiresTable: true,
  },
  {
    id: 'iron_sword',
    name: 'Iron Sword',
    pattern: [[B.IronIngot], [B.IronIngot], [B.Stick]],
    output: { id: B.IronSword, count: 1 },
    requiresTable: true,
  },
  {
    id: 'diamond_sword',
    name: 'Diamond Sword',
    pattern: [[B.Diamond], [B.Diamond], [B.Stick]],
    output: { id: B.DiamondSword, count: 1 },
    requiresTable: true,
  },
  {
    id: 'glass',
    name: 'Glass',
    pattern: [
      [B.Sand, B.Sand],
      [B.Coal, B.Sand],
    ],
    shapeless: true,
    output: { id: B.Glass, count: 3 },
    requiresTable: false,
  },
  {
    id: 'bricks',
    name: 'Bricks',
    pattern: [
      [B.Dirt, B.Cobblestone],
      [B.Cobblestone, B.Dirt],
    ],
    output: { id: B.Bricks, count: 4 },
    requiresTable: false,
  },
  {
    id: 'bookshelf',
    name: 'Bookshelf',
    pattern: [
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
      [B.Stick, B.Stick, B.Stick],
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
    ],
    output: { id: B.Bookshelf, count: 1 },
    requiresTable: true,
  },
  {
    id: 'glowstone',
    name: 'Glowstone',
    pattern: [
      [B.Torch, B.Torch],
      [B.Torch, B.Torch],
    ],
    output: { id: B.Glowstone, count: 1 },
    requiresTable: false,
  },
  {
    id: 'tnt',
    name: 'TNT',
    pattern: [
      [B.Coal, B.Sand, B.Coal],
      [B.Sand, B.Coal, B.Sand],
      [B.Coal, B.Sand, B.Coal],
    ],
    output: { id: B.TNT, count: 1 },
    requiresTable: true,
  },
  {
    id: 'red_bed',
    name: 'Red Bed',
    pattern: [
      [B.WoolWhite, B.WoolWhite, B.WoolWhite],
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
    ],
    output: { id: B.Bed, count: 1 },
    requiresTable: true,
  },
  {
    id: 'chest',
    name: 'Chest',
    pattern: [
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
      [B.OakPlanks, null, B.OakPlanks],
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
    ],
    output: { id: B.Chest, count: 1 },
    requiresTable: true,
  },
  {
    id: 'oak_door',
    name: 'Oak Door',
    pattern: [
      [B.OakPlanks, B.OakPlanks],
      [B.OakPlanks, B.OakPlanks],
      [B.OakPlanks, B.OakPlanks],
    ],
    output: { id: B.DoorClosed, count: 3 },
    requiresTable: true,
  },
  {
    id: 'hunter_bow',
    name: 'Hunter Bow',
    pattern: [
      [null, B.Stick, B.WoolWhite],
      [B.Stick, null, B.WoolWhite],
      [null, B.Stick, B.WoolWhite],
    ],
    output: { id: B.Bow, count: 1 },
    requiresTable: true,
  },
  {
    id: 'arrows',
    name: 'Arrows',
    pattern: [[B.Cobblestone], [B.Stick], [B.OakLeaves]],
    output: { id: B.Arrow, count: 6 },
    requiresTable: true,
  },
  // Armor recipes (Leather uses Leather hide or Wool, Iron uses IronIngot, Gold uses GoldIngot, Diamond uses Diamond)
  ...[
    {
      prefix: 'leather_hide',
      label: 'Leather',
      mat: B.Leather,
      helmet: B.LeatherHelmet,
      chest: B.LeatherChestplate,
      legs: B.LeatherLeggings,
      boots: B.LeatherBoots,
      helmetName: 'Leather Cap',
      chestName: 'Leather Tunic',
      legsName: 'Leather Pants',
      bootsName: 'Leather Boots',
    },
    {
      prefix: 'leather',
      label: 'Leather',
      mat: B.WoolWhite,
      helmet: B.LeatherHelmet,
      chest: B.LeatherChestplate,
      legs: B.LeatherLeggings,
      boots: B.LeatherBoots,
      helmetName: 'Leather Cap (Wool)',
      chestName: 'Leather Tunic (Wool)',
      legsName: 'Leather Pants (Wool)',
      bootsName: 'Leather Boots (Wool)',
    },
    {
      prefix: 'iron',
      label: 'Iron',
      mat: B.IronIngot,
      helmet: B.IronHelmet,
      chest: B.IronChestplate,
      legs: B.IronLeggings,
      boots: B.IronBoots,
      helmetName: 'Iron Helmet',
      chestName: 'Iron Chestplate',
      legsName: 'Iron Leggings',
      bootsName: 'Iron Boots',
    },
    {
      prefix: 'gold',
      label: 'Golden',
      mat: B.GoldIngot,
      helmet: B.GoldHelmet,
      chest: B.GoldChestplate,
      legs: B.GoldLeggings,
      boots: B.GoldBoots,
      helmetName: 'Golden Helmet',
      chestName: 'Golden Chestplate',
      legsName: 'Golden Leggings',
      bootsName: 'Golden Boots',
    },
    {
      prefix: 'diamond',
      label: 'Diamond',
      mat: B.Diamond,
      helmet: B.DiamondHelmet,
      chest: B.DiamondChestplate,
      legs: B.DiamondLeggings,
      boots: B.DiamondBoots,
      helmetName: 'Diamond Helmet',
      chestName: 'Diamond Chestplate',
      legsName: 'Diamond Leggings',
      bootsName: 'Diamond Boots',
    },
  ].flatMap((tier): CraftingRecipe[] => [
    {
      id: `${tier.prefix}_helmet`,
      name: tier.helmetName,
      pattern: [
        [tier.mat, tier.mat, tier.mat],
        [tier.mat, null, tier.mat],
      ],
      output: { id: tier.helmet, count: 1 },
      requiresTable: true,
    },
    {
      id: `${tier.prefix}_chestplate`,
      name: tier.chestName,
      pattern: [
        [tier.mat, null, tier.mat],
        [tier.mat, tier.mat, tier.mat],
        [tier.mat, tier.mat, tier.mat],
      ],
      output: { id: tier.chest, count: 1 },
      requiresTable: true,
    },
    {
      id: `${tier.prefix}_leggings`,
      name: tier.legsName,
      pattern: [
        [tier.mat, tier.mat, tier.mat],
        [tier.mat, null, tier.mat],
        [tier.mat, null, tier.mat],
      ],
      output: { id: tier.legs, count: 1 },
      requiresTable: true,
    },
    {
      id: `${tier.prefix}_boots`,
      name: tier.bootsName,
      pattern: [
        [tier.mat, null, tier.mat],
        [tier.mat, null, tier.mat],
      ],
      output: { id: tier.boots, count: 1 },
      requiresTable: true,
    },
  ]),
  {
    id: 'tnt_gunpowder',
    name: 'TNT (Gunpowder)',
    pattern: [
      [B.Gunpowder, B.Sand, B.Gunpowder],
      [B.Sand, B.Gunpowder, B.Sand],
      [B.Gunpowder, B.Sand, B.Gunpowder],
    ],
    output: { id: B.TNT, count: 1 },
    requiresTable: true,
  },
  // Farming, tools, building shapes, redstone, enchanting & potions
  {
    id: 'wood_hoe',
    name: 'Wooden Hoe',
    pattern: [
      [B.OakPlanks, B.OakPlanks],
      [null, B.Stick],
      [null, B.Stick],
    ],
    output: { id: B.WoodHoe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'stone_hoe',
    name: 'Stone Hoe',
    pattern: [
      [B.Cobblestone, B.Cobblestone],
      [null, B.Stick],
      [null, B.Stick],
    ],
    output: { id: B.StoneHoe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'iron_hoe',
    name: 'Iron Hoe',
    pattern: [
      [B.IronIngot, B.IronIngot],
      [null, B.Stick],
      [null, B.Stick],
    ],
    output: { id: B.IronHoe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'iron_axe',
    name: 'Iron Axe',
    pattern: [
      [B.IronIngot, B.IronIngot],
      [B.IronIngot, B.Stick],
      [null, B.Stick],
    ],
    output: { id: B.IronAxe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'iron_shovel',
    name: 'Iron Shovel',
    pattern: [[B.IronIngot], [B.Stick], [B.Stick]],
    output: { id: B.IronShovel, count: 1 },
    requiresTable: true,
  },
  {
    id: 'diamond_axe',
    name: 'Diamond Axe',
    pattern: [
      [B.Diamond, B.Diamond],
      [B.Diamond, B.Stick],
      [null, B.Stick],
    ],
    output: { id: B.DiamondAxe, count: 1 },
    requiresTable: true,
  },
  {
    id: 'diamond_shovel',
    name: 'Diamond Shovel',
    pattern: [[B.Diamond], [B.Stick], [B.Stick]],
    output: { id: B.DiamondShovel, count: 1 },
    requiresTable: true,
  },
  {
    id: 'shield',
    name: 'Iron-Bound Shield',
    pattern: [
      [B.OakPlanks, B.IronIngot, B.OakPlanks],
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
      [null, B.OakPlanks, null],
    ],
    output: { id: B.Shield, count: 1 },
    requiresTable: true,
  },
  {
    id: 'fishing_rod',
    name: 'Fishing Rod',
    pattern: [
      [null, null, B.Stick],
      [null, B.Stick, B.SpiderString],
      [B.Stick, null, B.SpiderString],
    ],
    output: { id: B.FishingRod, count: 1 },
    requiresTable: true,
  },
  {
    id: 'bread',
    name: 'Bread',
    pattern: [[B.Wheat, B.Wheat, B.Wheat]],
    output: { id: B.Bread, count: 1 },
    requiresTable: true,
  },
  {
    id: 'iron_bucket',
    name: 'Iron Bucket',
    pattern: [
      [B.IronIngot, null, B.IronIngot],
      [null, B.IronIngot, null],
    ],
    output: { id: B.BucketEmpty, count: 1 },
    requiresTable: true,
  },
  {
    id: 'oak_slab',
    name: 'Oak Slab',
    pattern: [[B.OakPlanks, B.OakPlanks, B.OakPlanks]],
    output: { id: B.OakSlab, count: 6 },
    requiresTable: true,
  },
  {
    id: 'cobble_slab',
    name: 'Cobblestone Slab',
    pattern: [[B.Cobblestone, B.Cobblestone, B.Cobblestone]],
    output: { id: B.CobbleSlab, count: 6 },
    requiresTable: true,
  },
  {
    id: 'oak_stairs',
    name: 'Oak Stairs',
    pattern: [
      [B.OakPlanks, null, null],
      [B.OakPlanks, B.OakPlanks, null],
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
    ],
    output: { id: B.OakStairs, count: 4 },
    requiresTable: true,
  },
  {
    id: 'cobble_stairs',
    name: 'Cobble Stairs',
    pattern: [
      [B.Cobblestone, null, null],
      [B.Cobblestone, B.Cobblestone, null],
      [B.Cobblestone, B.Cobblestone, B.Cobblestone],
    ],
    output: { id: B.CobbleStairs, count: 4 },
    requiresTable: true,
  },
  {
    id: 'oak_fence',
    name: 'Oak Fence',
    pattern: [
      [B.OakPlanks, B.Stick, B.OakPlanks],
      [B.OakPlanks, B.Stick, B.OakPlanks],
    ],
    output: { id: B.OakFence, count: 3 },
    requiresTable: true,
  },
  {
    id: 'ladder',
    name: 'Ladder',
    pattern: [
      [B.Stick, null, B.Stick],
      [B.Stick, B.Stick, B.Stick],
      [B.Stick, null, B.Stick],
    ],
    output: { id: B.Ladder, count: 3 },
    requiresTable: true,
  },
  {
    id: 'lever',
    name: 'Lever',
    pattern: [[B.Stick], [B.Cobblestone]],
    output: { id: B.LeverOff, count: 1 },
    requiresTable: false,
  },
  {
    id: 'redstone_lamp',
    name: 'Redstone Lamp',
    pattern: [
      [null, B.Torch, null],
      [B.Torch, B.Glowstone, B.Torch],
      [null, B.Torch, null],
    ],
    output: { id: B.RedstoneLampOff, count: 1 },
    requiresTable: true,
  },
  {
    id: 'enchanting_table',
    name: 'Enchanting Table',
    pattern: [
      [null, B.Bookshelf, null],
      [B.Diamond, B.Obsidian, B.Diamond],
      [B.Obsidian, B.Obsidian, B.Obsidian],
    ],
    output: { id: B.EnchantingTable, count: 1 },
    requiresTable: true,
  },
  {
    id: 'potion_healing',
    name: 'Potion of Healing',
    pattern: [
      [B.Apple, B.Glass],
    ],
    shapeless: true,
    output: { id: B.PotionHealing, count: 1 },
    requiresTable: false,
  },
  {
    id: 'potion_swiftness',
    name: 'Potion of Swiftness',
    pattern: [
      [B.Feather, B.Glass],
    ],
    shapeless: true,
    output: { id: B.PotionSwiftness, count: 1 },
    requiresTable: false,
  },
  {
    id: 'potion_regen',
    name: 'Potion of Regeneration',
    pattern: [
      [B.GoldIngot, B.Glass],
    ],
    shapeless: true,
    output: { id: B.PotionRegen, count: 1 },
    requiresTable: false,
  },
  {
    id: 'potion_fire_res',
    name: 'Potion of Fire Resistance',
    pattern: [
      [B.Coal, B.FlowerRed, B.Glass],
    ],
    shapeless: true,
    output: { id: B.PotionFireRes, count: 1 },
    requiresTable: true,
  },
  // Nether, Village, Vehicles & Endgame Recipes
  {
    id: 'flint_and_steel',
    name: 'Flint and Steel',
    pattern: [[B.IronIngot, B.Gravel]],
    shapeless: true,
    output: { id: B.FlintAndSteel, count: 1 },
    requiresTable: false,
  },
  {
    id: 'flint_and_steel_coal',
    name: 'Flint and Steel (Coal)',
    pattern: [[B.IronIngot, B.Coal]],
    shapeless: true,
    output: { id: B.FlintAndSteel, count: 1 },
    requiresTable: false,
  },
  {
    id: 'lantern',
    name: 'Lantern',
    pattern: [
      [B.IronIngot],
      [B.Torch],
    ],
    output: { id: B.Lantern, count: 2 },
    requiresTable: false,
  },
  {
    id: 'oak_boat',
    name: 'Oak Boat',
    pattern: [
      [B.OakPlanks, null, B.OakPlanks],
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
    ],
    output: { id: B.Boat, count: 1 },
    requiresTable: true,
  },
  {
    id: 'golden_apple',
    name: 'Golden Apple',
    pattern: [
      [B.GoldIngot, B.GoldIngot, B.GoldIngot],
      [B.GoldIngot, B.Apple, B.GoldIngot],
      [B.GoldIngot, B.GoldIngot, B.GoldIngot],
    ],
    output: { id: B.GoldenApple, count: 1 },
    requiresTable: true,
  },
  {
    id: 'nether_bricks',
    name: 'Nether Bricks',
    pattern: [
      [B.Netherrack, B.Netherrack],
      [B.Netherrack, B.Netherrack],
    ],
    output: { id: B.NetherBricks, count: 4 },
    requiresTable: false,
  },
  {
    id: 'hay_bale',
    name: 'Hay Bale',
    pattern: [
      [B.Wheat, B.Wheat, B.Wheat],
      [B.Wheat, B.Wheat, B.Wheat],
      [B.Wheat, B.Wheat, B.Wheat],
    ],
    output: { id: B.HayBale, count: 1 },
    requiresTable: true,
  },
  {
    id: 'emerald_block',
    name: 'Block of Emerald',
    pattern: [
      [B.Emerald, B.Emerald, B.Emerald],
      [B.Emerald, B.Emerald, B.Emerald],
      [B.Emerald, B.Emerald, B.Emerald],
    ],
    output: { id: B.EmeraldBlock, count: 1 },
    requiresTable: true,
  },
  {
    id: 'emeralds_from_block',
    name: 'Emeralds (from Block)',
    pattern: [[B.EmeraldBlock]],
    shapeless: true,
    output: { id: B.Emerald, count: 9 },
    requiresTable: false,
  },
  // Packs 3, 5, 6: Beacon, Campfire, Anvil, Metal Blocks, Rails, Minecart, Spyglass, Jukebox & Saddle
  {
    id: 'iron_block',
    name: 'Block of Iron',
    pattern: [
      [B.IronIngot, B.IronIngot, B.IronIngot],
      [B.IronIngot, B.IronIngot, B.IronIngot],
      [B.IronIngot, B.IronIngot, B.IronIngot],
    ],
    output: { id: B.IronBlock, count: 1 },
    requiresTable: true,
  },
  {
    id: 'iron_from_block',
    name: 'Iron Ingots (from Block)',
    pattern: [[B.IronBlock]],
    shapeless: true,
    output: { id: B.IronIngot, count: 9 },
    requiresTable: false,
  },
  {
    id: 'gold_block',
    name: 'Block of Gold',
    pattern: [
      [B.GoldIngot, B.GoldIngot, B.GoldIngot],
      [B.GoldIngot, B.GoldIngot, B.GoldIngot],
      [B.GoldIngot, B.GoldIngot, B.GoldIngot],
    ],
    output: { id: B.GoldBlock, count: 1 },
    requiresTable: true,
  },
  {
    id: 'gold_from_block',
    name: 'Gold Ingots (from Block)',
    pattern: [[B.GoldBlock]],
    shapeless: true,
    output: { id: B.GoldIngot, count: 9 },
    requiresTable: false,
  },
  {
    id: 'diamond_block',
    name: 'Block of Diamond',
    pattern: [
      [B.Diamond, B.Diamond, B.Diamond],
      [B.Diamond, B.Diamond, B.Diamond],
      [B.Diamond, B.Diamond, B.Diamond],
    ],
    output: { id: B.DiamondBlock, count: 1 },
    requiresTable: true,
  },
  {
    id: 'diamonds_from_block',
    name: 'Diamonds (from Block)',
    pattern: [[B.DiamondBlock]],
    shapeless: true,
    output: { id: B.Diamond, count: 9 },
    requiresTable: false,
  },
  {
    id: 'beacon',
    name: 'Beacon',
    pattern: [
      [B.Glass, B.Glass, B.Glass],
      [B.Glass, B.NetherStar, B.Glass],
      [B.Obsidian, B.Obsidian, B.Obsidian],
    ],
    output: { id: B.Beacon, count: 1 },
    requiresTable: true,
  },
  {
    id: 'campfire',
    name: 'Campfire',
    pattern: [
      [null, B.Stick, null],
      [B.Stick, B.Coal, B.Stick],
      [B.OakLog, B.OakLog, B.OakLog],
    ],
    output: { id: B.Campfire, count: 1 },
    requiresTable: true,
  },
  {
    id: 'anvil',
    name: 'Anvil',
    pattern: [
      [B.IronBlock, B.IronBlock, B.IronBlock],
      [null, B.IronIngot, null],
      [B.IronIngot, B.IronIngot, B.IronIngot],
    ],
    output: { id: B.Anvil, count: 1 },
    requiresTable: true,
  },
  {
    id: 'rails',
    name: 'Rails',
    pattern: [
      [B.IronIngot, null, B.IronIngot],
      [B.IronIngot, B.Stick, B.IronIngot],
      [B.IronIngot, null, B.IronIngot],
    ],
    output: { id: B.Rail, count: 16 },
    requiresTable: true,
  },
  {
    id: 'powered_rails',
    name: 'Powered Rails',
    pattern: [
      [B.GoldIngot, null, B.GoldIngot],
      [B.GoldIngot, B.Stick, B.GoldIngot],
      [B.GoldIngot, B.Torch, B.GoldIngot],
    ],
    output: { id: B.PoweredRail, count: 6 },
    requiresTable: true,
  },
  {
    id: 'minecart',
    name: 'Minecart',
    pattern: [
      [B.IronIngot, null, B.IronIngot],
      [B.IronIngot, B.IronIngot, B.IronIngot],
    ],
    output: { id: B.Minecart, count: 1 },
    requiresTable: true,
  },
  {
    id: 'jukebox',
    name: 'Jukebox',
    pattern: [
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
      [B.OakPlanks, B.Diamond, B.OakPlanks],
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
    ],
    output: { id: B.Jukebox, count: 1 },
    requiresTable: true,
  },
  {
    id: 'spyglass',
    name: 'Spyglass',
    pattern: [[B.Glass], [B.GoldIngot], [B.GoldIngot]],
    output: { id: B.Spyglass, count: 1 },
    requiresTable: true,
  },
  {
    id: 'saddle',
    name: 'Horse Saddle',
    pattern: [
      [B.Leather, B.Leather, B.Leather],
      [B.Leather, B.IronIngot, B.Leather],
    ],
    output: { id: B.Saddle, count: 1 },
    requiresTable: true,
  },
  {
    id: 'pressure_plate',
    name: 'Stone Pressure Plate',
    pattern: [[B.Stone, B.Stone]],
    output: { id: B.PressurePlate, count: 2 },
    requiresTable: false,
  },
  {
    id: 'stone_button',
    name: 'Stone Button',
    pattern: [[B.Stone]],
    output: { id: B.StoneButton, count: 2 },
    requiresTable: false,
  },
  {
    id: 'redstone_torch',
    name: 'Redstone Torch',
    pattern: [[B.RedstoneDust], [B.Stick]],
    output: { id: B.RedstoneTorch, count: 2 },
    requiresTable: false,
  },
  {
    id: 'slimeball_craft',
    name: 'Slimeball (Moss Resin)',
    pattern: [
      [B.MossBlock, B.OakLeaves],
    ],
    output: { id: B.Slimeball, count: 2 },
    requiresTable: false,
  },
  {
    id: 'piston',
    name: 'Piston',
    pattern: [
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
      [B.Cobblestone, B.IronIngot, B.Cobblestone],
      [B.Cobblestone, B.RedstoneDust, B.Cobblestone],
    ],
    output: { id: B.Piston, count: 1 },
    requiresTable: true,
  },
  {
    id: 'sticky_piston',
    name: 'Sticky Piston',
    pattern: [[B.Slimeball], [B.Piston]],
    output: { id: B.StickyPiston, count: 1 },
    requiresTable: false,
  },
  {
    id: 'redstone_lamp_dust',
    name: 'Redstone Lamp (Dust)',
    pattern: [
      [null, B.RedstoneDust, null],
      [B.RedstoneDust, B.Glowstone, B.RedstoneDust],
      [null, B.RedstoneDust, null],
    ],
    output: { id: B.RedstoneLampOff, count: 1 },
    requiresTable: true,
  },
  // --- Pack 2: The End & Elytra Flight Recipes ---
  {
    id: 'eye_of_ender',
    name: 'Eye of Ender',
    pattern: [[B.EnderPearl, B.BlazeRod]],
    output: { id: B.EyeOfEnder, count: 2 },
    requiresTable: false,
  },
  {
    id: 'firework_rocket',
    name: 'Firework Rocket',
    pattern: [
      [B.Feather],
      [B.Gunpowder],
      [B.Stick],
    ],
    output: { id: B.FireworkRocket, count: 6 },
    requiresTable: true,
  },
  {
    id: 'firework_rocket_pocket',
    name: 'Firework Rocket (Pocket)',
    pattern: [
      [B.Gunpowder, B.Feather],
    ],
    output: { id: B.FireworkRocket, count: 3 },
    requiresTable: false,
  },
  {
    id: 'purpur_block',
    name: 'Purpur Block',
    pattern: [
      [B.EndStone, B.EndStone],
      [B.EndStone, B.EndStone],
    ],
    output: { id: B.PurpurBlock, count: 4 },
    requiresTable: false,
  },
  // --- Expansions 1-5 Recipes ---
  {
    id: 'amethyst_block',
    name: 'Block of Amethyst',
    pattern: [
      [B.AmethystShard, B.AmethystShard],
      [B.AmethystShard, B.AmethystShard],
    ],
    output: { id: B.AmethystBlock, count: 1 },
    requiresTable: false,
  },
  {
    id: 'spyglass_amethyst',
    name: 'Spyglass (Amethyst)',
    pattern: [[B.AmethystShard], [B.GoldIngot], [B.GoldIngot]],
    output: { id: B.Spyglass, count: 1 },
    requiresTable: true,
  },
  {
    id: 'sculk_sensor',
    name: 'Sculk Sensor',
    pattern: [
      [B.AmethystShard, null, B.AmethystShard],
      [B.SculkBlock, B.RedstoneDust, B.SculkBlock],
    ],
    output: { id: B.SculkSensor, count: 1 },
    requiresTable: true,
  },
  {
    id: 'conduit',
    name: 'Conduit',
    pattern: [
      [B.Prismarine, B.Prismarine, B.Prismarine],
      [B.Prismarine, B.HeartOfTheSea, B.Prismarine],
      [B.Prismarine, B.Prismarine, B.Prismarine],
    ],
    output: { id: B.Conduit, count: 1 },
    requiresTable: true,
  },
  {
    id: 'sea_lantern',
    name: 'Sea Lantern',
    pattern: [
      [B.Prismarine, B.Glass, B.Prismarine],
      [B.Glass, B.Glowstone, B.Glass],
      [B.Prismarine, B.Glass, B.Prismarine],
    ],
    output: { id: B.SeaLantern, count: 2 },
    requiresTable: true,
  },
  {
    id: 'netherite_ingot',
    name: 'Netherite Ingot',
    pattern: [
      [B.NetheriteScrap, B.NetheriteScrap, B.NetheriteScrap],
      [B.NetheriteScrap, B.GoldIngot, B.GoldIngot],
      [B.GoldIngot, B.GoldIngot, null],
    ],
    shapeless: true,
    output: { id: B.NetheriteIngot, count: 1 },
    requiresTable: true,
  },
  {
    id: 'netherite_block',
    name: 'Block of Netherite',
    pattern: [
      [B.NetheriteIngot, B.NetheriteIngot, B.NetheriteIngot],
      [B.NetheriteIngot, B.NetheriteIngot, B.NetheriteIngot],
      [B.NetheriteIngot, B.NetheriteIngot, B.NetheriteIngot],
    ],
    output: { id: B.NetheriteBlock, count: 1 },
    requiresTable: true,
  },
  {
    id: 'netherite_from_block',
    name: 'Netherite Ingots (from Block)',
    pattern: [[B.NetheriteBlock]],
    shapeless: true,
    output: { id: B.NetheriteIngot, count: 9 },
    requiresTable: false,
  },
  {
    id: 'smithing_table',
    name: 'Smithing Table',
    pattern: [
      [B.IronIngot, B.IronIngot],
      [B.OakPlanks, B.OakPlanks],
      [B.OakPlanks, B.OakPlanks],
    ],
    output: { id: B.SmithingTable, count: 1 },
    requiresTable: true,
  },
  {
    id: 'redstone_repeater',
    name: 'Redstone Repeater',
    pattern: [
      [B.RedstoneTorch, B.RedstoneDust, B.RedstoneTorch],
      [B.Stone, B.Stone, B.Stone],
    ],
    output: { id: B.RedstoneRepeater, count: 2 },
    requiresTable: true,
  },
  {
    id: 'redstone_observer',
    name: 'Observer',
    pattern: [
      [B.Cobblestone, B.Cobblestone, B.Cobblestone],
      [B.RedstoneDust, B.RedstoneDust, B.Quartz],
      [B.Cobblestone, B.Cobblestone, B.Cobblestone],
    ],
    output: { id: B.RedstoneObserver, count: 1 },
    requiresTable: true,
  },
  {
    id: 'hopper',
    name: 'Hopper',
    pattern: [
      [B.IronIngot, null, B.IronIngot],
      [B.IronIngot, B.Chest, B.IronIngot],
      [null, B.IronIngot, null],
    ],
    output: { id: B.Hopper, count: 1 },
    requiresTable: true,
  },
  {
    id: 'dispenser',
    name: 'Dispenser',
    pattern: [
      [B.Cobblestone, B.Cobblestone, B.Cobblestone],
      [B.Cobblestone, B.Bow, B.Cobblestone],
      [B.Cobblestone, B.RedstoneDust, B.Cobblestone],
    ],
    output: { id: B.Dispenser, count: 1 },
    requiresTable: true,
  },
  {
    id: 'note_block',
    name: 'Note Block',
    pattern: [
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
      [B.OakPlanks, B.RedstoneDust, B.OakPlanks],
      [B.OakPlanks, B.OakPlanks, B.OakPlanks],
    ],
    output: { id: B.NoteBlock, count: 1 },
    requiresTable: true,
  },
  {
    id: 'slime_block',
    name: 'Slime Block',
    pattern: [
      [B.Slimeball, B.Slimeball, B.Slimeball],
      [B.Slimeball, B.Slimeball, B.Slimeball],
      [B.Slimeball, B.Slimeball, B.Slimeball],
    ],
    output: { id: B.SlimeBlock, count: 1 },
    requiresTable: true,
  },
  {
    id: 'slimeballs_from_block',
    name: 'Slimeballs (from Block)',
    pattern: [[B.SlimeBlock]],
    shapeless: true,
    output: { id: B.Slimeball, count: 9 },
    requiresTable: false,
  },
  {
    id: 'crossbow',
    name: 'Crossbow',
    pattern: [
      [B.Stick, B.IronIngot, B.Stick],
      [B.SpiderString, B.Stick, B.SpiderString],
      [null, B.Stick, null],
    ],
    output: { id: B.Crossbow, count: 1 },
    requiresTable: true,
  },
  // v4.1 Alchemy recipes
  {
    id: 'brewing_stand',
    name: 'Brewing Stand',
    pattern: [
      [null, B.BlazeRod, null],
      [B.Cobblestone, B.Cobblestone, B.Cobblestone],
    ],
    output: { id: B.BrewingStand, count: 1 },
    requiresTable: true,
  },
  {
    id: 'brewing_stand_alt',
    name: 'Brewing Stand (Coal)',
    pattern: [
      [null, B.BlazePowder, null],
      [B.Cobblestone, B.Cobblestone, B.Cobblestone],
    ],
    output: { id: B.BrewingStand, count: 1 },
    requiresTable: true,
  },
  {
    id: 'blaze_powder',
    name: 'Blaze Powder',
    pattern: [[B.BlazeRod]],
    shapeless: true,
    output: { id: B.BlazePowder, count: 2 },
    requiresTable: false,
  },
  {
    id: 'water_bottles',
    name: 'Water Bottles',
    pattern: [
      [B.Glass, null, B.Glass],
      [null, B.Glass, null],
    ],
    output: { id: B.WaterBottle, count: 3 },
    requiresTable: true,
  },
];

export interface SmeltRecipe {
  id: string;
  input: BlockId;
  output: ItemStack;
  xp: number;
  label: string;
}

export const SMELT_RECIPES: SmeltRecipe[] = [
  { id: 'smelt_pork', input: B.RawPorkchop, output: { id: B.CookedPorkchop, count: 1 }, xp: 0.2, label: 'Cooked Porkchop (+8 Food)' },
  { id: 'smelt_beef', input: B.RawBeef, output: { id: B.CookedBeef, count: 1 }, xp: 0.2, label: 'Steak (+8 Food)' },
  { id: 'smelt_chicken', input: B.RawChicken, output: { id: B.CookedChicken, count: 1 }, xp: 0.18, label: 'Roast Chicken (+6 Food)' },
  { id: 'smelt_fish', input: B.RawFish, output: { id: B.CookedFish, count: 1 }, xp: 0.18, label: 'Cooked Fish (+6 Food)' },
  { id: 'smelt_glass', input: B.Sand, output: { id: B.Glass, count: 1 }, xp: 0.12, label: 'Clear Glass' },
  { id: 'smelt_stone', input: B.Cobblestone, output: { id: B.Stone, count: 1 }, xp: 0.12, label: 'Smooth Stone' },
  { id: 'smelt_charcoal_oak', input: B.OakLog, output: { id: B.Coal, count: 1 }, xp: 0.16, label: 'Charcoal (Oak)' },
  { id: 'smelt_charcoal_birch', input: B.BirchLog, output: { id: B.Coal, count: 1 }, xp: 0.16, label: 'Charcoal (Birch)' },
  { id: 'smelt_charcoal_spruce', input: B.SpruceLog, output: { id: B.Coal, count: 1 }, xp: 0.16, label: 'Charcoal (Spruce)' },
  { id: 'smelt_iron', input: B.IronOre, output: { id: B.IronIngot, count: 1 }, xp: 0.35, label: 'Iron Ingot' },
  { id: 'smelt_gold', input: B.GoldOre, output: { id: B.GoldIngot, count: 1 }, xp: 0.45, label: 'Золотой слиток' },
  { id: 'smelt_quartz', input: B.QuartzOre, output: { id: B.Quartz, count: 2 }, xp: 0.3, label: 'Кварц Нижнего мира' },
  { id: 'smelt_ancient_debris', input: B.AncientDebris, output: { id: B.NetheriteScrap, count: 1 }, xp: 1.0, label: 'Незеритовый лом (+1.0 XP)' },
];

export const FUEL_PRIORITY: BlockId[] = [
  B.BlazeRod,
  B.Coal,
  B.OakPlanks,
  B.OakLog,
  B.BirchLog,
  B.SpruceLog,
  B.Stick,
];

export function findAvailableFuel(slots: InventorySlot[], excludeInput?: BlockId): BlockId | null {
  for (const fuelId of FUEL_PRIORITY) {
    const needed = fuelId === excludeInput ? 2 : 1;
    if (countItemInInventory(slots, fuelId) >= needed) {
      return fuelId;
    }
  }
  return null;
}

export function canSmeltRecipe(slots: InventorySlot[], recipe: SmeltRecipe): boolean {
  if (countItemInInventory(slots, recipe.input) < 1) return false;
  return findAvailableFuel(slots, recipe.input) !== null;
}

export function smeltRecipeOnce(slots: InventorySlot[], recipe: SmeltRecipe): { ok: boolean; fuelUsed: BlockId | null } {
  const fuel = findAvailableFuel(slots, recipe.input);
  if (!fuel || countItemInInventory(slots, recipe.input) < 1) {
    return { ok: false, fuelUsed: null };
  }
  removeItemsFromInventory(slots, recipe.input, 1);
  removeItemsFromInventory(slots, fuel, 1);
  addItemToInventory(slots, recipe.output.id, recipe.output.count);
  return { ok: true, fuelUsed: fuel };
}

export function createStarterInventory(creative: boolean): InventorySlot[] {
  const slots: InventorySlot[] = new Array(INVENTORY_SIZE).fill(null);
  if (creative) {
    slots[0] = { id: BlockId.Grass, count: 64 };
    slots[1] = { id: BlockId.Stone, count: 64 };
    slots[2] = { id: BlockId.OakPlanks, count: 64 };
    slots[3] = { id: BlockId.OakLog, count: 64 };
    slots[4] = { id: BlockId.Bricks, count: 64 };
    slots[5] = { id: BlockId.Glass, count: 64 };
    slots[6] = { id: BlockId.Torch, count: 64 };
    slots[7] = { id: BlockId.Glowstone, count: 64 };
    slots[8] = { id: BlockId.TNT, count: 64 };
  } else {
    slots[0] = { id: BlockId.WoodPickaxe, count: 1 };
    slots[1] = { id: BlockId.WoodAxe, count: 1 };
    slots[2] = { id: BlockId.WoodShovel, count: 1 };
    slots[3] = { id: BlockId.WoodSword, count: 1 };
    slots[4] = { id: BlockId.OakPlanks, count: 16 };
    slots[5] = { id: BlockId.Cobblestone, count: 12 };
    slots[6] = { id: BlockId.Torch, count: 8 };
    slots[7] = { id: BlockId.CraftingTable, count: 1 };
    slots[8] = { id: BlockId.Apple, count: 4 };
    // Starter armor pieces in backpack so Survival players can equip right away
    slots[9] = { id: BlockId.LeatherHelmet, count: 1 };
    slots[10] = { id: BlockId.IronChestplate, count: 1 };
  }
  return slots;
}

export function canAcceptItemInInventory(slots: InventorySlot[], id: BlockId): boolean {
  if (id === BlockId.Air) return false;
  const maxStack = getItemDef(id).stackSize;
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i];
    if (!slot || (slot.id === id && slot.count < maxStack && !slot.enchants && slot.durability === undefined)) {
      return true;
    }
  }
  return false;
}

export function addItemToInventoryDetailed(
  slots: InventorySlot[],
  id: BlockId,
  count: number,
): { added: number; affectedSlots: number[] } {
  if (id === BlockId.Air || count <= 0) return { added: 0, affectedSlots: [] };
  const def = getItemDef(id);
  const maxStack = def.stackSize;
  let remaining = count;
  const affectedSlots: number[] = [];

  // First merge into existing plain stacks
  if (maxStack > 1) {
    for (let i = 0; i < slots.length && remaining > 0; i++) {
      const slot = slots[i];
      if (slot && slot.id === id && slot.count < maxStack && !slot.enchants && slot.durability === undefined) {
        const add = Math.min(remaining, maxStack - slot.count);
        slot.count += add;
        remaining -= add;
        affectedSlots.push(i);
      }
    }
  }

  // Then fill empty slots
  for (let i = 0; i < slots.length && remaining > 0; i++) {
    if (!slots[i]) {
      const add = Math.min(remaining, maxStack);
      const stack: ItemStack = { id, count: add };
      if (def.maxDurability) {
        stack.durability = def.maxDurability;
      }
      slots[i] = stack;
      remaining -= add;
      affectedSlots.push(i);
    }
  }

  return { added: count - remaining, affectedSlots };
}

export function addItemToInventory(slots: InventorySlot[], id: BlockId, count: number): number {
  return addItemToInventoryDetailed(slots, id, count).added;
}

export function countItemInInventory(slots: InventorySlot[], id: BlockId): number {
  let total = 0;
  for (const s of slots) {
    if (s && s.id === id) total += s.count;
  }
  return total;
}

export function removeItemsFromInventory(slots: InventorySlot[], id: BlockId, count: number): boolean {
  if (countItemInInventory(slots, id) < count) return false;
  let remaining = count;
  for (let i = 0; i < slots.length && remaining > 0; i++) {
    const slot = slots[i];
    if (slot && slot.id === id) {
      const take = Math.min(remaining, slot.count);
      slot.count -= take;
      remaining -= take;
      if (slot.count <= 0) {
        slots[i] = null;
      }
    }
  }
  return true;
}

export function consumeSlotItem(slots: InventorySlot[], slotIndex: number, amount = 1): boolean {
  const slot = slots[slotIndex];
  if (!slot || slot.count < amount) return false;
  slot.count -= amount;
  if (slot.count <= 0) {
    slots[slotIndex] = null;
  }
  return true;
}

/** Trims empty outer rows and columns from a square crafting grid */
function trimGrid(grid: (BlockId | null)[], gridSize: number): (BlockId | null)[][] {
  let minR = gridSize;
  let maxR = -1;
  let minC = gridSize;
  let maxC = -1;

  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      if (grid[r * gridSize + c] !== null) {
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
    }
  }

  if (maxR < minR || maxC < minC) return [];

  const result: (BlockId | null)[][] = [];
  for (let r = minR; r <= maxR; r++) {
    const row: (BlockId | null)[] = [];
    for (let c = minC; c <= maxC; c++) {
      row.push(grid[r * gridSize + c]);
    }
    result.push(row);
  }
  return result;
}

export function findMatchingRecipe(
  grid: (BlockId | null)[],
  gridSize: 2 | 3,
): CraftingRecipe | null {
  const trimmed = trimGrid(grid, gridSize);
  if (trimmed.length === 0) return null;

  const flatCounts = new Map<BlockId, number>();
  let totalInputs = 0;
  for (const id of grid) {
    if (id !== null) {
      flatCounts.set(id, (flatCounts.get(id) ?? 0) + 1);
      totalInputs++;
    }
  }

  for (const recipe of RECIPES) {
    if (recipe.requiresTable && gridSize < 3) continue;

    if (recipe.shapeless) {
      const reqCounts = new Map<BlockId, number>();
      let reqTotal = 0;
      for (const row of recipe.pattern) {
        for (const id of row) {
          if (id !== null) {
            reqCounts.set(id, (reqCounts.get(id) ?? 0) + 1);
            reqTotal++;
          }
        }
      }
      if (reqTotal !== totalInputs || reqCounts.size !== flatCounts.size) continue;
      let match = true;
      for (const [id, cnt] of reqCounts.entries()) {
        if (flatCounts.get(id) !== cnt) {
          match = false;
          break;
        }
      }
      if (match) return recipe;
    } else {
      const pRows = recipe.pattern.length;
      const pCols = recipe.pattern[0].length;
      if (trimmed.length !== pRows || trimmed[0].length !== pCols) continue;
      let match = true;
      for (let r = 0; r < pRows && match; r++) {
        for (let c = 0; c < pCols; c++) {
          if (trimmed[r][c] !== recipe.pattern[r][c]) {
            match = false;
            break;
          }
        }
      }
      if (match) return recipe;
    }
  }

  return null;
}

export function getRecipeIngredients(recipe: CraftingRecipe): Map<BlockId, number> {
  const req = new Map<BlockId, number>();
  for (const row of recipe.pattern) {
    for (const id of row) {
      if (id !== null) {
        req.set(id, (req.get(id) ?? 0) + 1);
      }
    }
  }
  return req;
}

export function canQuickCraft(slots: InventorySlot[], recipe: CraftingRecipe, hasTable: boolean): boolean {
  if (recipe.requiresTable && !hasTable) return false;
  const req = getRecipeIngredients(recipe);
  for (const [id, count] of req.entries()) {
    if (countItemInInventory(slots, id) < count) return false;
  }
  return true;
}

export function quickCraftRecipe(
  slots: InventorySlot[],
  recipe: CraftingRecipe,
  hasTable: boolean,
): boolean {
  if (!canQuickCraft(slots, recipe, hasTable)) return false;
  const req = getRecipeIngredients(recipe);
  for (const [id, count] of req.entries()) {
    removeItemsFromInventory(slots, id, count);
  }
  addItemToInventory(slots, recipe.output.id, recipe.output.count);
  return true;
}
