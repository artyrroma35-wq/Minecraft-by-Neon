/**
 * Pure shared schemas, validators, prompt builders, and calibrated answer formatters
 * for the Gemini Decisions API (`gemini-decision-2`, `ai.decisions.create`).
 */

export type DecisionMode = 'scene_critic' | 'world_director' | 'seed_triage' | 'chat_moderation';

export interface RustWorldTelemetry {
  seed: string;
  creative: boolean;
  pos: { x: number; y: number; z: number };
  health: number;
  hunger: number;
  blocksMined: number;
  blocksPlaced: number;
  renderedChunks: number;
  mobCount: number;
  timeOfDay: number;
  selectedBlock: string;
  biome?: string;
  dimension?: string;
  weather?: string;
  mobsDefeated?: number;
  xpLevel?: number;
}

export interface DecisionEvaluateRequest {
  mode: DecisionMode;
  telemetry?: RustWorldTelemetry;
  screenshotDataUrl?: string;
  textInput?: string;
}

export interface ValidatedImagePayload {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64Data: string;
}

export interface ValidatedDecisionEvaluateRequest {
  mode: DecisionMode;
  telemetry: RustWorldTelemetry;
  image: ValidatedImagePayload | null;
  textInput: string;
}

export interface DecisionNoulQuestion {
  type: 'noul';
  instructions: string;
  criteria?: {
    true_description?: string;
    false_description?: string;
  };
}

export interface DecisionChoiceQuestion {
  type: 'choice';
  instructions: string;
  criteria: Record<string, string>;
}

export interface DecisionScoreQuestion {
  type: 'score';
  instructions: string;
  criteria: string[];
}

export type DecisionQuestionSpec =
  | DecisionNoulQuestion
  | DecisionChoiceQuestion
  | DecisionScoreQuestion;

export type DecisionInputBlock =
  | { type: 'text'; text: string }
  | {
      type: 'image';
      data: string;
      mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
      resolution: 'low' | 'medium' | 'high' | 'ultra_high';
    };

export interface BuiltDecisionSpec {
  model: 'gemini-decision-2';
  input: DecisionInputBlock[];
  questions: Record<string, DecisionQuestionSpec>;
}

export interface NormalizedNoulAnswer {
  key: string;
  label: string;
  type: 'noul';
  probability: number;
  confidence: number;
  verdict: boolean;
}

export interface NormalizedChoiceAnswer {
  key: string;
  label: string;
  type: 'choice';
  choice: string;
  choiceLabel: string;
  confidence: number;
  probabilities: Array<{ id: string; label: string; probability: number }>;
}

export interface NormalizedScoreAnswer {
  key: string;
  label: string;
  type: 'score';
  score: number;
  maxScore: number;
  normalized: number;
  topLevelLabel: string;
  confidence: number;
}

export type NormalizedDecisionAnswer =
  | NormalizedNoulAnswer
  | NormalizedChoiceAnswer
  | NormalizedScoreAnswer;

export interface DirectorActionRecommendation {
  actionId: string;
  label: string;
  description: string;
  weatherCode?: 0 | 1 | 2;
  timeOfDay?: number;
  spawnMobCode?: number;
}

export interface DecisionEvaluateResponse {
  model: 'gemini-decision-2';
  mode: DecisionMode;
  elapsedMs: number;
  totalOutputTokens: number;
  answers: NormalizedDecisionAnswer[];
  directorAction: DirectorActionRecommendation | null;
  summaryText: string;
}

export const DECISION_MODES: readonly DecisionMode[] = [
  'scene_critic',
  'world_director',
  'seed_triage',
  'chat_moderation',
] as const;

const MAX_TEXT_INPUT_LEN = 500;
const MAX_IMAGE_BASE64_CHARS = 900_000;
const IMAGE_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

