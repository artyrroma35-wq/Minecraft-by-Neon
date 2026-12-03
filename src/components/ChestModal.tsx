import { useState } from 'react';
import { getItemDef } from '../game/blocks';
import { CHEST_STORAGE_SIZE, quickTransferSlot } from '../game/chestStorage';
import { HOTBAR_SIZE, INVENTORY_SIZE, InventorySlot, ItemStack } from '../game/crafting';
import { EnchantmentId } from '../game/enchanting';
import { tEnchant, tItemName } from '../game/i18n';
import { ItemIcon } from './ItemIcon';

interface ChestModalProps {
  chestSlots: InventorySlot[];
  inventory: InventorySlot[];
  onUpdate: (nextChest: InventorySlot[], nextInventory: InventorySlot[]) => void;
  onClose: () => void;
}

function formatSlotTooltip(slot: ItemStack | null): string {
  if (!slot) return 'Пустой слот';
  const def = getItemDef(slot.id);
  const parts = [slot.customName?.trim() || tItemName(slot.id)];
  if (slot.enchants) {
    const ench = Object.entries(slot.enchants)
      .filter(([, lvl]) => typeof lvl === 'number' && lvl > 0)
      .map(([id, lvl]) => `${tEnchant(id as EnchantmentId)} ${lvl}`);
    if (ench.length > 0) parts.push(`(${ench.join(', ')})`);
  }
  if (def.maxDurability && slot.durability !== undefined) {
    parts.push(`[${slot.durability}/${def.maxDurability}]`);
  }
  return parts.join(' ');
}

function cloneSlots(slots: InventorySlot[]): InventorySlot[] {
  return slots.map((s) =>
    s ? { ...s, enchants: s.enchants ? { ...s.enchants } : undefined } : null,
  );
}

