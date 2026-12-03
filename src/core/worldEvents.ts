export type WorldEventId =
  | 'none'
  | 'meteor_shower'
  | 'blood_moon'
  | 'aether_aurora'
  | 'golden_harvest';

export interface WorldEventConfig {
  id: WorldEventId;
  labelRu: string;
  shortRu: string;
  descriptionRu: string;
  accentHex: string;
  durationSec: number;
  xpMult: number;
  energyRegenMult: number;
  miningSpeedMult: number;
  damageMult: number;
  healPerSec: number;
  auroraBoost: number;
  skyTintHex: string;
}

export const WORLD_EVENTS: Record<WorldEventId, WorldEventConfig> = {
  none: {
    id: 'none',
    labelRu: 'Спокойное небо',
    shortRu: 'Нет',
    descriptionRu: 'Обычный ритм живого мира',
    accentHex: '#94a3b8',
    durationSec: 0,
    xpMult: 1,
    energyRegenMult: 1,
    miningSpeedMult: 1,
    damageMult: 1,
    healPerSec: 0,
    auroraBoost: 0,
    skyTintHex: '#000000',
  },
  meteor_shower: {
    id: 'meteor_shower',
    labelRu: 'Звездопад Эфира',
    shortRu: 'Звездопад',
    descriptionRu: 'Метеоритный дождь · 2× опыта и +20% скорости',
    accentHex: '#38bdf8',
    durationSec: 95,
    xpMult: 2,
    energyRegenMult: 1.3,
    miningSpeedMult: 1.15,
    damageMult: 1.1,
    healPerSec: 0,
    auroraBoost: 0.45,
    skyTintHex: '#0ea5e9',
  },
  blood_moon: {
    id: 'blood_moon',
    labelRu: 'Кровавая луна',
    shortRu: 'Кров. луна',
    descriptionRu: 'Багровое затмение · +35% боевого урона и усиленные мобы',
    accentHex: '#f43f5e',
    durationSec: 90,
    xpMult: 1.75,
    energyRegenMult: 1.2,
    miningSpeedMult: 1,
    damageMult: 1.35,
    healPerSec: 0,
    auroraBoost: 0.15,
    skyTintHex: '#9f1239',
  },
  aether_aurora: {
    id: 'aether_aurora',
    labelRu: 'Сияние Эфира',
    shortRu: 'Сияние',
    descriptionRu: 'Изумрудная аврора · 2× регенерация энергии и лёгкое исцеление',
    accentHex: '#2dd4bf',
    durationSec: 105,
    xpMult: 1.25,
    energyRegenMult: 2.0,
    miningSpeedMult: 1.1,
    damageMult: 1.05,
    healPerSec: 0.45,
    auroraBoost: 1.0,
    skyTintHex: '#0d9488',
  },
  golden_harvest: {
    id: 'golden_harvest',
    labelRu: 'Золотой урожай',
    shortRu: 'Урожай',
    descriptionRu: 'Солнечный расцвет · +40% скорость добычи и мягкое исцеление',
    accentHex: '#fbbf24',
    durationSec: 100,
    xpMult: 1.5,
    energyRegenMult: 1.25,
    miningSpeedMult: 1.4,
    damageMult: 1,
    healPerSec: 0.3,
    auroraBoost: 0.25,
    skyTintHex: '#d97706',
  },
};

export const TRIGGERABLE_EVENTS: readonly WorldEventId[] = [
  'meteor_shower',
  'aether_aurora',
  'golden_harvest',
  'blood_moon',
];

export function getWorldEventConfig(id: WorldEventId): WorldEventConfig {
  return WORLD_EVENTS[id] ?? WORLD_EVENTS.none;
}

const EVENT_ALIASES: Record<string, WorldEventId> = {
  none: 'none',
  clear: 'none',
  stop: 'none',
  meteor: 'meteor_shower',
  meteor_shower: 'meteor_shower',
  звездопад: 'meteor_shower',
  blood: 'blood_moon',
  blood_moon: 'blood_moon',
  луна: 'blood_moon',
  aurora: 'aether_aurora',
  aether_aurora: 'aether_aurora',
  сияние: 'aether_aurora',
  harvest: 'golden_harvest',
  golden_harvest: 'golden_harvest',
  урожай: 'golden_harvest',
};

