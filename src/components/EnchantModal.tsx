import { useMemo, useState } from 'react';
import { InventorySlot, ItemStack } from '../game/crafting';
import {
  computeBookshelfTier,
  EnchantmentId,
  EnchantOption,
  getEnchantmentOffers,
  isEnchantableItem,
} from '../game/enchanting';
import { tEnchant, tItemName } from '../game/i18n';
import { ItemIcon } from './ItemIcon';

interface EnchantModalProps {
  inventory: InventorySlot[];
  xpLevel: number;
  creative: boolean;
  nearbyBookshelves: number;
  onEnchantSlot: (slotIndex: number, option: EnchantOption) => void;
  onClose: () => void;
}

const ROMAN = ['', 'I', 'II', 'III', 'IV'];

export function EnchantModal({
  inventory,
  xpLevel,
  creative,
  nearbyBookshelves,
  onEnchantSlot,
  onClose,
}: EnchantModalProps) {
  const enchantableSlots = useMemo(() => {
    const list: Array<{ idx: number; stack: ItemStack }> = [];
    for (let i = 0; i < inventory.length; i++) {
      const s = inventory[i];
      if (s && isEnchantableItem(s.id)) {
        list.push({ idx: i, stack: s });
      }
    }
    return list;
  }, [inventory]);

  const [selectedSlotIdx, setSelectedSlotIdx] = useState<number>(() =>
    enchantableSlots.length > 0 ? enchantableSlots[0].idx : -1,
  );

  const activeEntry =
    enchantableSlots.find((e) => e.idx === selectedSlotIdx) ?? enchantableSlots[0] ?? null;
  const tier = computeBookshelfTier(nearbyBookshelves);
  const offers = useMemo(
    () => (activeEntry ? getEnchantmentOffers(activeEntry.stack.id, nearbyBookshelves) : []),
    [activeEntry, nearbyBookshelves],
  );

  const existingEnchants = activeEntry?.stack.enchants
    ? Object.entries(activeEntry.stack.enchants)
        .filter(([, lvl]) => typeof lvl === 'number' && lvl > 0)
        .map(([id, lvl]) => `${tEnchant(id as EnchantmentId)} ${ROMAN[lvl!] ?? lvl}`)
    : [];

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Стол зачарований"
      data-testid="enchant-modal"
    >
      <div className="mc-panel w-full max-w-[600px] p-4 sm:p-5 flex flex-col gap-4 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-pixel text-sm sm:text-base text-[#262626]">Стол зачарований</h2>
            <p className="text-xs text-[#4a4a4a] mt-0.5">
              Уровень опыта:{' '}
              <span className="font-mono-num font-bold text-[#2b6f1c]" data-testid="enchant-xp-level">
                {creative ? '∞' : xpLevel}
              </span>{' '}
              · Книжные полки: <span className="font-mono-num font-semibold">{nearbyBookshelves}</span> (Ур. {tier})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
            aria-label="Закрыть стол зачарований"
          >
            Готово [E]
          </button>
        </div>

        {enchantableSlots.length === 0 ? (
          <div className="p-4 bg-[#a8a8a8] border-2 border-[#6a6a6a] text-center text-xs text-[#2b2b2b]">
            Возьмите в инвентарь инструмент, меч, лук, арбалет, трезубец, щит или броню, чтобы зачаровать их.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-[200px_1fr] gap-3">
            {/* Left: Selectable Enchantable Gear */}
            <div className="flex flex-col gap-1.5 bg-[#b0b0b0] border-2 border-[#6a6a6a] p-2">
              <span className="font-pixel text-[11px] text-[#262626]">Выберите предмет</span>
              <div className="grid grid-cols-4 gap-1">
                {enchantableSlots.map(({ idx, stack }) => {
                  const isSelected = activeEntry?.idx === idx;
                  const isEnch = Boolean(stack.enchants && Object.keys(stack.enchants).length > 0);
                  const label = stack.customName?.trim() || tItemName(stack.id);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedSlotIdx(idx)}
                      title={label}
                      aria-label={`Выбрать ${label}`}
                      className={`mc-slot aspect-square flex items-center justify-center cursor-pointer ${
                        isSelected ? 'ring-2 ring-[#7c3aed]' : ''
                      }`}
                    >
                      <ItemIcon
                        id={stack.id}
                        count={1}
                        size={28}
                        showCount={false}
                        durability={stack.durability}
                        enchanted={isEnch}
                      />
                    </button>
                  );
                })}
              </div>
              {activeEntry && (
                <div className="mt-1 pt-1.5 border-t border-[#8a8a8a] text-[11px] text-[#262626]">
                  <div className="font-pixel text-xs">
                    {activeEntry.stack.customName?.trim() || tItemName(activeEntry.stack.id)}
                  </div>
                  {existingEnchants.length > 0 ? (
                    <div className="mt-1 text-[10px] text-[#5b21b6] font-semibold">
                      {existingEnchants.join(' · ')}
                    </div>
                  ) : (
                    <div className="mt-1 text-[10px] text-[#525252]">Пока без чар</div>
                  )}
                </div>
              )}
            </div>

            {/* Right: Arcane Enchantment Offers */}
            <div className="flex flex-col gap-2">
              <span className="font-pixel text-[11px] text-[#262626]">Доступные чары</span>
              {offers.map((offer, i) => {
                const canAfford = creative || xpLevel >= offer.xpCost;
                const alreadyHas =
                  activeEntry && (activeEntry.stack.enchants?.[offer.id] ?? 0) >= offer.level;
                const disabled = !activeEntry || !canAfford || Boolean(alreadyHas);
                const ruName = `${tEnchant(offer.id)} ${ROMAN[offer.level] ?? offer.level}`;
                return (
                  <button
                    key={`${offer.id}-${offer.level}-${i}`}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      if (activeEntry && !disabled) {
                        onEnchantSlot(activeEntry.idx, offer);
                      }
                    }}
                    data-testid={`enchant-offer-${i}`}
                    className={`flex items-center justify-between gap-3 p-2.5 text-left border-2 transition-colors ${
                      disabled
                        ? 'bg-[#9a9a9a] border-[#666] opacity-70 cursor-not-allowed text-[#3b3b3b]'
                        : 'bg-[#2a1d3d] border-[#7c3aed] hover:bg-[#382652] cursor-pointer text-[#f3e8ff]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-pixel text-xs">{ruName}</div>
                      <div className="text-[11px] opacity-85 mt-0.5">{offer.description}</div>
                    </div>
                    <div
                      className={`shrink-0 px-2 py-1 font-pixel text-[11px] font-mono-num border ${
                        alreadyHas
                          ? 'bg-[#4b5563] border-[#374151] text-white'
                          : canAfford
                            ? 'bg-[#2b6f1c] border-[#1c4b11] text-[#c7ff8c]'
                            : 'bg-[#5c2626] border-[#3b1515] text-[#fca5a5]'
                      }`}
                    >
                      {alreadyHas ? 'Макс.' : `${offer.xpCost} ур.`}
                    </div>
                  </button>
                );
              })}
              <p className="text-[10px] text-[#4a4a4a]">
                Совет: поставьте Книжные полки в радиусе 3 блоков от стола, чтобы открыть чары II и III уровня.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
