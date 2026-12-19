import { BlockId } from './blocks';
import type { ItemStack } from './crafting';

export type QuestEventType =
  | 'discover_crypt'
  | 'brew_potion'
  | 'brew_splash_potion'
  | 'use_potion'
  | 'loot_crypt_chest'
  | 'defeat_wither'
  | 'clear_crypt';

export type QuestCategory = 'story' | 'dynamic';

export interface QuestDefinition {
  id: string;
  titleRu: string;
  descriptionRu: string;
  category: QuestCategory;
  eventType: QuestEventType;
  targetCount: number;
  rewards: ItemStack[];
  xpLevels: number;
  waypointHintRu: string;
}

export interface QuestProgressEntry {
  id: string;
  progress: number;
  completed: boolean;
  claimed: boolean;
}

export interface QuestJournalState {
  activeQuestId: string;
  entries: Record<string, QuestProgressEntry>;
  dynamicQuests: QuestDefinition[];
}

export const STORY_QUESTS: readonly QuestDefinition[] = [
  {
    id: 'q_first_crypt',
    titleRu: 'Зов катакомб',
    descriptionRu: 'Найдите ближайший подземный склеп и спуститесь в его каменный зал.',
    category: 'story',
    eventType: 'discover_crypt',
    targetCount: 1,
    rewards: [
      { id: BlockId.WaterBottle, count: 3 },
      { id: BlockId.BlazePowder, count: 2 },
    ],
    xpLevels: 1,
    waypointHintRu: 'Ближайший подземный склеп',
  },
  {
    id: 'q_alchemy_initiate',
    titleRu: 'Алхимик-новичок',
    descriptionRu: 'Сварите 2 любых зелья на Варочной стойке с огненным порошком.',
    category: 'story',
    eventType: 'brew_potion',
    targetCount: 2,
    rewards: [
      { id: BlockId.Emerald, count: 4 },
      { id: BlockId.Gunpowder, count: 3 },
    ],
    xpLevels: 1,
    waypointHintRu: 'Варочная стойка в склепе или базе',
  },
  {
    id: 'q_drink_elixir',
    titleRu: 'Сила эликсиров',
    descriptionRu: 'Выпейте или примените боевое зелье из хотбара перед боем.',
    category: 'story',
    eventType: 'use_potion',
    targetCount: 1,
    rewards: [
      { id: BlockId.GoldenApple, count: 1 },
      { id: BlockId.PotionStrength, count: 1 },
    ],
    xpLevels: 1,
    waypointHintRu: 'Любое зелье в активном слоте',
  },
  {
    id: 'q_vault_raider',
    titleRu: 'Охотник за реликвиями',
    descriptionRu: 'Откройте сундук сокровищницы подземелья с черепами визер-скелета.',
    category: 'story',
    eventType: 'loot_crypt_chest',
    targetCount: 1,
    rewards: [
      { id: BlockId.Diamond, count: 3 },
      { id: BlockId.WitherSkeletonSkull, count: 2 },
    ],
    xpLevels: 2,
    waypointHintRu: 'Сокровищница подземного склепа',
  },
  {
    id: 'q_wither_slayer',
    titleRu: 'Падение Иссушителя',
    descriptionRu: 'Пробудите Иссушителя на Алтаре склепа (или из песка душ и 3 черепов) и одолейте его.',
    category: 'story',
    eventType: 'defeat_wither',
    targetCount: 1,
    rewards: [
      { id: BlockId.NetherStar, count: 1 },
      { id: BlockId.Emerald, count: 8 },
    ],
    xpLevels: 5,
    waypointHintRu: 'Алтарный зал подземелья',
  },
  {
    id: 'q_dungeon_master',
    titleRu: 'Мастер взрывной алхимии',
    descriptionRu: 'Сварите Взрывное зелье с помощью пороха на Варочной стойке.',
    category: 'story',
    eventType: 'brew_splash_potion',
    targetCount: 1,
    rewards: [
      { id: BlockId.NetheriteIngot, count: 2 },
      { id: BlockId.TotemOfUndying, count: 1 },
    ],
    xpLevels: 4,
    waypointHintRu: 'Порох + Зелье на Варочной стойке',
  },
];

