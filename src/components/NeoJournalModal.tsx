import React, { useMemo } from 'react';
import type { HudSnapshot } from '../engine/MinecraftEngine';
import { evaluateNeoJournal } from '../game/neoQuests';

interface NeoJournalModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onOpenPalette: () => void;
}

const RANK_COLORS = ['#94a3b8', '#4ade80', '#fbbf24', '#38bdf8', '#c084fc'];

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

  const rankColor = RANK_COLORS[summary.tierIndex] ?? '#38bdf8';

  return (
    <div
      data-testid="neo-journal-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Дневник мастерства Neo"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.78)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mc-panel flex max-h-[92vh] w-full max-w-[700px] flex-col p-3.5 text-[#1f1f1f] sm:p-4">
        <div className="mb-2.5 flex items-center justify-between border-b-2 border-[#7b7b7b] pb-2">
          <div>
            <h2 className="font-pixel text-base text-[#242424] sm:text-lg">
              Дневник мастерства Neo
            </h2>
            <p className="text-[11px] text-[#454545]">
              Живые испытания мира · Горячая клавиша J
            </p>
          </div>
          <button
            type="button"
            data-testid="neo-journal-close"
            onClick={onClose}
            className="mc-btn px-3 py-1 text-[13px] font-bold text-white"
          >
            ✕
          </button>
        </div>

        {/* Mastery Rank Header */}
        <div className="mb-2.5 border-2 border-[#373737] bg-[#21242b] p-3 text-white">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">
                Текущий ранг мастера
              </div>
              <div
                className="text-[20px] font-black tracking-wide drop-shadow-[1px_1px_0_#000]"
                style={{ color: rankColor }}
              >
                {summary.rankTitleRu}
              </div>
            </div>
            <div className="text-right tabular-nums">
              <div className="text-[18px] font-bold text-emerald-300">
                {summary.completedCount} / {summary.totalCount}
              </div>
              <div className="text-[11px] text-zinc-400">
                Выполнено ({summary.overallPct}%)
              </div>
            </div>
          </div>

          <div className="mt-2 h-2.5 w-full overflow-hidden border border-black bg-[#101216]">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${summary.overallPct}%`,
                backgroundColor: rankColor,
              }}
            />
          </div>

          <div className="mt-2 grid grid-cols-4 gap-2 border-t border-white/10 pt-2 text-[11px] tabular-nums">
            <div className="text-zinc-300">
              Серия ударов: <strong className="text-amber-300">{hud.comboBestStreak}×</strong>
            </div>
            <div className="text-zinc-300">
              Биомы: <strong className="text-emerald-300">{hud.biomesVisitedCount}</strong>
            </div>
            <div className="text-zinc-300">
              Постройки: <strong className="text-sky-300">{hud.structuresBuilt}</strong>
            </div>
            <div className="text-zinc-300">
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
                  ? 'border-[#2f6f3e] bg-[#dff5e3]'
                  : 'border-[#7c7c7c] bg-[#dedede]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="text-[12px] font-bold leading-tight text-[#1a1a1a]">
                  {ch.completed ? '✓ ' : ''}
                  {ch.titleRu}
                </div>
                <span className="shrink-0 border border-black/30 bg-[#272a30] px-1.5 py-0.5 text-[10px] font-bold text-amber-300 tabular-nums">
                  +{ch.rewardXpLevels} ур.
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-[#454545]">{ch.descriptionRu}</div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-2 flex-1 overflow-hidden border border-[#3a3a3a] bg-[#2a2a2a]">
                  <div
                    className="h-full transition-all duration-200"
                    style={{
                      width: `${ch.progressPct}%`,
                      backgroundColor: ch.completed ? '#22c55e' : ch.accentColor,
                    }}
                  />
                </div>
                <span className="text-[11px] font-bold text-[#222] tabular-nums">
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
            className="mc-btn px-3 py-1.5 text-[12px] font-bold text-amber-200"
          >
            Палитра действий (K)
          </button>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-4 py-1.5 text-[13px] font-bold text-white"
          >
            Вернуться в игру
          </button>
        </div>
      </div>
    </div>
  );
};
