import type {
  DecisionEvaluateResponse,
  DecisionMode,
  DirectorActionRecommendation,
  NormalizedDecisionAnswer,
  RustWorldTelemetry,
} from '../services/geminiDecisions';

export interface RustDecisionsModalHooks {
  getTelemetry: () => RustWorldTelemetry;
  captureCanvasSnapshot: () => string | null;
  applyDirectorAction: (action: DirectorActionRecommendation) => string;
  applySeedFromTriage?: (seedText: string, creative: boolean) => void;
}

export interface RustDecisionsModalController {
  open: (initialMode?: DecisionMode) => void;
  close: () => void;
  isOpen: () => boolean;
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

const MODE_META: Record<DecisionMode, ModeUiMeta> = {
  scene_critic: {
    id: 'scene_critic',
    tabLabel: 'Оценка мира',
    title: 'Мультимодальная оценка мира и постройки',
    description:
      'Захватывает текущий 3D-кадр Rust WebGL2 и телеметрию игрока, затем за один запрос оценивает постройку, кадр и следующий проект.',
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
      'Анализирует координаты, здоровье, время суток и активность игрока, выбирая событие для живого Rust-движка (погода, закат, страж, башня или спавн моба).',
    actionLabel: 'Запросить решение директора',
    needsText: false,
    placeholder: '',
    defaultText: '',
  },
  combat_tactics: {
    id: 'combat_tactics',
    tabLabel: 'Бой / Тактика',
    title: 'Боевой советник и арбитр выживания',
    description:
      'Оценивает HP, голод, броню и время суток — выбирает экстренное лечение, призыв голема/волков, башню-укрытие или контр-рейд.',
    actionLabel: 'Оценить боевую ситуацию',
    needsText: false,
    placeholder: '',
    defaultText: '',
  },
  world_architect: {
    id: 'world_architect',
    tabLabel: 'Архитектор',
    title: '3D-Архитектор и постановка света',
    description:
      'По текущему 3D-кадру и биому подбирает оптимальный чертёж из каталога построек и световую схему.',
    actionLabel: 'Подобрать чертёж и свет',
    needsText: false,
    placeholder: '',
    defaultText: '',
  },
  seed_triage: {
    id: 'seed_triage',
    tabLabel: 'Сид / Идея',
    title: 'Маршрутизация сида и идеи приключения',
    description:
      'Классифицирует сид или идею постройки: определяет режим игры, сложность и безопасность без генерации лишнего текста.',
    actionLabel: 'Проверить и классифицировать',
    needsText: true,
    placeholder: 'Например: Каменная крепость на зелёном острове у озера',
    defaultText: 'Построить смотровую башню и мост через озеро в зелёной долине',
  },
  chat_moderation: {
    id: 'chat_moderation',
    tabLabel: 'Чат-фильтр',
    title: 'Модерация и маршрутизация чата',
    description:
      'Проверяет сообщение для мультиплеерного чата: безопасность, категорию (торговля, команда, показ постройки) и срочность.',
    actionLabel: 'Проверить сообщение чата',
    needsText: true,
    placeholder: 'Например: Кто пойдёт вместе в шахту за железом?',
    defaultText: 'Ребята, я построил маяк на холме — прилетайте посмотреть!',
  },
};

function createAnswerCard(answer: NormalizedDecisionAnswer): HTMLElement {
  const card = document.createElement('div');
  card.className = 'p-2.5 bg-[#bcbcbc] border-2 border-[#6e6e6e] flex flex-col gap-1.5';

  const header = document.createElement('div');
  header.className = 'flex items-center justify-between gap-2 text-xs';

  const titleEl = document.createElement('span');
  titleEl.className = 'font-semibold text-[#181818]';
  titleEl.textContent = answer.label;

  const badgeEl = document.createElement('span');
  badgeEl.className = 'font-mono-num text-[11px] font-semibold px-1.5 py-0.5 border border-[#444]';

  if (answer.type === 'noul') {
    const pct = Math.round(answer.noul * 100);
    badgeEl.textContent = `${answer.verdict ? 'ДА' : 'НЕТ'} · ${pct}%`;
    badgeEl.style.backgroundColor = answer.verdict ? '#2f6d24' : '#6b2828';
    badgeEl.style.color = '#ffffff';
    header.append(titleEl, badgeEl);
    card.append(header);

    const barTrack = document.createElement('div');
    barTrack.className = 'w-full h-2 bg-[#4a4a4a] border border-[#222]';
    const barFill = document.createElement('div');
    barFill.className = 'h-full';
    barFill.style.width = `${Math.max(2, Math.min(100, pct))}%`;
    barFill.style.backgroundColor = answer.verdict ? '#4fa83b' : '#b84242';
    barTrack.append(barFill);
    card.append(barTrack);
  } else if (answer.type === 'score') {
    const pct = Math.round(answer.normalized * 100);
    badgeEl.textContent = `${(answer.score + 1).toFixed(1)} / ${answer.maxScore + 1}`;
    badgeEl.style.backgroundColor = '#284a70';
    badgeEl.style.color = '#ffffff';
    header.append(titleEl, badgeEl);
    card.append(header);

    const barTrack = document.createElement('div');
    barTrack.className = 'w-full h-2 bg-[#4a4a4a] border border-[#222]';
    const barFill = document.createElement('div');
    barFill.className = 'h-full bg-[#3f82c8]';
    barFill.style.width = `${Math.max(4, Math.min(100, pct))}%`;
    barTrack.append(barFill);

    const descEl = document.createElement('div');
    descEl.className = 'text-[11px] text-[#2a2a2a] leading-snug';
    descEl.textContent = `${answer.topLevelLabel} (уверенность ${Math.round(answer.confidence * 100)}%)`;
    card.append(barTrack, descEl);
  } else {
    const pct = Math.round(answer.confidence * 100);
    badgeEl.textContent = `${answer.choiceLabel} · ${pct}%`;
    badgeEl.style.backgroundColor = '#3f5a20';
    badgeEl.style.color = '#ffffff';
    header.append(titleEl, badgeEl);
    card.append(header);

    const listEl = document.createElement('div');
    listEl.className = 'flex flex-col gap-1 pt-0.5';
    for (const opt of answer.probabilities.slice(0, 4)) {
      const row = document.createElement('div');
      row.className = 'flex items-center justify-between gap-2 text-[11px] font-mono-num text-[#262626]';
      const optName = document.createElement('span');
      optName.className = 'truncate';
      optName.textContent = opt.label;
      const optPct = document.createElement('span');
      optPct.className = 'shrink-0 font-semibold';
      optPct.textContent = `${Math.round(opt.probability * 100)}%`;
      row.append(optName, optPct);
      listEl.append(row);
    }
    card.append(listEl);
  }

  return card;
}

export function mountRustDecisionsModal(
  container: HTMLElement,
  hooks: RustDecisionsModalHooks,
): RustDecisionsModalController {
  const modal = document.createElement('div');
  modal.id = 'modal-gemini-decisions';
  modal.dataset.testid = 'gemini-decisions-modal';
  modal.className = 'hidden fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-5';
  modal.style.backgroundColor = 'rgba(10, 12, 16, 0.80)';

  modal.innerHTML = `
    <div class="mc-panel w-full max-w-[700px] p-4 sm:p-5 flex flex-col gap-3 max-h-[92vh] overflow-y-auto">
      <div class="flex items-start justify-between gap-3">
        <div class="flex flex-col gap-0.5 min-w-0">
          <h2 class="font-pixel text-base sm:text-lg text-[#1f1f1f]">Gemini Decisions API</h2>
          <p class="text-xs text-[#3f3f3f] font-mono-num">Модель: gemini-decision-2 · Калиброванные оценки bool / choice / score</p>
        </div>
        <button id="btn-dec-close" type="button" data-testid="decisions-close-btn" class="mc-btn px-3 py-1.5 font-pixel text-xs cursor-pointer whitespace-nowrap shrink-0">Закрыть</button>
      </div>

      <div id="dec-tabs" class="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="tablist" aria-label="Режимы Gemini Decisions"></div>

      <div class="p-3 bg-[#b4b4b4] border-2 border-[#6e6e6e] flex flex-col gap-2.5">
        <div class="flex flex-col gap-0.5">
          <h3 id="dec-mode-title" class="font-pixel text-xs sm:text-sm text-[#1a1a1a]"></h3>
          <p id="dec-mode-desc" class="text-xs text-[#303030] leading-snug"></p>
        </div>

        <div id="dec-text-wrap" class="hidden flex flex-col gap-1">
          <label for="dec-text-input" class="text-[11px] font-semibold text-[#222]">Текст для анализа:</label>
          <textarea id="dec-text-input" data-testid="decisions-text-input" rows="2" maxlength="500" class="w-full px-2.5 py-2 font-mono text-xs text-white border-2 border-[#1e1e1e] resize-none outline-none focus:border-[#d6d6d6]" style="background-color:#1d1f24"></textarea>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <span id="dec-telemetry-chip" class="text-[11px] font-mono-num text-[#333]"></span>
          <button id="btn-dec-run" type="button" data-testid="decisions-run-btn" class="mc-btn-primary px-4 py-2 font-pixel text-xs cursor-pointer whitespace-nowrap"></button>
        </div>
      </div>

      <div id="dec-error" data-testid="decisions-error" class="hidden p-2.5 bg-[#5a1f1f] border-2 border-[#2a0c0c] text-xs text-white leading-snug"></div>

      <div id="dec-results-wrap" data-testid="decisions-results" class="hidden flex flex-col gap-2.5">
        <div class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 bg-[#a6a6a6] border-2 border-[#6e6e6e] text-xs font-mono-num text-[#1c1c1c]">
          <span id="dec-summary" class="font-semibold"></span>
          <span id="dec-meta" class="text-[11px] text-[#333]"></span>
        </div>

        <div id="dec-preview-row" class="hidden flex items-center gap-3 p-2 bg-[#b2b2b2] border-2 border-[#6e6e6e]">
          <img id="dec-snapshot-img" alt="Кадр 3D мира Rust" class="w-28 h-16 object-cover border-2 border-[#1a1a1a] shrink-0" />
          <div class="text-[11px] text-[#262626] leading-snug">Отправленный 3D-кадр из Rust WebGL2, оценённый моделью <span class="font-mono font-semibold">gemini-decision-2</span>.</div>
        </div>

        <div id="dec-answers-grid" class="grid grid-cols-1 sm:grid-cols-2 gap-2"></div>

        <div id="dec-action-bar" class="hidden flex flex-wrap items-center justify-between gap-2 p-2.5 bg-[#a8ba9f] border-2 border-[#3e5b32]">
          <div class="min-w-0">
            <div id="dec-action-title" class="text-xs font-semibold text-[#162811]"></div>
            <div id="dec-action-desc" class="text-[11px] text-[#243d1d]"></div>
          </div>
          <button id="btn-dec-apply" type="button" data-testid="decisions-apply-action-btn" class="mc-btn-primary px-3.5 py-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap">Применить в Rust-мире</button>
        </div>
        <div id="dec-applied-note" class="hidden text-xs font-semibold text-[#1c4b14] px-1"></div>
      </div>
    </div>
  `;

  container.append(modal);

  const tabsEl = modal.querySelector<HTMLElement>('#dec-tabs')!;
  const titleEl = modal.querySelector<HTMLElement>('#dec-mode-title')!;
  const descEl = modal.querySelector<HTMLElement>('#dec-mode-desc')!;
  const textWrapEl = modal.querySelector<HTMLElement>('#dec-text-wrap')!;
  const textInputEl = modal.querySelector<HTMLTextAreaElement>('#dec-text-input')!;
  const telemetryEl = modal.querySelector<HTMLElement>('#dec-telemetry-chip')!;
  const runBtn = modal.querySelector<HTMLButtonElement>('#btn-dec-run')!;
  const closeBtn = modal.querySelector<HTMLButtonElement>('#btn-dec-close')!;
  const errorEl = modal.querySelector<HTMLElement>('#dec-error')!;
  const resultsWrapEl = modal.querySelector<HTMLElement>('#dec-results-wrap')!;
  const summaryEl = modal.querySelector<HTMLElement>('#dec-summary')!;
  const metaEl = modal.querySelector<HTMLElement>('#dec-meta')!;
  const previewRowEl = modal.querySelector<HTMLElement>('#dec-preview-row')!;
  const snapshotImgEl = modal.querySelector<HTMLImageElement>('#dec-snapshot-img')!;
  const answersGridEl = modal.querySelector<HTMLElement>('#dec-answers-grid')!;
  const actionBarEl = modal.querySelector<HTMLElement>('#dec-action-bar')!;
  const actionTitleEl = modal.querySelector<HTMLElement>('#dec-action-title')!;
  const actionDescEl = modal.querySelector<HTMLElement>('#dec-action-desc')!;
  const applyBtn = modal.querySelector<HTMLButtonElement>('#btn-dec-apply')!;
  const appliedNoteEl = modal.querySelector<HTMLElement>('#dec-applied-note')!;

  let activeMode: DecisionMode = 'scene_critic';
  let busy = false;
  let lastDirectorAction: DirectorActionRecommendation | null = null;
  let lastTriageCreative: boolean | null = null;

  const tabButtons = new Map<DecisionMode, HTMLButtonElement>();
  for (const mode of Object.keys(MODE_META) as DecisionMode[]) {
    const meta = MODE_META[mode];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.role = 'tab';
    btn.dataset.testid = `decisions-tab-${mode}`;
    btn.className = 'mc-btn py-2 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap';
    btn.textContent = meta.tabLabel;
    btn.addEventListener('click', () => {
      if (busy) return;
      selectMode(mode);
    });
    tabButtons.set(mode, btn);
    tabsEl.append(btn);
  }

  const refreshTelemetryChip = () => {
    const t = hooks.getTelemetry();
    telemetryEl.textContent = `Сид ${t.seed} · XYZ ${Math.floor(t.pos.x)},${Math.floor(t.pos.y)},${Math.floor(t.pos.z)} · Мобы: ${t.mobCount} · Блоки: +${t.blocksPlaced}/-${t.blocksMined}`;
  };

  const selectMode = (mode: DecisionMode) => {
    activeMode = mode;
    const meta = MODE_META[mode];
    for (const [m, btn] of tabButtons.entries()) {
      const selected = m === mode;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      btn.className = selected
        ? 'mc-btn-primary py-2 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap'
        : 'mc-btn py-2 px-2 font-pixel text-[11px] cursor-pointer whitespace-nowrap';
    }
    titleEl.textContent = meta.title;
    descEl.textContent = meta.description;
    runBtn.textContent = meta.actionLabel;
    textWrapEl.classList.toggle('hidden', !meta.needsText);
    if (meta.needsText) {
      textInputEl.placeholder = meta.placeholder;
      if (!textInputEl.value.trim()) {
        textInputEl.value = meta.defaultText;
      }
    }
    errorEl.classList.add('hidden');
    appliedNoteEl.classList.add('hidden');
    refreshTelemetryChip();
  };

  const runEvaluation = async () => {
    if (busy) return;
    const meta = MODE_META[activeMode];
    const textVal = textInputEl.value.trim();
    if (meta.needsText && !textVal) {
      errorEl.textContent = 'Введите текст перед запуском анализа.';
      errorEl.classList.remove('hidden');
      return;
    }

    busy = true;
    runBtn.disabled = true;
    runBtn.textContent = 'Запрос к API…';
    errorEl.classList.add('hidden');
    appliedNoteEl.classList.add('hidden');
    lastDirectorAction = null;
    lastTriageCreative = null;

    const telemetry = hooks.getTelemetry();
    refreshTelemetryChip();

    const screenshotDataUrl =
      activeMode === 'scene_critic' || activeMode === 'world_director'
        ? hooks.captureCanvasSnapshot()
        : null;

    try {
      const response = await fetch('/api/decisions/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: activeMode,
          telemetry,
          screenshotDataUrl: screenshotDataUrl ?? undefined,
          textInput: meta.needsText ? textVal : undefined,
        }),
      });