export function createInitialQuestState(): QuestJournalState {
  const entries: Record<string, QuestProgressEntry> = {};
  for (const q of STORY_QUESTS) {
    entries[q.id] = { id: q.id, progress: 0, completed: false, claimed: false };
  }
  return {
    activeQuestId: STORY_QUESTS[0].id,
    entries,
    dynamicQuests: [],
  };
}

export function getAllQuests(state: QuestJournalState): QuestDefinition[] {
  return [...STORY_QUESTS, ...state.dynamicQuests];
}

export function getQuestById(state: QuestJournalState, id: string): QuestDefinition | null {
  return getAllQuests(state).find((q) => q.id === id) ?? null;
}

export interface QuestEventOutcome {
  state: QuestJournalState;
  newlyCompleted: QuestDefinition[];
}

export function recordQuestEvent(
  state: QuestJournalState,
  eventType: QuestEventType,
  amount = 1,
): QuestEventOutcome {
  const inc = Math.max(1, Math.floor(amount));
  const nextEntries: Record<string, QuestProgressEntry> = { ...state.entries };
  const newlyCompleted: QuestDefinition[] = [];
  let changed = false;

  for (const quest of getAllQuests(state)) {
    if (quest.eventType !== eventType) continue;
    const prev = nextEntries[quest.id] ?? {
      id: quest.id,
      progress: 0,
      completed: false,
      claimed: false,
    };
    if (prev.completed) continue;
    const nextProgress = Math.min(quest.targetCount, prev.progress + inc);
    const completed = nextProgress >= quest.targetCount;
    nextEntries[quest.id] = {
      ...prev,
      progress: nextProgress,
      completed,
    };
    changed = true;
    if (completed) {
      newlyCompleted.push(quest);
    }
  }

  if (!changed) {
    return { state, newlyCompleted: [] };
  }

  let activeQuestId = state.activeQuestId;
  const activeEntry = nextEntries[activeQuestId];
  if (activeEntry?.completed) {
    const nextOpen = getAllQuests(state).find((q) => !nextEntries[q.id]?.completed);
    if (nextOpen) activeQuestId = nextOpen.id;
  }

  return {
    state: {
      ...state,
      activeQuestId,
      entries: nextEntries,
    },
    newlyCompleted,
  };
}

export function claimQuestReward(
  state: QuestJournalState,
  questId: string,
): { state: QuestJournalState; quest: QuestDefinition | null } {
  const quest = getQuestById(state, questId);
  if (!quest) return { state, quest: null };
  const entry = state.entries[questId];
  if (!entry || !entry.completed || entry.claimed) {
    return { state, quest: null };
  }
  const nextEntries = {
    ...state.entries,
    [questId]: { ...entry, claimed: true },
  };
  let activeQuestId = state.activeQuestId;
  if (activeQuestId === questId) {
    const nextOpen = getAllQuests(state).find((q) => !nextEntries[q.id]?.claimed);
    if (nextOpen) activeQuestId = nextOpen.id;
  }
  return {
    state: {
      ...state,
      activeQuestId,
      entries: nextEntries,
    },
    quest,
  };
}

export function setActiveTrackedQuest(state: QuestJournalState, questId: string): QuestJournalState {
  if (!getQuestById(state, questId)) return state;
  return { ...state, activeQuestId: questId };
}

export function addDynamicQuest(state: QuestJournalState, contract: QuestDefinition): QuestJournalState {
  if (state.dynamicQuests.some((q) => q.id === contract.id)) return state;
  const dynamicQuests = [...state.dynamicQuests.slice(-5), { ...contract, category: 'dynamic' as const }];
  const entries = {
    ...state.entries,
    [contract.id]: { id: contract.id, progress: 0, completed: false, claimed: false },
  };
  return {
    ...state,
    activeQuestId: contract.id,
    dynamicQuests,
    entries,
  };
}

