import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from './blocks';
import {
  BLAZE_POWDER_FUEL_CHARGES,
  BREW_DURATION_SEC,
  BREWING_RECIPES,
  canStartBrewing,
  createBrewingStandState,
  deserializeBrewingStands,
  findBrewingRecipe,
  refuelBrewingStand,
  serializeBrewingStands,
  tickBrewingStand,
} from './brewing';

test('brewing recipes cover all core potions and splash upgrades', () => {
  assert.ok(BREWING_RECIPES.length >= 10);
  assert.equal(findBrewingRecipe(BlockId.WaterBottle, BlockId.Apple)?.outputPotion, BlockId.PotionHealing);
  assert.equal(findBrewingRecipe(BlockId.WaterBottle, BlockId.BlazePowder)?.outputPotion, BlockId.PotionStrength);
  assert.equal(findBrewingRecipe(BlockId.WaterBottle, BlockId.Glowstone)?.outputPotion, BlockId.PotionNightVision);
  assert.equal(findBrewingRecipe(BlockId.PotionHealing, BlockId.Gunpowder)?.outputPotion, BlockId.SplashPotionHealing);
  assert.equal(findBrewingRecipe(BlockId.PotionStrength, BlockId.Gunpowder)?.outputPotion, BlockId.SplashPotionHarming);
  assert.equal(findBrewingRecipe(BlockId.WaterBottle, BlockId.Cobblestone), null);
});

test('brewing stand requires fuel and converts all matching bottles when timer completes', () => {
  const stand = createBrewingStandState('10,20,30');
  stand.ingredient = { id: BlockId.BlazePowder, count: 2 };
  stand.bottles = [
    { id: BlockId.WaterBottle, count: 1 },
    { id: BlockId.WaterBottle, count: 1 },
    { id: BlockId.PotionHealing, count: 1 }, // does not match BlazePowder
  ];

  // Without fuel it cannot start
  assert.equal(canStartBrewing(stand), false);
  const idleRes = tickBrewingStand(stand, 1.0);
  assert.equal(idleRes.completedCount, 0);
  assert.equal(stand.active, false);

  // Refuel with BlazePowder
  assert.equal(refuelBrewingStand(stand, BlockId.BlazePowder), true);
  assert.equal(stand.fuelCharges, Math.ceil(BLAZE_POWDER_FUEL_CHARGES / 2));
  assert.equal(canStartBrewing(stand), true);

  // Advance halfway
  const midRes = tickBrewingStand(stand, 1.0);
  assert.equal(midRes.completedCount, 0);
  assert.equal(stand.active, true);
  assert.equal(stand.progressSec, 1.0);

  // Complete remaining ticks
  let finalRes = midRes;
  for (let i = 0; i < Math.ceil(BREW_DURATION_SEC); i++) {
    finalRes = tickBrewingStand(stand, 1.0);
    if (finalRes.completedCount > 0) break;
  }

  assert.equal(finalRes.completedCount, 2);
  assert.equal(finalRes.consumedFuel, true);
  assert.equal(stand.bottles[0]?.id, BlockId.PotionStrength);
  assert.equal(stand.bottles[1]?.id, BlockId.PotionStrength);
  assert.equal(stand.bottles[2]?.id, BlockId.PotionHealing);
  assert.equal(stand.ingredient?.count, 1);
  assert.equal(stand.fuelCharges, Math.ceil(BLAZE_POWDER_FUEL_CHARGES / 2) - 1);
});

test('brewing stand serialization round-trips safely', () => {
  const map = new Map();
  const s = createBrewingStandState('1,2,3');
  refuelBrewingStand(s, BlockId.BlazeRod);
  s.ingredient = { id: BlockId.Glowstone, count: 3 };
  s.bottles[0] = { id: BlockId.WaterBottle, count: 1 };
  map.set('1,2,3', s);

  const raw = serializeBrewingStands(map);
  const restored = deserializeBrewingStands(raw);
  assert.equal(restored.size, 1);
  const loaded = restored.get('1,2,3')!;
  assert.equal(loaded.fuelCharges, BLAZE_POWDER_FUEL_CHARGES);
  assert.equal(loaded.ingredient?.id, BlockId.Glowstone);
  assert.equal(loaded.bottles[0]?.id, BlockId.WaterBottle);
});