const QUESTION_LABELS_RU: Record<string, string> = {
  build_quality: 'Уровень постройки',
  scenic_composition: 'Качество кадра и ландшафта',
  recommended_project: 'Рекомендуемый проект',
  has_visible_shelter: 'Есть видимая постройка / укрытие',
  has_water_or_foliage: 'Есть вода или живая природа',
  is_daylit_clear: 'Ясное дневное освещение',
  director_event: 'Событие ИИ-директора',
  exploration_intensity: 'Активность игрока в мире',
  should_shift_weather: 'Сменить погоду для атмосферы',
  should_spawn_friendly_mob: 'Добавить дружелюбного моба рядом',
  should_trigger_challenge: 'Игрок готов к боевому испытанию',
  intent_route: 'Маршрутизация запроса',
  difficulty_tier: 'Уровень сложности приключения',
  is_safe_content: 'Безопасный текст (без нарушений)',
  prefers_creative_mode: 'Подходит творческий режим',
  is_safe_chat: 'Безопасное сообщение чата',
  chat_category: 'Категория сообщения',
  urgency_score: 'Срочность реакции',
};

const CHOICE_LABELS_RU: Record<string, string> = {
  fortress: 'Каменная крепость',
  village_cottage: 'Уютный дом у деревни',
  watchtower: 'Смотровая башня',
  dock_bridge: 'Причал и мост через воду',
  farmstead: 'Ферма и загон для мобов',
  mining_base: 'Шахтёрская база',
  peaceful_herd: 'Мирное стадо рядом',
  villager_visit: 'Визит жителя-торговца',
  sunset_atmosphere: 'Золотой закат',
  rain_storm: 'Атмосферный дождь',
  hostile_patrol: 'Патруль ночных мобов',
  golden_morning: 'Ясное солнечное утро',
  world_seed: 'Сид нового мира',
  build_blueprint: 'Идея постройки',
  creative_challenge: 'Творческий челлендж',
  multiplayer_invite: 'Приглашение в мультиплеер',
  survival_quest: 'Квест выживания',
  team_coord: 'Координация команды',
  trade_offer: 'Предложение обмена',
  build_showcase: 'Показ постройки',
  friendly_chat: 'Дружеский чат',
  spam_or_toxic: 'Спам / токсичность',
  other: 'Другое',
};

const DIRECTOR_ACTIONS: Record<string, DirectorActionRecommendation> = {
  peaceful_herd: {
    actionId: 'peaceful_herd',
    label: 'Призвать мирного моба (Овца)',
    description: 'Спавн живой овцы в Rust SoA мире рядом с игроком.',
    spawnMobCode: 0,
  },
  villager_visit: {
    actionId: 'villager_visit',
    label: 'Пригласить жителя-торговца',
    description: 'Спавн жителя рядом с текущей позицией в Rust-движке.',
    spawnMobCode: 2,
  },
  sunset_atmosphere: {
    actionId: 'sunset_atmosphere',
    label: 'Включить золотой закат',
    description: 'Перевод DynamicSkySystem на закатное освещение.',
    timeOfDay: 0.72,
    weatherCode: 0,
  },
  rain_storm: {
    actionId: 'rain_storm',
    label: 'Запустить атмосферный дождь',
    description: 'Включение дождливой погоды в Rust DynamicSkySystem.',
    weatherCode: 1,
  },
  hostile_patrol: {
    actionId: 'hostile_patrol',
    label: 'Вызвать патруль (Зомби)',
    description: 'Спавн враждебного моба неподалёку для боевой проверки.',
    spawnMobCode: 4,
  },
  golden_morning: {
    actionId: 'golden_morning',
    label: 'Включить ясное утро',
    description: 'Перевод солнца в утренний зенит и ясную погоду.',
    timeOfDay: 0.22,
    weatherCode: 0,
  },
};

