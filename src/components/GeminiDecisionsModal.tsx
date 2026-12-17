import { useCallback, useEffect, useState } from 'react';
import type {
  DecisionEvaluateResponse,
  DecisionMode,
  DirectorActionRecommendation,
  NormalizedDecisionAnswer,
  RustWorldTelemetry,
} from '../services/geminiDecisions';

export interface GeminiDecisionsModalProps {
  initialMode?: DecisionMode;
  telemetry: RustWorldTelemetry;
  isPlaying: boolean;
  onCaptureSnapshot: () => Promise<string | null>;
  onApplyDirectorAction: (action: DirectorActionRecommendation) => string;
  onLaunchSeed?: (seedText: string, creative: boolean) => void;
  onSendSafeChat?: (text: string) => void;
  onClose: () => void;
}

interface ModeUiMeta {
  id: DecisionMode;
  tabLabel: string;
  title: string;
  description: string;
  actionLabel: string;
  needsText: boolean;
  placeholder: string;
  defaultText: string;
}

const MODE_ORDER: readonly DecisionMode[] = [
  'scene_critic',
  'world_director',
  'seed_triage',
  'chat_moderation',
];

const MODE_META: Record<DecisionMode, ModeUiMeta> = {
  scene_critic: {
    id: 'scene_critic',
    tabLabel: 'Оценка мира',
    title: 'Мультимодальная оценка мира и постройки',
    description:
      'Захватывает текущий 8K PBR кадр мира и телеметрию игрока, затем одним запросом оценивает постройку, композицию и следующий проект.',
    actionLabel: 'Оценить текущий кадр',
    needsText: false,
    placeholder: '',
    defaultText: '',
  },
  world_director: {
    id: 'world_director',
    tabLabel: 'ИИ-директор',
    title: 'Калиброванный ИИ-директор мира',
    description:
      'Оценивает биом, погоду, здоровье, прогресс и кадр мира, подбирая оптимальное событие (смена погоды, закат или спавн моба) с применением в 1 клик.',
    actionLabel: 'Запросить решение директора',
    needsText: false,
    placeholder: '',
    defaultText: '',
  },
  seed_triage: {
    id: 'seed_triage',
    tabLabel: 'Сид / Идея',
    title: 'Классификатор сида и идеи мира',
    description:
      'Определяет тип приключения, сложность, безопасность и подходящий режим игры (Выживание или Творческий) без генерации лишнего текста.',
    actionLabel: 'Классифицировать идею',
    needsText: true,
    placeholder: 'Например: Средневековая крепость на утёсе над океаном',
    defaultText: 'Построить каменную крепость и маяк у берега озера',
  },
  chat_moderation: {
    id: 'chat_moderation',
    tabLabel: 'Чат-фильтр',
    title: 'Модерация и маршрутизация чата',
    description:
      'Проверяет сообщение для сетевого чата: безопасность, категорию (команда, торговля, постройка) и срочность ответа.',
    actionLabel: 'Проверить сообщение',
    needsText: true,
    placeholder: 'Например: Кто пойдёт вместе в шахту за алмазами?',
    defaultText: 'Ребята, я построил маяк на холме — прилетайте посмотреть!',
  },
};

