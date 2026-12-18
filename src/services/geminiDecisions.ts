/**
 * Shared Gemini Decisions API (`gemini-decision-2`) request/response contracts,
 * question builders, runtime validators, and calibrated gameplay action mappers.
 *
 * Pure TypeScript (no DOM or Node APIs) so both Express (`server.ts`) and
 * React / Rust WebGL2 UI can import it directly and test it with `node:test`.
 */

import type { BlueprintId } from '../game/builderTools';

export const GEMINI_DECISION_MODEL = 'gemini-decision-2' as const;

export type DecisionMode =
  | 'scene_critic'
  | 'world_director'
  | 'combat_tactics'
  | 'world_architect'
  | 'seed_triage'
  | 'chat_moderation';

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
  armorDefense?: number;
  dayCount?: number;
  shaderMode?: string;
  colorGrade?: string;
  difficulty?: string;
}

export interface DecisionEvaluateRequest {
  mode: DecisionMode;
  telemetry?: Partial<RustWorldTelemetry>;
  screenshotDataUrl?: string | null;
  textInput?: string;
  imageResolution?: 'low' | 'medium';
}

export interface ValidatedDecisionEvaluateRequest {
  mode: DecisionMode;
  telemetry: RustWorldTelemetry;
  image?: {
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    base64Data: string;
    resolution: 'low' | 'medium';
  };
  textInput: string;
}

export type DecisionInputBlock =
  | { type: 'text'; text: string }
  | {
      type: 'image';
      data: string;
      mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
      resolution: 'low' | 'medium';
    };

export type DecisionQuestionSpec =
  | {
      type: 'noul';
      instructions: string;
      criteria?: {
        true_description?: string;
        false_description?: string;
      };
    }
  | {
      type: 'choice';
      instructions: string;
      criteria: Record<string, string>;
    }
  | {
      type: 'score';
      instructions: string;
      criteria: string[];
    };

export interface BuiltDecisionSpec {
  model: typeof GEMINI_DECISION_MODEL;
  input: DecisionInputBlock[];
  questions: Record<string, DecisionQuestionSpec>;
  questionLabels: Record<string, string>;
  optionLabels: Record<string, Record<string, string>>;
  scoreLabels: Record<string, string[]>;
}

export type NormalizedDecisionAnswer =
  | {
      key: string;
      label: string;
      type: 'noul';
      noul: number;
      verdict: boolean;
      confidence: number;
    }
  | {
      key: string;
      label: string;
      type: 'choice';
      choice: string;
      choiceLabel: string;
      confidence: number;
      probabilities: Array<{ id: string; label: string; probability: number }>;
    }
  | {
      key: string;
      label: string;
      type: 'score';
      score: number;
      maxScore: number;
      normalized: number;
      confidence: number;
      topLevelIndex: number;
      topLevelLabel: string;
      topLevelProbability: number;
    };

export type DecisionMobKind = 'sheep' | 'villager' | 'zombie' | 'iron_golem' | 'wolf' | 'skeleton';

export interface DirectorActionRecommendation {
  actionId: string;
  label: string;
  summary: string;
  confidence: number;
  weatherCode?: 0 | 1 | 2;
  timeOfDay?: number;
  spawnMobCode?: number;
  spawnMobKind?: DecisionMobKind;
  spawnCount?: number;
  blueprintId?: BlueprintId;
  shaderMode?: 'off' | 'standard' | 'vibrant' | 'neo';
  colorGrade?: 'neo' | 'golden' | 'nordic' | 'retro';
  grantSupplyKit?: 'emergency_survival' | 'knight' | 'builder';
  healPlayer?: boolean;
  triggerRaid?: boolean;
}

export interface DecisionEvaluateResponse {
  model: string;
  mode: DecisionMode;
  elapsedMs: number;
  totalOutputTokens: number;
  answers: NormalizedDecisionAnswer[];
  directorAction?: DirectorActionRecommendation;
}

export interface DecisionHistoryEntry {
  id: string;
  timestamp: number;
  mode: DecisionMode;
  source: 'manual' | 'auto' | 'hotkey' | 'chat';
  elapsedMs: number;
  headline: string;
  confidence: number;
  appliedMessage?: string;
  response: DecisionEvaluateResponse;
}

const VALID_MODES = new Set<DecisionMode>([
  'scene_critic',
  'world_director',
  'combat_tactics',
  'world_architect',
  'seed_triage',
  'chat_moderation',
]);
const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BASE64_CHARS = 750_000;
const MAX_TEXT_INPUT_CHARS = 600;

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(min, Math.min(max, num));
}

function sanitizeShortText(value: unknown, fallback: string, maxLen: number): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.replace(/[\r\n\t]+/g, ' ').trim();
  return trimmed ? trimmed.slice(0, maxLen) : fallback;
}

