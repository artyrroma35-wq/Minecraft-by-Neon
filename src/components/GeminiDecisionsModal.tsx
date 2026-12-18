import { useCallback, useEffect, useState } from 'react';
import {
  evaluateGeminiDecision,
  type DecisionEvaluateResponse,
  type DecisionHistoryEntry,
  type DecisionMode,
  type DirectorActionRecommendation,
  type NormalizedDecisionAnswer,
  type RustWorldTelemetry,
} from '../services/geminiDecisions';

export interface GeminiDecisionsModalProps {
  initialMode?: DecisionMode;
  isPlaying: boolean;
  telemetry: RustWorldTelemetry;
  autoDirectorEnabled: boolean;
  chatShieldEnabled: boolean;
  history: DecisionHistoryEntry[];
  onToggleAutoDirector: () => void;
  onToggleChatShield: () => void;
  onRecordDecision: (entry: Omit<DecisionHistoryEntry, 'id' | 'timestamp'>) => void;
  onCaptureSnapshot: () => Promise<string | null>;
  onApplyDirectorAction: (action: DirectorActionRecommendation) => string;
  onLaunchSeed: (seedText: string, creative: boolean) => void;
  onSendSafeChat: (message: string) => void;
  onClose: () => void;
}

interface ModeUiMeta {
  id: DecisionMode;
  tabLabel: string;
  title: string;
  description: string;
  actionLabel: string;
  needsText: boolean;
  supportsSnapshot: boolean;
  placeholder: string;
  defaultText: string;
}

const MODE_LIST: ModeUiMeta[] = [
  {
    id: 'world_director',
    tabLabel: 'ИИ-директор',
    title: 'Живой ИИ-директор мира',
    description:
      'Оценивает телеметрию и кадр, выбирая событие в реальном 3D-мире: страж-голем, торговец, аванпост, погода, закат, патруль или рейд.',
    actionLabel: 'Запросить вердикт директора',
    needsText: false,
    supportsSnapshot: true,
    placeholder: '',
    defaultText: '',
  },
  {
    id: 'combat_tactics',
    tabLabel: 'Бой / Тактика',
    title: 'Боевой советник выживания',
    description:
      'Разбирает HP, голод, броню, биом и время суток: решает, нужно ли лечение, призыв голема/волков, башня-укрытие или контр-рейд.',
    actionLabel: 'Боевой анализ (Decision 2)',
    needsText: false,
    supportsSnapshot: true,
    placeholder: '',
    defaultText: '',
  },
  {
    id: 'world_architect',
    tabLabel: 'Архитектор',
    title: '3D-Архитектор и постановка света',
    description:
      'По 3D-кадру (medium-res) и биому выбирает лучший чертёж из 10 построек + LUT/шейдер и позволяет возвести его в 1 клик.',
    actionLabel: 'Подобрать чертёж и свет',
    needsText: false,
    supportsSnapshot: true,
    placeholder: '',
    defaultText: '',
  },
  {
    id: 'scene_critic',
    tabLabel: 'Оценка кадра',
    title: 'Мультимодальный критик сцены',
    description:
      'Оценивает композицию, архитектуру и витринность текущего 3D-кадра (score + bool + choice) с мгновенной постройкой рекомендации.',
    actionLabel: 'Оценить текущий кадр',
    needsText: false,
    supportsSnapshot: true,
    placeholder: '',
    defaultText: '',
  },
  {
    id: 'seed_triage',
    tabLabel: 'Сид / Идея',
    title: 'Классификатор сида и сценария',
    description:
      'Разбирает текстовое описание мира или сида: архетип, сложность, режим (Творчество/Выживание) и запуск мира в 1 клик.',
    actionLabel: 'Классифицировать сид',
    needsText: true,
    supportsSnapshot: false,
    placeholder: 'Например: Каменная крепость на острове в штормовом океане',
    defaultText: 'Построить каменную крепость и сторожевую башню у озера',
  },
  {
    id: 'chat_moderation',
    tabLabel: 'Чат-фильтр',
    title: 'Щит модерации и маршрутизация чата',
    description:
      'Проверяет сообщение до отправки в чат: безопасность (bool), категорию команды (choice) и срочность (score).',
    actionLabel: 'Проверить сообщение',
    needsText: true,
    supportsSnapshot: false,
    placeholder: 'Например: Кто пойдёт вместе в шахту за алмазами?',
    defaultText: 'Ребята, я построил маяк на холме — прилетайте посмотреть!',
  },
];

