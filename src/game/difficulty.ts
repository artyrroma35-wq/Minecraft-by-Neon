export type DifficultyId = 'peaceful' | 'easy' | 'normal' | 'hard';

export const DIFFICULTY_STORAGE_KEY = 'blockcraft_difficulty_v1';

export interface DifficultyConfig {
  id: DifficultyId;
  labelRu: string;
  shortRu: string;
  descriptionRu: string;
  hostilesAllowed: boolean;
  /** Multiplier applied to incoming mob & combat damage */
  hostileDamageMultiplier: number;
  /** Multiplier applied to walking/sprinting hunger drain (0 = no drain on Peaceful) */
  hungerDrainMultiplier: number;
  /** Seconds per +1 HP passive regeneration in Peaceful mode (0 = disabled) */
  peacefulRegenIntervalSec: number;
  /** Accent hex color for HUD/Pause badges */
  accentColor: string;
}

export const DIFFICULTY_ORDER: readonly DifficultyId[] = ['peaceful', 'easy', 'normal', 'hard'];

export const DIFFICULTIES: Record<DifficultyId, DifficultyConfig> = {
  peaceful: {
    id: 'peaceful',
    labelRu: 'Мирная',
    shortRu: 'Мирн.',
    descriptionRu: 'Враждебные мобы не появляются, голод не тратится, здоровье быстро восстанавливается.',
    hostilesAllowed: false,
    hostileDamageMultiplier: 0,
    hungerDrainMultiplier: 0,
    peacefulRegenIntervalSec: 1.0,
    accentColor: '#4ade80',
  },
  easy: {
    id: 'easy',
    labelRu: 'Лёгкая',
    shortRu: 'Лёгк.',
    descriptionRu: 'Враждебные мобы наносят меньше урона, голод расходуется медленнее.',
    hostilesAllowed: true,
    hostileDamageMultiplier: 0.65,
    hungerDrainMultiplier: 0.75,
    peacefulRegenIntervalSec: 0,
    accentColor: '#38bdf8',
  },
  normal: {
    id: 'normal',
    labelRu: 'Нормальная',
    shortRu: 'Норм.',
    descriptionRu: 'Классический баланс Minecraft: стандартный урон мобов и расход сытости.',
    hostilesAllowed: true,
    hostileDamageMultiplier: 1.0,
    hungerDrainMultiplier: 1.0,
    peacefulRegenIntervalSec: 0,
    accentColor: '#facc15',
  },
  hard: {
    id: 'hard',
    labelRu: 'Сложная',
    shortRu: 'Сложн.',
    descriptionRu: 'Враждебные мобы наносят 150% урона, а голод тратится заметно быстрее.',
    hostilesAllowed: true,
    hostileDamageMultiplier: 1.5,
    hungerDrainMultiplier: 1.35,
    peacefulRegenIntervalSec: 0,
    accentColor: '#f87171',
  },
};

export function getDifficultyConfig(id: DifficultyId): DifficultyConfig {
  return DIFFICULTIES[id] ?? DIFFICULTIES.normal;
}

export function isValidDifficulty(raw: unknown): raw is DifficultyId {
  return raw === 'peaceful' || raw === 'easy' || raw === 'normal' || raw === 'hard';
}

export function parseDifficultyToken(raw: string | null | undefined): DifficultyId | null {
  if (!raw) return null;
  const norm = raw.trim().toLowerCase();
  if (norm === 'peaceful' || norm === 'p' || norm === '0' || norm === 'мирная' || norm === 'мирный') {
    return 'peaceful';
  }
  if (norm === 'easy' || norm === 'e' || norm === '1' || norm === 'лёгкая' || norm === 'легкая') {
    return 'easy';
  }
  if (norm === 'normal' || norm === 'n' || norm === '2' || norm === 'нормальная' || norm === 'обычная') {
    return 'normal';
  }
  if (norm === 'hard' || norm === 'h' || norm === '3' || norm === 'сложная' || norm === 'тяжёлая' || norm === 'тяжелая') {
    return 'hard';
  }
  return null;
}

export function parseStoredDifficulty(raw: string | null | undefined, fallback: DifficultyId = 'normal'): DifficultyId {
  return isValidDifficulty(raw) ? raw : fallback;
}

export function cycleDifficulty(current: DifficultyId): DifficultyId {
  const idx = DIFFICULTY_ORDER.indexOf(current);
  return DIFFICULTY_ORDER[(idx + 1 + DIFFICULTY_ORDER.length) % DIFFICULTY_ORDER.length];
}

/**
 * Scales incoming mob/combat damage according to the active difficulty.
 * Environmental damage (fall, lava, drowning) should pass `isHostileSource = false`.
 */
export function scaleIncomingDamage(
  rawDamage: number,
  difficulty: DifficultyId,
  isHostileSource: boolean,
): number {
  if (rawDamage <= 0) return 0;
  if (!isHostileSource) return rawDamage;
  const cfg = getDifficultyConfig(difficulty);
  if (!cfg.hostilesAllowed || cfg.hostileDamageMultiplier <= 0) return 0;
  return Math.max(1, Math.round(rawDamage * cfg.hostileDamageMultiplier));
}

/**
 * Scales hunger distance accumulation by difficulty (returns 0 in Peaceful).
 */
export function scaleHungerDrain(rawDrain: number, difficulty: DifficultyId): number {
  if (rawDrain <= 0) return 0;
  return rawDrain * getDifficultyConfig(difficulty).hungerDrainMultiplier;
}