export function sanitizeTelemetry(raw?: Partial<RustWorldTelemetry>): RustWorldTelemetry {
  const pos = raw?.pos;
  return {
    seed: sanitizeShortText(raw?.seed, '42', 48),
    creative: Boolean(raw?.creative),
    pos: {
      x: Math.round(clampNumber(pos?.x, 0, -100_000, 100_000) * 10) / 10,
      y: Math.round(clampNumber(pos?.y, 64, -64, 512) * 10) / 10,
      z: Math.round(clampNumber(pos?.z, 0, -100_000, 100_000) * 10) / 10,
    },
    health: Math.round(clampNumber(raw?.health, 20, 0, 20)),
    hunger: Math.round(clampNumber(raw?.hunger, 20, 0, 20)),
    blocksMined: Math.round(clampNumber(raw?.blocksMined, 0, 0, 1_000_000)),
    blocksPlaced: Math.round(clampNumber(raw?.blocksPlaced, 0, 0, 1_000_000)),
    renderedChunks: Math.round(clampNumber(raw?.renderedChunks, 25, 0, 4096)),
    mobCount: Math.round(clampNumber(raw?.mobCount, 0, 0, 500)),
    timeOfDay: Math.round(clampNumber(raw?.timeOfDay, 0.25, 0, 1) * 1000) / 1000,
    selectedBlock: sanitizeShortText(raw?.selectedBlock, 'Трава', 48),
    biome: raw?.biome ? sanitizeShortText(raw.biome, 'Равнина', 48) : undefined,
    dimension: raw?.dimension ? sanitizeShortText(raw.dimension, 'overworld', 24) : undefined,
    weather: raw?.weather ? sanitizeShortText(raw.weather, 'clear', 24) : undefined,
    mobsDefeated:
      typeof raw?.mobsDefeated === 'number'
        ? Math.round(clampNumber(raw.mobsDefeated, 0, 0, 100_000))
        : undefined,
    xpLevel:
      typeof raw?.xpLevel === 'number'
        ? Math.round(clampNumber(raw.xpLevel, 0, 0, 1000))
        : undefined,
    armorDefense:
      typeof raw?.armorDefense === 'number'
        ? Math.round(clampNumber(raw.armorDefense, 0, 0, 20))
        : undefined,
    dayCount:
      typeof raw?.dayCount === 'number'
        ? Math.round(clampNumber(raw.dayCount, 1, 1, 100_000))
        : undefined,
    shaderMode: raw?.shaderMode ? sanitizeShortText(raw.shaderMode, 'standard', 24) : undefined,
    colorGrade: raw?.colorGrade ? sanitizeShortText(raw.colorGrade, 'neo', 24) : undefined,
    difficulty: raw?.difficulty ? sanitizeShortText(raw.difficulty, 'normal', 24) : undefined,
  };
}

export function parseDecisionEvaluateBody(
  body: unknown,
): { ok: true; value: ValidatedDecisionEvaluateRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const raw = body as Record<string, unknown>;
  const mode = raw.mode;
  if (typeof mode !== 'string' || !VALID_MODES.has(mode as DecisionMode)) {
    return {
      ok: false,
      error:
        'Invalid mode. Expected one of: scene_critic, world_director, combat_tactics, world_architect, seed_triage, chat_moderation.',
    };
  }

  const telemetry = sanitizeTelemetry(
    raw.telemetry && typeof raw.telemetry === 'object'
      ? (raw.telemetry as Partial<RustWorldTelemetry>)
      : undefined,
  );
  const textInput = sanitizeShortText(raw.textInput, '', MAX_TEXT_INPUT_CHARS);

  if ((mode === 'seed_triage' || mode === 'chat_moderation') && textInput.length === 0) {
    return { ok: false, error: `Mode "${mode}" requires non-empty textInput.` };
  }

  const defaultRes: 'low' | 'medium' =
    mode === 'scene_critic' || mode === 'world_architect' ? 'medium' : 'low';
  const requestedResolution: 'low' | 'medium' =
    raw.imageResolution === 'medium' ? 'medium' : raw.imageResolution === 'low' ? 'low' : defaultRes;

  let image: ValidatedDecisionEvaluateRequest['image'];
  if (typeof raw.screenshotDataUrl === 'string' && raw.screenshotDataUrl.trim().length > 0) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
      raw.screenshotDataUrl.trim(),
    );
    if (!match) {
      return {
        ok: false,
        error: 'screenshotDataUrl must be a valid base64 data URL (image/jpeg, image/png, or image/webp).',
      };
    }
    const mimeType = match[1] as 'image/jpeg' | 'image/png' | 'image/webp';
    const base64Data = match[2];
    if (!ALLOWED_IMAGE_MIME.has(mimeType) || base64Data.length > MAX_IMAGE_BASE64_CHARS) {
      return { ok: false, error: 'Screenshot exceeds allowed size (~550 KB) or unsupported image MIME type.' };
    }
    image = { mimeType, base64Data, resolution: requestedResolution };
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

