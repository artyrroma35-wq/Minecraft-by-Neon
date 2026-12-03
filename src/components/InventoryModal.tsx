import { useMemo, useState } from 'react';
import {
  ARMOR_SLOTS,
  ArmorLoadout,
  ArmorSlot,
  canEquipInArmorSlot,
  computeArmorTotals,
  equipArmorPiece,
  getArmorStats,
  MAX_ARMOR_DEFENSE,
  MAX_ARMOR_TOUGHNESS,
} from '../game/armor';
import { BlockId, CREATIVE_CATALOG, getItemDef, ItemCategory } from '../game/blocks';
import {
  addItemToInventory,
  canQuickCraft,
  CraftingRecipe,
  findMatchingRecipe,
  getRecipeIngredients,
  HOTBAR_SIZE,
  INVENTORY_SIZE,
  InventorySlot,
  ItemStack,
  quickCraftRecipe,
  RECIPES,
} from '../game/crafting';
import { tItemName } from '../game/i18n';
import {
  computeMaxCraftableBatches,
  describeInventoryStack,
  quickCraftMaxRecipe,
  sortAndConsolidateBackpack,
} from '../game/inventorySort';
import { GameMode } from '../engine/MinecraftEngine';
import { ItemIcon } from './ItemIcon';

interface InventoryModalProps {
  mode: GameMode;
  inventory: InventorySlot[];
  offhandSlot: InventorySlot;
  armor: ArmorLoadout;
  usingCraftingTable: boolean;
  onUpdateInventory: (next: InventorySlot[]) => void;
  onUpdateOffhand: (next: InventorySlot) => void;
  onUpdateArmor: (next: ArmorLoadout) => void;
  onGiveCreativeItem: (id: BlockId) => void;
  onClose: () => void;
}

const CATEGORIES: { id: 'all' | ItemCategory; label: string }[] = [
  { id: 'all', label: 'Всё' },
  { id: 'building', label: 'Стройка' },
  { id: 'nature', label: 'Природа' },
  { id: 'ores', label: 'Руды' },
  { id: 'functional', label: 'Механизмы' },
  { id: 'tools', label: 'Инструменты' },
  { id: 'armor', label: 'Броня' },
  { id: 'materials', label: 'Предметы' },
];

const ARMOR_SLOT_META: Record<ArmorSlot, { label: string; short: string }> = {
  helmet: { label: 'Шлем', short: 'Ш' },
  chestplate: { label: 'Кираса', short: 'К' },
  leggings: { label: 'Поножи', short: 'П' },
  boots: { label: 'Ботинки', short: 'Б' },
};

function getStackLabel(stack: ItemStack): string {
  return stack.customName?.trim() || tItemName(stack.id);
}

function ArmorSlotPlaceholder({ slot }: { slot: ArmorSlot }) {
  return (
    <svg viewBox="0 0 16 16" className="w-6 h-6 opacity-35 text-[#222]" fill="currentColor" aria-hidden="true">
      {slot === 'helmet' && (
        <path d="M5 3h6v1h2v7h-3V7H6v4H3V4h2V3z" />
      )}
      {slot === 'chestplate' && (
        <path d="M2 2h4v2h4V2h4v5h-2v7H4V7H2V2z" />
      )}
      {slot === 'leggings' && (
        <path d="M3 2h10v12H9V7H7v7H3V2z" />
      )}
      {slot === 'boots' && (
        <path d="M3 6h4v4h1v4H2v-4h1V6zm6 0h4v4h1v4H8v-4h1V6z" />
      )}
    </svg>
  );
}