function clampFinite(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeShortText(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== 'string') return fallback;
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

export function sanitizeTelemetry(raw: unknown): RustWorldTelemetry {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawPos = obj.pos && typeof obj.pos === 'object' ? (obj.pos as Record<string, unknown>) : {};
  return {
    seed: sanitizeShortText(obj.seed, '482917304', 40) || '482917304',
    creative: Boolean(obj.creative),
    pos: {
      x: Math.round(clampFinite(rawPos.x, 8, -1_000_000, 1_000_000) * 10) / 10,
      y: Math.round(clampFinite(rawPos.y, 70, -64, 512) * 10) / 10,
      z: Math.round(clampFinite(rawPos.z, 8, -1_000_000, 1_000_000) * 10) / 10,
    },
    health: Math.round(clampFinite(obj.health, 20, 0, 100) * 10) / 10,
    hunger: Math.round(clampFinite(obj.hunger, 20, 0, 100) * 10) / 10,
    blocksMined: Math.floor(clampFinite(obj.blocksMined, 0, 0, 1_000_000)),
    blocksPlaced: Math.floor(clampFinite(obj.blocksPlaced, 0, 0, 1_000_000)),
    renderedChunks: Math.floor(clampFinite(obj.renderedChunks, 25, 0, 10_000)),
    mobCount: Math.floor(clampFinite(obj.mobCount, 12, 0, 10_000)),
    timeOfDay: Math.round(clampFinite(obj.timeOfDay, 0.24, 0, 1) * 1000) / 1000,
    selectedBlock: sanitizeShortText(obj.selectedBlock, 'Дубовые доски', 48) || 'Дубовые доски',
    biome: sanitizeShortText(obj.biome, 'Plains', 48) || 'Plains',
    dimension: sanitizeShortText(obj.dimension, 'overworld', 32) || 'overworld',
    weather: sanitizeShortText(obj.weather, 'clear', 24) || 'clear',
    mobsDefeated: Math.floor(clampFinite(obj.mobsDefeated, 0, 0, 1_000_000)),
    xpLevel: Math.floor(clampFinite(obj.xpLevel, 0, 0, 10_000)),
  };
}

export function parseDecisionEvaluateBody(
  raw: unknown,
): { ok: true; value: ValidatedDecisionEvaluateRequest } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const mode = obj.mode;
  if (typeof mode !== 'string' || !(DECISION_MODES as readonly string[]).includes(mode)) {
    return {
      ok: false,
      error: `Invalid mode. Expected one of: ${DECISION_MODES.join(', ')}.`,
    };
  }

  const telemetry = sanitizeTelemetry(obj.telemetry);
  const textInput = sanitizeShortText(obj.textInput, '', MAX_TEXT_INPUT_LEN);

  let image: ValidatedImagePayload | null = null;
  if (typeof obj.screenshotDataUrl === 'string' && obj.screenshotDataUrl.length > 0) {
    const match = IMAGE_DATA_URL_RE.exec(obj.screenshotDataUrl.trim());
    if (!match) {
      return {
        ok: false,
        error: 'screenshotDataUrl must be a valid base64 data URL (image/jpeg, image/png, or image/webp).',
      };
    }
    const base64Data = match[2];
    if (base64Data.length > MAX_IMAGE_BASE64_CHARS) {
      return { ok: false, error: 'Screenshot payload exceeds maximum allowed size.' };
    }
    image = {
      mimeType: `image/${match[1]}` as ValidatedImagePayload['mimeType'],
      base64Data,
    };
  }

  if ((mode === 'seed_triage' || mode === 'chat_moderation') && textInput.length === 0) {
    return { ok: false, error: 'textInput is required for seed_triage and chat_moderation modes.' };
  }

  return {
    ok: true,
    value: {
      mode: mode as DecisionMode,
      telemetry,
      image,
      textInput,
    },
  };
}