export function ChestModal({ chestSlots, inventory, onUpdate, onClose }: ChestModalProps) {
  const [cursorStack, setCursorStack] = useState<ItemStack | null>(null);

  const handleCloseSafe = () => {
    if (cursorStack) {
      const nextInv = cloneSlots(inventory);
      const nextChest = cloneSlots(chestSlots);
      const emptyIdx = nextInv.findIndex((s) => s === null);
      if (emptyIdx >= 0) {
        nextInv[emptyIdx] = cursorStack;
      } else {
        const chestEmpty = nextChest.findIndex((s) => s === null);
        if (chestEmpty >= 0) nextChest[chestEmpty] = cursorStack;
      }
      setCursorStack(null);
      onUpdate(nextChest, nextInv);
    }
    onClose();
  };

  const handleSlotClick = (
    area: 'chest' | 'inv',
    idx: number,
    rightClick: boolean,
    shiftKey: boolean,
  ) => {
    const nextChest = cloneSlots(chestSlots);
    const nextInv = cloneSlots(inventory);
    const source = area === 'chest' ? nextChest : nextInv;
    const target = area === 'chest' ? nextInv : nextChest;
    const slot = source[idx];

    if (shiftKey && !cursorStack && slot) {
      if (quickTransferSlot(source, idx, target)) {
        onUpdate(nextChest, nextInv);
      }
      return;
    }

    if (!cursorStack) {
      if (!slot) return;
      if (rightClick && slot.count > 1) {
        const half = Math.ceil(slot.count / 2);
        setCursorStack({ ...slot, count: half });
        slot.count -= half;
      } else {
        setCursorStack(slot);
        source[idx] = null;
      }
      onUpdate(nextChest, nextInv);
      return;
    }

    if (!slot) {
      if (rightClick) {
        source[idx] = { ...cursorStack, count: 1 };
        setCursorStack(cursorStack.count > 1 ? { ...cursorStack, count: cursorStack.count - 1 } : null);
      } else {
        source[idx] = cursorStack;
        setCursorStack(null);
      }
      onUpdate(nextChest, nextInv);
      return;
    }

    const canStack =
      slot.id === cursorStack.id &&
      !slot.enchants &&
      !cursorStack.enchants &&
      slot.durability === undefined &&
      cursorStack.durability === undefined;

    if (canStack) {
      const maxStack = getItemDef(slot.id).stackSize;
      const move = rightClick ? 1 : Math.min(cursorStack.count, maxStack - slot.count);
      if (move > 0) {
        slot.count += move;
        setCursorStack(cursorStack.count > move ? { ...cursorStack, count: cursorStack.count - move } : null);
        onUpdate(nextChest, nextInv);
      }
    } else {
      source[idx] = cursorStack;
      setCursorStack(slot);
      onUpdate(nextChest, nextInv);
    }
  };

  const handleTakeAll = () => {
    const nextChest = cloneSlots(chestSlots);
    const nextInv = cloneSlots(inventory);
    let movedAny = false;
    for (let i = 0; i < nextChest.length; i++) {
      if (nextChest[i] && quickTransferSlot(nextChest, i, nextInv)) {
        movedAny = true;
      }
    }
    if (movedAny) onUpdate(nextChest, nextInv);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Сундук"
      data-testid="chest-modal"
    >
      <div className="mc-panel w-full max-w-[540px] p-3 sm:p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-pixel text-sm sm:text-base text-[#262626]">Сундук</h2>
            <button
              type="button"
              onClick={handleTakeAll}
              className="mc-btn px-2.5 py-1 font-pixel text-[11px] cursor-pointer"
              data-testid="chest-take-all-btn"
            >
              Забрать всё
            </button>
          </div>
          <button
            type="button"
            onClick={handleCloseSafe}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
            aria-label="Закрыть сундук"
          >
            Готово [E]
          </button>
        </div>

        {cursorStack && (
          <div className="flex items-center gap-2 px-2.5 py-1 bg-[#a8a8a8] border border-[#555] text-xs font-semibold text-[#1f1f1f]">
            <span>В руке:</span>
            <div className="w-6 h-6">
              <ItemIcon
                id={cursorStack.id}
                count={cursorStack.count}
                size={22}
                durability={cursorStack.durability}
                enchanted={Boolean(cursorStack.enchants && Object.keys(cursorStack.enchants).length > 0)}
              />
            </div>
            <span>
              {cursorStack.customName?.trim() || tItemName(cursorStack.id)} × {cursorStack.count}
            </span>
          </div>
        )}

        {/* 27-slot Chest Grid */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="font-pixel text-xs text-[#3b3b3b]">Сундук (27 слотов)</span>
            <span className="text-[10px] text-[#4f4f4f]">Shift+Клик — быстрый перенос</span>
          </div>
          <div className="grid grid-cols-9 gap-1 p-1.5 bg-[#9e9e9e] border-2 border-[#6a6a6a]">
            {Array.from({ length: CHEST_STORAGE_SIZE }, (_, idx) => {
              const slot = chestSlots[idx];
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={(e) => handleSlotClick('chest', idx, false, e.shiftKey)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    handleSlotClick('chest', idx, true, e.shiftKey);
                  }}
                  title={formatSlotTooltip(slot)}
                  aria-label={`Chest slot ${idx + 1}: ${formatSlotTooltip(slot)}`}
                  data-testid={`chest-slot-${idx}`}
                  className="mc-slot aspect-square flex items-center justify-center cursor-pointer"
                >
                  {slot && (
                    <ItemIcon
                      id={slot.id}
                      count={slot.count}
                      size={28}
                      durability={slot.durability}
                      enchanted={Boolean(slot.enchants && Object.keys(slot.enchants).length > 0)}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Player Backpack + Hotbar */}
        <div className="flex flex-col gap-1.5">
          <span className="font-pixel text-xs text-[#3b3b3b]">Рюкзак</span>
          <div className="grid grid-cols-9 gap-1">
            {Array.from({ length: INVENTORY_SIZE - HOTBAR_SIZE }, (_, i) => {
              const idx = i + HOTBAR_SIZE;
              const slot = inventory[idx];
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={(e) => handleSlotClick('inv', idx, false, e.shiftKey)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    handleSlotClick('inv', idx, true, e.shiftKey);
                  }}
                  title={formatSlotTooltip(slot)}
                  className="mc-slot aspect-square flex items-center justify-center cursor-pointer"
                >
                  {slot && (
                    <ItemIcon
                      id={slot.id}
                      count={slot.count}
                      size={26}
                      durability={slot.durability}
                      enchanted={Boolean(slot.enchants && Object.keys(slot.enchants).length > 0)}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <span className="font-pixel text-xs text-[#3b3b3b] mt-1">Панель (1–9)</span>
          <div className="grid grid-cols-9 gap-1">
            {Array.from({ length: HOTBAR_SIZE }, (_, idx) => {
              const slot = inventory[idx];
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={(e) => handleSlotClick('inv', idx, false, e.shiftKey)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    handleSlotClick('inv', idx, true, e.shiftKey);
                  }}
                  title={formatSlotTooltip(slot)}
                  className="mc-slot aspect-square flex items-center justify-center cursor-pointer"
                >
                  {slot && (
                    <ItemIcon
                      id={slot.id}
                      count={slot.count}
                      size={26}
                      durability={slot.durability}
                      enchanted={Boolean(slot.enchants && Object.keys(slot.enchants).length > 0)}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
