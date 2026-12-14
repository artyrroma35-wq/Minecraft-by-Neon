import React, { useMemo } from 'react';
import type { HudSnapshot } from '../engine/MinecraftEngine';
import { evaluateNeoJournal } from '../game/neoQuests';

interface NeoJournalModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onOpenPalette: () => void;
}

const RANK_COLORS = ['#c6c6c6', '#84bd68', '#e6c24a', '#9fc5d6', '#d6b478'];

export const NeoJournalModal: React.FC<NeoJournalModalProps> = ({
  hud,
  onClose,
  onOpenPalette,
}) => {
  const summary = useMemo(
    () =>
      evaluateNeoJournal({
        blocksMined: hud.blocksMined,
        blocksPlaced: hud.blocksPlaced,
        mobsDefeated: hud.mobsDefeated,
        distanceMeters: hud.stats.distanceWalked,
        biomesVisitedCount: hud.biomesVisitedCount,
        structuresBuilt: hud.structuresBuilt,
        bestComboStreak: hud.comboBestStreak,
        advancementsUnlocked: hud.advancementsUnlocked,
      }),
    [
      hud.blocksMined,
      hud.blocksPlaced,
      hud.mobsDefeated,
      hud.stats.distanceWalked,
      hud.biomesVisitedCount,
      hud.structuresBuilt,
      hud.comboBestStreak,
      hud.advancementsUnlocked,
    ],
  );

  const rankColor = RANK_COLORS[summary.tierIndex] ?? '#e6c24a';

  return (
    <div
      data-testid="neo-journal-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Дневник испытаний"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundColor: 'rgba(12, 12, 12, 0.78)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mc-panel flex max-h-[92vh] w-full max-w-[700px] flex-col p-3.5 text-[#1f1f1f] sm:p-4">
        <div className="mb-2.5 flex items-center justify-between border-b-2 border-[#7b7b7b] pb-2">
          <div>
            <h2 className="font-pixel text-base text-[#242424] sm:text-lg">
              Дневник испытаний
            </h2>
            <p className="text-[11px] text-[#454545]">
              Прогресс и испытания мира · Горячая клавиша J
            </p>
          </div>
          <button
            type="button"
            data-testid="neo-journal-close"
            onClick={onClose}
            className="mc-btn px-3 py-1 text-[13px] font-bold text-white cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Mastery Rank Header */}
        <div className="mb-2.5 border-2 border-[#0e0e0e] bg-[#242424] p-3 text-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-[#a8a8a8]">
                Текущий ранг
              </div>
              <div
                className="font-pixel text-[18px] tracking-wide mc-text-shadow"
                style={{ color: rankColor }}
              >
                {summary.rankTitleRu}
              </div>
            </div>
            <div className="text-right tabular-nums">
              <div className="font-pixel text-[16px] text-[#8cc868]">
                {summary.completedCount} / {summary.totalCount}
              </div>
              <div className="text-[11px] text-[#b0b0b0]">
                Выполнено ({summary.overallPct}%)
              </div>
            </div>
          </div>

          <div className="mt-2 h-2.5 w-full overflow-hidden border border-black bg-[#141414]">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${summary.overallPct}%`,
                backgroundColor: '#558c3e',
              }}
            />
          </div>

          <div className="mt-2 grid grid-cols-4 gap-2 border-t border-white/10 pt-2 text-[11px] tabular-nums">
            <div className="text-[#c6c6c6]">
              Серия: <strong className="text-[#ffdf6b]">{hud.comboBestStreak}×</strong>
            </div>
            <div className="text-[#c6c6c6]">
              Биомы: <strong className="text-[#8cc868]">{hud.biomesVisitedCount}</strong>
            </div>
            <div className="text-[#c6c6c6]">
              Постройки: <strong className="text-[#f0f0f0]">{hud.structuresBuilt}</strong>
            </div>
            <div className="text-[#c6c6c6]">
              Пройдено: <strong className="text-white">{Math.floor(hud.stats.distanceWalked)} м</strong>
            </div>
          </div>
        </div>

        {/* 8 Live Challenges */}
        <div className="grid max-h-[430px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
          {summary.challenges.map((ch) => (
            <div
              key={ch.id}
              data-testid={`neo-challenge-${ch.id}`}
              className={`border-2 p-2 ${
                ch.completed
                  ? 'border-[#3b6e39] bg-[#d3e6cf]'
                  : 'border-[#737373] bg-[#b8b8b8]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-[12px] font-bold leading-tight text-[#1a1a1a]">
                  {ch.completed ? '✓ ' : ''}
                  {ch.titleRu}
                </div>
                <span className="shrink-0 border border-[#0e0e0e] bg-[#2c2c2c] px-1.5 py-0.5 text-[10px] font-bold text-[#ffdf6b] tabular-nums">
                  +{ch.rewardXpLevels} ур.
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-[#3a3a3a]">{ch.descriptionRu}</div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden border border-[#242424] bg-[#3a3a3a]">
                  <div
                    className="h-full transition-all duration-200"
                    style={{
                      width: `${ch.progressPct}%`,
                      backgroundColor: ch.completed ? '#4b803e' : '#7b7b7b',
                    }}
                  />
                </div>
                <span className="text-[11px] font-bold text-[#222222] tabular-nums">
                  {ch.current}/{ch.target}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-2.5 flex items-center justify-between border-t-2 border-[#7b7b7b] pt-2.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenPalette();
            }}
            className="mc-btn px-3 py-1.5 font-pixel text-[11px] cursor-pointer"
          >
            Быстрые команды (K)
          </button>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn-primary px-4 py-1.5 font-pixel text-[11px] cursor-pointer"
          >
            Вернуться в игру
          </button>
        </div>
      </div>
    </div>
  );
};
