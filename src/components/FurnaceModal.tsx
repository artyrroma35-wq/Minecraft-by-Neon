import { useMemo } from 'react';
import {
  canSmeltRecipe,
  countItemInInventory,
  findAvailableFuel,
  InventorySlot,
  SMELT_RECIPES,
  SmeltRecipe,
} from '../game/crafting';
import { tItemName } from '../game/i18n';
import { ItemIcon } from './ItemIcon';

interface FurnaceModalProps {
  inventory: InventorySlot[];
  onSmelt: (recipe: SmeltRecipe) => void;
  onClose: () => void;
}

export function FurnaceModal({ inventory, onSmelt, onClose }: FurnaceModalProps) {
  const fuelId = findAvailableFuel(inventory);
  const fuelCount = fuelId !== null ? countItemInInventory(inventory, fuelId) : 0;

  const sortedRecipes = useMemo(() => {
    return [...SMELT_RECIPES].sort((a, b) => {
      const ca = canSmeltRecipe(inventory, a) ? 1 : 0;
      const cb = canSmeltRecipe(inventory, b) ? 1 : 0;
      return cb - ca;
    });
  }, [inventory]);

  const readyCount = sortedRecipes.filter((r) => canSmeltRecipe(inventory, r)).length;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-2.5 sm:p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Печь (переплавка)"
    >
      <div className="mc-panel w-full max-w-[490px] max-h-[92vh] overflow-y-auto p-3 sm:p-5 flex flex-col gap-3">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-block w-3.5 h-3.5 bg-[#ff8c24] border border-[#5a2208]" aria-hidden="true" />
            <h2 className="font-pixel text-sm sm:text-base text-[#242424]">Печь</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
          >
            Готово [E]
          </button>
        </div>

        {/* Fuel Bar */}
        <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#b2b2b2] border-2 border-[#757575]">
          <div className="flex items-center gap-2">
            <span className="font-pixel text-[11px] text-[#303030]">Топливо:</span>
            {fuelId !== null ? (
              <div className="flex items-center gap-1.5">
                <div className="w-7 h-7 bg-[#8b8b8b] border border-[#4a4a4a] flex items-center justify-center">
                  <ItemIcon id={fuelId} count={fuelCount} size={22} />
                </div>
                <span className="text-xs font-semibold text-[#1f1f1f]">{tItemName(fuelId)}</span>
              </div>
            ) : (
              <span className="text-xs font-semibold text-[#8c2720]">
                Нет (нужен уголь, доски, брёвна или палки)
              </span>
            )}
          </div>
          <span className="font-pixel text-[10px] text-[#3a5c22] whitespace-nowrap">
            Доступно: {readyCount}
          </span>
        </div>

        {/* Smelting Recipes */}
        <div className="flex flex-col gap-2">
          {sortedRecipes.map((recipe) => {
            const ready = canSmeltRecipe(inventory, recipe);
            const inCount = countItemInInventory(inventory, recipe.input);
            const inName = tItemName(recipe.input);
            const outName = tItemName(recipe.output.id);

            return (
              <button
                key={recipe.id}
                type="button"
                disabled={!ready}
                onClick={() => onSmelt(recipe)}
                className={`flex items-center justify-between gap-2 p-2 border-2 text-left transition-colors ${
                  ready
                    ? 'bg-[#d8e8c8] border-[#4f8034] hover:bg-[#cae2b4] cursor-pointer active:translate-y-px'
                    : 'bg-[#a6a6a6] border-[#767676] opacity-70 cursor-not-allowed'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-9 h-9 bg-[#8b8b8b] border border-[#4a4a4a] shrink-0 flex items-center justify-center">
                    <ItemIcon id={recipe.input} count={inCount} size={26} showCount={inCount > 0} />
                  </div>
                  <span className="font-pixel text-xs text-[#4a4a4a]" aria-hidden="true">
                    →
                  </span>
                  <div className="w-9 h-9 bg-[#8b8b8b] border border-[#4a4a4a] shrink-0 flex items-center justify-center">
                    <ItemIcon id={recipe.output.id} count={recipe.output.count} size={26} />
                  </div>
                  <div className="min-w-0">
                    <div className="font-pixel text-[11px] text-[#1e1e1e] truncate">
                      {outName}
                    </div>
                    <div className="text-[11px] text-[#3d3d3d] truncate">
                      1× {inName} + 1 топливо · есть {inCount}
                    </div>
                  </div>
                </div>
                <span
                  className={`font-pixel text-[10px] px-2.5 py-1.5 border shrink-0 ${
                    ready
                      ? 'bg-[#4f8c35] text-white border-[#224414]'
                      : 'bg-[#7d7d7d] text-[#d8d8d8] border-[#555555]'
                  }`}
                >
                  ПЛАВИТЬ
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
