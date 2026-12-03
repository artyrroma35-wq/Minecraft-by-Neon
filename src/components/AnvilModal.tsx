import { useMemo, useState } from 'react';
import { BlockId, getItemDef } from '../game/blocks';
import { InventorySlot, ItemStack } from '../game/crafting';
import { computeAnvilPreview, getRepairMaterial } from '../game/anvil';
import { tItemName } from '../game/i18n';
import { ItemIcon } from './ItemIcon';

function getRuName(stack: ItemStack | null | undefined): string {
  if (!stack) return '';
  return stack.customName?.trim() || tItemName(stack.id);
}

interface AnvilModalProps {
  inventory: InventorySlot[];
  xpLevel: number;
  creative: boolean;
  onForge: (primaryIdx: number, secondaryIdx: number | null, customName: string) => void;
  onClose: () => void;
}

export function AnvilModal({
  inventory,
  xpLevel,
  creative,
  onForge,
  onClose,
}: AnvilModalProps) {
  const occupiedSlots = useMemo(() => {
    const list: Array<{ idx: number; stack: ItemStack }> = [];
    for (let i = 0; i < inventory.length; i++) {
      const s = inventory[i];
      if (s && s.count > 0) list.push({ idx: i, stack: s });
    }
    return list;
  }, [inventory]);

  const [primaryIdx, setPrimaryIdx] = useState<number | null>(() => {
    const gear = occupiedSlots.find((s) => {
      const def = getItemDef(s.stack.id);
      return (def.maxDurability ?? 0) > 0;
    });
    return gear?.idx ?? occupiedSlots[0]?.idx ?? null;
  });
  const [secondaryIdx, setSecondaryIdx] = useState<number | null>(null);
  const [customName, setCustomName] = useState<string>(() => {
    if (primaryIdx === null) return '';
    return getRuName(inventory[primaryIdx]);
  });

  const primaryStack = primaryIdx !== null ? inventory[primaryIdx] ?? null : null;
  const secondaryStack =
    secondaryIdx !== null && secondaryIdx !== primaryIdx ? inventory[secondaryIdx] ?? null : null;

  const preview = useMemo(
    () => computeAnvilPreview(primaryStack, secondaryStack, customName),
    [primaryStack, secondaryStack, customName],
  );

  const canAfford = creative || xpLevel >= preview.xpCost;
  const canForge = preview.valid && canAfford && primaryIdx !== null;
  const repairMaterial = primaryStack ? getRepairMaterial(primaryStack.id) : null;

  const handleSelectPrimary = (idx: number) => {
    setPrimaryIdx(idx);
    if (secondaryIdx === idx) setSecondaryIdx(null);
    setCustomName(getRuName(inventory[idx]));
  };

  const handleSelectSecondary = (idx: number) => {
    if (idx === primaryIdx) return;
    setSecondaryIdx((prev) => (prev === idx ? null : idx));
  };

  const handleForge = () => {
    if (!canForge || primaryIdx === null) return;
    onForge(primaryIdx, secondaryIdx, customName);
    setSecondaryIdx(null);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.76)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Наковальня: починка и переименование"
    >
      <div className="mc-panel w-full max-w-[700px] p-4 sm:p-5 flex flex-col gap-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 mc-slot flex items-center justify-center shrink-0">
              <ItemIcon id={BlockId.Anvil} count={1} size={28} showCount={false} />
            </div>
            <div>
              <h2 className="font-pixel text-sm sm:text-base text-[#242424]">
                Наковальня — Починка и имя
              </h2>
              <p className="text-[11px] text-[#4a4a4a]">
                Чините снаряжение, объединяйте чары до IV уровня или давайте уникальное имя
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-2 font-pixel text-xs cursor-pointer shrink-0"
            aria-label="Закрыть наковальню"
          >
            Готово [Esc]
          </button>
        </div>

        {/* Name Input + Forge Workbench Row */}
        <div className="flex flex-col gap-3 p-3 bg-[#b3b3b3] border-2 border-[#6e6e6e]">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <label htmlFor="anvil-name-input" className="font-pixel text-xs text-[#2b2b2b] shrink-0">
              Название
            </label>
            <input
              id="anvil-name-input"
              type="text"
              maxLength={28}
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={primaryStack ? tItemName(primaryStack.id) : 'Выберите предмет...'}
              disabled={!primaryStack}
              className="flex-1 px-2.5 py-1.5 bg-[#242429] text-[#f5f5f5] border-2 border-[#52525b] font-pixel text-xs outline-none focus:border-[#7dd3fc]"
            />
          </div>

          <div className="flex items-center justify-center gap-3 sm:gap-5 py-1">
            <div className="flex flex-col items-center gap-1">
              <span className="font-pixel text-[10px] text-[#3a3a3a]">Основной</span>
              <div className="mc-slot w-14 h-14 flex items-center justify-center">
                {primaryStack && (
                  <ItemIcon
                    id={primaryStack.id}
                    count={primaryStack.count}
                    size={36}
                    durability={primaryStack.durability}
                    enchanted={Boolean(primaryStack.enchants && Object.keys(primaryStack.enchants).length > 0)}
                  />
                )}
              </div>
            </div>

            <span className="font-pixel text-xl text-[#404040]" aria-hidden="true">
              +
            </span>

            <div className="flex flex-col items-center gap-1">
              <span className="font-pixel text-[10px] text-[#3a3a3a]">Материал / Слияние</span>
              <button
                type="button"
                onClick={() => setSecondaryIdx(null)}
                disabled={!secondaryStack}
                title={secondaryStack ? 'Нажмите чтобы убрать' : 'Выберите материал или копию ниже'}
                className="mc-slot w-14 h-14 flex items-center justify-center cursor-pointer"
              >
                {secondaryStack && (
                  <ItemIcon
                    id={secondaryStack.id}
                    count={secondaryStack.count}
                    size={36}
                    durability={secondaryStack.durability}
                    enchanted={Boolean(secondaryStack.enchants && Object.keys(secondaryStack.enchants).length > 0)}
                  />
                )}
              </button>
            </div>

            <span className="font-pixel text-xl text-[#404040]" aria-hidden="true">
              →
            </span>

            <div className="flex flex-col items-center gap-1">
              <span className="font-pixel text-[10px] text-[#3a3a3a]">Результат</span>
              <div
                className={`mc-slot w-14 h-14 flex items-center justify-center ${
                  canForge ? 'ring-2 ring-[#4c8c38]' : 'opacity-75'
                }`}
              >
                {preview.result && (
                  <ItemIcon
                    id={preview.result.id}
                    count={preview.result.count}
                    size={36}
                    durability={preview.result.durability}
                    enchanted={Boolean(
                      preview.result.enchants && Object.keys(preview.result.enchants).length > 0,
                    )}
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#8a8a8a]">
            <div className="flex flex-col text-xs">
              <span className="font-pixel text-[11px] text-[#222222]">{preview.summary}</span>
              {repairMaterial && (
                <span className="text-[11px] text-[#454545]">
                  Материал починки: {tItemName(repairMaterial)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              {preview.valid && (
                <span
                  className={`font-pixel text-xs font-mono-num ${
                    canAfford ? 'text-[#1c6b1c]' : 'text-[#b91c1c]'
                  }`}
                >
                  {creative ? 'Бесплатно (Творч.)' : `Цена: ${preview.xpCost} ур. (у вас: ${xpLevel})`}
                </span>
              )}
              <button
                type="button"
                disabled={!canForge}
                onClick={handleForge}
                className={`px-4 py-2 font-pixel text-xs ${
                  canForge ? 'mc-btn-primary cursor-pointer' : 'mc-btn opacity-55 cursor-not-allowed'
                }`}
              >
                Выковать
              </button>
            </div>
          </div>
        </div>

        {/* Inventory Picker */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <span className="font-pixel text-[11px] text-[#2b2b2b]">1. Выберите основной предмет</span>
            <div className="grid grid-cols-6 gap-1 p-2 bg-[#a1a1a1] border-2 border-[#606060] max-h-[170px] overflow-y-auto">
              {occupiedSlots.map(({ idx, stack }) => {
                const selected = idx === primaryIdx;
                return (
                  <button
                    key={`p-${idx}`}
                    type="button"
                    onClick={() => handleSelectPrimary(idx)}
                    title={getRuName(stack)}
                    aria-label={`Основной: ${getRuName(stack)}`}
                    className={`mc-slot aspect-square flex items-center justify-center cursor-pointer ${
                      selected ? 'ring-2 ring-[#2563eb]' : ''
                    }`}
                  >
                    <ItemIcon
                      id={stack.id}
                      count={stack.count}
                      size={26}
                      durability={stack.durability}
                      enchanted={Boolean(stack.enchants && Object.keys(stack.enchants).length > 0)}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="font-pixel text-[11px] text-[#2b2b2b]">2. Материал или дубликат</span>
            <div className="grid grid-cols-6 gap-1 p-2 bg-[#a1a1a1] border-2 border-[#606060] max-h-[170px] overflow-y-auto">
              {occupiedSlots
                .filter((entry) => entry.idx !== primaryIdx)
                .map(({ idx, stack }) => {
                  const selected = idx === secondaryIdx;
                  const isMatch =
                    primaryStack !== null &&
                    (stack.id === repairMaterial || stack.id === primaryStack.id);
                  return (
                    <button
                      key={`s-${idx}`}
                      type="button"
                      onClick={() => handleSelectSecondary(idx)}
                      title={getRuName(stack)}
                      aria-label={`Доп.: ${getRuName(stack)}`}
                      className={`mc-slot aspect-square flex items-center justify-center cursor-pointer ${
                        selected
                          ? 'ring-2 ring-[#16a34a]'
                          : isMatch
                            ? 'ring-1 ring-[#eab308]'
                            : 'opacity-75'
                      }`}
                    >
                      <ItemIcon
                        id={stack.id}
                        count={stack.count}
                        size={26}
                        durability={stack.durability}
                        enchanted={Boolean(stack.enchants && Object.keys(stack.enchants).length > 0)}
                      />
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
