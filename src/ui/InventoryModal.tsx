import React, { useState } from 'react';
import { ArrowUpDown, Hammer, Package, X } from 'lucide-react';
import { ALL_ITEMS, BlockId, getBlockDef } from '../core/blocks';
import {
  canCraftRecipe,
  CRAFT_RECIPES,
  HOTBAR_SIZE,
  type CraftCategory,
} from '../core/crafting';
import { getItemSvgIcon } from '../engine/textures/pbrAtlas';
import type { HudSnapshot, VNeonEngine } from '../engine/VNeonEngine';

interface InventoryModalProps {
  snap: HudSnapshot;
  engineRef: React.RefObject<VNeonEngine | null>;
  onClose: () => void;
}

const CATEGORIES: { id: CraftCategory; label: string }[] = [
  { id: 'vneon', label: 'vNeon Кристалл' },
  { id: 'combat', label: 'Бой и Еда' },
  { id: 'tools', label: 'Инструменты' },
  { id: 'building', label: 'Стройка' },
];

export const InventoryModal: React.FC<InventoryModalProps> = ({
  snap,
  engineRef,
  onClose,
}) => {
  const [tab, setTab] = useState<'craft' | 'catalog'>('craft');
  const [category, setCategory] = useState<CraftCategory>('vneon');
  const [pickedSlot, setPickedSlot] = useState<number | null>(null);

  const handleSlotClick = (idx: number) => {
    if (pickedSlot === null) {
      if (snap.inventory[idx]) setPickedSlot(idx);
      return;
    }
    if (pickedSlot !== idx) {
      engineRef.current?.swapInventorySlots(pickedSlot, idx);
    }
    setPickedSlot(null);
  };

  const recipes = CRAFT_RECIPES.filter((r) => r.category === category);
  const catalogItems = ALL_ITEMS.filter((b) => b.id !== BlockId.Air && b.id !== BlockId.Bedrock);

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="obsidian-panel-solid flex max-h-[88vh] w-full max-w-[920px] flex-col rounded-sm">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <h2 className="font-display text-lg font-bold tracking-wider text-white uppercase">
              Инвентарь и Верстак vNeon
            </h2>
            <div className="flex overflow-hidden rounded-sm border border-slate-700 bg-slate-900">
              <button
                type="button"
                onClick={() => setTab('craft')}
                className={`flex cursor-pointer items-center gap-1.5 px-3 py-1 text-xs font-semibold ${
                  tab === 'craft' ? 'bg-cyan-500 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Hammer className="h-3.5 w-3.5" />
                Крафт (27)
              </button>
              <button
                type="button"
                onClick={() => setTab('catalog')}
                className={`flex cursor-pointer items-center gap-1.5 px-3 py-1 text-xs font-semibold ${
                  tab === 'catalog' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Package className="h-3.5 w-3.5" />
                Каталог предметов
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => engineRef.current?.sortPlayerBackpack()}
              className="bevel-btn flex cursor-pointer items-center gap-1.5 rounded-sm px-3 py-1.5 text-xs font-semibold text-cyan-200"
            >
              <ArrowUpDown className="h-3.5 w-3.5" />
              Сортировать рюкзак
            </button>
            <button
              type="button"
              onClick={onClose}
              className="bevel-btn flex h-8 w-8 cursor-pointer items-center justify-center rounded-sm text-slate-300 hover:text-white"
              aria-label="Закрыть"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid grid-cols-1 gap-5 overflow-y-auto p-5 lg:grid-cols-[1.15fr_1fr]">
          {/* Left: 36-Slot Inventory (27 Backpack + 9 Hotbar) */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-semibold tracking-wider uppercase">Рюкзак (27 слотов)</span>
              <span>
                {pickedSlot !== null
                  ? 'Выберите слот назначения для обмена'
                  : 'Нажмите на два слота, чтобы поменять местами'}
              </span>
            </div>

            <div className="grid grid-cols-9 gap-1.5">
              {snap.inventory.slice(HOTBAR_SIZE).map((slot, i) => {
                const idx = HOTBAR_SIZE + i;
                const picked = pickedSlot === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSlotClick(idx)}
                    title={slot ? getBlockDef(slot.id).nameRu : 'Пустой слот'}
                    className={`relative flex aspect-square cursor-pointer items-center justify-center rounded-xs border transition-colors ${
                      picked
                        ? 'border-amber-400 bg-amber-500/20'
                        : 'border-slate-700/80 bg-slate-900/90 hover:border-cyan-400'
                    }`}
                  >
                    {slot && (
                      <>
                        <img src={getItemSvgIcon(slot.id)} alt="" className="h-7 w-7" />
                        {slot.count > 1 && (
                          <span className="font-mono-num absolute right-1 bottom-0.5 text-[10px] font-bold text-white">
                            {slot.count}
                          </span>
                        )}
                      </>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="mt-1 text-xs font-semibold tracking-wider text-cyan-300 uppercase">
              Панель быстрого доступа (1–9)
            </div>
            <div className="grid grid-cols-9 gap-1.5">
              {snap.inventory.slice(0, HOTBAR_SIZE).map((slot, idx) => {
                const picked = pickedSlot === idx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSlotClick(idx)}
                    title={slot ? getBlockDef(slot.id).nameRu : `Слот ${idx + 1}`}
                    className={`relative flex aspect-square cursor-pointer items-center justify-center rounded-xs border transition-colors ${
                      picked
                        ? 'border-amber-400 bg-amber-500/20'
                        : snap.selectedSlot === idx
                          ? 'border-cyan-400 bg-slate-800'
                          : 'border-slate-700/80 bg-slate-900/90 hover:border-cyan-400'
                    }`}
                  >
                    <span className="font-mono-num absolute top-0.5 left-1 text-[9px] text-slate-500">
                      {idx + 1}
                    </span>
                    {slot && (
                      <>
                        <img src={getItemSvgIcon(slot.id)} alt="" className="h-7 w-7" />
                        {slot.count > 1 && (
                          <span className="font-mono-num absolute right-1 bottom-0.5 text-[10px] font-bold text-white">
                            {slot.count}
                          </span>
                        )}
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Crafting Workbench OR Block Catalog */}
          {tab === 'craft' ? (
            <div className="flex flex-col gap-3 border-t border-slate-800 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`cursor-pointer rounded-xs border px-2.5 py-1.5 text-[11px] font-semibold ${
                      category === c.id
                        ? 'border-cyan-400 bg-slate-800 text-cyan-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div className="flex max-h-[340px] flex-col gap-2 overflow-y-auto pr-1">
                {recipes.map((recipe) => {
                  const craftable = canCraftRecipe(snap.inventory, recipe);
                  const outDef = getBlockDef(recipe.output.id);
                  return (
                    <div
                      key={recipe.id}
                      className="flex items-center justify-between gap-2 rounded-xs border border-slate-800 bg-slate-900/90 px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5">
                        <img src={getItemSvgIcon(recipe.output.id)} alt="" className="h-8 w-8" />
                        <div>
                          <div className="text-xs font-bold text-white">
                            {outDef.nameRu} ×{recipe.output.count}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {recipe.ingredients
                              .map((ing) => `${getBlockDef(ing.id).nameRu} ×${ing.count}`)
                              .join(' + ')}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!craftable}
                        onClick={() => engineRef.current?.craftItemById(recipe.id)}
                        className={`rounded-xs px-3 py-1.5 text-xs font-bold ${
                          craftable
                            ? 'bevel-primary cursor-pointer text-slate-950'
                            : 'cursor-not-allowed border border-slate-800 bg-slate-950 text-slate-600'
                        }`}
                      >
                        Создать
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5 border-t border-slate-800 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
              <div className="text-xs text-slate-400">
                Нажмите на предмет, чтобы добавить его в инвентарь
              </div>
              <div className="grid max-h-[360px] grid-cols-4 gap-1.5 overflow-y-auto pr-1">
                {catalogItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      engineRef.current?.giveCreativeItem(
                        item.id,
                        item.maxStack === 1 ? 1 : 32,
                      )
                    }
                    className="flex cursor-pointer flex-col items-center gap-1 rounded-xs border border-slate-800 bg-slate-900/90 p-2 text-center hover:border-amber-400"
                  >
                    <img src={getItemSvgIcon(item.id)} alt="" className="h-7 w-7" />
                    <span className="line-clamp-1 text-[10px] font-medium text-slate-200">
                      {item.nameRu}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
