export type GameRuleId = 'keepInventory' | 'doDaylightCycle' | 'doWeatherCycle' | 'doMobSpawning';

export type GameRulesState = Record<GameRuleId, boolean>;

export interface GameRuleMeta {
  id: GameRuleId;
  labelRu: string;
  shortRu: string;
  descriptionRu: string;
  defaultValue: boolean;
}

export const GAME_RULE_ORDER: readonly GameRuleId[] = [
  'keepInventory',
  'doDaylightCycle',
  'doWeatherCycle',
  'doMobSpawning',
];

export const GAME_RULES_META: Record<GameRuleId, GameRuleMeta> = {
  keepInventory: {
    id: 'keepInventory',
    labelRu: 'Сохранять инвентарь',
    shortRu: 'Инвентарь',
    descriptionRu: 'После смерти предметы, броня и опыт остаются у игрока.',
    defaultValue: false,
  },
  doDaylightCycle: {
    id: 'doDaylightCycle',
    labelRu: 'Смена дня и ночи',
    shortRu: 'Цикл дня',
    descriptionRu: 'Автоматическое движение солнца, луны и счётчика дней.',
    defaultValue: true,
  },
  doWeatherCycle: {
    id: 'doWeatherCycle',
    labelRu: 'Смена погоды',
    shortRu: 'Погода',
    descriptionRu: 'Естественная смена ясной погоды, дождя и снегопада.',
    defaultValue: true,
  },
  doMobSpawning: {
    id: 'doMobSpawning',
    labelRu: 'Спавн мобов',
    shortRu: 'Мобы',
    descriptionRu: 'Естественное появление ночных монстров и эндерменов.',
    defaultValue: true,
  },
};

export const DEFAULT_GAME_RULES: Readonly<GameRulesState> = Object.freeze({
  keepInventory: false,
  doDaylightCycle: true,
  doWeatherCycle: true,
  doMobSpawning: true,
});

export function createDefaultGameRules(): GameRulesState {
  return { ...DEFAULT_GAME_RULES };
}

export function normalizeGameRules(raw: unknown): GameRulesState {
  const base = createDefaultGameRules();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  for (const key of GAME_RULE_ORDER) {
    if (typeof obj[key] === 'boolean') {
      base[key] = obj[key];
    }
  }
  return base;
}

const RULE_ALIASES: Record<string, GameRuleId> = {
  keepinventory: 'keepInventory',
  keep_inventory: 'keepInventory',
  инвентарь: 'keepInventory',
  сохранениеинвентаря: 'keepInventory',
  dodaylightcycle: 'doDaylightCycle',
  daylightcycle: 'doDaylightCycle',
  daylight: 'doDaylightCycle',
  циклдня: 'doDaylightCycle',
  время: 'doDaylightCycle',
  doweathercycle: 'doWeatherCycle',
  weathercycle: 'doWeatherCycle',
  weather: 'doWeatherCycle',
  погода: 'doWeatherCycle',
  domobspawning: 'doMobSpawning',
  mobspawning: 'doMobSpawning',
  mobs: 'doMobSpawning',
  мобы: 'doMobSpawning',
  спавнмобов: 'doMobSpawning',
};

export function parseGameRuleName(token: string | null | undefined): GameRuleId | null {
  if (!token) return null;
  const cleaned = token.trim().toLowerCase().replace(/[-\s]/g, '');
  return RULE_ALIASES[cleaned] ?? null;
}

export function parseGameRuleBool(token: string | null | undefined): boolean | null {
  if (!token) return null;
  const cleaned = token.trim().toLowerCase();
  if (cleaned === 'true' || cleaned === '1' || cleaned === 'on' || cleaned === 'вкл' || cleaned === 'да') {
    return true;
  }
  if (cleaned === 'false' || cleaned === '0' || cleaned === 'off' || cleaned === 'выкл' || cleaned === 'нет') {
    return false;
  }
  return null;
}

/**
 * Returns compact Russian labels for any gamerules modified from their defaults (used in F3 overlay).
 */
export function listNonDefaultGameRules(rules: GameRulesState): string[] {
  const out: string[] = [];
  for (const id of GAME_RULE_ORDER) {
    const meta = GAME_RULES_META[id];
    if (rules[id] !== meta.defaultValue) {
      out.push(`${meta.shortRu}: ${rules[id] ? 'ВКЛ' : 'ВЫКЛ'}`);
    }
  }
  return out;
}
