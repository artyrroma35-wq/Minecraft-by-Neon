import { BlockId } from '../game/blocks';
import { countItemInInventory, InventorySlot } from '../game/crafting';
import { applyHeroDiscount } from '../game/expansions';
import { tItemName } from '../game/i18n';
import { canExecuteTrade, getVillagerTrades, TradeOffer } from '../game/trading';
import { ItemIcon } from './ItemIcon';

interface TradeModalProps {
  inventory: InventorySlot[];
  creative: boolean;
  heroOfVillage?: boolean;
  onTrade: (offer: TradeOffer) => void;
  onClose: () => void;
}

export function TradeModal({ inventory, creative, heroOfVillage = false, onTrade, onClose }: TradeModalProps) {
  const trades = getVillagerTrades();
  const emeraldCount = countItemInInventory(inventory, BlockId.Emerald);

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Деревенский торговец"
      data-testid="trade-modal"
    >
      <div className="mc-panel w-full max-w-[540px] p-4 sm:p-5 flex flex-col gap-3 max-h-[90vh]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="font-pixel text-base sm:text-lg text-[#242424]">Деревенский торговец</h2>
            <div
              className="flex items-center gap-1.5 px-2 py-0.5 bg-[#b2b2b2] border-2 border-[#757575]"
              data-testid="trader-emerald-count"
            >
              <ItemIcon id={BlockId.Emerald} size={18} showCount={false} />
              <span className="font-pixel text-xs text-[#166534] font-mono-num">
                {creative ? '∞' : emeraldCount}
              </span>
            </div>
            {heroOfVillage && (
              <span className="px-2 py-0.5 bg-[#166534] text-[#dcfce7] font-pixel text-[10px] border border-[#14532d]">
                Герой деревни -35%
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
          >
            Закрыть
          </button>
        </div>

        <p className="text-xs text-[#3b3b3b]">
          Обменивайте ресурсы на изумруды или покупайте редкое снаряжение, Жемчуг Края, лодки и алмазное оружие.
        </p>

        <div className="flex flex-col gap-2 overflow-y-auto pr-1 max-h-[60vh]">
          {trades.map((offer) => {
            const effectiveCost = applyHeroDiscount(offer.costCount, heroOfVillage);
            const effectiveOffer: TradeOffer =
              effectiveCost !== offer.costCount ? { ...offer, costCount: effectiveCost } : offer;
            const affordable = canExecuteTrade(inventory, effectiveOffer, creative);
            const haveCost = countItemInInventory(inventory, offer.costId);
            return (
              <div
                key={offer.id}
                className="flex items-center justify-between gap-3 p-2 bg-[#b5b5b5] border-2 border-[#777777]"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 mc-slot flex items-center justify-center shrink-0">
                    <ItemIcon id={offer.costId} count={effectiveCost} size={28} />
                  </div>
                  <span className="font-pixel text-sm text-[#383838]" aria-hidden="true">
                    →
                  </span>
                  <div className="w-10 h-10 mc-slot flex items-center justify-center shrink-0">
                    <ItemIcon id={offer.rewardId} count={offer.rewardCount} size={28} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-pixel text-xs text-[#1c1c1c] truncate">
                      {offer.rewardCount}× {tItemName(offer.rewardId)}
                    </span>
                    <span className="text-[11px] text-[#454545] truncate">
                      {effectiveCost < offer.costCount && (
                        <span className="line-through opacity-60 mr-1">{offer.costCount}×</span>
                      )}
                      {effectiveCost}× {tItemName(offer.costId)}
                      {!creative && (
                        <span className={haveCost >= effectiveCost ? ' text-[#166534] font-semibold' : ' text-[#991b1b]'}>
                          {' '}(есть: {haveCost})
                        </span>
                      )}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!affordable}
                  onClick={() => onTrade(offer)}
                  className={`${
                    affordable ? 'mc-btn-primary cursor-pointer' : 'mc-btn opacity-50 cursor-not-allowed'
                  } px-3 py-2 font-pixel text-xs shrink-0`}
                >
                  Обмен
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