const MODE_MAP = Object.fromEntries(MODE_LIST.map((m) => [m.id, m])) as Record<DecisionMode, ModeUiMeta>;

function SegmentedMeter({ ratio, tone }: { ratio: number; tone: 'emerald' | 'crimson' | 'amber' }) {
  const segments = 12;
  const filled = Math.round(Math.max(0, Math.min(1, ratio)) * segments);
  const fillColor =
    tone === 'crimson'
      ? 'bg-[#c93434] border-[#ff6b6b]'
      : tone === 'amber'
        ? 'bg-[#c98b24] border-[#ffd166]'
        : 'bg-[#4f8f34] border-[#86c963]';

  return (
    <div className="grid grid-cols-12 gap-0.5 bg-[#09090a] border-2 border-[#2a2a2e] p-0.5">
      {Array.from({ length: segments }).map((_, idx) => (
        <div
          key={idx}
          className={`h-2 ${
            idx < filled ? `${fillColor} border-t` : 'bg-[#1a1a1d]'
          }`}
        />
      ))}
    </div>
  );
}

function AnswerCard({ answer }: { answer: NormalizedDecisionAnswer }) {
  const pct = Math.round(answer.confidence * 100);
  const typeTag = answer.type === 'noul' ? 'BOOL' : answer.type === 'choice' ? 'CHOICE' : 'SCORE';

  return (
    <div
      data-testid={`decision-answer-${answer.key}`}
      className="bg-[#111113] border-2 border-[#2c2c30] p-3 flex flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-[#f2f2f0]">{answer.label}</span>
        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 bg-[#202024] border border-[#3a3a40] text-[#d4d4d8]">
          {typeTag} · {pct}%
        </span>
      </div>

      {answer.type === 'noul' && (
        <>
          <div className="flex items-center justify-between text-xs">
            <span className={`font-pixel ${answer.verdict ? 'text-[#86c963]' : 'text-[#ef6666]'}`}>
              {answer.verdict ? 'ДА' : 'НЕТ'}
            </span>
            <span className="font-mono text-[#a8a8b2]">
              P(да) = {(answer.noul * 100).toFixed(1)}%
            </span>
          </div>
          <SegmentedMeter ratio={answer.noul} tone={answer.verdict ? 'emerald' : 'crimson'} />
        </>
      )}

      {answer.type === 'score' && (
        <>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-pixel text-sm text-[#f0c05a]">{answer.topLevelLabel}</span>
            <span className="font-mono text-xs text-[#d4d4d8]">
              {answer.score.toFixed(2)} / {answer.maxScore}
            </span>
          </div>
          <SegmentedMeter ratio={answer.normalized} tone="amber" />
        </>
      )}

      {answer.type === 'choice' && (
        <>
          <div className="font-pixel text-xs text-[#f5f5f0]">{answer.choiceLabel}</div>
          <div className="flex flex-col gap-1.5 mt-0.5">
            {answer.probabilities.slice(0, 4).map((opt, idx) => (
              <div key={opt.id} className="grid grid-cols-[1fr_84px_38px] items-center gap-2 text-[11px]">
                <span className={idx === 0 ? 'text-[#ffffff] font-bold truncate' : 'text-[#a1a1aa] truncate'}>
                  {opt.label}
                </span>
                <div className="h-2 bg-[#09090a] border border-[#2a2a2e] overflow-hidden">
                  <div
                    className={`h-full ${idx === 0 ? 'bg-[#b92d2d]' : 'bg-[#46464f]'}`}
                    style={{ width: `${Math.max(2, Math.round(opt.probability * 100))}%` }}
                  />
                </div>
                <span className="font-mono text-right text-[#d4d4d8]">
                  {Math.round(opt.probability * 100)}%
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function GeminiDecisionsModal({
  initialMode = 'world_director',
  isPlaying,
  telemetry,
  autoDirectorEnabled,
  chatShieldEnabled,
  history,
  onToggleAutoDirector,
  onToggleChatShield,
  onRecordDecision,
  onCaptureSnapshot,
  onApplyDirectorAction,
  onLaunchSeed,
  onSendSafeChat,
  onClose,
}: GeminiDecisionsModalProps) {
  const [activeMode, setActiveMode] = useState<DecisionMode>(initialMode);
  const [textInput, setTextInput] = useState<string>(MODE_MAP[initialMode].defaultText);
  const [includeSnapshot, setIncludeSnapshot] = useState<boolean>(isPlaying);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<DecisionEvaluateResponse | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState<boolean>(false);

  useEffect(() => {
    setActiveMode(initialMode);
    setTextInput(MODE_MAP[initialMode].defaultText);
    setResult(null);
    setErrorMsg(null);
    setActionFeedback(null);
  }, [initialMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const modeMeta = MODE_MAP[activeMode];

  const handleSelectMode = (mode: DecisionMode) => {
    setActiveMode(mode);
    setTextInput(MODE_MAP[mode].defaultText);
    setResult(null);
    setErrorMsg(null);
    setActionFeedback(null);
    setShowHistory(false);
  };

  const handleRun = useCallback(async () => {
    if (busy) return;
    if (modeMeta.needsText && textInput.trim().length === 0) {
      setErrorMsg('Введите текст для проверки.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setActionFeedback(null);

    try {
      let screenshotDataUrl: string | null = null;
      if (modeMeta.supportsSnapshot && includeSnapshot && isPlaying) {
        screenshotDataUrl = await onCaptureSnapshot();
      }

      const data = await evaluateGeminiDecision({
        mode: activeMode,
        telemetry,
        screenshotDataUrl,
        textInput: modeMeta.needsText ? textInput.trim() : undefined,
      });

      setResult(data);
      const firstChoice = data.answers.find((a) => a.type === 'choice');
      const headline =
        data.directorAction?.label ??
        (firstChoice && firstChoice.type === 'choice' ? firstChoice.choiceLabel : modeMeta.tabLabel);
      const topConf = data.directorAction?.confidence ?? data.answers[0]?.confidence ?? 0;

      onRecordDecision({
        mode: activeMode,
        source: 'manual',
        elapsedMs: data.elapsedMs,
        headline,
        confidence: topConf,
        response: data,
      });
    } catch (err: unknown) {
      setResult(null);
      setErrorMsg(err instanceof Error ? err.message : 'Сбой подключения к Gemini Decisions API.');
    } finally {
      setBusy(false);
    }
  }, [
    activeMode,
    busy,
    includeSnapshot,
    isPlaying,
    modeMeta.needsText,
    modeMeta.supportsSnapshot,
    modeMeta.tabLabel,
    onCaptureSnapshot,
    onRecordDecision,
    telemetry,
    textInput,
  ]);

  const seedSafe = result?.answers.find((a) => a.key === 'is_safe_prompt');
  const seedCreative = result?.answers.find((a) => a.key === 'recommended_creative');
  const chatSafe = result?.answers.find((a) => a.key === 'is_safe');

  return (
    <div
      data-testid="gemini-decisions-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-3 sm:p-5 select-none"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mc-brutal-slab w-full max-w-[820px] max-h-[92vh] flex flex-col overflow-hidden">
        {/* Brutal Iron Header */}
        <div className="px-4 py-3 bg-[#101012] border-b-4 border-[#060607] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="font-pixel text-sm sm:text-base text-[#f5f5f2] tracking-wider uppercase mc-text-shadow">
                GEMINI DECISION 2
              </h2>
              <span className="font-mono text-[10px] font-bold uppercase px-1.5 py-0.5 bg-[#8f1d1d] border border-[#140505] text-[#fff2f2]">
                0 ТОКЕНОВ · КАЛИБРОВКА
              </span>
            </div>
            <p className="text-[11px] text-[#9b9ba4] mt-0.5">
              Горячие клавиши: <span className="font-mono text-[#e4e4e7]">G</span> — панель ·{' '}
              <span className="font-mono text-[#e4e4e7]">V</span> — мгновенный импульс в мире · Чат:{' '}
              <span className="font-mono text-[#e4e4e7]">/director /tactics /architect /critic</span>
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="decision-history-toggle"
              onClick={() => setShowHistory((v) => !v)}
              className={`px-2.5 py-1.5 font-mono font-bold text-xs cursor-pointer ${
                showHistory ? 'mc-brutal-btn-crimson' : 'mc-btn'
              }`}
            >
              Журнал ({history.length})
            </button>
            <button
              type="button"
              data-testid="gemini-decisions-close"
              onClick={onClose}
              className="mc-btn px-3 py-1.5 font-mono font-bold text-xs cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Live Autonomous Integration Controls */}
        <div className="px-4 py-2 bg-[#141417] border-b-2 border-[#26262b] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="decision-auto-director-toggle"
              onClick={onToggleAutoDirector}
              className={`px-2.5 py-1 font-mono font-bold text-[11px] uppercase tracking-wide cursor-pointer border-2 ${
                autoDirectorEnabled
                  ? 'bg-[#3b6a2c] border-[#11240b] text-[#ffffff]'
                  : 'bg-[#222227] border-[#0a0a0c] text-[#b4b4be]'
              }`}
            >
              АВТО-ДИРЕКТОР: {autoDirectorEnabled ? 'ВКЛ (45с)' : 'ВЫКЛ'}
            </button>
            <button
              type="button"
              data-testid="decision-chat-shield-toggle"
              onClick={onToggleChatShield}
              className={`px-2.5 py-1 font-mono font-bold text-[11px] uppercase tracking-wide cursor-pointer border-2 ${
                chatShieldEnabled
                  ? 'bg-[#8f1d1d] border-[#1c0606] text-[#ffffff]'
                  : 'bg-[#222227] border-[#0a0a0c] text-[#b4b4be]'
              }`}
            >
              ЩИТ ЧАТА: {chatShieldEnabled ? 'ВКЛ' : 'ВЫКЛ'}
            </button>
          </div>
          <div className="font-mono text-[11px] text-[#9c9ca6]">
            {isPlaying
              ? `HP ${telemetry.health}/20 · Голод ${telemetry.hunger}/20 · ${telemetry.biome ?? 'Мир'} · День ${telemetry.dayCount ?? 1}`
              : 'Меню запуска · Зайдите в мир для 3D-действий'}
          </div>
        </div>

        {/* 6 Mode Tabs */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-2 bg-[#0d0d0f] border-b-2 border-[#26262b]">
          {MODE_LIST.map((m) => {
            const active = !showHistory && m.id === activeMode;
            return (
              <button
                key={m.id}
                type="button"
                data-testid={`decision-tab-${m.id}`}
                onClick={() => handleSelectMode(m.id)}
                className={`py-2 px-1.5 font-mono font-bold text-[11px] cursor-pointer truncate ${
                  active ? 'mc-brutal-btn-crimson' : 'mc-btn'
                }`}
              >
                {m.tabLabel}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto flex-1 flex flex-col gap-3 bg-[#17171a]">
          {showHistory ? (
            <div className="flex flex-col gap-2" data-testid="decision-history-list">
              <div className="text-xs text-[#a1a1aa]">
                Последние калиброванные решения сессии (ручные, Авто-Директор, клавиша V и чат-команды):
              </div>
              {history.length === 0 ? (
                <div className="bg-[#111113] border-2 border-[#2c2c30] p-4 text-xs text-[#8a8a94]">
                  Журнал пока пуст. Запустите любой анализ или нажмите <span className="font-mono text-[#e4e4e7]">V</span> в игре.
                </div>
              ) : (
                history.map((entry) => (
                  <div
                    key={entry.id}
                    className="bg-[#111113] border-2 border-[#2c2c30] p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-pixel text-xs text-[#f5f5f2]">{entry.headline}</span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 bg-[#202024] border border-[#3a3a40] text-[#d4d4d8]">
                          {MODE_MAP[entry.mode]?.tabLabel ?? entry.mode}
                        </span>
                        <span className="font-mono text-[10px] text-[#9b9ba4]">
                          {Math.round(entry.confidence * 100)}% · {entry.elapsedMs} мс · {entry.source}
                        </span>
                      </div>
                      {entry.appliedMessage && (
                        <div className="text-[11px] text-[#86c963] mt-1">{entry.appliedMessage}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveMode(entry.mode);
                          setResult(entry.response);
                          setShowHistory(false);
                        }}
                        className="mc-btn px-2.5 py-1 font-pixel text-[10px] cursor-pointer"
                      >
                        Детали
                      </button>
                      {isPlaying && entry.response.directorAction && (
                        <button
                          type="button"
                          onClick={() => {
                            const msg = onApplyDirectorAction(entry.response.directorAction!);
                            setActionFeedback(msg);
                            setShowHistory(false);
                          }}
                          className="mc-btn-primary px-2.5 py-1 font-pixel text-[10px] cursor-pointer"
                        >
                          Повторить
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : (
            <>
              <div className="border-l-4 border-[#a82424] pl-3 py-0.5">
                <h3 className="font-mono font-bold text-sm text-[#f5f5f2]">{modeMeta.title}</h3>
                <p className="text-xs text-[#b5b5bf] mt-1 leading-relaxed">{modeMeta.description}</p>
              </div>

              {modeMeta.needsText && (
                <textarea
                  data-testid="decision-text-input"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder={modeMeta.placeholder}
                  rows={2}
                  maxLength={500}
                  className="w-full bg-[#0c0c0e] border-2 border-[#34343a] focus:border-[#b92d2d] p-2.5 text-xs text-white outline-none resize-none select-text"
                />
              )}

              {/* Run Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[#111113] border-2 border-[#2a2a30] p-2.5">
                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    data-testid="decision-run-btn"
                    disabled={busy}
                    onClick={() => void handleRun()}
                    className="mc-brutal-btn-crimson px-4 py-2 font-mono font-bold text-xs uppercase tracking-wide cursor-pointer"
                  >
                    {busy ? 'ОПРОС DECISION 2...' : modeMeta.actionLabel}
                  </button>

                  {modeMeta.supportsSnapshot && (
                    <label className="flex items-center gap-2 text-xs text-[#d4d4d8] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeSnapshot && isPlaying}
                        disabled={!isPlaying}
                        onChange={(e) => setIncludeSnapshot(e.target.checked)}
                        className="accent-[#b92d2d]"
                      />
                      <span>
                        {isPlaying
                          ? `Прикрепить 3D-кадр (${activeMode === 'world_architect' || activeMode === 'scene_critic' ? 'medium' : 'low'})`
                          : '3D-кадр доступен в мире'}
                      </span>
                    </label>
                  )}
                </div>

                <div className="font-mono text-[11px] text-[#9b9ba4]">
                  Поз: {Math.round(telemetry.pos.x)}, {Math.round(telemetry.pos.y)}, {Math.round(telemetry.pos.z)} · Броня {telemetry.armorDefense ?? 0}
                </div>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  data-testid="decision-error-banner"
                  className="bg-[#2a0f12] border-2 border-[#a82424] px-3 py-2.5 text-xs text-[#ffd2d2] leading-relaxed"
                >
                  {errorMsg}
                </div>
              )}

              {result && (
                <div data-testid="decision-results" className="flex flex-col gap-3">
                  {/* Telemetry Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#101012] border-2 border-[#2a2a30] px-3 py-2 font-mono text-[11px]">
                    <span className="text-[#86c963] font-bold">
                      {result.model} · {result.elapsedMs} мс
                    </span>
                    <span className="text-[#d4d4d8]">
                      Выходные токены: {result.totalOutputTokens} · Вопросов: {result.answers.length}
                    </span>
                  </div>

                  {/* Executable Real-World Action Banner */}
                  {result.directorAction && (
                    <div
                      data-testid="decision-action-banner"
                      className="bg-[#1b1414] border-2 border-[#a82424] p-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-pixel text-xs text-[#ffffff]">
                          РЕШЕНИЕ: {result.directorAction.label} ({Math.round(result.directorAction.confidence * 100)}%)
                        </div>
                        <div className="text-xs text-[#d4b8b8] mt-1">{result.directorAction.summary}</div>
                      </div>
                      <button
                        type="button"
                        data-testid="decision-apply-director-btn"
                        disabled={!isPlaying}
                        onClick={() => {
                          const msg = onApplyDirectorAction(result.directorAction!);
                          setActionFeedback(msg);
                        }}
                        className="mc-btn-primary px-3.5 py-2 font-pixel text-xs cursor-pointer shrink-0"
                      >
                        {isPlaying ? 'Исполнить в мире' : 'Зайдите в мир'}
                      </button>
                    </div>
                  )}

                  {activeMode === 'seed_triage' && seedSafe?.type === 'noul' && seedSafe.verdict && (
                    <div className="bg-[#141d15] border-2 border-[#4f8f34] p-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-[#d8f3dc]">
                        Сид одобрен ({Math.round(seedSafe.noul * 100)}%). Режим:{' '}
                        <strong className="text-white">
                          {seedCreative?.type === 'noul' && seedCreative.verdict ? 'Творчество' : 'Выживание'}
                        </strong>
                        .
                      </div>
                      <button
                        type="button"
                        data-testid="decision-launch-seed-btn"
                        onClick={() => {
                          onLaunchSeed(
                            textInput.trim(),
                            seedCreative?.type === 'noul' ? seedCreative.verdict : false,
                          );
                          onClose();
                        }}
                        className="mc-btn-primary px-3.5 py-2 font-pixel text-xs cursor-pointer"
                      >
                        Запустить этот мир
                      </button>
                    </div>
                  )}

                  {activeMode === 'chat_moderation' && chatSafe?.type === 'noul' && (
                    <div
                      className={`border-2 p-3 flex flex-wrap items-center justify-between gap-3 ${
                        chatSafe.verdict
                          ? 'bg-[#141d15] border-[#4f8f34] text-[#d8f3dc]'
                          : 'bg-[#2a0f12] border-[#a82424] text-[#ffd2d2]'
                      }`}
                    >
                      <div className="text-xs">
                        {chatSafe.verdict
                          ? `Сообщение прошло щит (${Math.round(chatSafe.noul * 100)}%). Можно отправить в чат.`
                          : `Заблокировано щитом Decision 2 (P(safe) = ${Math.round(chatSafe.noul * 100)}%).`}
                      </div>
                      {chatSafe.verdict && isPlaying && (
                        <button
                          type="button"
                          data-testid="decision-send-chat-btn"
                          onClick={() => {
                            onSendSafeChat(textInput.trim());
                            setActionFeedback('Проверенное сообщение отправлено в игровой чат.');
                          }}
                          className="mc-btn-primary px-3.5 py-2 font-pixel text-xs cursor-pointer"
                        >
                          Отправить в чат
                        </button>
                      )}
                    </div>
                  )}

                  {actionFeedback && (
                    <div className="bg-[#142014] border-2 border-[#4f8f34] px-3 py-2 text-xs text-[#bbf7d0] font-bold">
                      {actionFeedback}
                    </div>
                  )}

                  {/* Calibrated Answer Cards Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {result.answers.map((ans) => (
                      <AnswerCard key={ans.key} answer={ans} />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