export function buildDecisionSpec(req: ValidatedDecisionEvaluateRequest): BuiltDecisionSpec {
  const telemetryJson = JSON.stringify({
    game: 'Minecraft 1.21 4K PBR + R Beta Stable WASM',
    telemetry: req.telemetry,
  });

  if (req.mode === 'scene_critic') {
    const input: DecisionInputBlock[] = [
      {
        type: 'text',
        text: `Evaluate this live 3D voxel world scene and player build telemetry.\n${telemetryJson}\n`,
      },
    ];
    if (req.image) {
      input.push({
        type: 'image',
        data: req.image.base64Data,
        mime_type: req.image.mimeType,
        resolution: 'low',
      });
    }
    return {
      model: 'gemini-decision-2',
      input,
      questions: {
        build_quality: {
          type: 'score',
          instructions:
            'Rate the player-made construction quality visible in the voxel world and telemetry from lowest to highest.',
          criteria: [
            'Untouched natural terrain with no player structures yet',
            'Minimal starter blocks or simple temporary shelter',
            'Functional structure with clear walls or basic layout',
            'Detailed multi-material architecture with intentional shape',
            'Impressive landmark build with strong composition and depth',
          ],
        },
        scenic_composition: {
          type: 'score',
          instructions:
            'Rate how visually appealing and readable the current 3D landscape view is.',
          criteria: [
            'Obstructed or poorly framed view',
            'Plain flat view with minimal visual contrast',
            'Balanced natural landscape with hills, trees, or water',
            'Striking scenic vista with strong depth, light, and landmarks',
          ],
        },
        recommended_project: {
          type: 'choice',
          instructions:
            'Which Minecraft building project fits this terrain, biome view, and player progress best next?',
          criteria: {
            dock_bridge: 'A wooden dock, pier, or bridge near visible water or shorelines.',
            farmstead: 'A cozy fenced farmstead and animal pasture on grassy plains.',
            fortress: 'A defensive cobblestone fortress or walled outpost on elevated ground.',
            mining_base: 'A practical stone mining shaft and smelting camp near cliffs or rock.',
            village_cottage: 'A warm oak-plank cottage and pathway suited for peaceful valleys.',
            watchtower: 'A tall lookout tower for surveying surrounding hills and forests.',
          },
        },
        has_visible_shelter: {
          type: 'noul',
          instructions: 'Does the scene or telemetry indicate the player has built a visible shelter or structure?',
          criteria: {
            true_description: 'Player-placed walls, roof, tower, or significant blocksPlaced (>15).',
            false_description: 'Mostly natural generated terrain with little or no player building.',
          },
        },
        has_water_or_foliage: {
          type: 'noul',
          instructions: 'Does the scene clearly contain natural trees, foliage, or water features?',
        },
        is_daylit_clear: {
          type: 'noul',
          instructions: 'Is the world currently brightly lit in clear daytime conditions?',
        },
      },
    };
  }

  if (req.mode === 'world_director') {
    const input: DecisionInputBlock[] = [
      {
        type: 'text',
        text: `Live Minecraft Pure-Rust world telemetry for the AI World Director.\n${telemetryJson}`,
      },
    ];
    if (req.image) {
      input.push({ type: 'text', text: '\nCurrent first-person view:\n' });
      input.push({
        type: 'image',
        data: req.image.base64Data,
        mime_type: req.image.mimeType,
        resolution: 'low',
      });
    }
    return {
      model: 'gemini-decision-2',
      input,
      questions: {
        director_event: {
          type: 'choice',
          instructions:
            'Choose the single best world-director event to trigger next given player health, creative mode, blocks edited, timeOfDay, and mobCount.',
          criteria: {
            golden_morning: 'Shift to crisp sunny morning when timeOfDay is dark or player is starting out.',
            hostile_patrol: 'Spawn a hostile zombie patrol when player is healthy in survival and actively mining/building.',
            peaceful_herd: 'Spawn peaceful sheep nearby when the world feels quiet or in creative/relaxed exploration.',
            rain_storm: 'Trigger atmospheric rain when the player has been active and clear skies have persisted.',
            sunset_atmosphere: 'Shift sky to a scenic golden sunset for building or photography.',
            villager_visit: 'Send a friendly villager near the player when they are building structures.',
          },
        },
        exploration_intensity: {
          type: 'score',
          instructions:
            'Rate the player activity intensity based on blocksMined, blocksPlaced, and survival status.',
          criteria: [
            'Freshly spawned or idle sightseeing',
            'Light gathering or casual walking',
            'Active building or resource extraction',
            'High-intensity survival construction and expansion',
          ],
        },
        should_shift_weather: {
          type: 'noul',
          instructions: 'Should the AI World Director change the sky or weather now to improve pacing?',
        },
        should_spawn_friendly_mob: {
          type: 'noul',
          instructions: 'Should the AI World Director spawn a friendly animal or villager near the player?',
        },
        should_trigger_challenge: {
          type: 'noul',
          instructions: 'Is the player well-prepared for a hostile mob skirmish right now?',
          criteria: {
            true_description: 'Survival mode with strong health (>14) and active progress.',
            false_description: 'Creative mode, low health, or freshly spawned with zero blocks edited.',
          },
        },
      },
    };
  }

  if (req.mode === 'chat_moderation') {
    const payload = JSON.stringify({
      channel: 'minecraft-multiplayer-room',
      message: req.textInput,
      worldSeed: req.telemetry.seed,
    });
    return {
      model: 'gemini-decision-2',
      input: [{ type: 'text', text: payload }],
      questions: {
        is_safe_chat: {
          type: 'noul',
          instructions: 'Is `message` safe, respectful, and appropriate for an all-ages Minecraft multiplayer room?',
          criteria: {
            true_description: 'Normal gameplay chat, greetings, trading, building talk, or friendly banter.',
            false_description: 'Harassment, hate speech, threats, scams, or abusive spam.',
          },
        },
        chat_category: {
          type: 'choice',
          instructions: 'Classify the intent of `message` in the Minecraft multiplayer chat.',
          criteria: {
            build_showcase: 'Sharing or discussing a building, architecture, or coordinates to visit.',
            friendly_chat: 'General greeting, compliment, or casual conversation.',
            other: 'Unrelated or ambiguous message outside the listed categories.',
            spam_or_toxic: 'Spam, griefing threats, insults, or disruptive behavior.',
            team_coord: 'Coordinating mining, boss fights, portals, or survival defense.',
            trade_offer: 'Offering or requesting items, blocks, or resources.',
          },
        },
        urgency_score: {
          type: 'score',
          instructions: 'How urgently does this chat message need attention from teammates or moderators?',
          criteria: [
            'Low urgency: casual chat with no immediate action needed',
            'Medium urgency: teammate coordination or trade request',
            'High urgency: player asking for immediate rescue or moderation alert',
          ],
        },
      },
    };
  }

  // seed_triage
  const payload = JSON.stringify({
    worldSeed: req.telemetry.seed,
    userPrompt: req.textInput,
  });
  return {
    model: 'gemini-decision-2',
    input: [{ type: 'text', text: payload }],
    questions: {
      is_safe_content: {
        type: 'noul',
        instructions: 'Is `userPrompt` safe and appropriate as a Minecraft world seed, build theme, or command?',
        criteria: {
          true_description: 'Creative, neutral, or playful gaming seed/theme/command.',
          false_description: 'Abusive, hateful, explicit, or malicious prompt.',
        },
      },
      intent_route: {
        type: 'choice',
        instructions: 'Which Minecraft gameplay workflow best matches `userPrompt`?',
        criteria: {
          build_blueprint: 'Describes a structure, castle, house, bridge, or architectural style to construct.',
          creative_challenge: 'A sandbox experiment, pixel art, redstone contraption, or unlimited-blocks idea.',
          multiplayer_invite: 'Mentions co-op friends, rooms, servers, or playing together.',
          other: 'General remark that does not fit a specific game workflow.',
          survival_quest: 'Survival exploration, mining diamonds, fighting mobs, or beating bosses.',
          world_seed: 'A numeric or named terrain seed, biome preference, or landscape theme.',
        },
      },
      difficulty_tier: {
        type: 'score',
        instructions: 'How challenging is the Minecraft experience implied by `userPrompt`?',
        criteria: [
          'Peaceful creative sightseeing or relaxed building',
          'Standard casual survival exploration',
          'Demanding adventure with combat or large projects',
          'Hardcore extreme challenge',
        ],
      },
      prefers_creative_mode: {
        type: 'noul',
        instructions: 'Does `userPrompt` strongly favor Creative mode over Survival mode?',
      },
    },
  };
}