export function parseWorldEventToken(raw: string | undefined): WorldEventId | null {
  if (!raw) return null;
  return EVENT_ALIASES[raw.trim().toLowerCase()] ?? null;
}

export interface MasteryStatsInput {
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  distanceMeters: number;
  structuresBuilt: number;
  bestCombo: number;
  dashesUsed: number;
  blinksUsed: number;
  overdrivesUsed: number;
  eventsTriggered: number;
}

export interface ChallengeStatus {
  id: string;
  titleRu: string;
  descRu: string;
  current: number;
  target: number;
  completed: boolean;
  rewardXp: number;
  accentHex: string;
}

export interface MasterySummary {
  rankRu: string;
  completedCount: number;
  totalCount: number;
  pct: number;
  challenges: ChallengeStatus[];
}

const CHALLENGES: readonly {
  id: string;
  titleRu: string;
  descRu: string;
  target: number;
  rewardXp: number;
  accentHex: string;
  read: (s: MasteryStatsInput) => number;
}[] = [
  { id: 'mine_15', titleRu: 'Рудокоп Эфира', descRu: 'Добыть 15 любых блоков', target: 15, rewardXp: 1, accentHex: '#34d399', read: (s) => s.blocksMined },
  { id: 'place_25', titleRu: 'Зодчий vNeon', descRu: 'Установить 25 блоков', target: 25, rewardXp: 2, accentHex: '#fbbf24', read: (s) => s.blocksPlaced },
  { id: 'build_1', titleRu: 'Монументалист', descRu: 'Построить 1 структуру (/build)', target: 1, rewardXp: 2, accentHex: '#f59e0b', read: (s) => s.structuresBuilt },
  { id: 'dash_5', titleRu: 'Кинетик', descRu: 'Совершить 5 рывков [V]', target: 5, rewardXp: 2, accentHex: '#22d3ee', read: (s) => s.dashesUsed },
  { id: 'blink_3', titleRu: 'Фазовый скачок', descRu: 'Выполнить 3 блинка [C]', target: 3, rewardXp: 2, accentHex: '#38bdf8', read: (s) => s.blinksUsed },
  { id: 'overdrive_1', titleRu: 'Перегрузка vNeon', descRu: 'Активировать Перегрузку [R]', target: 1, rewardXp: 4, accentHex: '#10b981', read: (s) => s.overdrivesUsed },
  { id: 'combo_3', titleRu: 'Мастер серии', descRu: 'Достичь боевой серии 3×', target: 3, rewardXp: 3, accentHex: '#fb923c', read: (s) => s.bestCombo },
  { id: 'hunt_5', titleRu: 'Охотник сумерек', descRu: 'Победить 5 существ в бою', target: 5, rewardXp: 3, accentHex: '#f43f5e', read: (s) => s.mobsDefeated },
  { id: 'walk_120', titleRu: 'Странник островов', descRu: 'Пройти 120 метров по миру', target: 120, rewardXp: 2, accentHex: '#60a5fa', read: (s) => Math.floor(s.distanceMeters) },
  { id: 'event_1', titleRu: 'Повелитель стихий', descRu: 'Запустить или пережить событие мира', target: 1, rewardXp: 3, accentHex: '#c084fc', read: (s) => s.eventsTriggered },
];

const RANKS = [
  'Новичок',
  'Следопыт',
  'Зодчий',
  'Хранитель Эфира',
  'Легенда vNeon',
] as const;

export function evaluateMastery(stats: MasteryStatsInput): MasterySummary {
  const challenges: ChallengeStatus[] = CHALLENGES.map((def) => {
    const raw = Math.max(0, Math.floor(def.read(stats)));
    return {
      id: def.id,
      titleRu: def.titleRu,
      descRu: def.descRu,
      current: Math.min(def.target, raw),
      target: def.target,
      completed: raw >= def.target,
      rewardXp: def.rewardXp,
      accentHex: def.accentHex,
    };
  });
  const completedCount = challenges.filter((c) => c.completed).length;
  const tier =
    completedCount >= 9 ? 4 : completedCount >= 7 ? 3 : completedCount >= 4 ? 2 : completedCount >= 2 ? 1 : 0;
  return {
    rankRu: RANKS[tier],
    completedCount,
    totalCount: challenges.length,
    pct: Math.round((completedCount / challenges.length) * 100),
    challenges,
  };
}