export function InventoryModal({
  mode,
  inventory,
  offhandSlot,
  armor,
  usingCraftingTable,
  onUpdateInventory,
  onUpdateOffhand,
  onUpdateArmor,
  onGiveCreativeItem,
  onClose,
}: InventoryModalProps) {
  const [tab, setTab] = useState<'craft' | 'creative'>(mode === 'creative' ? 'creative' : 'craft');
  const [category, setCategory] = useState<'all' | ItemCategory>('all');
  const [recipeQuery, setRecipeQuery] = useState('');
  const [creativeQuery, setCreativeQuery] = useState('');
  const [cursorStack, setCursorStack] = useState<ItemStack | null>(null);
  const [hoveredStack, setHoveredStack] = useState<ItemStack | null>(null);
  const [expandTo3x3, setExpandTo3x3] = useState(usingCraftingTable);

  const armorTotals = useMemo(() => computeArmorTotals(armor), [armor]);

  const hasTableAccess =
    usingCraftingTable || inventory.some((s) => s?.id === BlockId.CraftingTable);

  const gridSize: 2 | 3 = usingCraftingTable || (expandTo3x3 && hasTableAccess) ? 3 : 2;
  const [craftGrid, setCraftGrid] = useState<(ItemStack | null)[]>(() =>
    new Array(9).fill(null),
  );

  const activeCraftGrid = useMemo(
    () => craftGrid.slice(0, gridSize * gridSize),
    [craftGrid, gridSize],
  );

  const matchedRecipe = useMemo(
    () => findMatchingRecipe(activeCraftGrid.map((s) => (s ? s.id : null)), gridSize),
    [activeCraftGrid, gridSize],
  );

  const sortedRecipes = useMemo(() => {
    const q = recipeQuery.trim().toLowerCase();
    const filtered = q
      ? RECIPES.filter((r) => {
          const outRu = tItemName(r.output.id).toLowerCase();
          const outEn = getItemDef(r.output.id).name.toLowerCase();
          return outRu.includes(q) || outEn.includes(q) || r.name.toLowerCase().includes(q);
        })
      : [...RECIPES];
    return filtered.sort((a, b) => {
      const ca = canQuickCraft(inventory, a, hasTableAccess) ? 0 : 1;
      const cb = canQuickCraft(inventory, b, hasTableAccess) ? 0 : 1;
      return ca - cb;
    });
  }, [inventory, hasTableAccess, recipeQuery]);

  const craftableCount = useMemo(
    () => RECIPES.filter((r) => canQuickCraft(inventory, r, hasTableAccess)).length,
    [inventory, hasTableAccess],
  );

  const filteredCatalog = useMemo(() => {
    const base =
      category === 'all'
        ? CREATIVE_CATALOG
        : CREATIVE_CATALOG.filter((id) => getItemDef(id).category === category);
    const q = creativeQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (id) => tItemName(id).toLowerCase().includes(q) || getItemDef(id).name.toLowerCase().includes(q),
    );
  }, [category, creativeQuery]);

  const cloneInv = (): InventorySlot[] =>
    inventory.map((s) => (s ? { ...s, enchants: s.enchants ? { ...s.enchants } : undefined } : null));

  const handleCloseSafe = () => {
    const next = cloneInv();
    if (cursorStack) {
      addItemToInventory(next, cursorStack.id, cursorStack.count);
      setCursorStack(null);
    }
    for (const s of craftGrid) {
      if (s) addItemToInventory(next, s.id, s.count);
    }
    onUpdateInventory(next);
    onClose();
  };

  const handleArmorSlotClick = (slotKey: ArmorSlot, rightClick: boolean) => {
    const equippedId = armor[slotKey];

    if (!cursorStack) {
      if (equippedId === null) return;
      if (rightClick) {
        const nextInv = cloneInv();
        const moved = addItemToInventory(nextInv, equippedId, 1);
        if (moved > 0) {
          onUpdateArmor({ ...armor, [slotKey]: null });
          onUpdateInventory(nextInv);
        }
      } else {
        setCursorStack({ id: equippedId, count: 1 });
        onUpdateArmor({ ...armor, [slotKey]: null });
      }
      return;
    }

    if (!canEquipInArmorSlot(cursorStack.id, slotKey)) {
      return;
    }

    const nextArmor: ArmorLoadout = { ...armor, [slotKey]: cursorStack.id };
    onUpdateArmor(nextArmor);

    if (equippedId !== null) {
      if (cursorStack.count > 1) {
        const nextInv = cloneInv();
        addItemToInventory(nextInv, equippedId, 1);
        onUpdateInventory(nextInv);
        setCursorStack({ id: cursorStack.id, count: cursorStack.count - 1 });
      } else {
        setCursorStack({ id: equippedId, count: 1 });
      }
    } else {
      setCursorStack(
        cursorStack.count > 1 ? { id: cursorStack.id, count: cursorStack.count - 1 } : null,
      );
    }
  };

  const handleOffhandSlotClick = (rightClick: boolean) => {
    if (!cursorStack) {
      if (!offhandSlot) return;
      if (rightClick && offhandSlot.count > 1) {
        const half = Math.ceil(offhandSlot.count / 2);
        setCursorStack({ ...offhandSlot, count: half });
        onUpdateOffhand({ ...offhandSlot, count: offhandSlot.count - half });
      } else {
        setCursorStack(offhandSlot);
        onUpdateOffhand(null);
      }
      return;
    }

    if (!offhandSlot) {
      if (rightClick) {
        onUpdateOffhand({ ...cursorStack, count: 1 });
        setCursorStack(cursorStack.count > 1 ? { ...cursorStack, count: cursorStack.count - 1 } : null);
      } else {
        onUpdateOffhand(cursorStack);
        setCursorStack(null);
      }
      return;
    }

    const canMerge =
      offhandSlot.id === cursorStack.id &&
      !offhandSlot.enchants &&
      !cursorStack.enchants &&
      !offhandSlot.customName &&
      !cursorStack.customName &&
      offhandSlot.durability === undefined &&
      cursorStack.durability === undefined;

    if (canMerge) {
      const maxStack = getItemDef(offhandSlot.id).stackSize;
      const move = rightClick ? 1 : Math.min(cursorStack.count, maxStack - offhandSlot.count);
      if (move > 0) {
        onUpdateOffhand({ ...offhandSlot, count: offhandSlot.count + move });
        setCursorStack(cursorStack.count > move ? { ...cursorStack, count: cursorStack.count - move } : null);
      }
    } else {
      const prev = offhandSlot;
      onUpdateOffhand(cursorStack);
      setCursorStack(prev);
    }
  };

  const handleInventorySlotClick = (idx: number, rightClick: boolean, shiftKey = false) => {
    const next = cloneInv();
    const slot = next[idx];

    if (!cursorStack && slot && (shiftKey || rightClick) && getArmorStats(slot.id)) {
      const res = equipArmorPiece(armor, slot.id);
      if (res) {
        onUpdateArmor(res.nextLoadout);
        next[idx] = res.previousId !== null ? { id: res.previousId, count: 1 } : null;
        onUpdateInventory(next);
        return;
      }
    }

    if (!cursorStack) {
      if (!slot) return;
      if (rightClick && slot.count > 1) {
        const half = Math.ceil(slot.count / 2);
        setCursorStack({ id: slot.id, count: half });
        slot.count -= half;
      } else {
        setCursorStack(slot);
        next[idx] = null;
      }
      onUpdateInventory(next);
      return;
    }

    if (!slot) {
      if (rightClick) {
        next[idx] = { id: cursorStack.id, count: 1 };
        setCursorStack(cursorStack.count > 1 ? { id: cursorStack.id, count: cursorStack.count - 1 } : null);
      } else {
        next[idx] = cursorStack;
        setCursorStack(null);
      }
      onUpdateInventory(next);
      return;
    }

    const canMergeStacks =
      slot.id === cursorStack.id &&
      !slot.enchants &&
      !cursorStack.enchants &&
      slot.durability === undefined &&
      cursorStack.durability === undefined;

    if (canMergeStacks) {
      const maxStack = getItemDef(slot.id).stackSize;
      const move = rightClick ? 1 : Math.min(cursorStack.count, maxStack - slot.count);
      if (move > 0) {
        slot.count += move;
        setCursorStack(cursorStack.count > move ? { id: cursorStack.id, count: cursorStack.count - move } : null);
        onUpdateInventory(next);
      }
    } else {
      next[idx] = cursorStack;
      setCursorStack(slot);
      onUpdateInventory(next);
    }
  };

  const handleCraftSlotClick = (idx: number, rightClick: boolean) => {
    const nextGrid = craftGrid.map((s) => (s ? { ...s } : null));
    const slot = nextGrid[idx];

    if (!cursorStack) {
      if (!slot) return;
      setCursorStack(slot);
      nextGrid[idx] = null;
      setCraftGrid(nextGrid);
      return;
    }

    if (!slot) {
      if (rightClick) {
        nextGrid[idx] = { id: cursorStack.id, count: 1 };
        setCursorStack(cursorStack.count > 1 ? { id: cursorStack.id, count: cursorStack.count - 1 } : null);
      } else {
        nextGrid[idx] = cursorStack;
        setCursorStack(null);
      }
      setCraftGrid(nextGrid);
      return;
    }

    if (slot.id === cursorStack.id) {
      const maxStack = getItemDef(slot.id).stackSize;
      const move = rightClick ? 1 : Math.min(cursorStack.count, maxStack - slot.count);
      if (move > 0) {
        slot.count += move;
        setCursorStack(cursorStack.count > move ? { id: cursorStack.id, count: cursorStack.count - move } : null);
        setCraftGrid(nextGrid);
      }
    } else {
      nextGrid[idx] = cursorStack;
      setCursorStack(slot);
      setCraftGrid(nextGrid);
    }
  };

  const handleTakeCraftOutput = () => {
    if (!matchedRecipe) return;
    const nextInv = cloneInv();
    addItemToInventory(nextInv, matchedRecipe.output.id, matchedRecipe.output.count);

    const nextGrid = craftGrid.map((s) => {
      if (!s) return null;
      return s.count > 1 ? { id: s.id, count: s.count - 1 } : null;
    });

    setCraftGrid(nextGrid);
    onUpdateInventory(nextInv);
  };

  const handleQuickCraft = (recipe: CraftingRecipe) => {
    const nextInv = cloneInv();
    if (quickCraftRecipe(nextInv, recipe, hasTableAccess)) {
      onUpdateInventory(nextInv);
    }
  };

  const handleQuickCraftMax = (recipe: CraftingRecipe) => {
    const nextInv = cloneInv();
    if (quickCraftMaxRecipe(nextInv, recipe, hasTableAccess) > 0) {
      onUpdateInventory(nextInv);
    }
  };

  const handleSortBackpack = () => {
    const sorted = sortAndConsolidateBackpack(inventory);
    onUpdateInventory(sorted);
  };

  const inspectedStack = cursorStack ?? hoveredStack;
  const inspectedInfo = useMemo(() => describeInventoryStack(inspectedStack), [inspectedStack]);

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Инвентарь и крафт"
      data-testid="inventory-modal"
    >
      <div className="mc-panel w-full max-w-[790px] p-3 sm:p-5 flex flex-col gap-3 sm:gap-4 max-h-[92vh] overflow-y-auto">
        {/* Header Row */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-pixel text-sm sm:text-lg text-[#262626]">
              {gridSize === 3 ? 'Верстак (3×3)' : 'Инвентарь и крафт'}
            </h2>
            {!usingCraftingTable && hasTableAccess && tab === 'craft' && (
              <button
                type="button"
                onClick={() => setExpandTo3x3((v) => !v)}
                className="mc-btn px-2.5 py-1.5 font-pixel text-[11px] sm:text-xs cursor-pointer whitespace-nowrap"
              >
                {gridSize === 3 ? 'Сетка 2×2' : 'Открыть 3×3'}
              </button>
            )}
            {mode === 'creative' && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTab('creative')}
                  className={`px-2.5 py-1.5 font-pixel text-[11px] sm:text-xs cursor-pointer ${
                    tab === 'creative' ? 'mc-btn-primary' : 'mc-btn'
                  }`}
                >
                  Каталог блоков
                </button>
                <button
                  type="button"
                  onClick={() => setTab('craft')}
                  className={`px-2.5 py-1.5 font-pixel text-[11px] sm:text-xs cursor-pointer ${
                    tab === 'craft' ? 'mc-btn-primary' : 'mc-btn'
                  }`}
                >
                  Крафт
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleCloseSafe}
            className="mc-btn px-3 py-2 font-pixel text-xs cursor-pointer whitespace-nowrap shrink-0"
            aria-label="Закрыть инвентарь"
          >
            Готово [E]
          </button>
        </div>

        {/* Held cursor stack indicator */}
        {cursorStack && (
          <div className="flex items-center gap-2 px-3 py-1.5 bg-[#a8a8a8] border border-[#555] text-xs font-semibold text-[#1f1f1f]">
            <span>В руке:</span>
            <div className="w-6 h-6">
              <ItemIcon id={cursorStack.id} count={cursorStack.count} size={22} />
            </div>
            <span>
              {getStackLabel(cursorStack)} × {cursorStack.count}
            </span>
            <span className="text-[#444] ml-auto hidden sm:inline">Нажмите на слот, чтобы положить</span>
          </div>
        )}

        {/* Armor Loadout Strip */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-[#b3b3b3] border-2 border-[#757575]"
          data-testid="armor-equipment-panel"
        >
          <div className="flex items-center gap-2">
            <span className="font-pixel text-[11px] sm:text-xs text-[#262626] mr-1">
              Броня
            </span>
            {ARMOR_SLOTS.map((slotKey) => {
              const equippedId = armor[slotKey];
              const meta = ARMOR_SLOT_META[slotKey];
              const acceptsCursor = cursorStack ? canEquipInArmorSlot(cursorStack.id, slotKey) : false;
              const stats = getArmorStats(equippedId);
              const title = equippedId
                ? `${tItemName(equippedId)} (+${stats?.defense ?? 0} Защ.${stats?.toughness ? `, +${stats.toughness} Твёрд.` : ''}) · Нажмите чтобы снять`
                : `Пустой слот (${meta.label}) · Shift/ПКМ по броне в рюкзаке`;

              return (
                <button
                  key={slotKey}
                  type="button"
                  onClick={() => handleArmorSlotClick(slotKey, false)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    handleArmorSlotClick(slotKey, true);
                  }}
                  title={title}
                  aria-label={`Слот ${meta.label}${equippedId ? `: ${tItemName(equippedId)}` : ': Пусто'}`}
                  data-testid={`armor-slot-${slotKey}`}
                  className={`mc-slot relative w-11 h-11 flex items-center justify-center cursor-pointer ${
                    acceptsCursor ? 'ring-2 ring-[#2f80ed]' : ''
                  }`}
                >
                  {equippedId !== null ? (
                    <ItemIcon id={equippedId} count={1} size={30} showCount={false} />
                  ) : (
                    <ArmorSlotPlaceholder slot={slotKey} />
                  )}
                  <span className="absolute -bottom-0.5 right-0.5 font-pixel text-[8px] leading-none text-[#2b2b2b] opacity-80 pointer-events-none">
                    {meta.short}
                  </span>
                </button>
              );
            })}

            <div className="w-px h-8 bg-[#757575] mx-1" aria-hidden="true" />
            <span className="font-pixel text-[11px] sm:text-xs text-[#262626]">Лев. рука</span>
            <button
              type="button"
              onClick={() => handleOffhandSlotClick(false)}
              onContextMenu={(e) => {
                e.preventDefault();
                handleOffhandSlotClick(true);
              }}
              title={
                offhandSlot
                  ? `Левая рука: ${getStackLabel(offhandSlot)} · Клавиша [F] меняет руки`
                  : 'Слот левой руки · Положите Щит, Тотем бессмертия или Факел [F]'
              }
              aria-label={`Слот левой руки${offhandSlot ? `: ${getStackLabel(offhandSlot)}` : ': Пусто'}`}
              data-testid="offhand-slot-modal"
              className="mc-slot relative w-11 h-11 flex items-center justify-center cursor-pointer"
            >
              {offhandSlot ? (
                <ItemIcon
                  id={offhandSlot.id}
                  count={offhandSlot.count}
                  size={30}
                  durability={offhandSlot.durability}
                  enchanted={Boolean(offhandSlot.enchants && Object.keys(offhandSlot.enchants).length > 0)}
                />
              ) : (
                <svg viewBox="0 0 16 16" className="w-5 h-5 opacity-35 text-[#222]" fill="currentColor" aria-hidden="true">
                  <path d="M3 2h10v6c0 3.2-2.2 5.3-5 6-2.8-.7-5-2.8-5-6V2z" />
                </svg>
              )}
              <span className="absolute -bottom-0.5 right-0.5 font-pixel text-[8px] leading-none text-[#2b2b2b] opacity-80 pointer-events-none">
                F
              </span>
            </button>
          </div>

          <div className="flex items-center gap-3 text-[11px] sm:text-xs font-pixel text-[#262626]">
            <div className="flex flex-col leading-tight">
              <span className="text-[10px] text-[#454545]">Защита</span>
              <span className="font-mono-num text-[#1b3a5c]" data-testid="armor-defense-value">
                {armorTotals.defense}/{MAX_ARMOR_DEFENSE}
              </span>
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-[10px] text-[#454545]">Твёрдость</span>
              <span className="font-mono-num text-[#0e647a]" data-testid="armor-toughness-value">
                {armorTotals.toughness}/{MAX_ARMOR_TOUGHNESS}
              </span>
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-[10px] text-[#454545]">Сниж. урона</span>
              <span className="font-mono-num text-[#2a6b24]" data-testid="armor-reduction-value">
                {armorTotals.reductionPct > 0 ? `-${armorTotals.reductionPct}%` : '0%'}
              </span>
            </div>
          </div>
        </div>

        {tab === 'creative' && mode === 'creative' ? (
          /* Creative Mode Full Block & Tool Catalog */
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={`px-2.5 py-1.5 font-pixel text-[11px] sm:text-xs cursor-pointer whitespace-nowrap ${
                    category === c.id ? 'mc-btn-primary' : 'mc-btn'
                  }`}
                >
                  {c.label}
                </button>
              ))}
              <input
                type="text"
                value={creativeQuery}
                onChange={(e) => setCreativeQuery(e.target.value)}
                placeholder="Поиск предмета..."
                className="ml-auto px-2.5 py-1 bg-[#26262b] text-white border-2 border-[#555] text-xs outline-none focus:border-[#4c8c38] w-44"
              />
            </div>

            <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5 p-2 bg-[#9e9e9e] border-2 border-[#555] max-h-[340px] overflow-y-auto">
              {filteredCatalog.map((id) => {
                const ruName = tItemName(id);
                const armorStats = getArmorStats(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      if (armorStats) {
                        const res = equipArmorPiece(armor, id);
                        if (res) onUpdateArmor(res.nextLoadout);
                      } else {
                        onGiveCreativeItem(id);
                      }
                    }}
                    title={
                      armorStats
                        ? `Надеть: ${ruName} (+${armorStats.defense} Защ.${armorStats.toughness ? `, +${armorStats.toughness} Твёрд.` : ''})`
                        : `Взять: ${ruName}`
                    }
                    aria-label={ruName}
                    className="mc-slot aspect-square flex items-center justify-center cursor-pointer"
                  >
                    <ItemIcon id={id} count={1} size={30} showCount={false} />
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          /* Crafting Area + Searchable Clickable Recipe Book */
          <div className="grid grid-cols-1 md:grid-cols-[1fr_290px] gap-4">
            {/* Left: Manual Crafting Grid + Output */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-center gap-4 p-3 bg-[#b3b3b3] border-2 border-[#757575]">
                <div
                  className="grid gap-1"
                  style={{ gridTemplateColumns: `repeat(${gridSize}, 44px)` }}
                  aria-label="Сетка крафта"
                >
                  {activeCraftGrid.map((slot, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleCraftSlotClick(idx, false)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        handleCraftSlotClick(idx, true);
                      }}
                      title={slot ? getStackLabel(slot) : 'Пустой слот крафта'}
                      aria-label={`Слот крафта ${idx + 1}${slot ? `: ${getStackLabel(slot)}` : ''}`}
                      className="mc-slot w-11 h-11 flex items-center justify-center cursor-pointer"
                    >
                      {slot && <ItemIcon id={slot.id} count={slot.count} size={30} />}
                    </button>
                  ))}
                </div>

                <span className="font-pixel text-2xl text-[#454545]" aria-hidden="true">
                  →
                </span>

                <button
                  type="button"
                  onClick={handleTakeCraftOutput}
                  disabled={!matchedRecipe}
                  title={matchedRecipe ? `Создать: ${tItemName(matchedRecipe.output.id)}` : 'Нет рецепта'}
                  aria-label={
                    matchedRecipe
                      ? `Создать ${matchedRecipe.output.count} ${tItemName(matchedRecipe.output.id)}`
                      : 'Результат крафта пуст'
                  }
                  className={`mc-slot w-14 h-14 flex items-center justify-center ${
                    matchedRecipe ? 'cursor-pointer ring-2 ring-[#4c8c38]' : 'opacity-70 cursor-default'
                  }`}
                >
                  {matchedRecipe && (
                    <ItemIcon
                      id={matchedRecipe.output.id}
                      count={matchedRecipe.output.count}
                      size={36}
                    />
                  )}
                </button>
              </div>

              {/* Live Item Tooltip / Inspector Strip */}
              <div
                className="min-h-[38px] px-2.5 py-1.5 bg-[#20242c] border-2 border-[#4b5563] text-white flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px]"
                data-testid="inventory-item-inspector"
              >
                {inspectedInfo ? (
                  <>
                    <span className="font-pixel text-[#fef08a]">{inspectedInfo.title}</span>
                    <span className="text-[10px] text-white/60">({inspectedInfo.categoryLabel})</span>
                    {inspectedInfo.stats.map((st) => (
                      <span key={st} className="font-mono-num text-[10px] text-[#86efac]">
                        {st}
                      </span>
                    ))}
                    {inspectedInfo.durabilityText && (
                      <span
                        className={`font-mono-num text-[10px] ${
                          (inspectedInfo.durabilityPct ?? 100) <= 25 ? 'text-[#fca5a5]' : 'text-[#93c5fd]'
                        }`}
                      >
                        {inspectedInfo.durabilityText}
                      </span>
                    )}
                    {inspectedInfo.enchants.map((en) => (
                      <span key={en} className="font-mono-num text-[10px] text-[#d8b4fe]">
                        ✦ {en}
                      </span>
                    ))}
                  </>
                ) : (
                  <span className="text-[10px] text-white/55">
                    Наведите на слот для характеристик · Shift/ПКМ по броне — надеть
                  </span>
                )}
              </div>

              {/* Main 27-slot Inventory + 9-slot Hotbar */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-pixel text-xs text-[#3b3b3b]">Рюкзак</span>
                  <button
                    type="button"
                    data-testid="sort-backpack-btn"
                    onClick={handleSortBackpack}
                    className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer whitespace-nowrap"
                    title="Объединить стаки и упорядочить рюкзак по категориям (панель 1–9 не затрагивается)"
                  >
                    Сортировать
                  </button>
                </div>
                <div className="grid grid-cols-9 gap-1">
                  {Array.from({ length: INVENTORY_SIZE - HOTBAR_SIZE }, (_, i) => {
                    const idx = i + HOTBAR_SIZE;
                    const slot = inventory[idx];
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={(e) => handleInventorySlotClick(idx, false, e.shiftKey)}
                        onMouseEnter={() => setHoveredStack(slot ?? null)}
                        onFocus={() => setHoveredStack(slot ?? null)}
                        onMouseLeave={() => setHoveredStack(null)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          handleInventorySlotClick(idx, true, e.shiftKey);
                        }}
                        title={slot ? `${getStackLabel(slot)} × ${slot.count}` : 'Пусто'}
                        aria-label={`Слот рюкзака ${i + 1}${slot ? `: ${getStackLabel(slot)} (${slot.count})` : ': Пусто'}`}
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

                <span className="font-pixel text-xs text-[#3b3b3b] mt-1">Панель (1–9)</span>
                <div className="grid grid-cols-9 gap-1">
                  {Array.from({ length: HOTBAR_SIZE }, (_, idx) => {
                    const slot = inventory[idx];
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={(e) => handleInventorySlotClick(idx, false, e.shiftKey)}
                        onMouseEnter={() => setHoveredStack(slot ?? null)}
                        onFocus={() => setHoveredStack(slot ?? null)}
                        onMouseLeave={() => setHoveredStack(null)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          handleInventorySlotClick(idx, true, e.shiftKey);
                        }}
                        title={slot ? `${getStackLabel(slot)} × ${slot.count}` : 'Пусто'}
                        aria-label={`Слот панели ${idx + 1}${slot ? `: ${getStackLabel(slot)} (${slot.count})` : ': Пусто'}`}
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
            </div>

            {/* Right: Searchable Clickable Recipe Book */}
            <div
              className="flex flex-col gap-2 bg-[#b0b0b0] border-2 border-[#6a6a6a] p-2.5 max-h-[380px]"
              data-testid="recipe-book"
            >
              <div className="flex items-center justify-between">
                <span className="font-pixel text-xs text-[#262626]">
                  Книга рецептов ({craftableCount})
                </span>
                <span className="text-[10px] font-medium text-[#4a4a4a]">
                  {hasTableAccess ? 'Верстак 3×3' : 'В руках 2×2'}
                </span>
              </div>

              <input
                type="text"
                value={recipeQuery}
                onChange={(e) => setRecipeQuery(e.target.value)}
                placeholder="Поиск рецепта..."
                data-testid="recipe-search-input"
                className="w-full px-2 py-1 bg-[#26262b] text-white border border-[#555] text-xs outline-none focus:border-[#4c8c38]"
              />

              <div className="flex flex-col gap-1.5 overflow-y-auto pr-0.5 flex-1">
                {sortedRecipes.map((recipe) => {
                  const craftable = canQuickCraft(inventory, recipe, hasTableAccess);
                  const maxBatches = craftable
                    ? computeMaxCraftableBatches(inventory, recipe, hasTableAccess)
                    : 0;
                  const maxProduced = maxBatches * recipe.output.count;
                  const reqs = Array.from(getRecipeIngredients(recipe).entries());
                  const reqText = reqs
                    .map(([id, cnt]) => `${cnt}× ${tItemName(id)}`)
                    .join(' + ');
                  const outName = tItemName(recipe.output.id);

                  return (
                    <div
                      key={recipe.id}
                      className={`flex items-stretch gap-1 border-2 transition-colors ${
                        craftable
                          ? 'bg-[#d8e6d2] border-[#3d702c] text-[#1d2b18]'
                          : 'bg-[#9a9a9a] border-[#666666] opacity-70 text-[#3b3b3b]'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!craftable}
                        onClick={() => handleQuickCraft(recipe)}
                        aria-label={`Скрафтить ${outName}`}
                        title={craftable ? `Нажмите, чтобы быстро скрафтить: ${outName}` : `Нужно: ${reqText}`}
                        className={`flex-1 min-w-0 flex items-center gap-2 p-1.5 text-left ${
                          craftable ? 'hover:bg-[#c4deb9] cursor-pointer' : 'cursor-not-allowed'
                        }`}
                      >
                        <div className="w-8 h-8 shrink-0 mc-slot flex items-center justify-center">
                          <ItemIcon id={recipe.output.id} count={recipe.output.count} size={24} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-pixel text-[11px] truncate">{outName}</div>
                          <div className="text-[10px] truncate opacity-85">{reqText}</div>
                        </div>
                      </button>
                      {craftable && maxBatches > 1 && (
                        <button
                          type="button"
                          onClick={() => handleQuickCraftMax(recipe)}
                          data-testid={`quick-craft-max-${recipe.id}`}
                          aria-label={`Скрафтить максимум ${outName} (${maxProduced} шт.)`}
                          title={`Скрафтить сразу ${maxProduced} шт.`}
                          className="px-2 font-pixel text-[10px] bg-[#3d702c] hover:bg-[#2f5a21] text-white cursor-pointer shrink-0 border-l-2 border-[#2a4f1e]"
                        >
                          ×{maxProduced}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
