import type { ActiveStatusEffect, StatusEffectId } from './enchanting';

export interface StatusEffectMeta {
  id: StatusEffectId;
  labelRu: string;
  accent: string;
  defaultDurationSec: number;
}

export const STATUS_EFFECT_META: Record<StatusEffectId, StatusEffectMeta> = {
  swiftness: {
    id: 'swiftness',
    labelRu: 'Скорость',
    accent: '#38bdf8',
    defaultDurationSec: 60,
  },
  regeneration: {
    id: 'regeneration',
    labelRu: 'Регенерация',
    accent: '#f472b6',
    defaultDurationSec: 30,
  },
  fire_resistance: {
    id: 'fire_resistance',
    labelRu: 'Огнестойкость',
    accent: '#fb923c',
    defaultDurationSec: 90,
  },
  night_vision: {
    id: 'night_vision',
    labelRu: 'Ночное зрение',
    accent: '#818cf8',
    defaultDurationSec: 120,
  },
  jump_boost: {
    id: 'jump_boost',
    labelRu: 'Прыгучесть',
    accent: '#86efac',
    defaultDurationSec: 60,
  },
  conduit_power: {
    id: 'conduit_power',
    labelRu: 'Сила источника',
    accent: '#22d3ee',
    defaultDurationSec: 60,
  },
  hero_of_village: {
    id: 'hero_of_village',
    labelRu: 'Герой деревни',
    accent: '#4ade80',
    defaultDurationSec: 180,
  },
  darkness: {
    id: 'darkness',
    labelRu: 'Тьма Хранителя',
    accent: '#2dd4bf',
    defaultDurationSec: 15,
  },
  strength: {
    id: 'strength',
    labelRu: 'Сила',
    accent: '#ef4444',
    defaultDurationSec: 60,
  },
  wither: {
    id: 'wither',
    labelRu: 'Иссушение',
    accent: '#a855f7',
    defaultDurationSec: 10,
  },
};

export type EffectCommandTarget = StatusEffectId | 'clear';

const EFFECT_ALIASES: Record<string, EffectCommandTarget> = {
  clear: 'clear',
  none: 'clear',
  очистить: 'clear',
  сброс: 'clear',
  speed: 'swiftness',
  swiftness: 'swiftness',
  скорость: 'swiftness',
  стремительность: 'swiftness',
  regen: 'regeneration',
  regeneration: 'regeneration',
  регенерация: 'regeneration',
  fireres: 'fire_resistance',
  fire_resistance: 'fire_resistance',
  fire: 'fire_resistance',
  огнестойкость: 'fire_resistance',
  nightvision: 'night_vision',
  night_vision: 'night_vision',
  nv: 'night_vision',
  ночное_зрение: 'night_vision',
  зрение: 'night_vision',
  jump: 'jump_boost',
  jump_boost: 'jump_boost',
  jumpboost: 'jump_boost',
  прыгучесть: 'jump_boost',
  прыжок: 'jump_boost',
  conduit: 'conduit_power',
  conduit_power: 'conduit_power',
  источник: 'conduit_power',
  hero: 'hero_of_village',
  hero_of_village: 'hero_of_village',
  герой: 'hero_of_village',
  strength: 'strength',
  str: 'strength',
  сила: 'strength',
  wither: 'wither',
  иссушение: 'wither',
};

export function parseStatusEffectToken(raw: string | undefined): EffectCommandTarget | null {
  if (!raw) return null;
  const key = raw.trim().toLowerCase();
  return EFFECT_ALIASES[key] ?? null;
}

export function clampEffectDuration(raw: number | undefined, fallbackSec: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return fallbackSec;
  }
  return Math.max(5, Math.min(600, Math.round(raw)));
}

export function getStatusEffectAccent(id: StatusEffectId): string {
  return STATUS_EFFECT_META[id]?.accent ?? '#fb923c';
}

export interface GameplayEffectModifiers {
  speedMultiplier: number;
  jumpMultiplier: number;
  nightVisionBoost: number;
  fireImmune: boolean;
  regenerating: boolean;
  meleeDamageMultiplier: number;
  withering: boolean;
}

export function computeEffectModifiers(effects: readonly ActiveStatusEffect[]): GameplayEffectModifiers {
  let speedMultiplier = 1;
  let jumpMultiplier = 1;
  let nightVisionBoost = 0;
  let fireImmune = false;
  let regenerating = false;
  let meleeDamageMultiplier = 1;
  let withering = false;

  for (const eff of effects) {
    if (eff.remainingSec <= 0) continue;
    if (eff.id === 'swiftness') speedMultiplier = 1.38;
    if (eff.id === 'jump_boost') jumpMultiplier = 1.36;
    if (eff.id === 'night_vision') nightVisionBoost = 1;
    if (eff.id === 'fire_resistance') fireImmune = true;
    if (eff.id === 'regeneration') regenerating = true;
    if (eff.id === 'strength') meleeDamageMultiplier = 1.6;
    if (eff.id === 'wither') withering = true;
  }

  return {
    speedMultiplier,
    jumpMultiplier,
    nightVisionBoost,
    fireImmune,
    regenerating,
    meleeDamageMultiplier,
    withering,
  };
}