/**
 * Generates a fresh dynamic contract based on current progression (used offline or alongside Decision 2).
 */
export function createDynamicContract(seedIndex: number, decisionHint?: string): QuestDefinition {
  const templates: Array<Omit<QuestDefinition, 'id' | 'category'>> = [
    {
      titleRu: 'Контракт: Алхимический запас',
      descriptionRu: decisionHint || 'Сварите 3 боевых зелья на Варочной стойке для экспедиции.',
      eventType: 'brew_potion',
      targetCount: 3,
      rewards: [
        { id: BlockId.Emerald, count: 6 },
        { id: BlockId.BlazePowder, count: 3 },
      ],
      xpLevels: 2,
      waypointHintRu: 'Варочная стойка',
    },
    {
      titleRu: 'Контракт: Зачистка катакомб',
      descriptionRu: decisionHint || 'Откройте новый подземный склеп и заберите сокровища из сундука.',
      eventType: 'loot_crypt_chest',
      targetCount: 1,
      rewards: [
        { id: BlockId.Diamond, count: 4 },
        { id: BlockId.SplashPotionHealing, count: 2 },
      ],
      xpLevels: 3,
      waypointHintRu: 'Неисследованный склеп',
    },
    {
      titleRu: 'Контракт: Охота на Иссушителя',
      descriptionRu: decisionHint || 'Призовите Иссушителя и одолейте его с использованием зелий.',
      eventType: 'defeat_wither',
      targetCount: 1,
      rewards: [
        { id: BlockId.NetheriteIngot, count: 2 },
        { id: BlockId.Emerald, count: 10 },
      ],
      xpLevels: 5,
      waypointHintRu: 'Алтарь Иссушителя',
    },
  ];
  const tpl = templates[Math.abs(seedIndex) % templates.length];
  return {
    ...tpl,
    id: `dyn_${Date.now().toString(36)}_${Math.abs(seedIndex)}`,
    category: 'dynamic',
  };
}

export function getActiveQuestSummary(state: QuestJournalState): {
  quest: QuestDefinition;
  entry: QuestProgressEntry;
  unclaimedCount: number;
  completedStoryCount: number;
  totalStoryCount: number;
} {
  const all = getAllQuests(state);
  const quest = getQuestById(state, state.activeQuestId) ?? STORY_QUESTS[0];
  const entry = state.entries[quest.id] ?? {
    id: quest.id,
    progress: 0,
    completed: false,
    claimed: false,
  };
  let unclaimedCount = 0;
  for (const q of all) {
    const e = state.entries[q.id];
    if (e?.completed && !e.claimed) unclaimedCount++;
  }
  let completedStoryCount = 0;
  for (const q of STORY_QUESTS) {
    if (state.entries[q.id]?.completed) completedStoryCount++;
  }
  return {
    quest,
    entry,
    unclaimedCount,
    completedStoryCount,
    totalStoryCount: STORY_QUESTS.length,
  };
}

export function deserializeQuestState(raw: unknown): QuestJournalState {
  const base = createInitialQuestState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<QuestJournalState>;
  if (Array.isArray(r.dynamicQuests)) {
    for (const dq of r.dynamicQuests) {
      if (dq && typeof dq.id === 'string' && typeof dq.titleRu === 'string') {
        base.dynamicQuests.push(dq);
        base.entries[dq.id] = { id: dq.id, progress: 0, completed: false, claimed: false };
      }
    }
  }
  if (r.entries && typeof r.entries === 'object') {
    for (const [id, ent] of Object.entries(r.entries)) {
      if (!ent || typeof ent !== 'object') continue;
      if (base.entries[id]) {
        base.entries[id] = {
          id,
          progress: Math.max(0, Number(ent.progress) || 0),
          completed: Boolean(ent.completed),
          claimed: Boolean(ent.claimed),
        };
      }
    }
  }
  if (typeof r.activeQuestId === 'string' && getQuestById(base, r.activeQuestId)) {
    base.activeQuestId = r.activeQuestId;
  }
  return base;
}
