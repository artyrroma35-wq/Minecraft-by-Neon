import { BlockId, generateChestLoot, getItemDef } from './blocks';
import { addItemToInventory, InventorySlot } from './crafting';

export const CHEST_STORAGE_SIZE = 27;

export type ChestStorageRecord = Record<string, InventorySlot[]>;

export function chestPosKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function createEmptyChestSlots(): InventorySlot[] {
  return new Array<InventorySlot>(CHEST_STORAGE_SIZE).fill(null);
}

/**
 * Ensures a chest coordinate has a persistent 27-slot array, optionally seeding starter loot once.
 */
export function getOrCreateChestSlots(
  chests: Map<string, InventorySlot[]>,
  x: number,
  y: number,
  z: number,
  seedLootIfNew: boolean,
): InventorySlot[] {
  const key = chestPosKey(x, y, z);
  let slots = chests.get(key);
  if (!slots) {
    slots = createEmptyChestSlots();
    if (seedLootIfNew) {
      const loot = generateChestLoot(x, y, z);
      for (const item of loot) {
        addItemToInventory(slots, item.id, item.count);
      }
      // Guarantee starter farming & utility supplies inside explorer chests
      addItemToInventory(slots, BlockId.WheatSeeds, 6);
      addItemToInventory(slots, BlockId.Bread, 2);
      addItemToInventory(slots, BlockId.BucketEmpty, 1);
    }
    chests.set(key, slots);
  }
  return slots;
}

/**
 * Quick-transfers a stack from `source[slotIdx]` into `target` inventory/chest array (Shift-click).
 * Returns true if at least 1 item moved.
 */
export function quickTransferSlot(
  source: InventorySlot[],
  slotIdx: number,
  target: InventorySlot[],
): boolean {
  const src = source[slotIdx];
  if (!src || src.count <= 0) return false;
  const maxStack = getItemDef(src.id).stackSize;

  let remaining = src.count;

  // Preserve enchanted or damaged single-stack items by placing into an empty slot directly
  const hasMetadata = Boolean(src.enchants && Object.keys(src.enchants).length > 0) || src.durability !== undefined;

  if (!hasMetadata && maxStack > 1) {
    for (let i = 0; i < target.length && remaining > 0; i++) {
      const dst = target[i];
      if (dst && dst.id === src.id && !dst.enchants && dst.durability === undefined && dst.count < maxStack) {
        const move = Math.min(remaining, maxStack - dst.count);
        dst.count += move;
        remaining -= move;
      }
    }
  }

  for (let i = 0; i < target.length && remaining > 0; i++) {
    if (!target[i]) {
      const move = Math.min(remaining, maxStack);
      target[i] = {
        ...src,
        count: move,
        enchants: src.enchants ? { ...src.enchants } : undefined,
      };
      remaining -= move;
    }
  }

  const moved = src.count - remaining;
  if (moved <= 0) return false;
  source[slotIdx] = remaining > 0 ? { ...src, count: remaining } : null;
  return true;
}

export function serializeChests(chests: Map<string, InventorySlot[]>): ChestStorageRecord {
  const out: ChestStorageRecord = {};
  for (const [k, slots] of chests.entries()) {
    out[k] = slots.map((s) =>
      s ? { ...s, enchants: s.enchants ? { ...s.enchants } : undefined } : null,
    );
  }
  return out;
}

export function deserializeChests(record: ChestStorageRecord | undefined): Map<string, InventorySlot[]> {
  const map = new Map<string, InventorySlot[]>();
  if (!record || typeof record !== 'object') return map;
  for (const [k, rawSlots] of Object.entries(record)) {
    if (!Array.isArray(rawSlots)) continue;
    const slots = createEmptyChestSlots();
    for (let i = 0; i < Math.min(CHEST_STORAGE_SIZE, rawSlots.length); i++) {
      const s = rawSlots[i];
      if (s && typeof s.id === 'number' && typeof s.count === 'number' && s.count > 0) {
        slots[i] = {
          id: s.id,
          count: s.count,
          durability: typeof s.durability === 'number' ? s.durability : undefined,
          enchants: s.enchants && typeof s.enchants === 'object' ? { ...s.enchants } : undefined,
        };
      }
    }
    map.set(k, slots);
  }
  return map;
}
