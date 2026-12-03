import { useMemo, useState } from 'react';
import { TOTAL_ADVANCEMENTS, type AdvancementId } from '../game/advancements';
import {
  ADVANCEMENT_CATEGORIES,
  listAdvancementsForCategory,
  type AdvancementCategoryId,
} from '../game/debugHud';
import {
  computeExplorerRank,
  formatDistanceWalkedRu,
  formatPlayTimeRu,
  type PersistedWorldStats,
} from '../game/worldStats';
import { ItemIcon } from './ItemIcon';

interface AdvancementsModalProps {
  unlockedIds: readonly AdvancementId[];
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  dayCount: number;
  seed: string;
  stats: PersistedWorldStats;
  onClose: () => void;
}

export function AdvancementsModal({
  unlockedIds,
  blocksMined,
  blocksPlaced,
  mobsDefeated,
  dayCount,
  seed,
  stats,
  onClose,
}: AdvancementsModalProps) {
  const [activeTab, setActiveTab] = useState<'advancements' | 'stats'>('advancements');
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
  const rank = useMemo(
    () =>
      computeExplorerRank({
        ...stats,
        blocksMined,
        blocksPlaced,
        mobsDefeated,
        advancementsUnlocked: unlockedCount,
        advancementsTotal: TOTAL_ADVANCEMENTS,
      }),
    [stats, blocksMined, blocksPlaced, mobsDefeated, unlockedCount],
  );

  const statTiles = [
    { label: 'Время в мире', value: formatPlayTimeRu(stats.playTimeSeconds), accent: '#1e3a8a' },
    { label: 'Пройдено пути', value: formatDistanceWalkedRu(stats.distanceWalked), accent: '#166534' },
    { label: 'Добыто блоков', value: blocksMined.toLocaleString('ru-RU'), accent: '#7c2d12' },
    { label: 'Построено блоков', value: blocksPlaced.toLocaleString('ru-RU'), accent: '#365314' },
    { label: 'Побеждено мобов', value: mobsDefeated.toLocaleString('ru-RU'), accent: '#7f1d1d' },
    { label: 'Прыжков', value: stats.jumps.toLocaleString('ru-RU'), accent: '#0f766e' },
    { label: 'Прожито дней', value: `День ${dayCount}`, accent: '#854d0e' },
    { label: 'Смертей', value: stats.deaths.toLocaleString('ru-RU'), accent: '#581c87' },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Достижения и статистика"
      data-testid="advancements-modal"
    >
      <div className="mc-panel w-full max-w-[700px] p-3.5 sm:p-4 flex flex-col gap-3 max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-pixel text-base sm:text-lg text-[#242424]">
              {activeTab === 'advancements' ? 'Достижения' : 'Статистика мира'}
            </h2>
            <p className="text-[11px] text-[#4a4a4a] font-mono-num">
              Открыто {unlockedCount} из {TOTAL_ADVANCEMENTS} ({pct}%) · Сид {seed}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="tab-advancements-btn"
              aria-pressed={activeTab === 'advancements'}
              onClick={() => setActiveTab('advancements')}
              className={`${activeTab === 'advancements' ? 'mc-btn-primary' : 'mc-btn'} px-2.5 py-1.5 font-pixel text-xs cursor-pointer whitespace-nowrap`}
            >
              Достижения
            </button>
            <button
              type="button"
              data-testid="tab-stats-btn"
              aria-pressed={activeTab === 'stats'}
              onClick={() => setActiveTab('stats')}
              className={`${activeTab === 'stats' ? 'mc-btn-primary' : 'mc-btn'} px-2.5 py-1.5 font-pixel text-xs cursor-pointer whitespace-nowrap`}
            >
              Статистика
            </button>
            <button
              type="button"
              onClick={onClose}
              className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer whitespace-nowrap"
            >
              Закрыть [L]
            </button>
          </div>
        </div>

        {/* Overall progress bar */}
        <div className="w-full h-3 bg-[#4a4a4a] border-2 border-[#262626] overflow-hidden">
          <div
            className="h-full bg-[#3ba545] transition-all duration-300"
            style={{ width: `${pct}%` }}
          />
        </div>

        {activeTab === 'advancements' ? (
          <>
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
                    className={`${active ? 'mc-btn-primary' : 'mc-btn'} px-2.5 py-1 font-pixel text-[11px] cursor-pointer whitespace-nowrap`}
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
          </>
        ) : (
          <div className="flex flex-col gap-3 overflow-y-auto pr-1" data-testid="world-stats-panel">
            {/* Deterministic Explorer Rank banner */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 bg-[#242830] border-2 border-[#475569] text-white">
              <div>
                <div className="text-[11px] text-[#94a3b8]">Ранг исследователя · Уровень {rank.tier}/5</div>
                <div className="font-pixel text-base text-[#facc15] mc-text-shadow mt-0.5">
                  {rank.title}
                </div>
              </div>
              <div className="text-[11px] text-[#cbd5e1] sm:text-right max-w-[300px]">
                {rank.nextMilestoneHint}
              </div>
            </div>

            {/* 8-Tile Tabular-Nums Statistics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {statTiles.map((tile) => (
                <div
                  key={tile.label}
                  className="p-2.5 bg-[#b8b8b8] border-2 border-[#6e6e6e] flex flex-col justify-between gap-1"
                >
                  <span className="text-[10px] font-semibold text-[#3f3f46]">{tile.label}</span>
                  <span
                    className="font-pixel text-sm sm:text-base font-mono-num"
                    style={{ color: tile.accent }}
                  >
                    {tile.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
