import { BlockId } from './blocks';
import type { ItemStack } from './crafting';

export const BREW_DURATION_SEC = 6.0;
export const BLAZE_POWDER_FUEL_CHARGES = 20;

export interface BrewingRecipe {
  id: string;
  labelRu: string;
  inputBottle: BlockId;
  ingredient: BlockId;
  outputPotion: BlockId;
  effectSummaryRu: string;
  accent: string;
}

export const BREWING_RECIPES: readonly BrewingRecipe[] = [
  {
    id: 'brew_healing_apple',
    labelRu: 'Зелье лечения',
    inputBottle: BlockId.WaterBottle,
    ingredient: BlockId.Apple,
    outputPotion: BlockId.PotionHealing,
    effectSummaryRu: '+8 HP мгновенно',
    accent: '#f43f5e',
  },
  {
    id: 'brew_healing_berries',
    labelRu: 'Зелье лечения (Ягоды)',
    inputBottle: BlockId.WaterBottle,
    ingredient: BlockId.GlowBerries,
    outputPotion: BlockId.PotionHealing,
    effectSummaryRu: '+8 HP мгновенно',
    accent: '#f43f5e',
  },
  {
    id: 'brew_swiftness',
    labelRu: 'Зелье стремительности',
    inputBottle: BlockId.WaterBottle,
    ingredient: BlockId.Feather,
    outputPotion: BlockId.PotionSwiftness,
    effectSummaryRu: '+38% скорости на 60с',
    accent: '#38bdf8',
  },
  {
    id: 'brew_regen_gapple',
    labelRu: 'Зелье регенерации',
    inputBottle: BlockId.WaterBottle,
    ingredient: BlockId.GoldenApple,
    outputPotion: BlockId.PotionRegen,
    effectSummaryRu: 'Регенерация HP на 35с',
    accent: '#ec4899',
  },
  {
    id: 'brew_regen_amethyst',
    labelRu: 'Зелье регенерации (Аметист)',
    inputBottle: BlockId.WaterBottle,
    ingredient: BlockId.AmethystShard,
    outputPotion: BlockId.PotionRegen,
    effectSummaryRu: 'Регенерация HP на 35с',
    accent: '#ec4899',
  },
  {
    id: 'brew_fire_res',
    labelRu: 'Зелье огнестойкости',
    inputBottle: BlockId.WaterBottle,
    ingredient: BlockId.Coal,
    outputPotion: BlockId.PotionFireRes,
    effectSummaryRu: 'Иммунитет к огню и лаве 90с',
    accent: '#f97316',
  },
  {
    id: 'brew_night_vision',
    labelRu: 'Зелье ночного зрения',
    inputBottle: BlockId.WaterBottle,
    ingredient: BlockId.Glowstone,
    outputPotion: BlockId.PotionNightVision,
    effectSummaryRu: 'Чёткое зрение в темноте 120с',
    accent: '#6366f1',
  },
  {
    id: 'brew_jump_boost',
    labelRu: 'Зелье прыгучести',
    inputBottle: BlockId.WaterBottle,
    ingredient: BlockId.Slimeball,
    outputPotion: BlockId.PotionJumpBoost,
    effectSummaryRu: '+36% высоты прыжка 60с',
    accent: '#22c55e',
  },
  {
    id: 'brew_strength',
    labelRu: 'Зелье силы',
    inputBottle: BlockId.WaterBottle,
    ingredient: BlockId.BlazePowder,
    outputPotion: BlockId.PotionStrength,
    effectSummaryRu: '+60% урона в ближнем бою 60с',
    accent: '#dc2626',
  },
  {
    id: 'brew_splash_healing',
    labelRu: 'Взрывное зелье лечения',
    inputBottle: BlockId.PotionHealing,
    ingredient: BlockId.Gunpowder,
    outputPotion: BlockId.SplashPotionHealing,
    effectSummaryRu: 'Лечит игрока и бьёт нежить/Иссушителя (12 ур.)',
    accent: '#fb7185',
  },
  {
    id: 'brew_splash_harming_str',
    labelRu: 'Взрывное зелье урона',
    inputBottle: BlockId.PotionStrength,
    ingredient: BlockId.Gunpowder,
    outputPotion: BlockId.SplashPotionHarming,
    effectSummaryRu: '10 магического AoE-урона мобам',
    accent: '#9333ea',
  },
  {
    id: 'brew_splash_harming_water',
    labelRu: 'Взрывное зелье урона (Базовое)',
    inputBottle: BlockId.WaterBottle,
    ingredient: BlockId.Gunpowder,
    outputPotion: BlockId.SplashPotionHarming,
    effectSummaryRu: '10 магического AoE-урона мобам',
    accent: '#9333ea',
  },
];

export type BrewingBottleTriple = [ItemStack | null, ItemStack | null, ItemStack | null];

export interface BrewingStandState {
  key: string;
  fuelCharges: number;
  maxFuelCharges: number;
  ingredient: ItemStack | null;
  bottles: BrewingBottleTriple;
  progressSec: number;
  durationSec: number;
  active: boolean;
}

export interface BrewingTickResult {
  completedCount: number;
  outputIds: BlockId[];
  consumedFuel: boolean;
}

export function brewingStandKey(x: number, y: number, z: number): string {
  return `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`;
}

export function createBrewingStandState(key: string): BrewingStandState {
  return {
    key,
    fuelCharges: 0,
    maxFuelCharges: BLAZE_POWDER_FUEL_CHARGES,
    ingredient: null,
    bottles: [null, null, null],
    progressSec: 0,
    durationSec: BREW_DURATION_SEC,
    active: false,
  };
}

