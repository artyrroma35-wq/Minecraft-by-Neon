export interface NeoJournalInput {
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  distanceMeters: number;
  biomesVisitedCount: number;
  structuresBuilt: number;
  bestComboStreak: number;
  advancementsUnlocked: number;
}

export interface NeoChallengeStatus {
  id: string;
  titleRu: string;
  descriptionRu: string;
  current: number;
  target: number;
  completed: boolean;
  progressPct: number;
  rewardXpLevels: number;
  accentColor: string;
}

export interface NeoRankSummary {
  rankTitleRu: string;
  tierIndex: number;
  completedCount: number;
  totalCount: number;
  overallPct: number;
  challenges: NeoChallengeStatus[];
}

interface NeoChallengeDef {
  id: string;
  titleRu: string;
  descriptionRu: string;
  target: number;
  rewardXpLevels: number;
  accentColor: string;
  readValue: (input: NeoJournalInput) => number;
}

export const NEO_CHALLENGES: readonly NeoChallengeDef[] = [
  {
    id: 'first_harvest',
    titleRu: 'Первые ресурсы',
    descriptionRu: 'Добыть 15 любых блоков в мире',
    target: 15,
    rewardXpLevels: 1,
    accentColor: '#4ade80',
    readValue: (s) => s.blocksMined,
  },
  {
    id: 'neo_architect',
    titleRu: 'Зодчий Neo',
    descriptionRu: 'Установить 25 строительных блоков',
    target: 25,
    rewardXpLevels: 2,
    accentColor: '#fbbf24',
    readValue: (s) => s.blocksPlaced,
  },
  {
    id: 'blueprint_master',
    titleRu: 'Мастер чертежей',
    descriptionRu: 'Возвести хотя бы 1 постройку через /build или Палитру K',
    target: 1,
    rewardXpLevels: 2,
    accentColor: '#f59e0b',
    readValue: (s) => s.structuresBuilt,
  },
  {
    id: 'horizon_walker',
    titleRu: 'Следопыт горизонтов',
    descriptionRu: 'Пройти пешком или по морю 150 метров',
    target: 150,
    rewardXpLevels: 2,
    accentColor: '#38bdf8',
    readValue: (s) => Math.floor(s.distanceMeters),
  },
  {
    id: 'biome_cartographer',
    titleRu: 'Картограф биомов',
    descriptionRu: 'Открыть 3 различных биома мира',
    target: 3,
    rewardXpLevels: 3,
    accentColor: '#34d399',
    readValue: (s) => s.biomesVisitedCount,
  },
  {
    id: 'dusk_hunter',
    titleRu: 'Охотник сумерек',
    descriptionRu: 'Победить 5 существ в бою',
    target: 5,
    rewardXpLevels: 3,
    accentColor: '#f87171',
    readValue: (s) => s.mobsDefeated,
  },
  {
    id: 'blade_combo',
    titleRu: 'Мастер серии ударов',
    descriptionRu: 'Достичь боевой серии 3× подряд',
    target: 3,
    rewardXpLevels: 3,
    accentColor: '#fb923c',
    readValue: (s) => s.bestComboStreak,
  },
  {
    id: 'world_chronicle',
    titleRu: 'Хранитель достижений',
    descriptionRu: 'Открыть 5 игровых достижений (L)',
    target: 5,
    rewardXpLevels: 5,
    accentColor: '#c084fc',
    readValue: (s) => s.advancementsUnlocked,
  },
];

const NEO_RANKS: readonly string[] = [
  'Новичок',
  'Следопыт',
  'Архитектор',
  'Хранитель Neo',
  'Легенда Вокселей',
];

export function evaluateNeoJournal(input: NeoJournalInput): NeoRankSummary {
  const challenges: NeoChallengeStatus[] = NEO_CHALLENGES.map((def) => {
    const raw = Math.max(0, Math.floor(def.readValue(input)));
    const current = Math.min(def.target, raw);
    const completed = raw >= def.target;
    const progressPct = Math.round((current / Math.max(1, def.target)) * 100);
    return {
      id: def.id,
      titleRu: def.titleRu,
      descriptionRu: def.descriptionRu,
      current,
      target: def.target,
      completed,
      progressPct,
      rewardXpLevels: def.rewardXpLevels,
      accentColor: def.accentColor,
    };
  });

  const completedCount = challenges.filter((c) => c.completed).length;
  const totalCount = challenges.length;
  const overallPct = Math.round((completedCount / Math.max(1, totalCount)) * 100);

  let tierIndex = 0;
  if (completedCount >= 8) tierIndex = 4;
  else if (completedCount >= 6) tierIndex = 3;
  else if (completedCount >= 4) tierIndex = 2;
  else if (completedCount >= 2) tierIndex = 1;

  return {
    rankTitleRu: NEO_RANKS[tierIndex],
    tierIndex,
    completedCount,
    totalCount,
    overallPct,
    challenges,
  };
}