      const payload = (await response.json()) as Partial<DecisionEvaluateResponse> & {
        error?: string;
        code?: string;
      };

      if (!response.ok) {
        throw new Error(payload.error || `HTTP ${response.status}`);
      }

      const data = payload as DecisionEvaluateResponse;
      resultsWrapEl.classList.remove('hidden');
      summaryEl.textContent = data.directorAction?.label ?? MODE_META[activeMode].title;
      metaEl.textContent = `${data.model} · ${data.elapsedMs} мс · ${data.totalOutputTokens} вых. токенов`;

      if (screenshotDataUrl) {
        snapshotImgEl.src = screenshotDataUrl;
        previewRowEl.classList.remove('hidden');
      } else {
        previewRowEl.classList.add('hidden');
      }

      answersGridEl.replaceChildren(...data.answers.map((ans) => createAnswerCard(ans)));

      if (data.directorAction) {
        lastDirectorAction = data.directorAction;
        actionTitleEl.textContent = data.directorAction.label;
        actionDescEl.textContent = data.directorAction.summary;
        applyBtn.textContent = 'Применить в Rust-мире';
        actionBarEl.classList.remove('hidden');
      } else if (activeMode === 'seed_triage' && hooks.applySeedFromTriage) {
        const safeAns = data.answers.find((a) => a.key === 'is_safe_prompt' && a.type === 'noul');
        const creativeAns = data.answers.find((a) => a.key === 'recommended_creative' && a.type === 'noul');
        const isSafe = !safeAns || (safeAns.type === 'noul' && safeAns.noul >= 0.5);
        if (isSafe) {
          lastTriageCreative = Boolean(creativeAns && creativeAns.type === 'noul' && creativeAns.noul >= 0.5);
          actionTitleEl.textContent = lastTriageCreative
            ? 'Запустить мир в Творческом режиме'
            : 'Запустить мир в режиме Выживания';
          actionDescEl.textContent = `Применить сид «${textVal.slice(0, 28)}» в 100% Rust WASM движке.`;
          applyBtn.textContent = 'Запустить мир';
          actionBarEl.classList.remove('hidden');
        } else {
          actionBarEl.classList.add('hidden');
        }
      } else {
        actionBarEl.classList.add('hidden');
      }
    } catch (err: unknown) {
      resultsWrapEl.classList.add('hidden');
      errorEl.textContent = err instanceof Error ? err.message : 'Ошибка запроса Gemini Decisions API';
      errorEl.classList.remove('hidden');
    } finally {
      busy = false;
      runBtn.disabled = false;
      runBtn.textContent = MODE_META[activeMode].actionLabel;
    }
  };

  runBtn.addEventListener('click', () => {
    void runEvaluation();
  });

  applyBtn.addEventListener('click', () => {
    if (lastDirectorAction) {
      const msg = hooks.applyDirectorAction(lastDirectorAction);
      appliedNoteEl.textContent = msg;
      appliedNoteEl.classList.remove('hidden');
      refreshTelemetryChip();
      return;
    }
    if (activeMode === 'seed_triage' && hooks.applySeedFromTriage && lastTriageCreative !== null) {
      const seedVal = textInputEl.value.trim().slice(0, 28) || '482917304';
      close();
      hooks.applySeedFromTriage(seedVal, lastTriageCreative);
    }
  });

  const open = (initialMode: DecisionMode = 'scene_critic') => {
    modal.classList.remove('hidden');
    selectMode(initialMode);
  };

  const close = () => {
    modal.classList.add('hidden');
  };

  closeBtn.addEventListener('click', close);

  selectMode('scene_critic');

  return {
    open,
    close,
    isOpen: () => !modal.classList.contains('hidden'),
  };
}
