import { BlockId } from './blocks';
import {
  addItemToInventory,
  canAcceptItemInInventory,
  countItemInInventory,
  InventorySlot,
  removeItemsFromInventory,
} from './crafting';

export interface TradeOffer {
  id: string;
  costId: BlockId;
  costCount: number;
  rewardId: BlockId;
  rewardCount: number;
  category: 'sell' | 'gear' | 'rare';
  label: string;
}

export const VILLAGER_TRADES: readonly TradeOffer[] = [
  {
    id: 'sell_wheat',
    costId: BlockId.Wheat,
    costCount: 6,
    rewardId: BlockId.Emerald,
    rewardCount: 1,
    category: 'sell',
    label: 'Harvest Trade',
  },
  {
    id: 'sell_coal',
    costId: BlockId.Coal,
    costCount: 8,
    rewardId: BlockId.Emerald,
    rewardCount: 1,
    category: 'sell',
    label: 'Miner Trade',
  },
  {
    id: 'sell_iron',
    costId: BlockId.IronIngot,
    costCount: 4,
    rewardId: BlockId.Emerald,
    rewardCount: 1,
    category: 'sell',
    label: 'Blacksmith Trade',
  },
  {
    id: 'buy_bread',
    costId: BlockId.Emerald,
    costCount: 1,
    rewardId: BlockId.Bread,
    rewardCount: 4,
    category: 'gear',
    label: 'Baker Loaves',
  },
  {
    id: 'buy_flint_steel',
    costId: BlockId.Emerald,
    costCount: 2,
    rewardId: BlockId.FlintAndSteel,
    rewardCount: 1,
    category: 'gear',
    label: 'Portal Igniter',
  },
  {
    id: 'buy_boat',
    costId: BlockId.Emerald,
    costCount: 2,
    rewardId: BlockId.Boat,
    rewardCount: 1,
    category: 'gear',
    label: 'Oak Boat',
  },
  {
    id: 'buy_ender_pearls',
    costId: BlockId.Emerald,
    costCount: 3,
    rewardId: BlockId.EnderPearl,
    rewardCount: 2,
    category: 'rare',
    label: 'Teleport Pearls',
  },
  {
    id: 'buy_golden_apple',
    costId: BlockId.Emerald,
    costCount: 4,
    rewardId: BlockId.GoldenApple,
    rewardCount: 1,
    category: 'rare',
    label: 'Golden Apple',
  },
  {
    id: 'buy_fire_res',
    costId: BlockId.Emerald,
    costCount: 3,
    rewardId: BlockId.PotionFireRes,
    rewardCount: 1,
    category: 'rare',
    label: 'Nether Brew',
  },
  {
    id: 'buy_lanterns',
    costId: BlockId.Emerald,
    costCount: 1,
    rewardId: BlockId.Lantern,
    rewardCount: 4,
    category: 'gear',
    label: 'Warm Lanterns',
  },
  {
    id: 'buy_diamond_sword',
    costId: BlockId.Emerald,
    costCount: 7,
    rewardId: BlockId.DiamondSword,
    rewardCount: 1,
    category: 'rare',
    label: 'Master Blade',
  },
  {
    id: 'buy_diamond_chest',
    costId: BlockId.Emerald,
    costCount: 8,
    rewardId: BlockId.DiamondChestplate,
    rewardCount: 1,
    category: 'rare',
    label: 'Royal Cuirass',
  },
  {
    id: 'buy_spyglass',
    costId: BlockId.Emerald,
    costCount: 2,
    rewardId: BlockId.Spyglass,
    rewardCount: 1,
    category: 'gear',
    label: 'Brass Spyglass',
  },
  {
    id: 'buy_saddle',
    costId: BlockId.Emerald,
    costCount: 3,
    rewardId: BlockId.Saddle,
    rewardCount: 1,
    category: 'gear',
    label: 'Horse Saddle',
  },
  {
    id: 'buy_powered_rails',
    costId: BlockId.Emerald,
    costCount: 2,
    rewardId: BlockId.PoweredRail,
    rewardCount: 8,
    category: 'gear',
    label: 'Booster Rails',
  },
  {
    id: 'buy_disc_cat',
    costId: BlockId.Emerald,
    costCount: 4,
    rewardId: BlockId.DiscCat,
    rewardCount: 1,
    category: 'rare',
    label: 'Disc: Meadow',
  },
  {
    id: 'buy_disc_stal',
    costId: BlockId.Emerald,
    costCount: 4,
    rewardId: BlockId.DiscStal,
    rewardCount: 1,
    category: 'rare',
    label: 'Disc: Midnight',
  },
];

export function getVillagerTrades(): readonly TradeOffer[] {
  return VILLAGER_TRADES;
}

export function canExecuteTrade(slots: InventorySlot[], offer: TradeOffer, creative = false): boolean {
  if (!canAcceptItemInInventory(slots, offer.rewardId)) return false;
  if (creative) return true;
  return countItemInInventory(slots, offer.costId) >= offer.costCount;
}

export function executeTrade(
  slots: InventorySlot[],
  offer: TradeOffer,
  creative = false,
): { ok: boolean; reason?: string } {
  if (!canAcceptItemInInventory(slots, offer.rewardId)) {
    return { ok: false, reason: 'Inventory full' };
  }
  if (!creative) {
    if (countItemInInventory(slots, offer.costId) < offer.costCount) {
      return { ok: false, reason: 'Not enough items' };
    }
    removeItemsFromInventory(slots, offer.costId, offer.costCount);
  }
  addItemToInventory(slots, offer.rewardId, offer.rewardCount);
  return { ok: true };
}
