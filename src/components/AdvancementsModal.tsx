import { useMemo, useState } from 'react';
import { TOTAL_ADVANCEMENTS, type AdvancementId } from '../game/advancements';
import {
  ADVANCEMENT_CATEGORIES,
  listAdvancementsForCategory,
  type AdvancementCategoryId,
} from '../game/debugHud';
import { ItemIcon } from './ItemIcon';

interface AdvancementsModalProps {
  unlockedIds: readonly AdvancementId[];
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  onClose: () => void;
}

export function AdvancementsModal({
  unlockedIds,
  blocksMined,
  blocksPlaced,
  mobsDefeated,
  onClose,
}: AdvancementsModalProps) {
  const [category, setCategory] = useState<AdvancementCategoryId>('all');
  const unlockedSet = useMemo(() => new Set<AdvancementId>(unlockedIds), [unlockedIds]);

  const items = useMemo(() => {
    const list = listAdvancementsForCategory(category);
    return [...list].sort((a, b) => {
      const ua = unlockedSet.has(a.id) ? 0 : 1;
      const ub = unlockedSet.has(b.id) ? 0 : 1;
      return ua - ub;
    });
  }, [category, unlockedSet]);

  const unlockedCount = unlockedSet.size;
  const pct = Math.round((unlockedCount / Math.max(1, TOTAL_ADVANCEMENTS)) * 100);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Достижения"
      data-testid="advancements-modal"
    >
      <div className="mc-panel w-full max-w-[680px] p-3.5 sm:p-4 flex flex-col gap-3 max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#242424]">Достижения</h2>
            <p className="text-[11px] text-[#4a4a4a] font-mono-num">
              Открыто {unlockedCount} из {TOTAL_ADVANCEMENTS} ({pct}%) · Добыто {blocksMined} · Построено {blocksPlaced} · Побеждено мобов {mobsDefeated}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer"
          >
            Закрыть [L]
          </button>
        </div>

        {/* Overall progress bar */}
        <div className="w-full h-3 bg-[#4a4a4a] border-2 border-[#262626] overflow-hidden">
          <div
            className="h-full bg-[#3ba545] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Category filter tabs */}
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Категории достижений">
          {ADVANCEMENT_CATEGORIES.map((cat) => {
            const active = cat.id === category;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(cat.id)}
                className={`${active ? 'mc-btn-primary' : 'mc-btn'} px-2.5 py-1 font-pixel text-[11px] cursor-pointer`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Advancements grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 overflow-y-auto pr-1 min-h-0 flex-1">
          {items.map((adv) => {
            const unlocked = unlockedSet.has(adv.id);
            return (
              <div
                key={adv.id}
                className="flex items-center gap-2.5 p-2 border-2 transition-colors"
                style={{
                  backgroundColor: unlocked ? '#d6ebd2' : '#b8b8b8',
                  borderColor: unlocked ? '#3b7a3d' : '#737373',
                }}
              >
                <div
                  className="w-10 h-10 shrink-0 flex items-center justify-center border-2"
                  style={{
                    backgroundColor: unlocked ? '#244a27' : '#525252',
                    borderColor: unlocked ? '#65c466' : '#3a3a3a',
                    opacity: unlocked ? 1 : 0.72,
                  }}
                >
                  <ItemIcon id={adv.icon} size={28} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-pixel text-xs text-[#1a1a1a] truncate">
                      {adv.title}
                    </span>
                    <span
                      className="text-[10px] font-mono-num font-bold shrink-0 px-1"
                      style={{
                        color: unlocked ? '#166534' : '#525252',
                        backgroundColor: unlocked ? 'rgba(74, 222, 128, 0.25)' : 'rgba(0,0,0,0.08)',
                      }}
                    >
                      {unlocked ? '✓' : `+${Math.round(adv.xpReward * 100)} XP`}
                    </span>
                  </div>
                  <p className="text-[11px] leading-snug text-[#374151] mt-0.5">
                    {adv.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