export function findBrewingRecipe(bottleId: BlockId, ingredientId: BlockId): BrewingRecipe | null {
  for (const recipe of BREWING_RECIPES) {
    if (recipe.inputBottle === bottleId && recipe.ingredient === ingredientId) {
      return recipe;
    }
  }
  return null;
}

export function isBrewingFuel(id: BlockId): boolean {
  return id === BlockId.BlazePowder || id === BlockId.BlazeRod;
}

export function isBrewingIngredient(id: BlockId): boolean {
  return BREWING_RECIPES.some((r) => r.ingredient === id);
}

export function isBrewingBottle(id: BlockId): boolean {
  return (
    id === BlockId.WaterBottle ||
    id === BlockId.PotionHealing ||
    id === BlockId.PotionSwiftness ||
    id === BlockId.PotionRegen ||
    id === BlockId.PotionFireRes ||
    id === BlockId.PotionNightVision ||
    id === BlockId.PotionJumpBoost ||
    id === BlockId.PotionStrength ||
    id === BlockId.SplashPotionHarming ||
    id === BlockId.SplashPotionHealing
  );
}

export function refuelBrewingStand(state: BrewingStandState, fuelId: BlockId): boolean {
  if (!isBrewingFuel(fuelId)) return false;
  if (state.fuelCharges >= state.maxFuelCharges) return false;
  const gain = fuelId === BlockId.BlazeRod ? BLAZE_POWDER_FUEL_CHARGES : Math.ceil(BLAZE_POWDER_FUEL_CHARGES / 2);
  state.fuelCharges = Math.min(state.maxFuelCharges, state.fuelCharges + gain);
  return true;
}

export function canStartBrewing(state: BrewingStandState): boolean {
  if (state.fuelCharges <= 0) return false;
  if (!state.ingredient || state.ingredient.count <= 0) return false;
  for (const bottle of state.bottles) {
    if (bottle && bottle.count > 0 && findBrewingRecipe(bottle.id, state.ingredient.id)) {
      return true;
    }
  }
  return false;
}

export function tickBrewingStand(state: BrewingStandState, dt: number): BrewingTickResult {
  const safeDt = Math.max(0, Math.min(1, Number.isFinite(dt) ? dt : 0));
  if (!canStartBrewing(state)) {
    state.active = false;
    state.progressSec = 0;
    return { completedCount: 0, outputIds: [], consumedFuel: false };
  }

  state.active = true;
  state.progressSec += safeDt;

  if (state.progressSec < state.durationSec) {
    return { completedCount: 0, outputIds: [], consumedFuel: false };
  }

  const ingredient = state.ingredient!;
  const outputIds: BlockId[] = [];
  let completedCount = 0;

  for (let i = 0; i < 3; i++) {
    const slot = state.bottles[i];
    if (!slot || slot.count <= 0) continue;
    const recipe = findBrewingRecipe(slot.id, ingredient.id);
    if (!recipe) continue;
    state.bottles[i] = { id: recipe.outputPotion, count: slot.count };
    outputIds.push(recipe.outputPotion);
    completedCount += slot.count;
  }

  ingredient.count -= 1;
  if (ingredient.count <= 0) {
    state.ingredient = null;
  }
  state.fuelCharges = Math.max(0, state.fuelCharges - 1);
  state.progressSec = 0;
  state.active = canStartBrewing(state);

  return {
    completedCount,
    outputIds,
    consumedFuel: true,
  };
}

export function cloneBrewingStandState(state: BrewingStandState): BrewingStandState {
  return {
    ...state,
    ingredient: state.ingredient ? { ...state.ingredient } : null,
    bottles: [
      state.bottles[0] ? { ...state.bottles[0] } : null,
      state.bottles[1] ? { ...state.bottles[1] } : null,
      state.bottles[2] ? { ...state.bottles[2] } : null,
    ],
  };
}

export type BrewingStandsRecord = Record<string, BrewingStandState>;

export function serializeBrewingStands(map: Map<string, BrewingStandState>): BrewingStandsRecord {
  const out: BrewingStandsRecord = {};
  for (const [k, v] of map.entries()) {
    const hasContent =
      v.fuelCharges > 0 || v.ingredient !== null || v.bottles.some((b) => b !== null);
    if (hasContent) {
      out[k] = cloneBrewingStandState(v);
    }
  }
  return out;
}

export function deserializeBrewingStands(raw: unknown): Map<string, BrewingStandState> {
  const map = new Map<string, BrewingStandState>();
  if (!raw || typeof raw !== 'object') return map;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!val || typeof val !== 'object') continue;
    const rec = val as Partial<BrewingStandState>;
    const base = createBrewingStandState(key);
    base.fuelCharges = Math.max(0, Math.min(BLAZE_POWDER_FUEL_CHARGES, Number(rec.fuelCharges) || 0));
    base.progressSec = Math.max(0, Math.min(BREW_DURATION_SEC, Number(rec.progressSec) || 0));
    base.active = Boolean(rec.active);
    if (rec.ingredient && typeof rec.ingredient.id === 'number' && typeof rec.ingredient.count === 'number') {
      base.ingredient = { id: rec.ingredient.id as BlockId, count: Math.max(1, Math.floor(rec.ingredient.count)) };
    }
    if (Array.isArray(rec.bottles)) {
      for (let i = 0; i < 3; i++) {
        const b = rec.bottles[i];
        if (b && typeof b.id === 'number' && typeof b.count === 'number') {
          base.bottles[i] = { id: b.id as BlockId, count: Math.max(1, Math.floor(b.count)) };
        }
      }
    }
    map.set(key, base);
  }
  return map;
}