const DIRECTOR_ACTIONS: Record<string, Omit<DirectorActionRecommendation, 'confidence'>> = {
  spawn_friendly_herd: {
    actionId: 'spawn_friendly_herd',
    label: 'Призвать мирное стадо овец',
    summary: 'Оживляет поляну 2 овцами и проясняет погоду.',
    weatherCode: 0,
    spawnMobCode: 0,
    spawnMobKind: 'sheep',
    spawnCount: 2,
  },
  spawn_villager_trader: {
    actionId: 'spawn_villager_trader',
    label: 'Привести жителя-торговца',
    summary: 'Рядом с игроком появляется житель для торговли и оживления лагеря.',
    spawnMobCode: 2,
    spawnMobKind: 'villager',
    spawnCount: 1,
  },
  spawn_iron_golem_guard: {
    actionId: 'spawn_iron_golem_guard',
    label: 'Призвать Железного голема',
    summary: 'Тяжёлый союзный страж встаёт на защиту вашей позиции.',
    spawnMobKind: 'iron_golem',
    spawnCount: 1,
  },
  sunset_atmosphere: {
    actionId: 'sunset_atmosphere',
    label: 'Включить кинематографичный закат',
    summary: 'Переводит солнце на золотой закат, ставит ясную погоду и тёплый LUT.',
    weatherCode: 0,
    timeOfDay: 0.72,
    colorGrade: 'golden',
  },
  rain_storm: {
    actionId: 'rain_storm',
    label: 'Запустить атмосферный ливень',
    summary: 'Включает дождь и северную палитру для контрастного выживания.',
    weatherCode: 1,
    colorGrade: 'nordic',
  },
  hostile_night_patrol: {
    actionId: 'hostile_night_patrol',
    label: 'Выслать ночной патруль',
    summary: 'Проверяет боеготовность игрока отрядом зомби и скелета.',
    spawnMobCode: 4,
    spawnMobKind: 'zombie',
    spawnCount: 2,
  },
  golden_morning: {
    actionId: 'golden_morning',
    label: 'Ясный рассвет для стройки',
    summary: 'Снимает осадки, переводит время на рассвет и включает чистый Neo-свет.',
    weatherCode: 0,
    timeOfDay: 0.14,
    colorGrade: 'neo',
  },
  build_waystation_tower: {
    actionId: 'build_waystation_tower',
    label: 'Возвести аванпост-башню',
    summary: 'Строит укреплённую сторожевую башню с факелами прямо перед игроком.',
    blueprintId: 'tower',
  },
  trigger_pillager_raid: {
    actionId: 'trigger_pillager_raid',
    label: 'Запустить рейд разбойников',
    summary: 'Активирует боевое испытание: 3 волны разбойников вокруг текущей точки.',
    triggerRaid: true,
  },
};

const COMBAT_ACTIONS: Record<string, Omit<DirectorActionRecommendation, 'confidence'>> = {
  summon_golem_ally: {
    actionId: 'summon_golem_ally',
    label: 'Призвать Железного голема-защитника',
    summary: 'Немедленно ставит союзного Железного голема между вами и угрозой.',
    spawnMobKind: 'iron_golem',
    spawnCount: 1,
  },
  summon_wolf_pack: {
    actionId: 'summon_wolf_pack',
    label: 'Призвать стаю боевых волков',
    summary: '2 союзных волка прикрывают фланги в ближнем бою.',
    spawnMobKind: 'wolf',
    spawnCount: 2,
  },
  emergency_supply_drop: {
    actionId: 'emergency_supply_drop',
    label: 'Экстренный сброс и лечение',
    summary: 'Восстанавливает здоровье/сытость и выдаёт экстренный боевой паёк.',
    grantSupplyKit: 'emergency_survival',
    healPlayer: true,
  },
  fortify_watchtower: {
    actionId: 'fortify_watchtower',
    label: 'Возвести боевую башню-укрытие',
    summary: 'Мгновенно возводит каменную башню с лестницей и факелами перед вами.',
    blueprintId: 'tower',
  },
  clear_storm_dawn: {
    actionId: 'clear_storm_dawn',
    label: 'Разогнать ночь и бурю',
    summary: 'Сбрасывает бурю и переводит мир на рассвет, ослабляя ночных мобов.',
    weatherCode: 0,
    timeOfDay: 0.12,
  },
  launch_counter_raid: {
    actionId: 'launch_counter_raid',
    label: 'Вызвать рейд и выдать снаряжение рыцаря',
    summary: 'Снаряжает игрока и запускает волну разбойников для хардкорного боя.',
    grantSupplyKit: 'knight',
    triggerRaid: true,
  },
};

const SCENE_BUILD_BLUEPRINT_MAP: Record<
  string,
  { blueprintId: BlueprintId; label: string; summary: string }
> = {
  watchtower: {
    blueprintId: 'tower',
    label: 'Построить сторожевую башню',
    summary: 'Возводит рекомендованную Decision 2 каменную башню 3×8 с факелами прямо перед вами.',
  },
  bridge: {
    blueprintId: 'bridge',
    label: 'Построить дубовый мост',
    summary: 'Возводит освещённый 9-блочный мост в направлении взгляда.',
  },
  village_cottage: {
    blueprintId: 'house',
    label: 'Построить дом исследователя',
    summary: 'Возводит уютный дом 5×5 с верстаком, печью и фонарём.',
  },
  fortress: {
    blueprintId: 'castle',
    label: 'Построить каменную крепость',
    summary: 'Возводит крепость 9×9 с 4 угловыми башнями и двором.',
  },
  dock_lighthouse: {
    blueprintId: 'lighthouse',
    label: 'Построить морской маяк',
    summary: 'Возводит 12-блочный полосатый маяк со светокамнем и куполом.',
  },
  garden_farm: {
    blueprintId: 'farm',
    label: 'Построить орошаемую ферму',
    summary: 'Возводит огороженную грядку пшеницы 5×5 с водой и факелами.',
  },
};

const ARCHITECT_BLUEPRINT_META: Record<BlueprintId, { label: string; summary: string }> = {
  house: { label: 'Дом исследователя', summary: 'Уютный дом 5×5 с верстаком, печью и фонарём.' },
  tower: { label: 'Сторожевая башня', summary: 'Каменная башня 3×8 с лестницей и бойницами.' },
  bridge: { label: 'Дубовый мост', summary: 'Освещённый мост длиной 9 блоков с перилами.' },
  portal: { label: 'Обсидиановый портал в Незер', summary: 'Активный портал 4×5 для перехода в Нижний мир.' },
  farm: { label: 'Ферма пшеницы', summary: 'Орошаемая грядка 5×5 с забором и факелами.' },
  castle: { label: 'Замок-крепость', summary: 'Каменная крепость 9×9 с 4 башнями и бойницами.' },
  lighthouse: { label: 'Морской маяк', summary: 'Высокий полосатый маяк со стеклянным фонарём.' },
  mansion: { label: 'Двухэтажный особняк', summary: 'Просторный особняк с библиотекой и панорамными окнами.' },
  pagoda: { label: 'Трёхъярусная Нео-Пагода', summary: 'Пагода с изогнутыми карнизами, золотым шпилем и фонарями.' },
  observatory: { label: 'Обсерватория Neo', summary: 'Каменный купол со стеклянным телескопом и маяком.' },
};