function AnswerCard({ answer }: { answer: NormalizedDecisionAnswer }) {
  if (answer.type === 'noul') {
    const pct = Math.round(answer.probability * 100);
    return (
      <div className="p-2.5 bg-[#bcbcbc] border-2 border-[#6e6e6e] flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#181818]">{answer.label}</span>
          <span
            className="font-mono-num text-[11px] font-semibold px-1.5 py-0.5 border border-[#3a3a3a] text-white shrink-0"
            style={{ backgroundColor: answer.verdict ? '#2f6d24' : '#6b2828' }}
          >
            {answer.verdict ? 'ДА' : 'НЕТ'} · {pct}%
          </span>
        </div>
        <div className="w-full h-2 bg-[#4a4a4a] border border-[#222]">
          <div
            className="h-full"
            style={{
              width: `${Math.max(2, Math.min(100, pct))}%`,
              backgroundColor: answer.verdict ? '#4fa83b' : '#b84242',
            }}
          />
        </div>
      </div>
    );
  }

  if (answer.type === 'score') {
    const pct = Math.round(answer.normalized * 100);
    return (
      <div className="p-2.5 bg-[#bcbcbc] border-2 border-[#6e6e6e] flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-[#181818]">{answer.label}</span>
          <span className="font-mono-num text-[11px] font-semibold px-1.5 py-0.5 border border-[#3a3a3a] bg-[#284a70] text-white shrink-0">
            {(answer.score + 1).toFixed(1)} / {answer.maxScore + 1}
          </span>
        </div>
        <div className="w-full h-2 bg-[#4a4a4a] border border-[#222]">
          <div className="h-full bg-[#3f82c8]" style={{ width: `${Math.max(4, Math.min(100, pct))}%` }} />
        </div>
        <div className="text-[11px] text-[#2a2a2a] leading-snug">
          {answer.topLevelLabel} (уверенность {Math.round(answer.confidence * 100)}%)
        </div>
      </div>
    );
  }

  return (
    <div className="p-2.5 bg-[#bcbcbc] border-2 border-[#6e6e6e] flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold text-[#181818]">{answer.label}</span>
        <span className="font-mono-num text-[11px] font-semibold px-1.5 py-0.5 border border-[#3a3a3a] bg-[#3f5a20] text-white shrink-0">
          {answer.choiceLabel} · {Math.round(answer.confidence * 100)}%
        </span>
      </div>
      <div className="flex flex-col gap-1 pt-0.5">
        {answer.probabilities.slice(0, 4).map((opt) => (
          <div
            key={opt.id}
            className="flex items-center justify-between gap-2 text-[11px] font-mono-num text-[#262626]"
          >
            <span className="truncate">{opt.label}</span>
            <span className="shrink-0 font-semibold">{Math.round(opt.probability * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function GeminiDecisionsModal({
  initialMode = 'scene_critic',
  telemetry,
  isPlaying,
  onCaptureSnapshot,
  onApplyDirectorAction,
  onLaunchSeed,
  onSendSafeChat,
  onClose,
}: GeminiDecisionsModalProps) {
  const [mode, setMode] = useState<DecisionMode>(initialMode);
  const [textInput, setTextInput] = useState<string>(MODE_META[initialMode].defaultText);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<DecisionEvaluateResponse | null>(null);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [appliedNote, setAppliedNote] = useState<string | null>(null);

  const meta = MODE_META[mode];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const handleSelectMode = (nextMode: DecisionMode) => {
    if (busy) return;
    setMode(nextMode);
    setErrorMsg(null);
    setAppliedNote(null);
    if (MODE_META[nextMode].needsText) {
      setTextInput(MODE_META[nextMode].defaultText);
    }
  };

  const handleRun = useCallback(async () => {
    if (busy) return;
    const trimmed = textInput.trim();
    if (meta.needsText && !trimmed) {
      setErrorMsg('Введите текст перед запуском анализа.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setAppliedNote(null);

    try {
      const captured =
        mode === 'scene_critic' || mode === 'world_director' ? await onCaptureSnapshot() : null;
      setSnapshotUrl(captured);

      const response = await fetch('/api/decisions/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          telemetry,
          screenshotDataUrl: captured ?? undefined,
          textInput: meta.needsText ? trimmed : undefined,
        }),
      });

      const payload = (await response.json()) as Partial<DecisionEvaluateResponse> & {
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }

      setResult(payload as DecisionEvaluateResponse);
    } catch (err: unknown) {
      setResult(null);
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка запроса Gemini Decision 2 API');
    } finally {
      setBusy(false);
    }
  }, [busy, meta.needsText, mode, onCaptureSnapshot, telemetry, textInput]);

  const safeContentAns = result?.answers.find(
    (a) => (a.key === 'is_safe_content' || a.key === 'is_safe_chat') && a.type === 'noul',
  );
  const creativePrefAns = result?.answers.find(
    (a) => a.key === 'prefers_creative_mode' && a.type === 'noul',
  );
  const isContentSafe =
    !safeContentAns || (safeContentAns.type === 'noul' && safeContentAns.probability >= 0.5);
  const prefersCreative =
    Boolean(creativePrefAns && creativePrefAns.type === 'noul' && creativePrefAns.probability >= 0.5);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-5"
      style={{ backgroundColor: 'rgba(10, 12, 16, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Gemini Decision 2 API"
      data-testid="gemini-decisions-modal"
    >
      <div className="mc-panel w-full max-w-[720px] p-4 sm:p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="font-pixel text-base sm:text-lg text-[#1f1f1f]">Gemini Decision 2 API</h2>
            <p className="text-xs text-[#3f3f3f] font-mono-num">
              Модель: gemini-decision-2 · Калиброванные оценки noul / choice / score · 0 выходных токенов
            </p>
          </div>
          <button
            type="button"
            data-testid="decisions-close-btn"
            onClick={onClose}
            className="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            Закрыть
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="tablist" aria-label="Режимы Gemini Decision 2">
          {MODE_ORDER.map((m) => {
            const selected = m === mode;
            return (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`decisions-tab-${m}`}
                onClick={() => handleSelectMode(m)}
                className={`${selected ? 'mc-btn-primary' : 'mc-btn'} py-2 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap`}
              >
                {MODE_META[m].tabLabel}
              </button>
            );
          })}
        </div>

        <div className="p-3 bg-[#b4b4b4] border-2 border-[#6e6e6e] flex flex-col gap-2.5">
          <div className="flex flex-col gap-0.5">
            <h3 className="font-pixel text-xs sm:text-sm text-[#1a1a1a]">{meta.title}</h3>
            <p className="text-xs text-[#303030] leading-snug">{meta.description}</p>
          </div>

          {meta.needsText && (
            <div className="flex flex-col gap-1">
              <label htmlFor="gemini-decision-text" className="text-[11px] font-semibold text-[#222]">
                Текст для анализа:
              </label>
              <textarea
                id="gemini-decision-text"
                data-testid="decisions-text-input"
                rows={2}
                maxLength={500}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder={meta.placeholder}
                className="w-full px-2.5 py-2 font-mono text-xs text-white border-2 border-[#1e1e1e] resize-none outline-none focus:border-[#d6d6d6]"
                style={{ backgroundColor: '#1d1f24' }}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono-num text-[#2e2e2e]">
              Сид {telemetry.seed} · {telemetry.biome ?? 'Plains'} · XYZ {Math.floor(telemetry.pos.x)},
              {Math.floor(telemetry.pos.y)},{Math.floor(telemetry.pos.z)} · Блоки +{telemetry.blocksPlaced}/-
              {telemetry.blocksMined}
            </span>
            <button
              type="button"
              data-testid="decisions-run-btn"
              disabled={busy}
              onClick={() => void handleRun()}
              className="mc-btn-primary px-4 py-2 font-pixel text-xs cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {busy ? 'Запрос к API…' : meta.actionLabel}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            data-testid="decisions-error"
            className="p-2.5 bg-[#5a1f1f] border-2 border-[#2a0c0c] text-xs text-white leading-snug flex flex-col gap-1"
          >
            <div>{errorMsg}</div>
            <div className="text-[11px] text-white/80">
              Убедитесь, что активный ключ GEMINI_API_KEY задан в настройках секретов (Settings → Secrets).
            </div>
          </div>
        )}

        {result && (
          <div data-testid="decisions-results" className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-[#a6a6a6] border-2 border-[#6e6e6e] text-xs font-mono-num text-[#1c1c1c]">
              <span className="font-semibold">{result.summaryText}</span>
              <span className="text-[11px] text-[#333]">
                {result.model} · {result.elapsedMs} мс · {result.totalOutputTokens} вых. токенов
              </span>
            </div>

            {snapshotUrl && (mode === 'scene_critic' || mode === 'world_director') && (
              <div className="flex items-center gap-3 p-2 bg-[#b2b2b2] border-2 border-[#6e6e6e]">
                <img
                  src={snapshotUrl}
                  alt="Снимок 8K PBR мира Minecraft"
                  className="w-28 h-16 object-cover border-2 border-[#1a1a1a] shrink-0"
                />
                <div className="text-[11px] text-[#262626] leading-snug">
                  Живой кадр 8K PBR мира, оценённый моделью{' '}
                  <span className="font-mono font-semibold">gemini-decision-2</span>.
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {result.answers.map((ans) => (
                <AnswerCard key={ans.key} answer={ans} />
              ))}
            </div>

            {result.directorAction && isPlaying && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-[#a8ba9f] border-2 border-[#3e5b32]">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#162811]">{result.directorAction.label}</div>
                  <div className="text-[11px] text-[#243d1d]">{result.directorAction.description}</div>
                </div>
                <button
                  type="button"
                  data-testid="decisions-apply-action-btn"
                  onClick={() => setAppliedNote(onApplyDirectorAction(result.directorAction!))}
                  className="mc-btn-primary px-3.5 py-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
                >
                  Применить в мире
                </button>
              </div>
            )}

            {mode === 'seed_triage' && isContentSafe && onLaunchSeed && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-[#a8ba9f] border-2 border-[#3e5b32]">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#162811]">
                    {prefersCreative ? 'Запустить мир в Творческом режиме' : 'Запустить мир в режиме Выживания'}
                  </div>
                  <div className="text-[11px] text-[#243d1d]">
                    Сид «{textInput.trim().slice(0, 28) || telemetry.seed}» в полном 8K PBR движке Minecraft.
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="decisions-launch-seed-btn"
                  onClick={() => {
                    onClose();
                    onLaunchSeed(textInput.trim().slice(0, 28) || telemetry.seed, prefersCreative);
                  }}
                  className="mc-btn-primary px-3.5 py-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
                >
                  Создать мир
                </button>
              </div>
            )}

            {mode === 'chat_moderation' && isContentSafe && isPlaying && onSendSafeChat && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-[#a8ba9f] border-2 border-[#3e5b32]">
                <div className="text-xs font-semibold text-[#162811]">
                  Сообщение прошло проверку безопасности Gemini Decision 2.
                </div>
                <button
                  type="button"
                  data-testid="decisions-send-chat-btn"
                  onClick={() => {
                    onSendSafeChat(textInput.trim());
                    setAppliedNote('Сообщение отправлено в игровой чат.');
                  }}
                  className="mc-btn-primary px-3.5 py-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap"
                >
                  Отправить в чат
                </button>
              </div>
            )}

            {appliedNote && (
              <div className="text-xs font-semibold text-[#1c4b14] px-1">{appliedNote}</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
