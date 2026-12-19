import { useEffect, useMemo } from 'react';
import { BlockId } from '../game/blocks';
import {
  BREWING_RECIPES,
  type BrewingStandState,
  isBrewingBottle,
  isBrewingFuel,
  isBrewingIngredient,
} from '../game/brewing';
import type { InventorySlot } from '../game/crafting';
import { tItemName } from '../game/i18n';
import { ItemIcon } from './ItemIcon';

export type BrewingAction =
  | { type: 'refuel'; invSlot: number }
  | { type: 'set_ingredient'; invSlot: number }
  | { type: 'take_ingredient' }
  | { type: 'set_bottle'; bottleIdx: 0 | 1 | 2; invSlot: number }
  | { type: 'take_bottle'; bottleIdx: 0 | 1 | 2 }
  | { type: 'quick_load'; ingredientId: BlockId; bottleId: BlockId };

interface BrewingModalProps {
  stand: BrewingStandState;
  inventory: InventorySlot[];
  creative: boolean;
  onAction: (action: BrewingAction) => void;
  onClose: () => void;
}

export function BrewingModal({
  stand,
  inventory,
  creative,
  onAction,
  onClose,
}: BrewingModalProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyE') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const progressPct = Math.min(100, Math.round((stand.progressSec / Math.max(0.1, stand.durationSec)) * 100));
  const fuelPct = Math.min(100, Math.round((stand.fuelCharges / Math.max(1, stand.maxFuelCharges)) * 100));

  const alchemyInventory = useMemo(() => {
    const fuel: Array<{ idx: number; id: BlockId; count: number }> = [];
    const ingredients: Array<{ idx: number; id: BlockId; count: number }> = [];
    const bottles: Array<{ idx: number; id: BlockId; count: number }> = [];
    inventory.forEach((slot, idx) => {
      if (!slot || slot.count <= 0) return;
      if (isBrewingFuel(slot.id)) fuel.push({ idx, id: slot.id, count: slot.count });
      if (isBrewingIngredient(slot.id)) ingredients.push({ idx, id: slot.id, count: slot.count });
      if (isBrewingBottle(slot.id)) bottles.push({ idx, id: slot.id, count: slot.count });
    });
    return { fuel, ingredients, bottles };
  }, [inventory]);

  const handlePlaceBottleFromInv = (invSlot: number) => {
    const emptyIdx = stand.bottles.findIndex((b) => b === null);
    const targetIdx = (emptyIdx >= 0 ? emptyIdx : 0) as 0 | 1 | 2;
    onAction({ type: 'set_bottle', bottleIdx: targetIdx, invSlot });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4"
      data-testid="brewing-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Варочная стойка"
    >
      <div className="mc-panel-dark w-full max-w-[780px] max-h-[90vh] flex flex-col text-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b-2 border-[#121216] bg-[#191a20]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 flex items-center justify-center bg-[#252730] border border-[#0d0d10]">
              <ItemIcon id={BlockId.BrewingStand} size={24} showCount={false} />
            </div>
            <div>
              <h2 className="font-pixel text-sm sm:text-base text-[#f5f5f2] mc-text-shadow">
                Варочная стойка · Алхимия
              </h2>
              <p className="font-mono-num text-[11px] text-white/65">
                {creative
                  ? 'Творческий режим: быстрая загрузка рецептов без расхода ресурсов'
                  : 'Заправьте огненным порошком, добавьте колбы и ингредиент'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1 font-pixel text-xs cursor-pointer"
            data-testid="brewing-close-btn"
          >
            Закрыть [Esc]
          </button>
        </div>

        {/* Body */}
        <div className="grid grid-cols-1 md:grid-cols-[290px_1fr] gap-4 p-4 overflow-y-auto">
          {/* Left Column: Stand Apparatus */}
          <div className="flex flex-col gap-3">
            {/* Fuel Bar */}
            <div className="bg-[#16171d] border-2 border-[#0e0f13] p-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-pixel text-[11px] text-[#ffca58]">Огненное топливо</span>
                <span className="font-mono-num text-[11px] text-white/85 tabular-nums">
                  {stand.fuelCharges} / {stand.maxFuelCharges}
                </span>
              </div>
              <div className="w-full h-2.5 bg-[#0c0d10] border border-[#2f323d] p-px">
                <div
                  className="h-full bg-[#f59e0b] transition-[width] duration-150"
                  style={{ width: `${fuelPct}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[11px] text-white/60">Огн. порошок / Стержень</span>
                {alchemyInventory.fuel.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => onAction({ type: 'refuel', invSlot: alchemyInventory.fuel[0].idx })}
                    className="mc-btn-primary px-2.5 py-1 font-pixel text-[10px] cursor-pointer"
                    data-testid="brewing-refuel-btn"
                  >
                    + Заправить
                  </button>
                ) : (
                  <span className="font-pixel text-[10px] text-white/40">Нет топлива</span>
                )}
              </div>
            </div>

            {/* Apparatus Slots */}
            <div className="bg-[#16171d] border-2 border-[#0e0f13] p-3.5 flex flex-col items-center gap-3">
              {/* Top: Ingredient Slot */}
              <div className="flex flex-col items-center gap-1">
                <span className="font-pixel text-[10px] text-white/70">Ингредиент</span>
                <button
                  type="button"
                  onClick={() => stand.ingredient && onAction({ type: 'take_ingredient' })}
                  className="mc-slot w-14 h-14 flex items-center justify-center relative cursor-pointer"
                  title={stand.ingredient ? `Забрать: ${tItemName(stand.ingredient.id)}` : 'Пустой слот ингредиента'}
                  data-testid="brewing-ingredient-slot"
                >
                  {stand.ingredient ? (
                    <ItemIcon id={stand.ingredient.id} count={stand.ingredient.count} size={36} />
                  ) : (
                    <span className="font-pixel text-[10px] text-white/30">Пусто</span>
                  )}
                </button>
              </div>

              {/* Center: Progress Meter */}
              <div className="w-full flex flex-col items-center gap-1">
                <div className="flex items-center justify-between w-full text-[11px] font-mono-num">
                  <span className={stand.active ? 'text-[#7ee04f]' : 'text-white/55'}>
                    {stand.active ? 'Идёт варка…' : 'Ожидание рецепта'}
                  </span>
                  <span className="tabular-nums text-white/85">{progressPct}%</span>
                </div>
                <div className="w-full h-3 bg-[#0c0d10] border border-[#2f323d] p-px">
                  <div
                    className="h-full bg-[#a855f7] transition-[width] duration-100"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {/* Bottom: 3 Bottle Slots */}
              <div className="w-full">
                <div className="text-center font-pixel text-[10px] text-white/70 mb-1.5">
                  Колбы (нажмите, чтобы забрать)
                </div>
                <div className="grid grid-cols-3 gap-2 justify-items-center">
                  {([0, 1, 2] as const).map((idx) => {
                    const bottle = stand.bottles[idx];
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => bottle && onAction({ type: 'take_bottle', bottleIdx: idx })}
                        className="mc-slot w-14 h-14 flex items-center justify-center relative cursor-pointer"
                        title={bottle ? `Забрать: ${tItemName(bottle.id)}` : `Слот колбы ${idx + 1}`}
                        data-testid={`brewing-bottle-slot-${idx}`}
                      >
                        {bottle ? (
                          <ItemIcon id={bottle.id} count={bottle.count} size={36} />
                        ) : (
                          <span className="font-mono-num text-[10px] text-white/30">#{idx + 1}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Filtered Inventory Quick-Put */}
            <div className="bg-[#16171d] border-2 border-[#0e0f13] p-2.5">
              <div className="font-pixel text-[10px] text-white/75 mb-2">
                Алхимические предметы в рюкзаке
              </div>
              {alchemyInventory.bottles.length === 0 && alchemyInventory.ingredients.length === 0 ? (
                <div className="text-[11px] text-white/45 py-2">
                  В инвентаре нет колб или ингредиентов. Скрафтите пузырёк воды из стекла или откройте сундуки склепа.
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {alchemyInventory.bottles.map((item) => (
                    <button
                      key={`b-${item.idx}`}
                      type="button"
                      onClick={() => handlePlaceBottleFromInv(item.idx)}
                      className="mc-slot w-11 h-11 flex items-center justify-center cursor-pointer"
                      title={`Поставить колбу: ${tItemName(item.id)}`}
                    >
                      <ItemIcon id={item.id} count={item.count} size={30} />
                    </button>
                  ))}
                  {alchemyInventory.ingredients.map((item) => (
                    <button
                      key={`i-${item.idx}`}
                      type="button"
                      onClick={() => onAction({ type: 'set_ingredient', invSlot: item.idx })}
                      className="mc-slot w-11 h-11 flex items-center justify-center cursor-pointer"
                      title={`Загрузить ингредиент: ${tItemName(item.id)}`}
                    >
                      <ItemIcon id={item.id} count={item.count} size={30} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: 12-Recipe Alchemy Codex */}
          <div className="bg-[#16171d] border-2 border-[#0e0f13] p-3 flex flex-col min-h-0">
            <div className="flex items-center justify-between mb-2">
              <span className="font-pixel text-xs text-[#e5e5e5]">Книга рецептов алхимии</span>
              <span className="font-mono-num text-[11px] text-white/55">{BREWING_RECIPES.length} рецептов</span>
            </div>
            <div className="flex flex-col gap-1.5 overflow-y-auto pr-1 max-h-[420px]">
              {BREWING_RECIPES.map((recipe) => {
                const hasBottle = creative || inventory.some((s) => s?.id === recipe.inputBottle);
                const hasIng = creative || inventory.some((s) => s?.id === recipe.ingredient);
                const hasFuel =
                  creative || stand.fuelCharges > 0 || inventory.some((s) => s && isBrewingFuel(s.id));
                const ready = hasBottle && hasIng && hasFuel;
                return (
                  <div
                    key={recipe.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 bg-[#1e2028] border border-[#2c2f3b]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 shrink-0 flex items-center justify-center bg-[#121318] border border-[#2c2f3b]">
                        <ItemIcon id={recipe.outputPotion} size={24} showCount={false} />
                      </div>
                      <div className="min-w-0">
                        <div className="font-pixel text-[11px] text-white truncate">
                          {recipe.labelRu}
                        </div>
                        <div className="text-[10px] text-white/65 truncate">
                          {tItemName(recipe.inputBottle)} + {tItemName(recipe.ingredient)}
                        </div>
                        <div className="text-[10px] font-mono-num" style={{ color: recipe.accent }}>
                          {recipe.effectSummaryRu}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onAction({
                          type: 'quick_load',
                          ingredientId: recipe.ingredient,
                          bottleId: recipe.inputBottle,
                        })
                      }
                      className={`${ready ? 'mc-btn-primary' : 'mc-btn opacity-75'} px-2.5 py-1 font-pixel text-[10px] shrink-0 cursor-pointer`}
                      data-testid={`brew-quick-${recipe.id}`}
                    >
                      Загрузить
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
