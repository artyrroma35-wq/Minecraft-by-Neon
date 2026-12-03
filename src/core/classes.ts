import { BlockId } from './blocks';

export type HeroClassId = 'vanguard' | 'architect' | 'striker' | 'explorer';

export interface HeroClassSpec {
  id: HeroClassId;
  nameRu: string;
  shortRu: string;
  roleRu: string;
  summaryRu: string;
  accentHex: string;
  reachMeters: number;
  speedMult: number;
  damageMult: number;
  miningMult: number;
  energyRegenMult: number;
  shockwaveRadiusMult: number;
  magnetRadius: number;
  starterItems: readonly { id: BlockId; count: number }[];
}

export const HERO_CLASSES: Record<HeroClassId, HeroClassSpec> = {
  vanguard: {
    id: 'vanguard',
    nameRu: 'Страж Эфира',
    shortRu: 'Страж',
    roleRu: 'Баланс · Защита',
    summaryRu: '+25% реген энергии, щит vNeon, быстрые откаты навыков',
    accentHex: '#22d3ee',
    reachMeters: 6.0,
    speedMult: 1.05,
    damageMult: 1.08,
    miningMult: 1.1,
    energyRegenMult: 1.25,
    shockwaveRadiusMult: 1.1,
    magnetRadius: 7.5,
    starterItems: [
      { id: BlockId.NeonShield, count: 1 },
      { id: BlockId.Lantern, count: 6 },
      { id: BlockId.CrystalSteak, count: 4 },
    ],
  },
  architect: {
    id: 'architect',
    nameRu: 'Архитектор',
    shortRu: 'Архитектор',
    roleRu: 'Стройка · Дальность',
    summaryRu: 'Дальность 8.0 м, +35% скорость добычи, строительный набор',
    accentHex: '#f59e0b',
    reachMeters: 8.0,
    speedMult: 1.0,
    damageMult: 1.0,
    miningMult: 1.35,
    energyRegenMult: 1.12,
    shockwaveRadiusMult: 1.0,
    magnetRadius: 8.0,
    starterItems: [
      { id: BlockId.StoneBricks, count: 48 },
      { id: BlockId.Glass, count: 24 },
      { id: BlockId.PrismarineCore, count: 16 },
      { id: BlockId.Lantern, count: 8 },
    ],
  },
  striker: {
    id: 'striker',
    nameRu: 'Клинок Шторма',
    shortRu: 'Клинок',
    roleRu: 'Бой · Криты · Удар',
    summaryRu: '+32% урон, +35% радиус Импульса, железный меч со старта',
    accentHex: '#f43f5e',
    reachMeters: 5.8,
    speedMult: 1.06,
    damageMult: 1.32,
    miningMult: 1.02,
    energyRegenMult: 1.15,
    shockwaveRadiusMult: 1.35,
    magnetRadius: 7.0,
    starterItems: [
      { id: BlockId.IronSword, count: 1 },
      { id: BlockId.GoldenApple, count: 2 },
    ],
  },
  explorer: {
    id: 'explorer',
    nameRu: 'Следопыт',
    shortRu: 'Следопыт',
    roleRu: 'Скорость · Лут',
    summaryRu: '+18% скорость бега, магнит лута 10.5 м, Лук Эфира',
    accentHex: '#10b981',
    reachMeters: 6.2,
    speedMult: 1.18,
    damageMult: 1.04,
    miningMult: 1.15,
    energyRegenMult: 1.2,
    shockwaveRadiusMult: 1.05,
    magnetRadius: 10.5,
    starterItems: [
      { id: BlockId.AetherBow, count: 1 },
      { id: BlockId.Lantern, count: 12 },
      { id: BlockId.Apple, count: 8 },
    ],
  },
};

export const HERO_CLASS_ORDER: readonly HeroClassId[] = [
  'vanguard',
  'architect',
  'striker',
  'explorer',
];

export function normalizeHeroClass(raw: unknown): HeroClassId {
  if (typeof raw === 'string' && raw in HERO_CLASSES) {
    return raw as HeroClassId;
  }
  return 'vanguard';
}

const ALIASES: Record<string, HeroClassId> = {
  vanguard: 'vanguard',
  страж: 'vanguard',
  architect: 'architect',
  архитектор: 'architect',
  builder: 'architect',
  striker: 'striker',
  клинок: 'striker',
  воин: 'striker',
  explorer: 'explorer',
  следопыт: 'explorer',
  scout: 'explorer',
};

export function parseHeroClassToken(raw: string | undefined): HeroClassId | null {
  if (!raw) return null;
  return ALIASES[raw.trim().toLowerCase()] ?? null;
}
