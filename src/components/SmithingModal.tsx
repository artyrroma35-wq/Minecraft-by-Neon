import { useMemo, useState } from 'react';
import { BlockId } from '../game/blocks';
import { countItemInInventory, InventorySlot } from '../game/crafting';
import type { EnchantmentId } from '../game/enchanting';
import { getSmithingUpgradeResult, isDiamondUpgradeable } from '../game/expansions';
import { tEnchant, tItemName } from '../game/i18n';
import { GameMode } from '../engine/MinecraftEngine';
import { ItemIcon } from './ItemIcon';

interface SmithingModalProps {
  inventory: InventorySlot[];
  mode: GameMode;
  onUpgrade: (slotIdx: number) => void;
  onClose: () => void;
}

export function SmithingModal({ inventory, mode, onUpgrade, onClose }: SmithingModalProps) {
  const upgradeableSlots = useMemo(() => {
    const out: Array<{ idx: number; slot: NonNullable<InventorySlot> }> = [];
    inventory.forEach((slot, idx) => {
      if (slot && isDiamondUpgradeable(slot.id)) {
        out.push({ idx, slot });
      }
    });
    return out;
  }, [inventory]);

  const [selectedIdx, setSelectedIdx] = useState<number | null>(() => upgradeableSlots[0]?.idx ?? null);
  const effectiveIdx =
    selectedIdx !== null && inventory[selectedIdx] && isDiamondUpgradeable(inventory[selectedIdx]!.id)
      ? selectedIdx
      : upgradeableSlots[0]?.idx ?? null;

  const ingotCount = countItemInInventory(inventory, BlockId.NetheriteIngot);
  const hasIngot = mode === 'creative' || ingotCount >= 1;
  const selectedSlot = effectiveIdx !== null ? inventory[effectiveIdx] : null;
  const preview = useMemo(
    () => getSmithingUpgradeResult(selectedSlot, hasIngot ? BlockId.NetheriteIngot : null),
    [selectedSlot, hasIngot],
  );

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mc-panel-dark w-full max-w-[540px] p-4 sm:p-5 text-white" data-testid="smithing-modal">
        <div className="flex items-center justify-between border-b-2 border-black/40 pb-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8">
              <ItemIcon id={BlockId.SmithingTable} size={28} showCount={false} />
            </div>
            <div>
              <h2 className="font-pixel text-base sm:text-lg text-[#f8fafc] mc-text-shadow">
                Стол кузнеца
              </h2>
              <p className="text-[11px] text-[#cbd5e1]">
                Улучшение алмазного снаряжения до Незерита (не горит в лаве!)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1.5 font-pixel text-xs"
          >
            Закрыть
          </button>
        </div>

        {/* Forge formula visual */}
        <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-2 bg-[#23262e] border-2 border-black/70 p-3 mb-4">
          <div className="flex flex-col items-center gap-1">
            <span className="text-[10px] uppercase tracking-wider text-[#94a3b8]">Алмазный</span>
            <div className="mc-slot w-14 h-14 flex items-center justify-center">
              {selectedSlot ? (
                <ItemIcon
                  id={selectedSlot.id}
                  size={40}
                  showCount={false}
                  durability={selectedSlot.durability}
                  enchanted={Boolean(selectedSlot.enchants && Object.keys(selectedSlot.enchants).length > 0)}
                />
              ) : (
                <span className="text-xs text-white/30">—</span>
              )}
            </div>
            <span className="text-[11px] text-center text-[#e2e8f0] line-clamp-1">
              {selectedSlot ? selectedSlot.customName ?? tItemName(selectedSlot.id) : 'Не выбран'}
            </span>
          </div>

          <span className="font-pixel text-lg text-[#94a3b8]">+</span>

          <div className="flex flex-col items-center gap-1">
            <span className="text-[10px] uppercase tracking-wider text-[#94a3b8]">Слиток</span>
            <div className={`mc-slot w-14 h-14 flex items-center justify-center ${hasIngot ? '' : 'opacity-45'}`}>
              <ItemIcon id={BlockId.NetheriteIngot} count={ingotCount} size={40} showCount={mode !== 'creative'} />
            </div>
            <span className="text-[11px] text-center text-[#e2e8f0]">
              {mode === 'creative' ? 'Творч. (∞)' : `В наличии: ${ingotCount}`}
            </span>
          </div>

          <span className="font-pixel text-lg text-[#a855f7]">→</span>

          <div className="flex flex-col items-center gap-1">
            <span className="text-[10px] uppercase tracking-wider text-[#c084fc]">Незерит</span>
            <div className="mc-slot w-14 h-14 flex items-center justify-center border-[#a855f7]">
              {preview ? (
                <ItemIcon
                  id={preview.id}
                  size={40}
                  showCount={false}
                  enchanted={Boolean(preview.enchants && Object.keys(preview.enchants).length > 0)}
                />
              ) : (
                <span className="text-xs text-white/30">?</span>
              )}
            </div>
            <span className="text-[11px] text-center text-[#d8b4fe] line-clamp-1">
              {preview ? preview.customName ?? tItemName(preview.id) : 'Результат'}
            </span>
          </div>
        </div>

        {/* Preserved enchants preview */}
        {preview?.enchants && Object.keys(preview.enchants).length > 0 && (
          <div className="mb-3 bg-[#1e1b2e] border border-[#7e22ce]/60 px-3 py-2 text-xs text-[#e9d5ff]">
            Сохраняемые чары:{' '}
            {Object.entries(preview.enchants)
              .map(([k, lvl]) => `${tEnchant(k as EnchantmentId)} ${lvl}`)
              .join(' · ')}
          </div>
        )}

        {/* Selectable diamond items from inventory */}
        <div className="mb-4">
          <div className="text-[11px] uppercase tracking-wider text-[#cbd5e1] mb-2">
            Алмазные предметы в инвентаре ({upgradeableSlots.length})
          </div>
          {upgradeableSlots.length === 0 ? (
            <div className="bg-black/30 border border-white/10 p-3 text-xs text-[#cbd5e1]">
              В инвентаре нет алмазных инструментов или брони. Скрафтите алмазный меч, кирку или броню и возвращайтесь!
            </div>
          ) : (
            <div className="grid grid-cols-6 sm:grid-cols-8 gap-1.5">
              {upgradeableSlots.map(({ idx, slot }) => {
                const isSel = idx === effectiveIdx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedIdx(idx)}
                    title={slot.customName ?? tItemName(slot.id)}
                    className={`mc-slot w-12 h-12 flex items-center justify-center ${
                      isSel ? 'ring-2 ring-[#c084fc] bg-[#3b2956]' : ''
                    }`}
                  >
                    <ItemIcon
                      id={slot.id}
                      size={34}
                      showCount={false}
                      durability={slot.durability}
                      enchanted={Boolean(slot.enchants && Object.keys(slot.enchants).length > 0)}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={!preview || effectiveIdx === null}
          onClick={() => {
            if (effectiveIdx !== null) onUpgrade(effectiveIdx);
          }}
          className="mc-btn mc-btn-primary w-full py-2.5 font-pixel text-xs sm:text-sm disabled:opacity-45"
        >
          {preview
            ? '⚒ Выковать незеритовое улучшение'
            : !selectedSlot
              ? 'Выберите алмазный предмет'
              : 'Нужен 1 Незеритовый слиток'}
        </button>
      </div>
    </div>
  );
}