interface RawDecisionAnswer {
  type?: string;
  noul?: number;
  choice?: string;
  score?: number;
  confidence?: number;
  probabilities?: Record<string, number>;
  legend?: Record<string, string>;
}

export function normalizeDecisionResponse(
  mode: DecisionMode,
  rawAnswers: Record<string, RawDecisionAnswer> | undefined,
  spec: BuiltDecisionSpec,
  elapsedMs: number,
  totalOutputTokens = 0,
): DecisionEvaluateResponse {
  const answers: NormalizedDecisionAnswer[] = [];
  let directorAction: DirectorActionRecommendation | null = null;

  for (const [key, qSpec] of Object.entries(spec.questions)) {
    const raw = rawAnswers?.[key];
    if (!raw) continue;
    const label = QUESTION_LABELS_RU[key] ?? key;

    if (raw.type === 'noul' && typeof raw.noul === 'number') {
      // Gemini Decision 2 supports the full [0, 1] calibrated probability range
      const probability = clampFinite(raw.noul, 0.5, 0, 1);
      const confidence = clampFinite(raw.confidence, Math.max(probability, 1 - probability), 0.5, 1);
      answers.push({
        key,
        label,
        type: 'noul',
        probability,
        confidence,
        verdict: probability >= 0.5,
      });
    } else if (raw.type === 'choice' && typeof raw.choice === 'string') {
      const probsMap = raw.probabilities ?? {};
      const probabilities = Object.entries(probsMap)
        .map(([id, p]) => ({
          id,
          label: CHOICE_LABELS_RU[id] ?? id,
          probability: clampFinite(p, 0, 0, 1),
        }))
        .sort((a, b) => b.probability - a.probability);
      const confidence = clampFinite(raw.confidence, probabilities[0]?.probability ?? 0, 0, 1);
      answers.push({
        key,
        label,
        type: 'choice',
        choice: raw.choice,
        choiceLabel: CHOICE_LABELS_RU[raw.choice] ?? raw.choice,
        confidence,
        probabilities,
      });
      if (key === 'director_event' && DIRECTOR_ACTIONS[raw.choice]) {
        directorAction = DIRECTOR_ACTIONS[raw.choice];
      }
    } else if (raw.type === 'score' && typeof raw.score === 'number') {
      const maxScore = qSpec.type === 'score' ? Math.max(1, qSpec.criteria.length - 1) : 1;
      const score = clampFinite(raw.score, 0, 0, maxScore);
      const probsEntries = Object.entries(raw.probabilities ?? {}).sort(([, a], [, b]) => b - a);
      const topIdx = probsEntries[0]?.[0];
      const topLevelLabel =
        (topIdx && raw.legend?.[topIdx]) ||
        (qSpec.type === 'score' ? qSpec.criteria[Math.round(score)] : '') ||
        `Уровень ${Math.round(score) + 1}`;
      answers.push({
        key,
        label,
        type: 'score',
        score,
        maxScore,
        normalized: score / maxScore,
        topLevelLabel,
        confidence: clampFinite(raw.confidence, 0.5, 0, 1),
      });
    }
  }

  const topChoice = answers.find((a): a is NormalizedChoiceAnswer => a.type === 'choice');
  const topScore = answers.find((a): a is NormalizedScoreAnswer => a.type === 'score');
  const summaryParts: string[] = [];
  if (topChoice) {
    summaryParts.push(`${topChoice.label}: ${topChoice.choiceLabel} (${Math.round(topChoice.confidence * 100)}%)`);
  }
  if (topScore) {
    summaryParts.push(
      `${topScore.label}: ${(topScore.score + 1).toFixed(1)} / ${topScore.maxScore + 1}`,
    );
  }

  return {
    model: 'gemini-decision-2',
    mode,
    elapsedMs: Math.max(0, Math.round(elapsedMs)),
    totalOutputTokens,
    answers,
    directorAction,
    summaryText: summaryParts.join(' · ') || 'Калиброванное решение получено (0 выходных токенов).',
  };
}