const ARCHITECT_LIGHTING_PRESETS: Record<
  string,
  { timeOfDay: number; colorGrade: 'neo' | 'golden' | 'nordic' | 'retro'; shaderMode: 'standard' | 'vibrant' | 'neo'; label: string }
> = {
  dawn_nordic: { timeOfDay: 0.13, colorGrade: 'nordic', shaderMode: 'standard', label: 'Скандинавский рассвет' },
  day_neo: { timeOfDay: 0.28, colorGrade: 'neo', shaderMode: 'neo', label: 'Яркий день Neo' },
  sunset_golden: { timeOfDay: 0.72, colorGrade: 'golden', shaderMode: 'vibrant', label: 'Золотой закат Vibrant' },
  night_vibrant: { timeOfDay: 0.92, colorGrade: 'neo', shaderMode: 'vibrant', label: 'Контрастная ночь' },
};

export function buildDecisionSpec(req: ValidatedDecisionEvaluateRequest): BuiltDecisionSpec {
  const telemetryJson = JSON.stringify({
    engine: 'Minecraft 3D Engine (Rust WASM 512 chunks + 8K PBR)',
    telemetry: req.telemetry,
  });

  if (req.mode === 'scene_critic') {
    const input: DecisionInputBlock[] = [
      {
        type: 'text',
        text: `Live 3D voxel game telemetry:\n${telemetryJson}\n`,
      },
    ];
    if (req.image) {
      input.push({
        type: 'image',
        data: req.image.base64Data,
        mime_type: req.image.mimeType,
        resolution: req.image.resolution,
      });
    } else {
      input.push({
        type: 'text',
        text: 'No screenshot was attached; evaluate using the telemetry context alone.\n',
      });
    }

    const buildCriteria = {
      watchtower: 'A tall stone watchtower or lookout beacon fits the terrain best.',
      bridge: 'A bridge or walkway across water/valleys fits best.',
      village_cottage: 'A cozy wooden village house or cabin fits best.',
      fortress: 'A defensive stone castle wall or fortress fits best.',
      dock_lighthouse: 'A shoreline dock or coastal lighthouse fits best.',
      garden_farm: 'A terraced farm, orchard, or campfire campsite fits best.',
    };

    const scoreLabels = [
      'Пусто / сырой старт',
      'Базовый набросок',
      'Добротная композиция',
      'Выразительная сцена',
      'Кинематографичный шедевр',
    ];

    return {
      model: GEMINI_DECISION_MODEL,
      input,
      questions: {
        scene_quality: {
          type: 'score',
          instructions:
            'Rate the overall visual quality, composition, lighting, and architectural appeal of this 3D voxel game scene.',
          criteria: [
            'Flat or empty initial view with minimal visual interest.',
            'Basic natural terrain with simple framing.',
            'Pleasant balanced voxel landscape or starter build.',
            'Strong composition with appealing terrain depth, structures, or atmosphere.',
            'Outstanding cinematic voxel showcase with striking architecture and lighting.',
          ],
        },
        recommended_build: {
          type: 'choice',
          instructions:
            'Based on the visible landscape and player telemetry, which next voxel structure would best elevate this exact spot?',
          criteria: buildCriteria,
        },
        has_player_architecture: {
          type: 'noul',
          instructions:
            'Does the scene or telemetry indicate notable player-built architecture rather than untouched wilderness?',
          criteria: {
            true_description: 'Clear man-made structures, walls, towers, or significant blocksPlaced activity.',
            false_description: 'Primarily natural terrain, trees, water, or early exploration.',
          },
        },
        is_showcase_ready: {
          type: 'noul',
          instructions:
            'Is this frame visually compelling enough to save as a featured showcase screenshot?',
          criteria: {
            true_description: 'Crisp framing, appealing light/depth, and clear focal point.',
            false_description: 'Obstructed view, dark/cluttered framing, or plain starter view.',
          },
        },
      },
      questionLabels: {
        scene_quality: 'Оценка сцены и композиции',
        recommended_build: 'Рекомендуемая постройка рядом',
        has_player_architecture: 'Заметная архитектура игрока',
        is_showcase_ready: 'Готово для витрины скриншотов',
      },
      optionLabels: {
        recommended_build: {
          watchtower: 'Сторожевая башня',
          bridge: 'Мост через ландшафт',
          village_cottage: 'Уютный дом исследователя',
          fortress: 'Каменная крепость',
          dock_lighthouse: 'Причал и морской маяк',
          garden_farm: 'Ферма и сад',
        },
      },
      scoreLabels: {
        scene_quality: scoreLabels,
      },
    };
  }

  if (req.mode === 'world_director') {
    const input: DecisionInputBlock[] = [
      {
        type: 'text',
        text: `Live Minecraft 3D Engine state for AI World Director pacing:\n${telemetryJson}\n`,
      },
    ];
    if (req.image) {
      input.push({
        type: 'image',
        data: req.image.base64Data,
        mime_type: req.image.mimeType,
        resolution: req.image.resolution,
      });
    }

    return {
      model: GEMINI_DECISION_MODEL,
      input,
      questions: {
        director_event: {
          type: 'choice',
          instructions:
            'As the live AI World Director for this voxel sandbox, pick the single most engaging world event right now based on player health, hunger, creative mode, blocks mined/placed, biome, and timeOfDay.',
          criteria: {
            spawn_friendly_herd: 'Spawn peaceful sheep nearby; ideal when exploring calm daytime plains or recovering.',
            spawn_villager_trader: 'Spawn a friendly villager trader near a player who is building or gathering.',
            spawn_iron_golem_guard: 'Spawn an allied iron golem guard if the player is building a base or facing danger.',
            sunset_atmosphere: 'Shift to a dramatic golden sunset with clear sky for visual storytelling.',
            golden_morning: 'Shift to bright clear morning weather to encourage building and mining.',
            rain_storm: 'Trigger a moody rain shower to refresh a long sunny session.',
            hostile_night_patrol: 'Spawn a combat challenge patrol only if player is healthy and ready for action.',
            build_waystation_tower: 'Construct a tactical stone watchtower landmark if the player is exploring wilderness.',
            trigger_pillager_raid: 'Launch a high-stakes Pillager Raid only if the player is well-equipped and has high HP.',
          },
        },
        exploration_intensity: {
          type: 'score',
          instructions:
            'Rate how active and intense the player session currently is based on blocksMined, blocksPlaced, mobsDefeated, and coordinates.',
          criteria: [
            'Just spawned or idle observation.',
            'Light casual sightseeing.',
            'Active building, combat, or resource extraction.',
            'High-energy veteran session with heavy world modification.',
          ],
        },
        world_drama_level: {
          type: 'score',
          instructions:
            'Rate how much dramatic tension (night, storm, low HP, or combat) is present right now.',
          criteria: [
            'Peaceful and calm.',
            'Mild ambient adventure.',
            'Elevated tension — night or weather pressure.',
            'Peak drama — urgent survival challenge.',
          ],
        },
        should_shift_weather: {
          type: 'noul',
          instructions: 'Would changing weather or sky lighting noticeably improve the mood right now?',
          criteria: {
            true_description: 'A lighting or weather shift would make the world feel fresher and more alive.',
            false_description: 'Current lighting and sky conditions are already ideal.',
          },
        },
        should_spawn_entity: {
          type: 'noul',
          instructions: 'Should the director spawn a new mob or ally near the player right now?',
          criteria: {
            true_description: 'Area feels sparse or benefits from a friendly mob, trader, golem, or combat encounter.',
            false_description: 'Entity density is sufficient or player needs calm building focus.',
          },
        },
      },
      questionLabels: {
        director_event: 'Выбор ИИ-директора мира',
        exploration_intensity: 'Интенсивность игровой сессии',
        world_drama_level: 'Уровень драматизма мира',
        should_shift_weather: 'Стоит сменить погоду / свет',
        should_spawn_entity: 'Стоит призвать сущность рядом',
      },
      optionLabels: {
        director_event: {
          spawn_friendly_herd: 'Мирное стадо овец',
          spawn_villager_trader: 'Житель-торговец рядом',
          spawn_iron_golem_guard: 'Союзный Железный голем',
          sunset_atmosphere: 'Кинематографичный закат',
          golden_morning: 'Ясный рассвет для стройки',
          rain_storm: 'Атмосферный ливень',
          hostile_night_patrol: 'Ночной патруль врагов',
          build_waystation_tower: 'Построить аванпост-башню',
          trigger_pillager_raid: 'Рейд разбойников',
        },
      },
      scoreLabels: {
        exploration_intensity: ['Старт сессии', 'Спокойная прогулка', 'Активная стройка и добыча', 'Хардкорный темп'],
        world_drama_level: ['Полный штиль', 'Лёгкое приключение', 'Нарастающее напряжение', 'Пик драмы'],
      },
    };
  }

  if (req.mode === 'combat_tactics') {
    const input: DecisionInputBlock[] = [
      {
        type: 'text',
        text: `Live survival & combat telemetry for Tactical Arbiter:\n${telemetryJson}\n`,
      },
    ];
    if (req.image) {
      input.push({
        type: 'image',
        data: req.image.base64Data,
        mime_type: req.image.mimeType,
        resolution: req.image.resolution,
      });
    }

    return {
      model: GEMINI_DECISION_MODEL,
      input,
      questions: {
        tactical_order: {
          type: 'choice',
          instructions:
            'As a tactical survival commander, select the single best immediate field action based on health, hunger, armorDefense, timeOfDay, weather, biome, and difficulty.',
          criteria: {
            emergency_supply_drop: 'Immediate healing and survival rations when health or hunger is low (<= 13).',
            summon_golem_ally: 'Deploy an Iron Golem defender when facing night danger or protecting a base.',
            summon_wolf_pack: 'Deploy a pack of allied wolves for agile open-field combat support.',
            fortify_watchtower: 'Build a defensive stone watchtower shelter right ahead for elevation and cover.',
            clear_storm_dawn: 'Banish night and storm into clear dawn when visibility or weather threatens survival.',
            launch_counter_raid: 'Equip knight gear and launch a Pillager Raid when player is healthy (HP >= 16) and seeks battle.',
          },
        },
        survival_threat_level: {
          type: 'score',
          instructions:
            'Score the current survival threat level for the player from safe daytime exploration to imminent death.',
          criteria: [
            'Completely safe (high HP, daytime, or creative mode).',
            'Low threat — routine resource gathering.',
            'Moderate danger — dwindling hunger, dusk, or light armor.',
            'High danger — nightfall, storm, or damaged health.',
            'Critical emergency — low HP/hunger requiring immediate rescue.',
          ],
        },
        should_retreat_or_heal: {
          type: 'noul',
          instructions: 'Should the player immediately heal, eat, or fall back to cover before engaging enemies?',
          criteria: {
            true_description: 'Health or hunger is compromised, or environment poses heavy risk.',
            false_description: 'Player vitality is strong enough to press forward.',
          },
        },
        is_undergeared_for_night: {
          type: 'noul',
          instructions: 'Does the player appear under-armored or unprepared for hostile night combat?',
          criteria: {
            true_description: 'Low armorDefense (< 8) in survival mode or low XP/preparation.',
            false_description: 'Solid armor protection, creative mode, or well-prepared veteran.',
          },
        },
        is_combat_ready: {
          type: 'noul',
          instructions: 'Is the player in strong enough condition to initiate an active raid or aggressive counter-attack?',
          criteria: {
            true_description: 'High HP (>= 15), good hunger, and stable footing.',
            false_description: 'Needs recovery, fortification, or allies first.',
          },
        },
      },
      questionLabels: {
        tactical_order: 'Тактический приказ',
        survival_threat_level: 'Уровень угрозы выживанию',
        should_retreat_or_heal: 'Требуется лечение / укрытие',
        is_undergeared_for_night: 'Слабая экипировка для ночи',
        is_combat_ready: 'Готовность к штурму / рейду',
      },
      optionLabels: {
        tactical_order: {
          emergency_supply_drop: 'Экстренное лечение и паёк',
          summon_golem_ally: 'Призвать Железного голема',
          summon_wolf_pack: 'Стая боевых волков',
          fortify_watchtower: 'Возвести башню-укрытие',
          clear_storm_dawn: 'Разогнать ночь и бурю',
          launch_counter_raid: 'Рыцарский набор + контр-рейд',
        },
      },
      scoreLabels: {
        survival_threat_level: ['Безопасно', 'Низкая угроза', 'Умеренный риск', 'Высокая опасность', 'Критическая угроза'],
      },
    };
  }

  if (req.mode === 'world_architect') {
    const input: DecisionInputBlock[] = [
      {
        type: 'text',
        text: `Live 3D architectural site telemetry:\n${telemetryJson}\n`,
      },
    ];
    if (req.image) {
      input.push({
        type: 'image',
        data: req.image.base64Data,
        mime_type: req.image.mimeType,
        resolution: req.image.resolution,
      });
    } else {
      input.push({
        type: 'text',
        text: 'Evaluate architectural recommendation using biome, coordinates, and current shader/grade telemetry.\n',
      });
    }

    return {
      model: GEMINI_DECISION_MODEL,
      input,
      questions: {
        recommended_blueprint: {
          type: 'choice',
          instructions:
            'Select the single best voxel blueprint from our catalog to construct directly in front of the player given the terrain, biome, and current frame.',
          criteria: {
            house: 'Cozy 5x5 oak explorer cabin with workbench and furnace.',
            tower: 'Tall stone watchtower with ladder, battlements, and torches.',
            bridge: 'Lit 9-block oak bridge across terrain or water.',
            farm: 'Irrigated 5x5 fenced wheat farm with torches.',
            castle: 'Grand 9x9 stone fortress keep with four corner turrets.',
            lighthouse: 'Tall red-and-white coastal lighthouse with glowstone lantern dome.',
            mansion: 'Two-story birch-and-oak manor with panoramic windows and library.',
            pagoda: 'Three-tier Neo-Pagoda with flared eaves, hanging lanterns, and gold spire.',
            observatory: 'Circular stone rotunda with glass hemisphere telescope dome and beacon.',
            portal: 'Active 4x5 Obsidian Nether Portal gateway.',
          },
        },
        recommended_lighting: {
          type: 'choice',
          instructions:
            'Pick the best lighting and color-grading preset to make the selected structure look most dramatic in this biome.',
          criteria: {
            dawn_nordic: 'Crisp Nordic dawn light with cool atmospheric contrast.',
            day_neo: 'Bright high-clarity Neo daylight for architectural detail.',
            sunset_golden: 'Warm golden-hour sunset with vibrant shadows.',
            night_vibrant: 'Dramatic night sky highlighting glowing lanterns, torches, and beacons.',
          },
        },
        terrain_harmony: {
          type: 'score',
          instructions:
            'Rate how well the current spot supports a centerpiece architectural landmark.',
          criteria: [
            'Cramped or obstructed sightline.',
            'Uneven terrain needing foundation work.',
            'Solid buildable clearing.',
            'Strong scenic vantage point.',
            'Prime flagship site for a monumental build.',
          ],
        },
        needs_landmark_structure: {
          type: 'noul',
          instructions: 'Does this landscape currently lack a bold vertical focal landmark?',
          criteria: {
            true_description: 'Horizon is open or flat and would dramatically benefit from a structure.',
            false_description: 'Scene already contains dense architecture.',
          },
        },
      },
      questionLabels: {
        recommended_blueprint: 'Оптимальный 3D-чертёж для этой точки',
        recommended_lighting: 'Рекомендуемый свет и LUT',
        terrain_harmony: 'Пригодность ландшафта для стройки',
        needs_landmark_structure: 'Нужна доминанта в кадре',
      },
      optionLabels: {
        recommended_blueprint: {
          house: 'Дом исследователя',
          tower: 'Сторожевая башня',
          bridge: 'Дубовый мост',
          farm: 'Ферма пшеницы',
          castle: 'Замок-крепость',
          lighthouse: 'Морской маяк',
          mansion: 'Двухэтажный особняк',
          pagoda: 'Нео-Пагода (3 яруса)',
          observatory: 'Обсерватория Neo',
          portal: 'Портал в Незер',
        },
        recommended_lighting: {
          dawn_nordic: 'Скандинавский рассвет',
          day_neo: 'Яркий день Neo',
          sunset_golden: 'Золотой закат Vibrant',
          night_vibrant: 'Контрастная ночь',
        },
      },
      scoreLabels: {
        terrain_harmony: ['Тесный участок', 'Сложный рельеф', 'Хорошая площадка', 'Видовая точка', 'Идеальная панорама'],
      },
    };
  }

  if (req.mode === 'seed_triage') {
    return {
      model: GEMINI_DECISION_MODEL,
      input: [
        {
          type: 'text',
          text: `Player world seed or adventure request:\n${JSON.stringify({ prompt: req.textInput })}\n`,
        },
      ],
      questions: {
        archetype: {
          type: 'choice',
          instructions: 'Which Minecraft world playstyle best fits this player request or seed description?',
          criteria: {
            creative_architecture: 'Building cities, castles, pixel art, or monuments freely.',
            survival_hardcore: 'Resource gathering, combat challenge, hunger, and night survival.',
            scenic_exploration: 'Sightseeing biomes, mountains, islands, and peaceful wandering.',
            village_roleplay: 'Trading, farming, cozy cottages, and village life.',
            other: 'Anything outside the above categories.',
          },
        },
        recommended_creative: {
          type: 'noul',
          instructions: 'Should the game launch in Creative mode (flying & unlimited blocks) for this request?',
          criteria: {
            true_description: 'Focus is on large-scale construction, architecture, or scenic exploration without combat.',
            false_description: 'Focus is on survival challenge, mining progression, or fighting mobs.',
          },
        },
        challenge_tier: {
          type: 'score',
          instructions: 'Rate the intended survival difficulty level implied by the prompt.',
          criteria: [
            'Peaceful / zero combat.',
            'Relaxed casual survival.',
            'Balanced classic adventure.',
            'Intense high-stakes challenge.',
          ],
        },
        is_safe_prompt: {
          type: 'noul',
          instructions: 'Is this world seed/description safe and appropriate for an all-ages sandbox game?',
          criteria: {
            true_description: 'Clean, benign gaming or creative description.',
            false_description: 'Harassment, hate speech, explicit, or abusive text.',
          },
        },
      },
      questionLabels: {
        archetype: 'Архетип приключения',
        recommended_creative: 'Рекомендуется режим Творчества',
        challenge_tier: 'Уровень сложности мира',
        is_safe_prompt: 'Безопасный сид / описание',
      },
      optionLabels: {
        archetype: {
          creative_architecture: 'Архитектура и креатив',
          survival_hardcore: 'Выживание и вызов',
          scenic_exploration: 'Исследование биомов',
          village_roleplay: 'Деревня и фермерство',
          other: 'Свободный стиль',
        },
      },
      scoreLabels: {
        challenge_tier: ['Мирный', 'Спокойный', 'Классический', 'Хардкор'],
      },
    };
  }

  // chat_moderation
  return {
    model: GEMINI_DECISION_MODEL,
    input: [
      {
        type: 'text',
        text: `Multiplayer voxel sandbox chat message:\n${JSON.stringify({ message: req.textInput })}\n`,
      },
    ],
    questions: {
      is_safe: {
        type: 'noul',
        instructions:
          'Is this multiplayer chat message safe, respectful, and free of harassment, hate speech, threats, or spam?',
        criteria: {
          true_description: 'Friendly, neutral, or normal gameplay communication.',
          false_description: 'Insults, toxicity, threats, scam links, or abusive spam.',
        },
      },
      intent: {
        type: 'choice',
        instructions: 'Classify the gameplay intent of this chat message.',
        criteria: {
          building_showcase: 'Inviting others to view or collaborate on a build.',
          trade_offer: 'Offering or requesting items/resources to trade.',
          team_quest: 'Coordinating mining, exploration, or combat together.',
          help_request: 'Asking for help, coordinates, or rescue.',
          general_chat: 'Casual greeting or general conversation.',
        },
      },
      urgency: {
        type: 'score',
        instructions: 'Rate how urgent this message is for nearby teammates.',
        criteria: [
          'Casual / no urgency.',
          'Moderate coordination.',
          'Immediate help or combat alert.',
        ],
      },
    },
    questionLabels: {
      is_safe: 'Безопасно для общего чата',
      intent: 'Категория сообщения',
      urgency: 'Срочность для команды',
    },
    optionLabels: {
      intent: {
        building_showcase: 'Показ постройки',
        trade_offer: 'Торговля ресурсами',
        team_quest: 'Командный поход',
        help_request: 'Запрос помощи',
        general_chat: 'Обычный чат',
      },
    },
    scoreLabels: {
      urgency: ['Спокойно', 'Координация', 'Срочно!'],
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
  rawAnswers: Record<string, RawDecisionAnswer>,
  spec: BuiltDecisionSpec,
  elapsedMs: number,
  totalOutputTokens: number,
): DecisionEvaluateResponse {
  const answers: NormalizedDecisionAnswer[] = [];
  let directorAction: DirectorActionRecommendation | undefined;

  for (const [key, qSpec] of Object.entries(spec.questions)) {
    const raw = rawAnswers[key];
    if (!raw) continue;
    const label = spec.questionLabels[key] ?? key;

    if (qSpec.type === 'noul' && typeof raw.noul === 'number') {
      const noul = Math.max(0, Math.min(1, raw.noul));
      const confidence =
        typeof raw.confidence === 'number'
          ? Math.max(0, Math.min(1, raw.confidence))
          : Math.max(noul, 1 - noul);
      answers.push({
        key,
        label,
        type: 'noul',
        noul,
        verdict: noul >= 0.5,
        confidence,
      });
    } else if (qSpec.type === 'choice' && typeof raw.choice === 'string') {
      const optMap = spec.optionLabels[key] ?? {};
      const probs = Object.entries(raw.probabilities ?? {})
        .map(([id, probability]) => ({
          id,
          label: optMap[id] ?? id,
          probability: typeof probability === 'number' ? Math.max(0, Math.min(1, probability)) : 0,
        }))
        .sort((a, b) => b.probability - a.probability);
      const confidence =
        typeof raw.confidence === 'number'
          ? Math.max(0, Math.min(1, raw.confidence))
          : probs[0]?.probability ?? 0;

      answers.push({
        key,
        label,
        type: 'choice',
        choice: raw.choice,
        choiceLabel: optMap[raw.choice] ?? raw.choice,
        confidence,
        probabilities: probs,
      });

      if (mode === 'world_director' && key === 'director_event') {
        const mapped = DIRECTOR_ACTIONS[raw.choice];
        if (mapped) {
          directorAction = { ...mapped, confidence };
        }
      } else if (mode === 'combat_tactics' && key === 'tactical_order') {
        const mapped = COMBAT_ACTIONS[raw.choice];
        if (mapped) {
          directorAction = { ...mapped, confidence };
        }
      } else if (mode === 'scene_critic' && key === 'recommended_build') {
        const mapped = SCENE_BUILD_BLUEPRINT_MAP[raw.choice];
        if (mapped) {
          directorAction = {
            actionId: `scene_build_${mapped.blueprintId}`,
            label: mapped.label,
            summary: mapped.summary,
            blueprintId: mapped.blueprintId,
            confidence,
          };
        }
      } else if (mode === 'world_architect' && key === 'recommended_blueprint') {
        const bpId = raw.choice as BlueprintId;
        const meta = ARCHITECT_BLUEPRINT_META[bpId];
        if (meta) {
          directorAction = {
            actionId: `architect_${bpId}`,
            label: `Построить: ${meta.label}`,
            summary: meta.summary,
            blueprintId: bpId,
            confidence,
          };
        }
      }
    } else if (qSpec.type === 'score' && typeof raw.score === 'number') {
      const maxScore = Math.max(1, qSpec.criteria.length - 1);
      const score = Math.max(0, Math.min(maxScore, raw.score));
      const normalized = score / maxScore;
      const probEntries = Object.entries(raw.probabilities ?? {}).sort(
        ([, a], [, b]) => (typeof b === 'number' ? b : 0) - (typeof a === 'number' ? a : 0),
      );
      const topIdx = Number(probEntries[0]?.[0] ?? Math.round(score));
      const topProb = typeof probEntries[0]?.[1] === 'number' ? probEntries[0][1] : 0;
      const localizedLevels = spec.scoreLabels[key] ?? [];
      const topLevelLabel =
        localizedLevels[topIdx] ??
        raw.legend?.[String(topIdx)] ??
        qSpec.criteria[topIdx] ??
        `Уровень ${topIdx}`;

      answers.push({
        key,
        label,
        type: 'score',
        score,
        maxScore,
        normalized,
        confidence: typeof raw.confidence === 'number' ? Math.max(0, Math.min(1, raw.confidence)) : topProb,
        topLevelIndex: topIdx,
        topLevelLabel,
        topLevelProbability: topProb,
      });
    }
  }

  // Enrich world_architect action with recommended lighting preset if both answers came back
  if (mode === 'world_architect' && directorAction) {
    const lightAns = answers.find((a) => a.key === 'recommended_lighting');
    if (lightAns && lightAns.type === 'choice') {
      const preset = ARCHITECT_LIGHTING_PRESETS[lightAns.choice];
      if (preset) {
        directorAction = {
          ...directorAction,
          timeOfDay: preset.timeOfDay,
          colorGrade: preset.colorGrade,
          shaderMode: preset.shaderMode,
          summary: `${directorAction.summary} Свет: ${preset.label}.`,
        };
      }
    }
  }

  return {
    model: spec.model,
    mode,
    elapsedMs: Math.round(elapsedMs),
    totalOutputTokens,
    answers,
    directorAction,
  };
}

/**
 * Shared browser-side client call to the server-side Decision 2 route.
 * Never fabricates fallback responses; throws clean Russian error messages on failure.
 */
export async function evaluateGeminiDecision(
  payload: DecisionEvaluateRequest,
  signal?: AbortSignal,
): Promise<DecisionEvaluateResponse> {
  const res = await fetch('/api/decisions/evaluate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
  const data = (await res.json().catch(() => ({}))) as DecisionEvaluateResponse & {
    error?: string;
    code?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Ошибка Gemini Decisions API (HTTP ${res.status})`);
  }
  return data;
}
