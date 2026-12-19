import { useEffect, useState } from 'react';
import {
  getActiveQuestSummary,
  type QuestDefinition,
  type QuestJournalState,
  STORY_QUESTS,
} from '../game/quests';
import { tItemName } from '../game/i18n';
import { ItemIcon } from './ItemIcon';

interface NearestDungeonSummary {
  id: string;
  nameRu: string;
  x: number;
  y: number;
  z: number;
  distance: number;
}

interface QuestJournalModalProps {
  questState: QuestJournalState;
  nearestDungeon: NearestDungeonSummary | null;
  discoveredDungeonsCount: number;
  generatingContract: boolean;
  onSelectTrackedQuest: (questId: string) => void;
  onClaimReward: (questId: string) => void;
  onGenerateContract: () => void;
  onTrackNearestDungeon: () => void;
  onTeleportNearestDungeon: () => void;
  onClose: () => void;
}

export function QuestJournalModal({
  questState,
  nearestDungeon,
  discoveredDungeonsCount,
  generatingContract,
  onSelectTrackedQuest,
  onClaimReward,
  onGenerateContract,
  onTrackNearestDungeon,
  onTeleportNearestDungeon,
  onClose,
}: QuestJournalModalProps) {
  const [tab, setTab] = useState<'story' | 'dynamic'>('story');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyQ') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const summary = getActiveQuestSummary(questState);
  const visibleQuests: readonly QuestDefinition[] =
    tab === 'story' ? STORY_QUESTS : questState.dynamicQuests;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4"
      data-testid="quest-journal-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Кодекс приключений"
    >
      <div className="mc-panel-dark w-full max-w-[820px] max-h-[90vh] flex flex-col text-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b-2 border-[#121216] bg-[#191a20]">
          <div>
            <h2 className="font-pixel text-sm sm:text-base text-[#f5f5f2] mc-text-shadow">
              Кодекс приключений · Подземелья и Алхимия
            </h2>
            <p className="font-mono-num text-[11px] text-white/65 tabular-nums">
              Сюжет: {summary.completedStoryCount}/{summary.totalStoryCount} · Открыто склепов:{' '}
              {discoveredDungeonsCount} · Наград к получению: {summary.unclaimedCount}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="mc-btn px-3 py-1 font-pixel text-xs cursor-pointer"
            data-testid="quest-close-btn"
          >
            Закрыть [Q / Esc]
          </button>
        </div>

        {/* Dungeon Navigation Bar */}
        <div className="px-4 py-2.5 bg-[#14151a] border-b border-[#262832] flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-pixel text-[11px] text-[#ffdf6b]">
              {nearestDungeon
                ? `Ближайшее подземелье: ${nearestDungeon.nameRu}`
                : 'Подземелья доступны в Обычном мире'}
            </div>
            {nearestDungeon && (
              <div className="font-mono-num text-[11px] text-white/70 tabular-nums">
                Координаты входа: {nearestDungeon.x}, {nearestDungeon.y}, {nearestDungeon.z} · Дистанция ~
                {nearestDungeon.distance}м
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {nearestDungeon && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onTrackNearestDungeon();
                    onClose();
                  }}
                  className="mc-btn-primary px-2.5 py-1 font-pixel text-[11px] cursor-pointer"
                  data-testid="quest-track-dungeon-btn"
                >
                  Указать путь
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onTeleportNearestDungeon();
                    onClose();
                  }}
                  className="mc-btn px-2.5 py-1 font-pixel text-[11px] cursor-pointer"
                  data-testid="quest-tp-dungeon-btn"
                >
                  К входу (/dungeon tp)
                </button>
              </>
            )}
          </div>
        </div>

        {/* Tabs & Decision 2 Contract Generator */}
        <div className="px-4 pt-3 pb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('story')}
              className={`${tab === 'story' ? 'mc-btn-primary' : 'mc-btn'} px-3 py-1 font-pixel text-[11px] cursor-pointer`}
              data-testid="quest-tab-story"
            >
              Сюжетные контракты ({STORY_QUESTS.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('dynamic')}
              className={`${tab === 'dynamic' ? 'mc-btn-primary' : 'mc-btn'} px-3 py-1 font-pixel text-[11px] cursor-pointer`}
              data-testid="quest-tab-dynamic"
            >
              Поручения ({questState.dynamicQuests.length})
            </button>
          </div>
          <button
            type="button"
            disabled={generatingContract}
            onClick={() => {
              setTab('dynamic');
              onGenerateContract();
            }}
            className="mc-btn px-3 py-1 font-pixel text-[11px] text-[#ffdf6b] cursor-pointer disabled:opacity-60"
            data-testid="quest-generate-contract-btn"
          >
            {generatingContract ? 'Decision 2 подбирает…' : '+ Новый контракт (Decision 2)'}
          </button>
        </div>

        {/* Quest List */}
        <div className="px-4 pb-4 overflow-y-auto flex flex-col gap-2.5">
          {visibleQuests.length === 0 ? (
            <div className="bg-[#16171d] border border-[#2a2d38] p-5 text-center">
              <div className="font-pixel text-xs text-white/80 mb-1">
                Пока нет активных динамических поручений
              </div>
              <p className="text-xs text-white/55">
                Нажмите «+ Новый контракт (Decision 2)», чтобы получить персональное задание под ваше состояние мира.
              </p>
            </div>
          ) : (
            visibleQuests.map((quest) => {
              const entry = questState.entries[quest.id] ?? {
                id: quest.id,
                progress: 0,
                completed: false,
                claimed: false,
              };
              const isTracked = questState.activeQuestId === quest.id;
              const pct = Math.min(100, Math.round((entry.progress / Math.max(1, quest.targetCount)) * 100));

              return (
                <div
                  key={quest.id}
                  className={`p-3 border-2 ${
                    entry.claimed
                      ? 'bg-[#151816] border-[#293d2d]'
                      : isTracked
                        ? 'bg-[#1d1f29] border-[#c9982c]'
                        : 'bg-[#16171d] border-[#262934]'
                  }`}
                  data-testid={`quest-card-${quest.id}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-pixel text-xs text-white mc-text-shadow">
                          {quest.titleRu}
                        </span>
                        {isTracked && !entry.claimed && (
                          <span className="font-pixel text-[10px] text-[#ffdf6b]">[Активен]</span>
                        )}
                        {entry.claimed && (
                          <span className="font-pixel text-[10px] text-[#7ec850]">[Выполнен]</span>
                        )}
                      </div>
                      <p className="text-xs text-white/75 mt-1">{quest.descriptionRu}</p>
                      <div className="text-[11px] text-white/50 mt-0.5">
                        Ориентир: {quest.waypointHintRu}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {entry.completed && !entry.claimed ? (
                        <button
                          type="button"
                          onClick={() => onClaimReward(quest.id)}
                          className="mc-btn-primary px-3 py-1 font-pixel text-[11px] cursor-pointer"
                          data-testid={`quest-claim-${quest.id}`}
                        >
                          Забрать награду
                        </button>
                      ) : !entry.claimed && !isTracked ? (
                        <button
                          type="button"
                          onClick={() => onSelectTrackedQuest(quest.id)}
                          className="mc-btn px-2.5 py-1 font-pixel text-[11px] cursor-pointer"
                        >
                          Отслеживать
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {/* Progress + Rewards Row */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-1 min-w-[160px]">
                      <div className="flex-1 h-2 bg-[#0c0d10] border border-[#2c2f3b]">
                        <div
                          className={`h-full ${entry.completed ? 'bg-[#7ec850]' : 'bg-[#d99f2b]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="font-mono-num text-[11px] text-white/85 tabular-nums">
                        {entry.progress}/{quest.targetCount}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-pixel text-[10px] text-white/55">Награда:</span>
                      {quest.rewards.map((rew, idx) => (
                        <div
                          key={`${quest.id}-r-${idx}`}
                          className="flex items-center gap-1 bg-[#111217] border border-[#2c2f3b] px-1.5 py-0.5"
                          title={tItemName(rew.id)}
                        >
                          <ItemIcon id={rew.id} count={rew.count} size={18} />
                          <span className="text-[10px] text-white/80">{tItemName(rew.id)}</span>
                        </div>
                      ))}
                      {quest.xpLevels > 0 && (
                        <span className="font-mono-num text-[10px] text-[#7ec850] tabular-nums">
                          +{quest.xpLevels} ур. XP
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
