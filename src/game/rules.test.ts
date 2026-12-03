import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BFLAG_FULL_OPAQUE_CUBE,
  BLOCK_EMISSION_LUT,
  BLOCK_FLAGS_LUT,
  BLOCK_MINIMAP_ABGR_LUT,
  BLOCK_OPAQUE_LUT,
  BLOCK_SOLID_LUT,
  BLOCK_TILE_BOTTOM_LUT,
  BLOCK_TILE_FRONT_LUT,
  BLOCK_TILE_SIDE_LUT,
  BLOCK_TILE_TOP_LUT,
  BlockId,
  computeAttackDamage,
  generateChestLoot,
  getCardinalDirection,
  getMiningDuration,
  isBlockOpaque,
  isBlockSolid,
  ITEMS,
  settleGravityColumn,
  TILE,
  toggleDoorBlock,
} from './blocks';
import {
  AdaptivePerformanceController,
  CooldownLimiter,
  packBlockKey,
  packHexToAbgr32,
  SpatialHashGrid2D,
  TypedMeshBuilder,
  unpackBlockKey,
} from './perfOptimizer';
import {
  ATLAS_GRID,
  ATLAS_PX,
  computeTileUVRect,
  getTileBaseMetalness,
  getTileBaseRoughness,
  TILE_PX,
} from './textureSpec';
import {
  applyMicroColorGrading,
  buildZeroBleedMipChain,
  computeCavityAO,
  computeEdgeCurvature,
  computeScharrNormal3x3,
  computeSurfaceWetness,
  downsampleAtlasPerTile,
  getTileMaterialProfile,
  MAT_ANIM_EMISSIVE_FLICKER,
  MAT_ANIM_END_PORTAL,
  MAT_ANIM_LAVA,
  MAT_ANIM_NONE,
  modulateMicroRoughness,
  ridgeNoise2D,
  synthesizeTilePbrPass,
  worleyNoise2D,
} from './texturePipeline';
import {
  buildArrivalPortal,
  getGraphicsPresetConfig,
  GRAPHICS_PRESETS,
  igniteNetherPortalAt,
} from './dimensions';
import { computeAnvilPreview, getDisplayItemName, getRepairMaterial } from './anvil';
import {
  computeBeaconPyramidTier,
  getBeaconRadius,
  hasBeaconSkyAccess,
  isBeaconBaseBlock,
  isBeaconEffectUnlocked,
} from './beacon';
import {
  computeHorseJumpVelocity,
  getCampfireCookResult,
  getDynamicHeldLightStrength,
  getMusicDiscInfo,
  isMusicDisc,
} from './jukebox';
import { computeRailTopology, isRailBlock, stepMinecartOnRails } from './rails';
import { canExecuteTrade, executeTrade, getVillagerTrades } from './trading';
import {
  computeHeadingDegrees,
  formatCoordinates,
  getPrimaryCardinal,
  parseCoordsVisiblePref,
  serializeCoordsVisiblePref,
} from './hudPrefs';
import {
  createMobAnimState,
  shortestAngleDelta,
  stepMobAnimation,
} from './mobAnimation';
import {
  canEquipInArmorSlot,
  computeArmorTotals,
  computeMitigatedDamage,
  computeMitigatedDamageExact,
  createEmptyArmorLoadout,
  equipArmorPiece,
  getArmorStats,
  isWearingElytra,
  MAX_ARMOR_DEFENSE,
  MAX_ARMOR_TOUGHNESS,
  sanitizeArmorLoadout,
} from './armor';
import {
  activateEndReturnPortal,
  applyFireworkBoost,
  computeEndPillarPositions,
  computeFireworkBurstColors,
  createInitialEndDragonState,
  damageEnderDragon,
  destroyEndCrystal,
  END_ARRIVAL_Z,
  END_DRAGON_MAX_HP,
  END_ISLAND_BASE_Y,
  isPlayerLookingAtEnderman,
  placeEyeInPortalFrame,
  stepElytraGlide,
  stepEnderDragonState,
  STRONGHOLD_PORTAL_X,
  STRONGHOLD_PORTAL_Z,
} from './endDimension';
import {
  computeGodRayAlignment,
  computeShaderPackParams,
  createAtmosphereParticlePool,
  selectBiomeAtmosphere,
  stepAtmosphereParticles,
} from './shaderPack';
import { SeededNoise } from './noise';
import { VoxelWorld } from './world';
import {
  computeSkyAtmosphere,
  computeSobelNormal,
  computeVoxelVertexTint,
  computeVoxelVertexTintInto,
  fastChunkKey,
} from './graphicsMath';
import { buildChunkGeometry } from '../engine/mesher';
import { raycastVoxel, raycastVoxelInto, VoxelHit } from './raycast';
import { createInitialPlayerState, stepPlayerPhysics } from './physics';
import { computeDustColorHex, ParticlePool, pickFaceTile } from './particleSim';
import { resolveEffectivePrecipitation, WeatherParticlePool } from './weatherSim';
import {
  computeAmbientMix,
  computeBusGain,
  DEFAULT_AUDIO_SETTINGS,
  getMovementSfxKind,
  parseAudioSettings,
  serializeAudioSettings,
} from './audioMixer';
import {
  AdvancementId,
  computeDropThrowVelocity,
  getBlockInteractionHint,
  isInteractiveBlock,
  TOTAL_ADVANCEMENTS,
  tryUnlockAdvancement,
} from './advancements';
import {
  isMobLootKind,
  PICKUP_ANIM_DURATION,
  recordPickupFeedItem,
  rollMobLoot,
  stepDropPickupAnimation,
} from './mobLoot';
import {
  CHEST_STORAGE_SIZE,
  deserializeChests,
  getOrCreateChestSlots,
  quickTransferSlot,
  serializeChests,
} from './chestStorage';
import {
  applyEnchantmentToStack,
  computeBookshelfTier,
  consumeItemDurability,
  getEfficiencySpeedMultiplier,
  getEnchantmentOffers,
  getMaxDurability,
  getSharpnessBonusDamage,
  hasStatusEffect,
  isEnchantableItem,
  rollFortuneBonusCount,
  tickStatusEffects,
  upsertStatusEffect,
} from './enchanting';
import {
  canBreedMobWithItem,
  canTillBlock,
  getNextWheatStage,
  isFarmlandHydrated,
  isHoeItem,
  isWheatCropBlock,
  resolveLiquidReaction,
  rollCropHarvest,
  rollFishingCatch,
} from './farming';
import {
  applyBlockLightTint,
  applyBlockLightTintInto,
  canHostileSpawnAtLight,
  computeChunkBlockLight,
  getBlockEmission,
  sampleWorldBlockLight,
} from './lighting';
import {
  FLUID_FALLING_LEVEL,
  FluidSimulation,
  WATER_SOURCE_LEVEL,
} from './fluids';
import { facingFromLook, RedstoneEngine } from './redstone';
import {
  addItemToInventory,
  addItemToInventoryDetailed,
  canAcceptItemInInventory,
  canQuickCraft,
  canSmeltRecipe,
  consumeSlotItem,
  countItemInInventory,
  createStarterInventory,
  findMatchingRecipe,
  InventorySlot,
  quickCraftRecipe,
  RECIPES,
  SMELT_RECIPES,
  smeltRecipeOnce,
} from './crafting';
import {
  advanceRaidOnMobKilled,
  applyHeroDiscount,
  computeConduitPower,
  computeSonicBoomDamage,
  computeTridentThrow,
  createWardenAcousticState,
  findItemIdByQuery,
  getSmithingUpgradeResult,
  getVibrationLoudness,
  isDiamondUpgradeable,
  isLavaProofItem,
  loadWaypoints,
  parseChatCommand,
  rollPiglinBarter,
  saveWaypoints,
  shouldTriggerChannelingLightning,
  startRaidState,
  stepWardenAcousticAlert,
  tryConsumeTotemOfUndying,
  WORLD_LANDMARKS,
} from './expansions';
import { RU_ITEM_NAMES, tBiome, tDimension, tEnchant, tItemName, tMob } from './i18n';
import {
  MultiplayerRoomState,
  sanitizePlayerName,
  sanitizeRoomId,
} from './multiplayerProtocol';

test('SeededNoise is deterministic for identical seeds and varies across seeds', () => {
  const n1 = new SeededNoise('TEST-SEED');
  const n2 = new SeededNoise('TEST-SEED');
  const n3 = new SeededNoise('OTHER-SEED');
  assert.equal(n1.fbm2D(12.5, -7.3, 4), n2.fbm2D(12.5, -7.3, 4));
  assert.notEqual(n1.fbm2D(12.5, -7.3, 4), n3.fbm2D(12.5, -7.3, 4));
});

test('VoxelWorld generates deterministic terrain, safe open spawn, and persists block modifications', () => {
  const world = new VoxelWorld('BLOCKCRAFT-42');
  const spawn = world.findSafeSpawn();

  const bx = Math.floor(spawn.x);
  const by = Math.floor(spawn.y);
  const bz = Math.floor(spawn.z);

  // Standing on solid block with 2 air/non-solid blocks above
  assert.equal(isBlockSolid(world.getBlockOrGenerate(bx, by - 1, bz)), true);
  assert.equal(isBlockSolid(world.getBlockOrGenerate(bx, by, bz)), false);
  assert.equal(isBlockSolid(world.getBlockOrGenerate(bx, by + 1, bz)), false);

  // Place and retrieve a block + export/import persistence
  world.setBlock(bx + 2, by, bz, BlockId.Bricks);
  assert.equal(world.getBlock(bx + 2, by, bz), BlockId.Bricks);

  const mods = world.exportModifications();
  assert.equal(mods.length, 1);

  const restored = new VoxelWorld('BLOCKCRAFT-42');
  restored.importModifications(mods);
  assert.equal(restored.getBlockOrGenerate(bx + 2, by, bz), BlockId.Bricks);
});

test('raycastVoxel accurately detects target block and placement face normal', () => {
  const getBlock = (x: number, y: number, z: number): BlockId => {
    if (x === 3 && y === 10 && z === 0) return BlockId.Stone;
    return BlockId.Air;
  };
  const hit = raycastVoxel(0.5, 10.5, 0.5, 1, 0, 0, 6, getBlock);
  assert.ok(hit);
  assert.equal(hit.x, 3);
  assert.equal(hit.y, 10);
  assert.equal(hit.z, 0);
  assert.equal(hit.nx, -1);
  assert.equal(hit.ny, 0);
  assert.equal(hit.nz, 0);
  assert.equal(hit.blockId, BlockId.Stone);
});

test('player physics resolves gravity, floor collision, jumping, and fall damage', () => {
  const flatGround = (_x: number, y: number, _z: number): BlockId => (y <= 10 ? BlockId.Grass : BlockId.Air);
  const p = createInitialPlayerState(0.5, 11.0, 0.5, 0);

  // Step onto ground
  for (let i = 0; i < 10; i++) {
    stepPlayerPhysics(
      p,
      { forward: 0, strafe: 0, jumpHeld: false, jumpJustPressed: false, sprint: false, sneak: false, creative: false },
      0.016,
      flatGround,
    );
  }
  assert.equal(p.onGround, true);
  assert.equal(p.y, 11);

  // Jump upward
  stepPlayerPhysics(
    p,
    { forward: 0, strafe: 0, jumpHeld: true, jumpJustPressed: true, sprint: false, sneak: false, creative: false },
    0.016,
    flatGround,
  );
  assert.equal(p.onGround, false);
  assert.ok(p.vy > 7);

  // Drop from height 20 -> expect fall damage on landing at y=11 (9 blocks -> 6 damage)
  const highDrop = createInitialPlayerState(0.5, 20.0, 0.5, 0);
  highDrop.fallStartY = 20.0;
  let tookDamage = 0;
  for (let i = 0; i < 120; i++) {
    stepPlayerPhysics(
      highDrop,
      { forward: 0, strafe: 0, jumpHeld: false, jumpJustPressed: false, sprint: false, sneak: false, creative: false },
      0.016,
      flatGround,
    );
    if (highDrop.lastFallDamage > 0) {
      tookDamage = highDrop.lastFallDamage;
      break;
    }
  }
  assert.ok(tookDamage >= 5, `expected >= 5 fall damage, got ${tookDamage}`);
});

test('crafting matches 2x2 and 3x3 recipes and updates inventory stacks properly', () => {
  const planksRecipe = findMatchingRecipe([BlockId.OakLog, null, null, null], 2);
  assert.ok(planksRecipe);
  assert.equal(planksRecipe.output.id, BlockId.OakPlanks);
  assert.equal(planksRecipe.output.count, 4);

  const pickaxeGrid: (BlockId | null)[] = [
    BlockId.Cobblestone, BlockId.Cobblestone, BlockId.Cobblestone,
    null, BlockId.Stick, null,
    null, BlockId.Stick, null,
  ];
  const stonePick = findMatchingRecipe(pickaxeGrid, 3);
  assert.ok(stonePick);
  assert.equal(stonePick.output.id, BlockId.StonePickaxe);

  // Quick-craft planks from logs
  const inv = createStarterInventory(false);
  addItemToInventory(inv, BlockId.OakLog, 2);
  const recipe = RECIPES.find((r) => r.id === 'planks_from_oak')!;
  assert.equal(canQuickCraft(inv, recipe, false), true);
  assert.equal(quickCraftRecipe(inv, recipe, false), true);

  // Consume slot item
  const before = inv[4]?.count ?? 0;
  assert.equal(consumeSlotItem(inv, 4, 1), true);
  assert.equal((inv[4]?.count ?? 0), before - 1);

  // Tool speed beats bare hand on stone
  const handTime = getMiningDuration(BlockId.Stone, null, false);
  const pickTime = getMiningDuration(BlockId.Stone, BlockId.DiamondPickaxe, false);
  assert.ok(pickTime < handTime * 0.25);
});

test('furnace smelting, red bed recipe, gravity blocks, jump-crits, and compass work accurately', () => {
  // 1. Furnace smelting consumes input + fuel and produces output
  const inv = createStarterInventory(false);
  addItemToInventory(inv, BlockId.RawPorkchop, 2);
  addItemToInventory(inv, BlockId.Coal, 1);
  const porkSmelt = SMELT_RECIPES.find((r) => r.id === 'smelt_pork')!;
  assert.equal(canSmeltRecipe(inv, porkSmelt), true);
  const smeltRes = smeltRecipeOnce(inv, porkSmelt);
  assert.equal(smeltRes.ok, true);
  assert.equal(smeltRes.fuelUsed, BlockId.Coal);
  assert.equal(countItemInInventory(inv, BlockId.CookedPorkchop), 1);

  // 2. Red Bed 3x3 crafting recipe matches 3 Wool over 3 Planks
  const bedGrid: (BlockId | null)[] = [
    BlockId.WoolWhite, BlockId.WoolWhite, BlockId.WoolWhite,
    BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks,
    null, null, null,
  ];
  const bedMatch = findMatchingRecipe(bedGrid, 3);
  assert.ok(bedMatch);
  assert.equal(bedMatch.output.id, BlockId.Bed);

  // 3. Sand / Gravel gravity column settles downward onto solid ground
  const col = new Map<number, BlockId>([
    [1, BlockId.Stone],
    [2, BlockId.Air],
    [3, BlockId.Air],
    [4, BlockId.Sand],
    [5, BlockId.Gravel],
  ]);
  const moved = settleGravityColumn(
    0,
    4,
    0,
    (_x, y) => col.get(y) ?? BlockId.Air,
    (_x, y, _z, id) => {
      col.set(y, id);
      return true;
    },
  );
  assert.equal(moved.length, 2);
  assert.equal(col.get(2), BlockId.Sand);
  assert.equal(col.get(3), BlockId.Gravel);
  assert.equal(col.get(4), BlockId.Air);

  // 4. Jump critical hit deals 1.5x rounded damage
  const normal = computeAttackDamage(BlockId.DiamondSword, false);
  const crit = computeAttackDamage(BlockId.DiamondSword, true);
  assert.equal(normal.critical, false);
  assert.equal(crit.critical, true);
  assert.ok(crit.damage > normal.damage);

  // 5. Compass cardinal bearings
  assert.equal(getCardinalDirection(0), 'N');
  assert.equal(getCardinalDirection(-Math.PI / 2), 'E');
  assert.equal(getCardinalDirection(Math.PI), 'S');
  assert.equal(getCardinalDirection(Math.PI / 2), 'W');
});

test('doors, loot chests, bow/arrow crafting, and starter explorer cabin structure work accurately', () => {
  // 1. Door open/close toggle
  assert.equal(toggleDoorBlock(BlockId.DoorClosed), BlockId.DoorOpen);
  assert.equal(toggleDoorBlock(BlockId.DoorOpen), BlockId.DoorClosed);
  assert.equal(toggleDoorBlock(BlockId.OakPlanks), null);

  // 2. Deterministic loot chest contents
  const lootA = generateChestLoot(-9, 25, -9);
  const lootB = generateChestLoot(-9, 25, -9);
  assert.deepEqual(lootA, lootB);
  assert.ok(lootA.length >= 4);
  assert.ok(lootA.some((item) => item.id === BlockId.Arrow && item.count > 0));

  // 3. Chest, Oak Door, Hunter Bow, and Arrows 3x3 recipes match
  const chestMatch = findMatchingRecipe(
    [
      BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks,
      BlockId.OakPlanks, null, BlockId.OakPlanks,
      BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks,
    ],
    3,
  );
  assert.equal(chestMatch?.output.id, BlockId.Chest);

  const bowMatch = findMatchingRecipe(
    [
      null, BlockId.Stick, BlockId.WoolWhite,
      BlockId.Stick, null, BlockId.WoolWhite,
      null, BlockId.Stick, BlockId.WoolWhite,
    ],
    3,
  );
  assert.equal(bowMatch?.output.id, BlockId.Bow);

  const arrowMatch = findMatchingRecipe(
    [
      BlockId.Cobblestone, null, null,
      BlockId.Stick, null, null,
      BlockId.OakLeaves, null, null,
    ],
    3,
  );
  assert.equal(arrowMatch?.output.id, BlockId.Arrow);
  assert.equal(arrowMatch?.output.count, 6);

  const doorMatch = findMatchingRecipe(
    [
      BlockId.OakPlanks, BlockId.OakPlanks, null,
      BlockId.OakPlanks, BlockId.OakPlanks, null,
      BlockId.OakPlanks, BlockId.OakPlanks, null,
    ],
    3,
  );
  assert.equal(doorMatch?.output.id, BlockId.DoorClosed);
  assert.equal(doorMatch?.output.count, 3);

  // 4. Starter Explorer Cabin generates in chunk (-1, -1) with Chest, Door, Furnace, Bed
  const world = new VoxelWorld('BLOCKCRAFT-42');
  const chunk = world.getChunk(-1, -1);
  let hasChest = false;
  let hasDoor = false;
  let hasFurnace = false;
  let hasBed = false;
  for (let i = 0; i < chunk.blocks.length; i++) {
    const id = chunk.blocks[i] as BlockId;
    if (id === BlockId.Chest) hasChest = true;
    if (id === BlockId.DoorClosed) hasDoor = true;
    if (id === BlockId.Furnace) hasFurnace = true;
    if (id === BlockId.Bed) hasBed = true;
  }
  assert.equal(hasChest, true, 'Starter cabin should contain a Loot Chest');
  assert.equal(hasDoor, true, 'Starter cabin should contain an interactive Oak Door');
  assert.equal(hasFurnace, true, 'Starter cabin should contain a Furnace');
  assert.equal(hasBed, true, 'Starter cabin should contain a Red Bed');
});

test('particle system emits face-directed mining chips, 3x3x3 break debris, dust puffs, and resolves floor bounces', () => {
  // Deterministic RNG so particle math is repeatable
  let seed = 1337;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const pool = new ParticlePool(120, 64, rng);

  // 1. Face-directed mining hit emits chips + dust outside the struck +X face using the side tile
  pool.emitMiningHit(4, 10, 4, 1, 0, 0, BlockId.Grass, 0.4);
  const hitDebris = pool.debris.filter((p) => p.active);
  const hitDust = pool.dust.filter((d) => d.active);
  assert.ok(hitDebris.length >= 4, 'Mining hit should spawn textured debris chips');
  assert.ok(hitDust.length >= 2, 'Mining hit should spawn soft dust puffs');
  assert.ok(
    hitDebris.every((p) => p.x >= 4.95 && p.tileIndex === pickFaceTile(BlockId.Grass, 0)),
    'Mining chips should spawn on the struck +X face with the matching side tile',
  );
  assert.ok(computeDustColorHex('#5d9e3c').startsWith('#'));

  // 2. Full block break emits 3x3x3 (27) stratified debris chunks + 9 dust clouds
  pool.clear();
  pool.emitBlockBreak(0, 12, 0, BlockId.Grass);
  const breakDebris = pool.debris.filter((p) => p.active);
  const breakDust = pool.dust.filter((d) => d.active);
  assert.equal(breakDebris.length, 27);
  assert.equal(breakDust.length, 9);
  assert.ok(breakDebris.some((p) => p.tileIndex === pickFaceTile(BlockId.Grass, 1)), 'Upper chips use Grass top tile');
  assert.ok(breakDebris.some((p) => p.tileIndex === pickFaceTile(BlockId.Grass, -1)), 'Lower chips use Dirt bottom tile');

  // 3. Stepping physics bounces falling debris off solid floor (y <= 10) and eventually expires all particles
  const solidFloor = (_x: number, y: number, _z: number) => y <= 10;
  let bouncedOrGrounded = false;
  for (let i = 0; i < 45; i++) {
    pool.step(0.02, solidFloor);
    if (pool.debris.some((p) => p.active && (p.onGround || p.y >= 11.0))) {
      bouncedOrGrounded = true;
    }
  }
  assert.equal(bouncedOrGrounded, true, 'Debris should collide/bounce on solid floor without falling through');

  // Advance past max lifetime -> all slots return to inactive pool
  for (let i = 0; i < 80; i++) {
    pool.step(0.03, solidFloor);
  }
  const finalCounts = pool.step(0.02, solidFloor);
  assert.equal(finalCounts.activeDebris, 0);
  assert.equal(finalCounts.activeDust, 0);
});

test('weather system resolves rain/snow per state & biome, occludes under roofs, and emits ground splashes', () => {
  // 1. State + biome + underwater resolution
  assert.equal(resolveEffectivePrecipitation('clear', 'Plains', false), 'none');
  assert.equal(resolveEffectivePrecipitation('rain', 'Plains', false), 'rain');
  assert.equal(resolveEffectivePrecipitation('rain', 'Snowy Peaks', false), 'snow');
  assert.equal(resolveEffectivePrecipitation('rain', 'Desert', false), 'none');
  assert.equal(resolveEffectivePrecipitation('snow', 'Plains', false), 'snow');
  assert.equal(resolveEffectivePrecipitation('snow', 'Desert', false), 'snow');
  assert.equal(resolveEffectivePrecipitation('rain', 'Plains', true), 'none');
  assert.equal(resolveEffectivePrecipitation('snow', 'Snowy Peaks', true), 'none');

  // Deterministic RNG
  let seed = 4242;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const weather = new WeatherParticlePool(200, 64, rng);

  // 2. Clear weather produces zero visible particles
  const clearStep = weather.step(0.03, 'none', 0, 0, 26, 0, () => 25);
  assert.equal(clearStep.visibleParticles, 0);
  assert.equal(clearStep.activeSplashes, 0);

  // 3. Rain activates fast downward streaks and spawns ground splashes on solid surface y=25
  let sawSplashes = false;
  let rainVisible = 0;
  for (let i = 0; i < 40; i++) {
    const res = weather.step(0.03, 'rain', 1.0, 0, 26, 0, () => 25);
    rainVisible = res.visibleParticles;
    if (res.activeSplashes > 0) sawSplashes = true;
  }
  assert.ok(rainVisible > 50, `expected > 50 visible rain streaks, got ${rainVisible}`);
  assert.equal(sawSplashes, true, 'Rain hitting ground surface should emit splash droplets');
  const sampleRain = weather.particles.find((p) => p.visible)!;
  assert.ok(sampleRain.vy < -18, `expected fast downward rain vy < -18, got ${sampleRain.vy}`);

  // 4. Roof/cave shelter (high ceiling at y=60) occludes all precipitation beneath it
  const shelteredStep = weather.step(0.03, 'rain', 1.0, 0, 26, 0, () => 60);
  assert.equal(shelteredStep.visibleParticles, 0, 'Solid roof above weather volume should occlude all rain');

  // 5. Snow uses gentle falling velocities with lateral swirl and decays splashes cleanly
  let snowVisible = 0;
  for (let i = 0; i < 25; i++) {
    const res = weather.step(0.03, 'snow', 1.0, 0, 26, 0, () => 25);
    snowVisible = res.visibleParticles;
  }
  assert.ok(snowVisible > 50, `expected > 50 visible snow flakes, got ${snowVisible}`);
  const sampleSnow = weather.particles.find((p) => p.visible)!;
  assert.ok(sampleSnow.vy < -1.5 && sampleSnow.vy > -5.0, `expected gentle snow vy, got ${sampleSnow.vy}`);
  assert.ok(
    weather.particles.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)),
    'All weather particle coordinates must remain finite',
  );
});

test('audio mixer computes bus gains, environmental soundscape targets, movement SFX, and settings persistence', () => {
  // 1. Bus gain calculation & mute / clamping
  assert.equal(computeBusGain(0.8, 0.5, false), 0.4);
  assert.equal(computeBusGain(0.8, 0.5, true), 0);
  assert.equal(computeBusGain(2.0, 0.5, false), 0.5);
  assert.equal(computeBusGain(-0.4, 0.5, false), 0);

  // 2. Clear daytime forest -> birdsong active, gentle wind, no rain/underwater
  const clearDay = computeAmbientMix({
    biome: 'Oak Forest',
    weather: 'none',
    weatherIntensity: 0,
    isNight: false,
    underwater: false,
    sheltered: false,
    altitude: 26,
  });
  assert.equal(clearDay.wildlifeMode, 'birds');
  assert.equal(clearDay.rainGain, 0);
  assert.equal(clearDay.underwaterGain, 0);
  assert.ok(clearDay.windGain > 0);

  // 3. Outdoor rain vs sheltered rain -> indoor shelter muffles cutoff & lowers rain gain
  const outdoorRain = computeAmbientMix({
    biome: 'Plains',
    weather: 'rain',
    weatherIntensity: 1,
    isNight: false,
    underwater: false,
    sheltered: false,
    altitude: 26,
  });
  const shelteredRain = computeAmbientMix({
    biome: 'Plains',
    weather: 'rain',
    weatherIntensity: 1,
    isNight: false,
    underwater: false,
    sheltered: true,
    altitude: 26,
  });
  assert.equal(outdoorRain.wildlifeMode, 'none');
  assert.ok(outdoorRain.rainGain > shelteredRain.rainGain);
  assert.ok(outdoorRain.rainFilterHz > shelteredRain.rainFilterHz);

  // 4. Snowstorm boosts wind without rain, clear night activates crickets, underwater silences surface layers
  const snowMix = computeAmbientMix({
    biome: 'Snowy Peaks',
    weather: 'snow',
    weatherIntensity: 1,
    isNight: false,
    underwater: false,
    sheltered: false,
    altitude: 42,
  });
  assert.equal(snowMix.rainGain, 0);
  assert.ok(snowMix.windGain > clearDay.windGain * 3);

  const nightMix = computeAmbientMix({
    biome: 'Plains',
    weather: 'none',
    weatherIntensity: 0,
    isNight: true,
    underwater: false,
    sheltered: false,
    altitude: 26,
  });
  assert.equal(nightMix.wildlifeMode, 'crickets');

  const waterMix = computeAmbientMix({
    biome: 'Plains',
    weather: 'rain',
    weatherIntensity: 1,
    isNight: false,
    underwater: true,
    sheltered: false,
    altitude: 22,
  });
  assert.equal(waterMix.rainGain, 0);
  assert.equal(waterMix.windGain, 0);
  assert.ok(waterMix.underwaterGain > 0.15);

  // 5. Movement transition SFX classification
  assert.equal(getMovementSfxKind(false, true, false, false, 1.2), 'land_soft');
  assert.equal(getMovementSfxKind(false, true, false, false, 4.5), 'land_heavy');
  assert.equal(getMovementSfxKind(true, false, false, true, 0), 'splash_enter');
  assert.equal(getMovementSfxKind(false, false, true, false, 0), 'splash_exit');
  assert.equal(getMovementSfxKind(true, true, false, false, 0), 'none');

  // 6. Audio settings serialize/parse roundtrip & malformed fallback
  const saved = serializeAudioSettings({ master: 0.7, sfx: 0.8, ambient: 0.4, music: 0.25, muted: true });
  assert.deepEqual(parseAudioSettings(saved), { master: 0.7, sfx: 0.8, ambient: 0.4, music: 0.25, muted: true });
  assert.deepEqual(parseAudioSettings('not-valid-json'), DEFAULT_AUDIO_SETTINGS);
});

test('advancements unlock once with XP rewards, interactive hints resolve accurately, and Q-drop throw velocity is bounded', () => {
  // 1. Advancements unlock once & are idempotent
  const unlocked = new Set<AdvancementId>();
  assert.ok(TOTAL_ADVANCEMENTS >= 9);
  const first = tryUnlockAdvancement(unlocked, 'getting_wood');
  assert.equal(first?.title, 'Нарубить дров');
  assert.ok((first?.xpReward ?? 0) > 0);
  assert.equal(unlocked.size, 1);
  assert.equal(tryUnlockAdvancement(unlocked, 'getting_wood'), null);
  assert.equal(unlocked.size, 1);

  // 2. Interactive block detection & contextual prompts (localized to Russian)
  assert.equal(isInteractiveBlock(BlockId.Chest), true);
  assert.equal(isInteractiveBlock(BlockId.Furnace), true);
  assert.equal(isInteractiveBlock(BlockId.CraftingTable), true);
  assert.equal(isInteractiveBlock(BlockId.SmithingTable), true);
  assert.equal(isInteractiveBlock(BlockId.Bed), true);
  assert.equal(isInteractiveBlock(BlockId.DoorClosed), true);
  assert.equal(isInteractiveBlock(BlockId.TNT), true);
  assert.equal(isInteractiveBlock(BlockId.Dirt), false);

  assert.equal(getBlockInteractionHint(BlockId.Chest, false, false), 'ПКМ: Открыть сундук с лутом');
  assert.equal(getBlockInteractionHint(BlockId.Chest, false, true), 'ПКМ: Открыть сундук (Пусто)');
  assert.equal(getBlockInteractionHint(BlockId.Bed, false, false), 'ПКМ: Задать точку спавна');
  assert.equal(getBlockInteractionHint(BlockId.Bed, true, false), 'ПКМ: Поспать и задать спавн');
  assert.equal(getBlockInteractionHint(BlockId.DoorClosed, false, false), 'ПКМ: Открыть дверь');
  assert.equal(getBlockInteractionHint(BlockId.DoorOpen, false, false), 'ПКМ: Закрыть дверь');
  assert.equal(getBlockInteractionHint(BlockId.Anvil, false, false), 'ПКМ: Починить, объединить и переименовать');
  assert.equal(getBlockInteractionHint(BlockId.Beacon, false, false), 'ПКМ: Настроить ауру Маяка');
  assert.equal(getBlockInteractionHint(BlockId.Campfire, false, false), 'ПКМ с сырой едой: Пожарить на углях');
  assert.equal(getBlockInteractionHint(BlockId.Jukebox, false, false), 'ПКМ с пластинкой: Воспроизвести музыку');
  assert.equal(getBlockInteractionHint(BlockId.SmithingTable, false, false), 'ПКМ: Стол кузнеца (улучшение в Незерит)');
  assert.equal(getBlockInteractionHint(BlockId.Stone, false, false), null);

  // 3. Item toss throw velocity gives clean forward & upward arc
  const forwardToss = computeDropThrowVelocity(0, 0, -1);
  assert.ok(forwardToss.vz < -4.5 && forwardToss.vy >= 1.8);
  const downwardToss = computeDropThrowVelocity(0, -1, 0);
  assert.ok(downwardToss.vy >= 1.8, 'Even looking downward should still give a small visible hop');
});

test('Faithful-32+ texture atlas spec computes non-overlapping padded UVs and calibrated PBR roughness & metalness', () => {
  assert.equal(ATLAS_GRID, 16);
  assert.equal(TILE_PX, 32);
  assert.equal(ATLAS_PX, 512);

  // Every defined tile (140 tiles inside 16x16=256 atlas) has valid strictly positive inset UV bounds inside [0, 1]
  const tileIndices = Object.values(TILE);
  assert.equal(tileIndices.length, 140);
  for (const idx of tileIndices) {
    const uv = computeTileUVRect(idx);
    assert.ok(uv.u0 > 0 && uv.u0 < uv.u1 && uv.u1 < 1, `Tile ${idx} U bounds invalid`);
    assert.ok(uv.v0 > 0 && uv.v0 < uv.v1 && uv.v1 < 1, `Tile ${idx} V bounds invalid`);
  }

  // Adjacent tiles (0 and 1 horizontally, 0 and 16 vertically) never overlap across seams
  const t0 = computeTileUVRect(0);
  const t1 = computeTileUVRect(1);
  const t16 = computeTileUVRect(16);
  assert.ok(t0.u1 < t1.u0, 'Horizontally adjacent tiles must have half-texel seam separation');
  assert.ok(t16.v1 < t0.v0, 'Vertically adjacent tiles must have half-texel seam separation');

  // Calibrated PBR roughness ordering: glossy liquids/glass/obsidian < ores < wood/stone < matte wool/snow
  assert.ok(getTileBaseRoughness(TILE.WATER) < getTileBaseRoughness(TILE.ICE));
  assert.ok(getTileBaseRoughness(TILE.ICE) < getTileBaseRoughness(TILE.OBSIDIAN));
  assert.ok(getTileBaseRoughness(TILE.OBSIDIAN) < getTileBaseRoughness(TILE.DIAMOND_ORE));
  assert.ok(getTileBaseRoughness(TILE.DIAMOND_ORE) < getTileBaseRoughness(TILE.OAK_PLANKS));
  assert.ok(getTileBaseRoughness(TILE.OAK_PLANKS) < getTileBaseRoughness(TILE.STONE));
  assert.ok(getTileBaseRoughness(TILE.STONE) < getTileBaseRoughness(TILE.WOOL_WHITE));

  // Calibrated PBR metalness: metals/gems/lantern > matte dirt/grass
  assert.ok(getTileBaseMetalness(TILE.GOLD_ORE) > getTileBaseMetalness(TILE.DIRT));
  assert.ok(getTileBaseMetalness(TILE.EMERALD_BLOCK) > getTileBaseMetalness(TILE.GRASS_TOP));
  assert.ok(getTileBaseMetalness(TILE.LANTERN) > getTileBaseMetalness(TILE.STONE));
});

test('HUD coordinate formatter and pause-menu visibility preference helpers handle rounding, -0, and persistence', () => {
  assert.equal(formatCoordinates(12.4, 26.7, -8.6), 'X: 12  Y: 27  Z: -9');
  assert.equal(formatCoordinates(-0.1, 0, -0), 'X: 0  Y: 0  Z: 0');

  assert.equal(parseCoordsVisiblePref(serializeCoordsVisiblePref(true), false), true);
  assert.equal(parseCoordsVisiblePref(serializeCoordsVisiblePref(false), true), false);
  assert.equal(parseCoordsVisiblePref(null, true), true);
  assert.equal(parseCoordsVisiblePref('invalid', false), false);
});

test('compass HUD helpers compute accurate heading degrees and primary N/E/S/W orientation across wrap-around yaw', () => {
  assert.equal(computeHeadingDegrees(0), 0);
  assert.equal(computeHeadingDegrees(-Math.PI / 2), 90);
  assert.equal(computeHeadingDegrees(Math.PI), 180);
  assert.equal(computeHeadingDegrees(Math.PI / 2), 270);
  assert.equal(computeHeadingDegrees(-2 * Math.PI), 0);
  assert.equal(computeHeadingDegrees(3 * Math.PI), 180);

  assert.equal(getPrimaryCardinal(0), 'N');
  assert.equal(getPrimaryCardinal(44), 'N');
  assert.equal(getPrimaryCardinal(45), 'E');
  assert.equal(getPrimaryCardinal(134), 'E');
  assert.equal(getPrimaryCardinal(135), 'S');
  assert.equal(getPrimaryCardinal(224), 'S');
  assert.equal(getPrimaryCardinal(225), 'W');
  assert.equal(getPrimaryCardinal(314), 'W');
  assert.equal(getPrimaryCardinal(315), 'N');
  assert.equal(getPrimaryCardinal(-90), 'W');
});

test('mob animation solver drives diagonal walking trot, smooth idle damping, breathing, grazing, and shortest-arc turning', () => {
  // 1. Shortest-arc yaw delta wraps properly across +-PI
  assert.ok(Math.abs(shortestAngleDelta(Math.PI - 0.1, -Math.PI + 0.1) - 0.2) < 1e-6);
  assert.ok(Math.abs(shortestAngleDelta(-Math.PI + 0.1, Math.PI - 0.1) + 0.2) < 1e-6);

  // 2. Walking sheep produces diagonal quadruped trot (FL == BR == -FR == -BL) + positive vertical bounce
  const sheepState = createMobAnimState(0, () => 0.1);
  let walkPose = stepMobAnimation(
    sheepState,
    'sheep',
    { horizSpeed: 1.3, targetYaw: 0.5, distToPlayer: 12, angleToPlayer: 0, telegraphTimer: 0 },
    0.05,
    () => 0.5,
  );
  for (let i = 0; i < 12; i++) {
    walkPose = stepMobAnimation(
      sheepState,
      'sheep',
      { horizSpeed: 1.3, targetYaw: 0.5, distToPlayer: 12, angleToPlayer: 0, telegraphTimer: 0 },
      0.04,
      () => 0.5,
    );
  }
  assert.ok(Math.abs(walkPose.legAngles[0] - walkPose.legAngles[3]) < 1e-6, 'Front-left and back-right trot together');
  assert.ok(Math.abs(walkPose.legAngles[0] + walkPose.legAngles[1]) < 1e-6, 'Left and right legs oppose each other');
  assert.ok(walkPose.bodyBobY > 0.005, 'Walking produces lively vertical bounce');
  assert.ok(walkPose.visualYaw > 0.2 && walkPose.visualYaw <= 0.501, 'Body yaw turns smoothly toward target');

  // 3. Stopping transitions smoothly to idle: legs damp near zero, breathing stays active, grazing dips head
  let idlePose = walkPose;
  for (let i = 0; i < 60; i++) {
    idlePose = stepMobAnimation(
      sheepState,
      'sheep',
      { horizSpeed: 0, targetYaw: 0.5, distToPlayer: 12, angleToPlayer: 0, telegraphTimer: 0 },
      0.05,
      () => 0.1, // < 0.36 triggers grazing dip when glanceTimer expires
    );
  }
  assert.ok(Math.abs(idlePose.legAngles[0]) < 0.02, 'Idle legs smoothly damp back to neutral');
  assert.ok(sheepState.grazing, 'Idle passive sheep enters grazing pose');
  assert.ok(idlePose.headPitch > 0.3, 'Grazing sheep dips head downward toward grass');
  assert.ok(idlePose.bodyBreathScaleY !== 1, 'Idle mob exhibits gentle breathing motion');

  // 4. Zombie arms swing oppositely while walking and lift during attack telegraph
  const zombieState = createMobAnimState(0, () => 0.2);
  const idleZombie = stepMobAnimation(
    zombieState,
    'zombie',
    { horizSpeed: 0, targetYaw: 0, distToPlayer: 10, angleToPlayer: 0, telegraphTimer: 0 },
    0.05,
    () => 0.5,
  );
  const lungeZombie = stepMobAnimation(
    zombieState,
    'zombie',
    { horizSpeed: 2.5, targetYaw: 0, distToPlayer: 1.5, angleToPlayer: 0, telegraphTimer: 0.3 },
    0.05,
    () => 0.5,
  );
  assert.ok(lungeZombie.armAngles[0] < idleZombie.armAngles[0] - 0.15, 'Attack telegraph raises zombie arms');
});

test('armor system validates slots, computes defense & toughness totals, mitigates damage, and matches 3x3 armor recipes', () => {
  // 1. Slot compatibility & sanitization
  assert.equal(canEquipInArmorSlot(BlockId.IronHelmet, 'helmet'), true);
  assert.equal(canEquipInArmorSlot(BlockId.IronHelmet, 'chestplate'), false);
  assert.equal(canEquipInArmorSlot(BlockId.OakPlanks, 'helmet'), false);

  const sanitized = sanitizeArmorLoadout({
    helmet: BlockId.IronHelmet,
    chestplate: BlockId.IronHelmet, // wrong slot -> rejected
    leggings: BlockId.DiamondLeggings,
    boots: 'invalid',
  });
  assert.equal(sanitized.helmet, BlockId.IronHelmet);
  assert.equal(sanitized.chestplate, null);
  assert.equal(sanitized.leggings, BlockId.DiamondLeggings);
  assert.equal(sanitized.boots, null);

  // 2. Equipping & swapping pieces
  let loadout = createEmptyArmorLoadout();
  assert.equal(computeArmorTotals(loadout).defense, 0);

  const eq1 = equipArmorPiece(loadout, BlockId.LeatherHelmet);
  assert.ok(eq1);
  assert.equal(eq1.slot, 'helmet');
  assert.equal(eq1.previousId, null);
  loadout = eq1.nextLoadout;

  const eq2 = equipArmorPiece(loadout, BlockId.DiamondHelmet);
  assert.ok(eq2);
  assert.equal(eq2.previousId, BlockId.LeatherHelmet);
  loadout = eq2.nextLoadout;

  // 3. Full Diamond set reaches max defense (20) & toughness (12)
  const fullDiamond = {
    helmet: BlockId.DiamondHelmet,
    chestplate: BlockId.DiamondChestplate,
    leggings: BlockId.DiamondLeggings,
    boots: BlockId.DiamondBoots,
  };
  const diamondTotals = computeArmorTotals(fullDiamond);
  assert.equal(diamondTotals.defense, MAX_ARMOR_DEFENSE);
  assert.equal(diamondTotals.toughness, MAX_ARMOR_TOUGHNESS);
  assert.equal(diamondTotals.equippedCount, 4);
  assert.ok(diamondTotals.reductionPct >= 65);

  const fullIronTotals = computeArmorTotals({
    helmet: BlockId.IronHelmet,
    chestplate: BlockId.IronChestplate,
    leggings: BlockId.IronLeggings,
    boots: BlockId.IronBoots,
  });
  assert.equal(fullIronTotals.defense, 15);
  assert.equal(fullIronTotals.toughness, 5);
  assert.ok(getArmorStats(BlockId.IronChestplate)?.toughness === 2);

  // 4. Damage reduction strictly improves with defense & toughness, clamping to >= 1 on positive hits
  assert.equal(computeMitigatedDamage(0, 20, 12), 0);
  assert.equal(computeMitigatedDamage(10, 0, 0), 10);
  const ironHit = computeMitigatedDamage(10, fullIronTotals.defense, fullIronTotals.toughness);
  const diamondHit = computeMitigatedDamage(10, diamondTotals.defense, diamondTotals.toughness);
  assert.ok(ironHit < 10 && ironHit >= 1, `Iron armor should reduce 10 raw dmg, got ${ironHit}`);
  assert.ok(diamondHit < ironHit && diamondHit >= 1, `Diamond armor should reduce more than Iron (${diamondHit} vs ${ironHit})`);
  // Toughness reduces armor penetration on heavy hits
  const sameDefLowTough = computeMitigatedDamageExact(12, 16, 0);
  const sameDefHighTough = computeMitigatedDamageExact(12, 16, 12);
  assert.ok(sameDefHighTough < sameDefLowTough, 'Higher armor toughness must further mitigate heavy damage');

  // 5. Armor 3x3 crafting recipes match properly
  const ironHelmetRecipe = findMatchingRecipe(
    [
      BlockId.IronIngot, BlockId.IronIngot, BlockId.IronIngot,
      BlockId.IronIngot, null, BlockId.IronIngot,
      null, null, null,
    ],
    3,
  );
  assert.equal(ironHelmetRecipe?.output.id, BlockId.IronHelmet);

  const diamondChestRecipe = findMatchingRecipe(
    [
      BlockId.Diamond, null, BlockId.Diamond,
      BlockId.Diamond, BlockId.Diamond, BlockId.Diamond,
      BlockId.Diamond, BlockId.Diamond, BlockId.Diamond,
    ],
    3,
  );
  assert.equal(diamondChestRecipe?.output.id, BlockId.DiamondChestplate);

  const goldBootsRecipe = findMatchingRecipe(
    [
      BlockId.GoldIngot, null, BlockId.GoldIngot,
      BlockId.GoldIngot, null, BlockId.GoldIngot,
      null, null, null,
    ],
    3,
  );
  assert.equal(goldBootsRecipe?.output.id, BlockId.GoldBoots);
});

test('mob loot tables drop type-specific items and pickup animation solver arcs drops into tracked inventory slots', () => {
  // 1. Every mob type drops distinct authentic items
  assert.equal(isMobLootKind('creeper'), true);
  assert.equal(isMobLootKind('unknown_mob'), false);

  const lowRng = () => 0.05; // triggers guaranteed + rare rolls
  const highRng = () => 0.95; // triggers guaranteed max counts, skips rare drops

  const pigLoot = rollMobLoot('pig', highRng);
  assert.equal(pigLoot.length, 1);
  assert.equal(pigLoot[0].id, BlockId.RawPorkchop);
  assert.equal(pigLoot[0].count, 3);

  const cowLoot = rollMobLoot('cow', lowRng);
  assert.ok(cowLoot.some((d) => d.id === BlockId.RawBeef && d.count >= 1));
  assert.ok(cowLoot.some((d) => d.id === BlockId.Leather && d.count >= 1));

  const sheepLoot = rollMobLoot('sheep', lowRng);
  assert.ok(sheepLoot.some((d) => d.id === BlockId.WoolWhite && d.count >= 1));

  const zombieLootRare = rollMobLoot('zombie', lowRng);
  assert.ok(zombieLootRare.some((d) => d.id === BlockId.RottenFlesh));
  assert.ok(zombieLootRare.some((d) => d.id === BlockId.IronIngot));
  const zombieLootCommon = rollMobLoot('zombie', highRng);
  assert.ok(zombieLootCommon.some((d) => d.id === BlockId.RottenFlesh));
  assert.equal(zombieLootCommon.some((d) => d.id === BlockId.IronIngot), false);

  const skeletonLoot = rollMobLoot('skeleton', lowRng);
  assert.ok(skeletonLoot.some((d) => d.id === BlockId.Bone));
  assert.ok(skeletonLoot.some((d) => d.id === BlockId.Arrow));
  assert.ok(skeletonLoot.some((d) => d.id === BlockId.Bow));

  const creeperLoot = rollMobLoot('creeper', lowRng);
  assert.ok(creeperLoot.some((d) => d.id === BlockId.Gunpowder));
  assert.ok(creeperLoot.some((d) => d.id === BlockId.Coal));

  // 2. Parabolic 3D pickup arc lifts, shrinks, speeds spin, and arrives cleanly at player chest
  let arc = stepDropPickupAnimation(
    { startX: 2, startY: 10, startZ: 0, progress: 0 },
    0,
    10,
    0,
    PICKUP_ANIM_DURATION * 0.5,
  );
  assert.equal(arc.completed, false);
  assert.ok(arc.y > 10.4, 'Mid-flight pickup should lift in an upward parabolic arc');
  assert.ok(arc.scale < 0.85 && arc.scale > 0.22);
  assert.ok(arc.shadowScale < 0.5);

  arc = stepDropPickupAnimation(
    { startX: 2, startY: 10, startZ: 0, progress: arc.progress },
    0,
    10,
    0,
    PICKUP_ANIM_DURATION * 0.6,
  );
  assert.equal(arc.completed, true);
  assert.ok(Math.abs(arc.x - 0) < 1e-4 && Math.abs(arc.y - 10.92) < 1e-4);

  // 3. Detailed inventory pickup tracks exact affected slots & checks capacity
  const inv = createStarterInventory(false);
  assert.equal(canAcceptItemInInventory(inv, BlockId.Gunpowder), true);
  const resApple = addItemToInventoryDetailed(inv, BlockId.Apple, 2);
  assert.equal(resApple.added, 2);
  assert.deepEqual(resApple.affectedSlots, [8], 'Apples stack into existing hotbar slot 8');

  const resGunpowder = addItemToInventoryDetailed(inv, BlockId.Gunpowder, 3);
  assert.equal(resGunpowder.added, 3);
  assert.ok(resGunpowder.affectedSlots[0] >= 9, 'New mob loot lands in first empty backpack slot');

  // 4. Pickup feed coalesces rapid pickups of the same item & flags backpack destinations
  let feed = recordPickupFeedItem([], BlockId.Gunpowder, 2, [11], 1);
  assert.equal(feed.length, 1);
  assert.equal(feed[0].toBackpack, true);
  feed = recordPickupFeedItem(feed, BlockId.Gunpowder, 1, [11], 2);
  assert.equal(feed.length, 1, 'Consecutive pickups of same item coalesce cleanly');
  assert.equal(feed[0].count, 3);

  // 5. Mob loot integrates with crafting (Leather armor, Gunpowder TNT) and smelting (Steak)
  const leatherCapRecipe = findMatchingRecipe(
    [
      BlockId.Leather, BlockId.Leather, BlockId.Leather,
      BlockId.Leather, null, BlockId.Leather,
      null, null, null,
    ],
    3,
  );
  assert.equal(leatherCapRecipe?.output.id, BlockId.LeatherHelmet);

  const tntGunpowderRecipe = findMatchingRecipe(
    [
      BlockId.Gunpowder, BlockId.Sand, BlockId.Gunpowder,
      BlockId.Sand, BlockId.Gunpowder, BlockId.Sand,
      BlockId.Gunpowder, BlockId.Sand, BlockId.Gunpowder,
    ],
    3,
  );
  assert.equal(tntGunpowderRecipe?.output.id, BlockId.TNT);
  assert.ok(SMELT_RECIPES.some((r) => r.input === BlockId.RawBeef && r.output.id === BlockId.CookedBeef));
});

test('graphicsMath, fast numeric chunk caching, sky atmosphere, and optimized mesher produce exact zero-NaN geometry', () => {
  // 1. fastChunkKey produces unique collision-free 32-bit unsigned keys across positive & negative coords
  const seen = new Set<number>();
  for (let cz = -20; cz <= 20; cz++) {
    for (let cx = -20; cx <= 20; cx++) {
      const k = fastChunkKey(cx, cz);
      assert.equal(seen.has(k), false, `Chunk key collision at (${cx}, ${cz})`);
      seen.add(k);
    }
  }
  assert.equal(seen.size, 41 * 41);

  // 2. Sobel tangent-space normal math returns neutral (128, 128, 255) on flat height and tilted unit normals on slopes
  assert.deepEqual(computeSobelNormal(128, 128, 128, 128, 2.5), [128, 128, 255]);
  const [rx, ry, rz] = computeSobelNormal(200, 80, 128, 128, 2.5);
  assert.ok(rx > 150 && ry === 128 && rz >= 128 && rz < 255, `Expected +X tilted normal, got [${rx},${ry},${rz}]`);

  // 3. Directional voxel vertex tinting warms sunlit tops, cools AO crevices, and keeps foliage variation bounded
  const sunlitTop = computeVoxelVertexTint(1.0, 1.0, true, false, 4, 4, false, false);
  assert.ok(sunlitTop[0] > sunlitTop[2], 'Sunlit top face should lean slightly warm');
  const deepCrevice = computeVoxelVertexTint(0.84, 0.44, false, false, 4, 4, false, false);
  assert.ok(deepCrevice[2] > deepCrevice[0], 'Occluded crevice should lean subtly cool (sky ambient bounce)');
  const emissive = computeVoxelVertexTint(0.7, 0.5, false, false, 0, 0, false, true);
  assert.ok(emissive[0] > 1.0 && emissive[1] > 1.0, 'Emissive blocks stay bright regardless of AO');
  for (let x = -8; x <= 8; x++) {
    const [fr, fg, fb] = computeVoxelVertexTint(1.0, 1.0, true, false, x, x * 2, true, false);
    assert.ok(fr >= 0.18 && fr <= 1.18 && fg >= 0.18 && fg <= 1.18 && fb >= 0.18 && fb <= 1.18);
  }

  // 4. Atmospheric sky palette shifts cleanly across noon, sunset, night, rain, and snow
  const noon = computeSkyAtmosphere(0.95, 0, 0);
  const sunset = computeSkyAtmosphere(0.02, 0, 0);
  const night = computeSkyAtmosphere(-0.85, 0, 0);
  const rain = computeSkyAtmosphere(0.85, 1, 0);
  const snow = computeSkyAtmosphere(0.85, 1, 1);
  assert.ok(noon.zenith.b > noon.zenith.r && noon.horizon.b > noon.horizon.r, 'Noon sky is crisp blue');
  assert.ok(sunset.horizon.r > sunset.horizon.b, 'Sunset horizon glows warm orange');
  assert.ok(night.zenith.b < 0.2 && night.glowStrength === 0, 'Night sky is deep dark with no sun halo');
  assert.ok(snow.horizon.b > rain.horizon.b, 'Snow atmosphere is brighter/frostier than rain overcast');

  // 5. VoxelWorld fast numeric cache, getChunkIfLoaded, and maxNonAirY tracking
  const world = new VoxelWorld('opt-test-seed');
  assert.equal(world.getChunkIfLoaded(5, 5), undefined);
  const chunk = world.getChunk(0, 0);
  assert.equal(world.getChunkIfLoaded(0, 0), chunk);
  assert.ok(chunk.maxNonAirY > 10 && chunk.maxNonAirY < 64);
  world.setBlock(2, 55, 2, BlockId.Glowstone);
  assert.ok(chunk.maxNonAirY >= 55, 'Placing high block updates chunk.maxNonAirY');

  // 6. Optimized mesher builds valid compact Uint16Array index buffers, aSway attribute, and finite vertices
  world.setBlock(3, 55, 3, BlockId.OakLeaves);
  world.setBlock(4, 55, 4, BlockId.TallGrass);
  world.setBlock(5, 55, 5, BlockId.Glass);
  const built = buildChunkGeometry(world, 0, 0);
  assert.ok(built.opaque, 'Chunk produces opaque geometry');
  assert.ok(built.cutout, 'Chunk produces cutout geometry');
  assert.ok(built.opaque!.index!.array instanceof Uint16Array, 'Compact 16-bit index buffer used for normal chunks');
  const posAttr = built.opaque!.getAttribute('position');
  for (let i = 0; i < Math.min(300, posAttr.count); i++) {
    assert.ok(Number.isFinite(posAttr.getX(i)) && Number.isFinite(posAttr.getY(i)) && Number.isFinite(posAttr.getZ(i)));
  }
  const swayAttr = built.cutout!.getAttribute('aSway');
  assert.ok(swayAttr, 'Cutout geometry includes per-vertex aSway attribute');
  let sawMoving = false;
  let sawStill = false;
  for (let i = 0; i < swayAttr.count; i++) {
    const v = swayAttr.getX(i);
    if (v > 0.2) sawMoving = true;
    if (v === 0) sawStill = true;
  }
  assert.equal(sawMoving, true, 'Leaves & grass tips receive positive wind sway weight');
  assert.equal(sawStill, true, 'Glass & grass roots stay anchored with zero sway');
});

test('Pillar 2: farming, crop hydration, wheat harvesting, bread/hoe recipes, breeding foods, and fishing work accurately', () => {
  // 1. Hoe tilling & crop growth progression
  assert.equal(isHoeItem(BlockId.WoodHoe), true);
  assert.equal(isHoeItem(BlockId.IronHoe), true);
  assert.equal(isHoeItem(BlockId.StonePickaxe), false);
  assert.equal(canTillBlock(BlockId.Grass, BlockId.Air), true);
  assert.equal(canTillBlock(BlockId.Dirt, BlockId.Air), true);
  assert.equal(canTillBlock(BlockId.Grass, BlockId.Stone), false);
  assert.equal(canTillBlock(BlockId.Stone, BlockId.Air), false);

  assert.equal(isWheatCropBlock(BlockId.WheatStage0), true);
  assert.equal(getNextWheatStage(BlockId.WheatStage0), BlockId.WheatStage1);
  assert.equal(getNextWheatStage(BlockId.WheatStage1), BlockId.WheatStage2);
  assert.equal(getNextWheatStage(BlockId.WheatStage2), null);

  // 2. Hydration check detects water within 4 blocks
  const world = new VoxelWorld('farm-seed');
  world.getChunk(0, 0);
  world.setBlock(8, 30, 8, BlockId.Farmland);
  world.setBlock(11, 30, 8, BlockId.Water);
  assert.equal(isFarmlandHydrated(world, 8, 30, 8), true);
  world.setBlock(11, 30, 8, BlockId.Dirt);
  // Make sure surrounding area around (8,30,8) has no water
  for (let dz = -4; dz <= 4; dz++) {
    for (let dx = -4; dx <= 4; dx++) {
      world.setBlock(8 + dx, 30, 8 + dz, BlockId.Dirt);
      world.setBlock(8 + dx, 31, 8 + dz, BlockId.Air);
    }
  }
  assert.equal(isFarmlandHydrated(world, 8, 30, 8), false);

  // 3. Crop harvest yields wheat + seeds + Fortune bonus
  const unripe = rollCropHarvest(BlockId.WheatStage0, 0, () => 0.5);
  assert.deepEqual(unripe, { wheatCount: 0, seedCount: 1 });
  const ripeFortune = rollCropHarvest(BlockId.WheatStage2, 2, () => 0.5);
  assert.equal(ripeFortune.wheatCount, 3);
  assert.ok(ripeFortune.seedCount >= 3);

  // 4. Mob breeding foods & fishing catches
  assert.equal(canBreedMobWithItem('cow', BlockId.Wheat), true);
  assert.equal(canBreedMobWithItem('sheep', BlockId.Wheat), true);
  assert.equal(canBreedMobWithItem('pig', BlockId.Apple), true);
  assert.equal(canBreedMobWithItem('chicken', BlockId.WheatSeeds), true);
  assert.equal(canBreedMobWithItem('cow', BlockId.Bone), false);

  assert.equal(rollFishingCatch(() => 0.2).id, BlockId.RawFish);
  assert.equal(rollFishingCatch(() => 0.98).id, BlockId.GoldIngot);

  // 5. Bread crafting & Chicken/Fish furnace smelting
  const breadMatch = findMatchingRecipe(
    [
      BlockId.Wheat, BlockId.Wheat, BlockId.Wheat,
      null, null, null,
      null, null, null,
    ],
    3,
  );
  assert.equal(breadMatch?.output.id, BlockId.Bread);
  assert.ok(SMELT_RECIPES.some((r) => r.input === BlockId.RawChicken && r.output.id === BlockId.CookedChicken));
  assert.ok(SMELT_RECIPES.some((r) => r.input === BlockId.RawFish && r.output.id === BlockId.CookedFish));
});

test('Pillar 3: non-full shapes physics, liquid chemistry, redstone/slab/ladder recipes, and persistent 27-slot chest storage', () => {
  // 1. Liquid chemistry: Water + Lava -> Obsidian; Lava + Water -> Cobblestone
  assert.equal(resolveLiquidReaction(BlockId.Water, BlockId.Lava), BlockId.Obsidian);
  assert.equal(resolveLiquidReaction(BlockId.Lava, BlockId.Water), BlockId.Cobblestone);
  assert.equal(resolveLiquidReaction(BlockId.Water, BlockId.Water), null);

  // 2. Ladder climbing & Lava detection in player physics
  const ladderWorld = (x: number, y: number, z: number): BlockId => {
    if (y <= 10) return BlockId.Stone;
    if (x === 0 && z === 0 && y >= 11 && y <= 14) return BlockId.Ladder;
    return BlockId.Air;
  };
  const climber = createInitialPlayerState(0.5, 11.0, 0.5, 0);
  stepPlayerPhysics(
    climber,
    { forward: 1, strafe: 0, jumpHeld: true, jumpJustPressed: false, sprint: false, sneak: false, creative: false },
    0.05,
    ladderWorld,
  );
  assert.equal(climber.onLadder, true);
  assert.ok(climber.vy > 2.5, 'Climbing a ladder lifts the player smoothly');

  const lavaWorld = (_x: number, y: number, _z: number): BlockId => (y <= 11 ? BlockId.Lava : BlockId.Air);
  const swimmer = createInitialPlayerState(0.5, 11.2, 0.5, 0);
  stepPlayerPhysics(
    swimmer,
    { forward: 0, strafe: 0, jumpHeld: false, jumpJustPressed: false, sprint: false, sneak: false, creative: false },
    0.02,
    lavaWorld,
  );
  assert.equal(swimmer.inLava, true);

  // 3. Persistent 27-slot chest storage, quickTransferSlot, and serialize/deserialize roundtrip
  const chests = new Map<string, InventorySlot[]>();
  const slots = getOrCreateChestSlots(chests, 4, 24, -6, true);
  assert.equal(slots.length, CHEST_STORAGE_SIZE);
  assert.ok(slots.some((s) => s?.id === BlockId.WheatSeeds), 'Seeded explorer chest includes farming seeds');

  const inv = createStarterInventory(false);
  const firstOccupied = slots.findIndex((s) => s !== null);
  assert.ok(firstOccupied >= 0);
  const movedId = slots[firstOccupied]!.id;
  assert.equal(quickTransferSlot(slots, firstOccupied, inv), true);
  assert.ok(countItemInInventory(inv, movedId) > 0);

  const restoredChests = deserializeChests(serializeChests(chests));
  assert.equal(restoredChests.size, 1);
  assert.equal(restoredChests.get('4,24,-6')?.length, CHEST_STORAGE_SIZE);

  // 4. Custom block geometry builds cleanly for slabs, stairs, fences, ladders, levers, enchanting table, lava
  const world = new VoxelWorld('shape-seed');
  world.getChunk(0, 0);
  world.setBlock(3, 50, 3, BlockId.OakSlab);
  world.setBlock(4, 50, 3, BlockId.CobbleStairs);
  world.setBlock(5, 50, 3, BlockId.OakFence);
  world.setBlock(6, 50, 3, BlockId.OakFence);
  world.setBlock(7, 50, 3, BlockId.Ladder);
  world.setBlock(8, 50, 3, BlockId.LeverOn);
  world.setBlock(9, 50, 3, BlockId.EnchantingTable);
  world.setBlock(10, 50, 3, BlockId.Lava);
  const mesh = buildChunkGeometry(world, 0, 0);
  assert.ok(mesh.opaque && mesh.opaque.getAttribute('position').count > 0);
});

test('Pillar 4: enchanting offers, bookshelf tiers, tool durability with Unbreaking, potions, and complete gear recipes', () => {
  // 1. Bookshelf tier scaling & offers
  assert.equal(computeBookshelfTier(0), 1);
  assert.equal(computeBookshelfTier(3), 2);
  assert.equal(computeBookshelfTier(6), 3);

  assert.equal(isEnchantableItem(BlockId.DiamondPickaxe), true);
  assert.equal(isEnchantableItem(BlockId.Shield), true);
  assert.equal(isEnchantableItem(BlockId.Dirt), false);

  const pickOffers = getEnchantmentOffers(BlockId.DiamondPickaxe, 6);
  assert.equal(pickOffers.length, 3);
  assert.ok(pickOffers.some((o) => o.id === 'fortune'), 'Tier 3 pickaxe offers include Fortune');

  const swordOffers = getEnchantmentOffers(BlockId.IronSword, 6);
  assert.ok(swordOffers.some((o) => o.id === 'sharpness' && o.level === 3));

  // 2. Applying enchantments boosts mining speed, attack damage, and Fortune rolls
  let pick: InventorySlot = { id: BlockId.IronPickaxe, count: 1 };
  pick = applyEnchantmentToStack(pick, 'efficiency', 2);
  pick = applyEnchantmentToStack(pick, 'fortune', 2);
  assert.ok(getEfficiencySpeedMultiplier(pick) > 1.5);
  assert.ok(
    getMiningDuration(BlockId.Stone, BlockId.IronPickaxe, false, getEfficiencySpeedMultiplier(pick)) <
      getMiningDuration(BlockId.Stone, BlockId.IronPickaxe, false, 1),
  );
  assert.ok(rollFortuneBonusCount(pick, () => 0.1) >= 1);

  let sword: InventorySlot = { id: BlockId.IronSword, count: 1 };
  sword = applyEnchantmentToStack(sword, 'sharpness', 3);
  assert.equal(getSharpnessBonusDamage(sword), 6);
  assert.ok(
    computeAttackDamage(BlockId.IronSword, false, getSharpnessBonusDamage(sword)).damage >
      computeAttackDamage(BlockId.IronSword, false, 0).damage,
  );

  // 3. Tool durability wear, shattering at 0, and Unbreaking prevention
  assert.ok(getMaxDurability(BlockId.WoodPickaxe) > 0);
  const worn = consumeItemDurability({ id: BlockId.WoodPickaxe, count: 1, durability: 2 }, 1);
  assert.equal(worn.broke, false);
  assert.equal(worn.nextStack?.durability, 1);
  const shattered = consumeItemDurability(worn.nextStack, 1);
  assert.equal(shattered.broke, true);
  assert.equal(shattered.nextStack, null);

  const unbreakingPick = applyEnchantmentToStack({ id: BlockId.IronPickaxe, count: 1, durability: 10 }, 'unbreaking', 3);
  const savedHit = consumeItemDurability(unbreakingPick, 1, () => 0.9); // >= 1/4 skips wear
  assert.equal(savedHit.nextStack?.durability, 10);

  // 4. Potion status effect timers
  let effects = upsertStatusEffect([], 'swiftness', 10);
  effects = upsertStatusEffect(effects, 'fire_resistance', 20);
  assert.equal(hasStatusEffect(effects, 'swiftness'), true);
  effects = tickStatusEffects(effects, 12);
  assert.equal(hasStatusEffect(effects, 'swiftness'), false);
  assert.equal(hasStatusEffect(effects, 'fire_resistance'), true);

  // 5. Shield & Enchanting Table recipes
  const shieldMatch = findMatchingRecipe(
    [
      BlockId.OakPlanks, BlockId.IronIngot, BlockId.OakPlanks,
      BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks,
      null, BlockId.OakPlanks, null,
    ],
    3,
  );
  assert.equal(shieldMatch?.output.id, BlockId.Shield);
});

test('Pillar 6: 3D BFS block-light propagation, hostile spawn light suppression, and chicken/wolf/spider animations & loot', () => {
  // 1. Block emissions & 3D BFS falloff around a placed Torch / Redstone Lamp
  assert.equal(getBlockEmission(BlockId.Glowstone), 15);
  assert.equal(getBlockEmission(BlockId.Lava), 15);
  assert.equal(getBlockEmission(BlockId.RedstoneLampOn), 15);
  assert.equal(getBlockEmission(BlockId.RedstoneLampOff), 0);
  assert.equal(getBlockEmission(BlockId.Torch), 14);

  const world = new VoxelWorld('light-seed');
  world.getChunk(0, 0);
  for (let dz = 4; dz <= 12; dz++) {
    for (let dx = 4; dx <= 12; dx++) {
      world.setBlock(dx, 48, dz, BlockId.Stone);
      world.setBlock(dx, 49, dz, BlockId.Air);
      world.setBlock(dx, 50, dz, BlockId.Air);
    }
  }
  world.setBlock(8, 49, 8, BlockId.Torch);

  const grid = computeChunkBlockLight(world, 0, 0);
  assert.equal(grid.sample(8, 49, 8), 14);
  assert.equal(grid.sample(9, 49, 8), 13);
  assert.equal(grid.sample(10, 49, 8), 12);
  assert.ok(grid.sample(11, 49, 8) === 11);

  // Hostile spawn suppression: lit areas (> 7) block hostile spawns; dark areas (<= 7) allow spawns
  const nearTorchLight = sampleWorldBlockLight(world, 9, 49, 8);
  assert.ok(nearTorchLight >= 12);
  assert.equal(canHostileSpawnAtLight(nearTorchLight), false);
  assert.equal(canHostileSpawnAtLight(4), true);

  // Block light warms vertex colors smoothly
  const [lr, lg, lb] = applyBlockLightTint(0.5, 0.5, 0.5, 14);
  assert.ok(lr > 0.7 && lr > lb, 'Torch block light should visibly brighten and warm vertex tint');

  // 2. New mobs (chicken, wolf, spider) loot tables and animation states
  assert.equal(isMobLootKind('chicken'), true);
  assert.equal(isMobLootKind('wolf'), true);
  assert.equal(isMobLootKind('spider'), true);
  assert.ok(rollMobLoot('chicken', () => 0.1).some((d) => d.id === BlockId.RawChicken));
  assert.ok(rollMobLoot('chicken', () => 0.1).some((d) => d.id === BlockId.Feather));
  assert.ok(rollMobLoot('spider', () => 0.1).some((d) => d.id === BlockId.SpiderString));

  for (const kind of ['chicken', 'wolf', 'spider'] as const) {
    const st = createMobAnimState(0, () => 0.5);
    const pose = stepMobAnimation(
      st,
      kind,
      { horizSpeed: 2.0, targetYaw: 0.4, distToPlayer: 6, angleToPlayer: 0.2, telegraphTimer: 0 },
      0.08,
      () => 0.5,
    );
    assert.ok(Number.isFinite(pose.bodyBobY) && Number.isFinite(pose.visualYaw));
  }
});

test('Ultimate Upgrade: Greedy Meshing, 3D Skylight, Nether Dimension, Portals, Village Trading, Graphics Presets & Boss', () => {
  // 1. Greedy Meshing drastically reduces vertex count on flat plains & emits valid aTileRect attribute
  const flatWorld = new VoxelWorld('greedy-test', 'overworld');
  const ch = flatWorld.getChunk(0, 0);
  ch.blocks.fill(BlockId.Air);
  for (let z = 0; z < 16; z++) {
    for (let x = 0; x < 16; x++) {
      flatWorld.setBlock(x, 10, z, BlockId.Stone);
    }
  }
  const built = buildChunkGeometry(flatWorld, 0, 0);
  assert.ok(built.opaque, 'Flat stone layer produces opaque geometry');
  const tileRectAttr = built.opaque!.getAttribute('aTileRect');
  assert.ok(tileRectAttr && tileRectAttr.itemSize === 4, 'Opaque geometry has vec4 aTileRect attribute for greedy atlas wrapping');
  // Without greedy meshing, a 16x16 slab has 256 top quads = 1024 top vertices (+ bottom + sides = >2000 verts).
  // With greedy meshing, all 256 uniform top faces merge into a single 4-vertex quad!
  const vCount = built.opaque!.getAttribute('position').count;
  assert.ok(vCount < 160, `Expected greedy-merged flat slab to have < 160 vertices, got ${vCount}`);

  // 2. Pooled 3D Skylight separates sunlit surface (15) from enclosed dark cave (< 6)
  const caveWorld = new VoxelWorld('sky-test', 'overworld');
  caveWorld.getChunk(0, 0);
  for (let z = 2; z <= 12; z++) {
    for (let x = 2; x <= 12; x++) {
      caveWorld.setBlock(x, 42, z, BlockId.Stone); // solid ceiling
      caveWorld.setBlock(x, 40, z, BlockId.Air);   // enclosed chamber
      caveWorld.setBlock(x, 41, z, BlockId.Air);
      caveWorld.setBlock(x, 39, z, BlockId.Stone); // floor
      caveWorld.setBlock(x, 43, z, BlockId.Air);
      for (let y = 44; y < 63; y++) {
        caveWorld.setBlock(x, y, z, BlockId.Air);
      }
    }
  }
  const lightGrid = computeChunkBlockLight(caveWorld, 0, 0);
  assert.equal(lightGrid.sampleSky(7, 45, 7), 15, 'Open sky above stone roof has full skylight 15');
  assert.ok(lightGrid.sampleSky(7, 40, 7) < 10, 'Deep under solid ceiling skylight attenuates cleanly');

  // 3. Nether Worldgen generates Netherrack, Lava Ocean, and Nether Fortress Citadel in chunk (1, 0)
  const nether = new VoxelWorld('BLOCKCRAFT-42-NETHER', 'nether');
  const fortChunk = nether.getChunk(1, 0);
  let hasNetherrack = false;
  let hasNetherBricks = false;
  let hasLava = false;
  for (let i = 0; i < fortChunk.blocks.length; i++) {
    const id = fortChunk.blocks[i] as BlockId;
    if (id === BlockId.Netherrack) hasNetherrack = true;
    if (id === BlockId.NetherBricks) hasNetherBricks = true;
    if (id === BlockId.Lava) hasLava = true;
  }
  assert.equal(hasNetherrack, true, 'Nether generates Netherrack terrain');
  assert.equal(hasNetherBricks, true, 'Nether Fortress in chunk (1,0) uses Nether Bricks');
  assert.equal(hasLava, true, 'Nether has Lava ocean');

  // 4. Overworld Village Trading Post (chunk 1,-1) and Ruined Nether Portal (chunk 0,-2)
  const ow = new VoxelWorld('BLOCKCRAFT-42', 'overworld');
  const villageChunk = ow.getChunk(1, -1);
  let hasHay = false;
  let hasLantern = false;
  for (let i = 0; i < villageChunk.blocks.length; i++) {
    const id = villageChunk.blocks[i] as BlockId;
    if (id === BlockId.HayBale) hasHay = true;
    if (id === BlockId.Lantern) hasLantern = true;
  }
  assert.equal(hasHay, true, 'Village Trading Post contains Hay Bales');
  assert.equal(hasLantern, true, 'Village Trading Post contains warm Lanterns');

  const portalChunk = ow.getChunk(0, -2);
  let hasObsidian = false;
  for (let i = 0; i < portalChunk.blocks.length; i++) {
    if ((portalChunk.blocks[i] as BlockId) === BlockId.Obsidian) {
      hasObsidian = true;
      break;
    }
  }
  assert.equal(hasObsidian, true, 'Ruined Nether Portal generates Obsidian frame in chunk (0,-2)');

  // 5. Flint & Steel Nether Portal ignition & Safe Arrival Portal builder
  const pWorld = new VoxelWorld('portal-test', 'overworld');
  pWorld.getChunk(0, 0);
  pWorld.setBlock(6, 30, 6, BlockId.Obsidian);
  const ign = igniteNetherPortalAt(pWorld, 6, 30, 6);
  assert.equal(ign.ignited, true);
  assert.equal(ign.portalBlocks, 6);
  assert.equal(pWorld.getBlock(6, 32, 6), BlockId.NetherPortal);

  const arrival = buildArrivalPortal(nether, 4, 26, 4);
  assert.ok(Number.isFinite(arrival.x) && Number.isFinite(arrival.y) && Number.isFinite(arrival.z));
  assert.equal(nether.getBlock(4, 28, 4), BlockId.NetherPortal);

  // 6. Villager Trading system exchanges items & grants rewards
  const trades = getVillagerTrades();
  assert.ok(trades.length >= 10);
  const inv = createStarterInventory(false);
  addItemToInventory(inv, BlockId.Coal, 8);
  const sellCoal = trades.find((t) => t.id === 'sell_coal')!;
  assert.equal(canExecuteTrade(inv, sellCoal, false), true);
  assert.equal(executeTrade(inv, sellCoal, false).ok, true);
  assert.equal(countItemInInventory(inv, BlockId.Emerald), 1);

  // 7. Graphics Quality presets scale cleanly from Low to Ultra
  assert.ok(GRAPHICS_PRESETS.low.renderDistance < GRAPHICS_PRESETS.ultra.renderDistance);
  assert.equal(GRAPHICS_PRESETS.low.shadows, false);
  assert.equal(GRAPHICS_PRESETS.ultra.shadows, true);
  assert.equal(getGraphicsPresetConfig('high').label, 'High');

  // 8. New mobs (villager, blaze, wither_boss) loot & animations
  assert.equal(isMobLootKind('villager'), true);
  assert.equal(isMobLootKind('blaze'), true);
  assert.equal(isMobLootKind('wither_boss'), true);
  assert.ok(rollMobLoot('blaze', () => 0.1).some((d) => d.id === BlockId.BlazeRod));
  assert.ok(rollMobLoot('wither_boss', () => 0.1).some((d) => d.id === BlockId.NetherStar));
  for (const kind of ['villager', 'blaze', 'wither_boss'] as const) {
    const st = createMobAnimState(0, () => 0.5);
    const pose = stepMobAnimation(
      st,
      kind,
      { horizSpeed: 1.4, targetYaw: 0.2, distToPlayer: 5, angleToPlayer: 0.1, telegraphTimer: 0 },
      0.08,
      () => 0.5,
    );
    assert.ok(Number.isFinite(pose.bodyBobY) && Number.isFinite(pose.visualYaw));
  }
});

test('Pack 3: Beacon pyramid tiers & sky access, Anvil repair/merge/rename, Campfire cooking & dual-hand dynamic light', () => {
  // 1. Beacon pyramid tiers (0..4), sky access, radius, and effect unlocks
  assert.equal(isBeaconBaseBlock(BlockId.IronBlock), true);
  assert.equal(isBeaconBaseBlock(BlockId.GoldBlock), true);
  assert.equal(isBeaconBaseBlock(BlockId.DiamondBlock), true);
  assert.equal(isBeaconBaseBlock(BlockId.EmeraldBlock), true);
  assert.equal(isBeaconBaseBlock(BlockId.Stone), false);

  const bWorld = new VoxelWorld('beacon-test', 'overworld');
  const ch = bWorld.getChunk(0, 0);
  ch.blocks.fill(BlockId.Air);
  const bx = 8;
  const by = 20;
  const bz = 8;
  bWorld.setBlock(bx, by, bz, BlockId.Beacon);
  const getB = (x: number, y: number, z: number) => bWorld.getBlock(x, y, z);

  assert.equal(hasBeaconSkyAccess(getB, bx, by, bz), true);
  assert.equal(computeBeaconPyramidTier(getB, bx, by, bz), 0);

  // Place single iron block directly beneath -> Tier 1
  bWorld.setBlock(bx, by - 1, bz, BlockId.IronBlock);
  assert.equal(computeBeaconPyramidTier(getB, bx, by, bz), 1);
  assert.equal(getBeaconRadius(1), 26);
  assert.equal(isBeaconEffectUnlocked('speed', 1), true);
  assert.equal(isBeaconEffectUnlocked('jump_boost', 1), false);

  // Full 3x3 layer at y - 1 -> Tier 2
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      bWorld.setBlock(bx + dx, by - 1, bz + dz, BlockId.GoldBlock);
    }
  }
  assert.equal(computeBeaconPyramidTier(getB, bx, by, bz), 2);
  assert.equal(isBeaconEffectUnlocked('jump_boost', 2), true);
  assert.equal(isBeaconEffectUnlocked('regeneration', 2), false);

  // Full 5x5 layer at y - 2 -> Tier 3 (unlocks Regeneration)
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      bWorld.setBlock(bx + dx, by - 2, bz + dz, BlockId.DiamondBlock);
    }
  }
  assert.equal(computeBeaconPyramidTier(getB, bx, by, bz), 3);
  assert.equal(isBeaconEffectUnlocked('regeneration', 3), true);

  // Glass above keeps sky access open; Stone above blocks sky access
  bWorld.setBlock(bx, by + 4, bz, BlockId.Glass);
  assert.equal(hasBeaconSkyAccess(getB, bx, by, bz), true);
  bWorld.setBlock(bx, by + 5, bz, BlockId.Stone);
  assert.equal(hasBeaconSkyAccess(getB, bx, by, bz), false);

  // 2. Anvil repair with material, identical-item enchant merge (I+I -> II, capped IV), and custom rename
  assert.equal(getRepairMaterial(BlockId.DiamondSword), BlockId.Diamond);
  assert.equal(getRepairMaterial(BlockId.IronPickaxe), BlockId.IronIngot);

  const wornSword = { id: BlockId.IronSword, count: 1, durability: 20 };
  const repairPrev = computeAnvilPreview(wornSword, { id: BlockId.IronIngot, count: 3 }, '');
  assert.equal(repairPrev.valid, true);
  assert.ok((repairPrev.result?.durability ?? 0) > 20);
  assert.ok(repairPrev.consumeSecondaryCount >= 1);

  const swordA = { id: BlockId.DiamondSword, count: 1, durability: 100, enchants: { sharpness: 2 } };
  const swordB = { id: BlockId.DiamondSword, count: 1, durability: 100, enchants: { sharpness: 2, unbreaking: 1 } };
  const mergePrev = computeAnvilPreview(swordA, swordB, 'Excalibur');
  assert.equal(mergePrev.valid, true);
  assert.equal(mergePrev.result?.enchants?.sharpness, 3);
  assert.equal(mergePrev.result?.enchants?.unbreaking, 1);
  assert.equal(mergePrev.result?.customName, 'Excalibur');
  assert.equal(getDisplayItemName(mergePrev.result), 'Excalibur');

  // Cap enchant upgrade at IV
  const maxA = { id: BlockId.DiamondPickaxe, count: 1, enchants: { efficiency: 4 } };
  const maxB = { id: BlockId.DiamondPickaxe, count: 1, enchants: { efficiency: 4 } };
  const capped = computeAnvilPreview(maxA, maxB, 'World Breaker');
  assert.equal(capped.valid, true);
  assert.equal(capped.result?.enchants?.efficiency, 4);

  // 3. Campfire cooking & dual-hand dynamic light strength
  assert.equal(getCampfireCookResult(BlockId.RawBeef), BlockId.CookedBeef);
  assert.equal(getCampfireCookResult(BlockId.RawFish), BlockId.CookedFish);
  assert.equal(getCampfireCookResult(BlockId.Stone), null);
  assert.ok(getDynamicHeldLightStrength(BlockId.Torch) > 0.7);
  assert.equal(getDynamicHeldLightStrength(BlockId.Lantern), 1.0);
  assert.equal(getDynamicHeldLightStrength(BlockId.Cobblestone), 0);

  // 4. Crafting recipes for Beacon, Campfire, Anvil, Rail, PoweredRail, Minecart, Spyglass, Jukebox
  const anvilRecipe = findMatchingRecipe(
    [
      BlockId.IronBlock, BlockId.IronBlock, BlockId.IronBlock,
      null, BlockId.IronIngot, null,
      BlockId.IronIngot, BlockId.IronIngot, BlockId.IronIngot,
    ],
    3,
  );
  assert.equal(anvilRecipe?.output.id, BlockId.Anvil);

  const beaconRecipe = findMatchingRecipe(
    [
      BlockId.Glass, BlockId.Glass, BlockId.Glass,
      BlockId.Glass, BlockId.NetherStar, BlockId.Glass,
      BlockId.Obsidian, BlockId.Obsidian, BlockId.Obsidian,
    ],
    3,
  );
  assert.equal(beaconRecipe?.output.id, BlockId.Beacon);
});

test('Pack 5 & 6: Rails topology & Minecart physics, Major Dungeons, Horses, Spyglass & Jukebox music discs', () => {
  // 1. Rail straight / curve / slope topology & Minecart track physics
  assert.equal(isRailBlock(BlockId.Rail), true);
  assert.equal(isRailBlock(BlockId.PoweredRail), true);
  assert.equal(isRailBlock(BlockId.Stone), false);

  const rWorld = new VoxelWorld('rail-test', 'overworld');
  const ch = rWorld.getChunk(0, 0);
  ch.blocks.fill(BlockId.Air);
  for (let x = 2; x <= 10; x++) {
    rWorld.setBlock(x, 10, 5, BlockId.Stone);
    rWorld.setBlock(x, 11, 5, x === 5 ? BlockId.PoweredRail : BlockId.Rail);
  }
  rWorld.setBlock(10, 10, 4, BlockId.Stone);
  rWorld.setBlock(10, 11, 4, BlockId.Rail); // curve_nw at (10,11,5)? connects W (9,11,5) and N (10,11,4) -> curve_nw
  rWorld.setBlock(11, 11, 5, BlockId.Stone);
  rWorld.setBlock(11, 12, 5, BlockId.Rail); // slope_e at (10,11,5) if east is up

  const getR = (x: number, y: number, z: number) => rWorld.getBlock(x, y, z);
  assert.equal(computeRailTopology(getR, 5, 11, 5), 'ew');
  assert.equal(computeRailTopology(getR, 10, 11, 5), 'slope_e');
  rWorld.setBlock(11, 12, 5, BlockId.Air);
  assert.equal(computeRailTopology(getR, 10, 11, 5), 'curve_nw');

  // Minecart accelerates cleanly on PoweredRail
  const cart = { x: 5.5, y: 11.08, z: 5.5, vx: 1.5, vz: 0, yaw: 0 };
  const step1 = stepMinecartOnRails(cart, getR, 1, -Math.PI / 2, 0.05);
  assert.equal(step1.onRail, true);
  assert.equal(step1.onPoweredRail, true);
  assert.ok(step1.speed > 1.5, 'PoweredRail boosts Minecart speed');

  // Custom 3D geometry builds cleanly for Beacon, Campfire, Anvil, Rail, PoweredRail, PressurePlate
  rWorld.setBlock(3, 20, 3, BlockId.Beacon);
  rWorld.setBlock(4, 20, 3, BlockId.Campfire);
  rWorld.setBlock(5, 20, 3, BlockId.Anvil);
  rWorld.setBlock(6, 20, 3, BlockId.PressurePlate);
  const built = buildChunkGeometry(rWorld, 0, 0);
  assert.ok(built.opaque && built.opaque.getAttribute('position').count > 0);

  // 2. Major Dungeons exist deterministically in Overworld chunks:
  //    Desert Pyramid at (2, 2), Abandoned Mineshaft at (0, 1), Lush Caves at (-1, 1)
  const ow = new VoxelWorld('BLOCKCRAFT-42', 'overworld');
  const pyrChunk = ow.getChunk(2, 2);
  let hasChiseled = false;
  let hasPlate = false;
  let hasTnt = false;
  let chestCount = 0;
  for (let i = 0; i < pyrChunk.blocks.length; i++) {
    const id = pyrChunk.blocks[i] as BlockId;
    if (id === BlockId.ChiseledSandstone) hasChiseled = true;
    if (id === BlockId.PressurePlate) hasPlate = true;
    if (id === BlockId.TNT) hasTnt = true;
    if (id === BlockId.Chest) chestCount++;
  }
  assert.equal(hasChiseled, true, 'Desert Pyramid uses Chiseled Sandstone');
  assert.equal(hasPlate, true, 'Desert Pyramid contains Stone Pressure Plate trap');
  assert.equal(hasTnt, true, 'Desert Pyramid hides TNT trap beneath treasure chamber');
  assert.ok(chestCount >= 4, `Desert Pyramid includes 4 treasure chests, found ${chestCount}`);

  const mineChunk = ow.getChunk(0, 1);
  let hasMineRail = false;
  let hasCobweb = false;
  for (let i = 0; i < mineChunk.blocks.length; i++) {
    const id = mineChunk.blocks[i] as BlockId;
    if (id === BlockId.Rail || id === BlockId.PoweredRail) hasMineRail = true;
    if (id === BlockId.Cobweb) hasCobweb = true;
  }
  assert.equal(hasMineRail, true, 'Abandoned Mineshaft includes Rails');
  assert.equal(hasCobweb, true, 'Abandoned Mineshaft includes Cobwebs');

  const lushChunk = ow.getChunk(-1, 1);
  let hasMoss = false;
  let hasGlowVines = false;
  for (let i = 0; i < lushChunk.blocks.length; i++) {
    const id = lushChunk.blocks[i] as BlockId;
    if (id === BlockId.MossBlock) hasMoss = true;
    if (id === BlockId.GlowVines) hasGlowVines = true;
  }
  assert.equal(hasMoss, true, 'Lush Cave generates Moss carpets');
  assert.equal(hasGlowVines, true, 'Lush Cave generates bioluminescent Glow Vines');

  // 3. Horses, Spyglass & Jukebox Music Discs
  assert.equal(isMobLootKind('horse'), true);
  assert.ok(rollMobLoot('horse', () => 0.1).some((d) => d.id === BlockId.Leather));
  const horseSt = createMobAnimState(0, () => 0.5);
  const horsePose = stepMobAnimation(
    horseSt,
    'horse',
    { horizSpeed: 6.5, targetYaw: 0.3, distToPlayer: 2, angleToPlayer: 0, telegraphTimer: 0 },
    0.05,
    () => 0.5,
  );
  assert.ok(
    Number.isFinite(horsePose.bodyBobY) &&
      horsePose.legAngles.length === 4 &&
      horsePose.legAngles.every((a) => Number.isFinite(a)),
  );
  assert.ok(computeHorseJumpVelocity(1) > computeHorseJumpVelocity(0));

  assert.equal(isMusicDisc(BlockId.DiscCat), true);
  assert.equal(isMusicDisc(BlockId.DiscPigstep), true);
  assert.equal(isMusicDisc(BlockId.Apple), false);
  assert.equal(getMusicDiscInfo(BlockId.DiscStal)?.title, 'Midnight Lounge');

  const spyglassRecipe = findMatchingRecipe(
    [
      null, BlockId.Glass, null,
      null, BlockId.GoldIngot, null,
      null, BlockId.GoldIngot, null,
    ],
    3,
  );
  assert.equal(spyglassRecipe?.output.id, BlockId.Spyglass);
});

test('Pack 4: Fluid Simulation (waterfalls, spreading, cobblestone generator, flow currents) and Redstone Engineering (dust, buttons, plates, pistons)', () => {
  // Lightweight flat voxel sandbox for deterministic fluid & redstone tests
  const grid = new Map<string, BlockId>();
  const k = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const sandbox = {
    dimension: 'overworld' as const,
    getBlock(x: number, y: number, z: number): BlockId {
      if (y <= 10) return BlockId.Stone;
      return grid.get(k(x, y, z)) ?? BlockId.Air;
    },
    setBlock(x: number, y: number, z: number, id: BlockId): boolean {
      if (id === BlockId.Air) grid.delete(k(x, y, z));
      else grid.set(k(x, y, z), id);
      return true;
    },
  };

  // 1. Waterfall cascading down a cliff & spreading across flat terrain
  const fluids = new FluidSimulation();
  sandbox.setBlock(0, 14, 0, BlockId.Stone); // Cliff ledge
  fluids.placeSource(sandbox, 0, 15, 0, BlockId.Water);
  for (let step = 0; step < 12; step++) {
    fluids.stepWater(sandbox, 128);
  }
  // Water spreads horizontally across ledge and cascades down to floor y = 11
  assert.equal(sandbox.getBlock(1, 15, 0), BlockId.Water);
  assert.equal(sandbox.getBlock(1, 12, 0), BlockId.Water);
  assert.equal(fluids.getLevel(sandbox, 1, 12, 0), FLUID_FALLING_LEVEL);
  assert.equal(sandbox.getBlock(1, 11, 0), BlockId.Water);

  // Flow current pushes player downstream along horizontal gradient!
  const flowVec = fluids.computeFlowVector(sandbox, 1.5, 11.2, 0.5);
  assert.ok(Math.hypot(flowVec.vx, flowVec.vz) > 0.1 || flowVec.vy < 0, 'Flowing waterfall emits directional current');

  // Player physics drifts with water current when not flying
  const player = createInitialPlayerState(1.5, 11.2, 0.5, 0);
  stepPlayerPhysics(
    player,
    {
      forward: 0,
      strafe: 0,
      jumpHeld: false,
      jumpJustPressed: false,
      sprint: false,
      sneak: false,
      creative: false,
      fluidCurrent: { vx: 2.5, vy: 0, vz: 0 },
    },
    0.05,
    (bx, by, bz) => sandbox.getBlock(bx, by, bz),
  );
  assert.ok(player.x > 1.5, 'Water current physically carries the player downstream');

  // 2. Automatic Cobblestone Generator: Water + channel + Lava -> Cobblestone!
  grid.clear();
  fluids.clear();
  // Build stone trough along X=0..4 at Y=11 (walls at Z=-1 and Z=1, hole under X=1 so water dips down!)
  for (let x = -1; x <= 5; x++) {
    sandbox.setBlock(x, 11, -1, BlockId.Stone);
    sandbox.setBlock(x, 11, 1, BlockId.Stone);
  }
  sandbox.setBlock(-1, 11, 0, BlockId.Stone);
  sandbox.setBlock(5, 11, 0, BlockId.Stone);
  fluids.placeSource(sandbox, 0, 11, 0, BlockId.Water);
  fluids.placeSource(sandbox, 4, 11, 0, BlockId.Lava);
  let forgedCobble = false;
  for (let step = 0; step < 12; step++) {
    const rw = fluids.stepWater(sandbox, 64);
    const rl = fluids.stepLava(sandbox, 64);
    if (
      rw.reactions.some((r) => r.result === BlockId.Cobblestone) ||
      rl.reactions.some((r) => r.result === BlockId.Cobblestone)
    ) {
      forgedCobble = true;
    }
  }
  assert.equal(forgedCobble, true, 'Flowing Water meeting flowing Lava automatically forges Cobblestone');

  // 3. Infinite Water Source (2 horizontal sources form a 3rd source between them!)
  grid.clear();
  fluids.clear();
  fluids.placeSource(sandbox, 10, 11, 10, BlockId.Water);
  fluids.placeSource(sandbox, 12, 11, 10, BlockId.Water);
  for (let step = 0; step < 5; step++) fluids.stepWater(sandbox, 64);
  assert.equal(fluids.getLevel(sandbox, 11, 11, 10), WATER_SOURCE_LEVEL, 'Two adjacent Water sources create an infinite Water source');

  // 4. Redstone Engineering: Dust signal propagation, Stone Button pulse, Pressure Plate, Lamp, Door, Piston & Sticky Piston!
  grid.clear();
  const rs = new RedstoneEngine();
  assert.equal(facingFromLook(0, -0.9, 0), 'up');
  assert.equal(facingFromLook(1, 0, 0), 'west');

  // Wire: StoneButton at (0,11,0) -> RedstoneDust at (1..4,11,0) -> RedstoneLampOff at (5,11,0) & DoorClosed at (4,11,1)
  sandbox.setBlock(0, 11, 0, BlockId.StoneButton);
  for (let x = 1; x <= 4; x++) sandbox.setBlock(x, 11, 0, BlockId.RedstoneDust);
  sandbox.setBlock(5, 11, 0, BlockId.RedstoneLampOff);
  sandbox.setBlock(4, 11, 1, BlockId.DoorClosed);

  const btnRes = rs.pressButton(sandbox, 0, 11, 0, 1.0);
  assert.equal(sandbox.getBlock(0, 11, 0), BlockId.StoneButtonPressed);
  assert.equal(rs.getPower(1, 11, 0), 15);
  assert.equal(rs.getPower(4, 11, 0), 12);
  assert.equal(sandbox.getBlock(5, 11, 0), BlockId.RedstoneLampOn, 'Redstone dust powers distant Redstone Lamp');
  assert.equal(sandbox.getBlock(4, 11, 1), BlockId.DoorOpen, 'Redstone dust opens adjacent Door');
  assert.equal(btnRes.lampToggled, true);

  // After 1.1s, button releases and turns Lamp & Door back off
  rs.stepTimers(sandbox, 1.1);
  assert.equal(sandbox.getBlock(0, 11, 0), BlockId.StoneButton);
  assert.equal(sandbox.getBlock(5, 11, 0), BlockId.RedstoneLampOff);
  assert.equal(sandbox.getBlock(4, 11, 1), BlockId.DoorClosed);

  // Sticky Piston push & pull via Pressure Plate!
  sandbox.setBlock(10, 11, 0, BlockId.PressurePlate);
  sandbox.setBlock(11, 11, 0, BlockId.StickyPiston);
  rs.registerPiston(11, 11, 0, 'east');
  sandbox.setBlock(12, 11, 0, BlockId.DiamondBlock);

  // Step onto pressure plate -> Sticky Piston extends and pushes DiamondBlock to x=13!
  const plateOn = rs.updatePressurePlates(sandbox, [{ x: 10.5, y: 11.0, z: 0.5 }]);
  assert.equal(sandbox.getBlock(10, 11, 0), BlockId.PressurePlatePressed);
  assert.equal(sandbox.getBlock(12, 11, 0), BlockId.PistonHead);
  assert.equal(sandbox.getBlock(13, 11, 0), BlockId.DiamondBlock, 'Sticky Piston pushes DiamondBlock forward');
  assert.equal(plateOn.pistonEvents.length, 1);
  assert.equal(plateOn.pistonEvents[0].extended, true);

  // Step off pressure plate -> Sticky Piston retracts and pulls DiamondBlock back to x=12!
  const plateOff = rs.updatePressurePlates(sandbox, [{ x: 20, y: 11, z: 20 }]);
  assert.equal(sandbox.getBlock(10, 11, 0), BlockId.PressurePlate);
  assert.equal(sandbox.getBlock(12, 11, 0), BlockId.DiamondBlock, 'Sticky Piston pulls attached DiamondBlock back');
  assert.equal(sandbox.getBlock(13, 11, 0), BlockId.Air);
  assert.equal(plateOff.pistonEvents[0].extended, false);

  // Immovable Obsidian blocks Piston extension
  sandbox.setBlock(12, 11, 0, BlockId.Obsidian);
  rs.updatePressurePlates(sandbox, [{ x: 10.5, y: 11.0, z: 0.5 }]);
  assert.equal(sandbox.getBlock(12, 11, 0), BlockId.Obsidian, 'Piston cannot push immovable Obsidian');
  assert.equal(rs.isPistonExtended(11, 11, 0), false);

  // Piston & Sticky Piston crafting recipes
  const pistonRecipe = findMatchingRecipe(
    [
      BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks,
      BlockId.Cobblestone, BlockId.IronIngot, BlockId.Cobblestone,
      BlockId.Cobblestone, BlockId.RedstoneDust, BlockId.Cobblestone,
    ],
    3,
  );
  assert.equal(pistonRecipe?.output.id, BlockId.Piston);
  const stickyRecipe = findMatchingRecipe([BlockId.Slimeball, null, BlockId.Piston, null], 2);
  assert.equal(stickyRecipe?.output.id, BlockId.StickyPiston);
});

test('Pack 2: The End dimension (Stronghold Portal, Floating Island & Spires, Enderman Gaze, Ender Dragon & Crystals, Elytra & Fireworks)', () => {
  // 1. Eye of Ender, Firework Rocket & Purpur Block crafting recipes
  const eyeRecipe = findMatchingRecipe([BlockId.EnderPearl, BlockId.BlazeRod, null, null], 2);
  assert.equal(eyeRecipe?.output.id, BlockId.EyeOfEnder);
  assert.equal(eyeRecipe?.output.count, 2);

  const rocketRecipe = findMatchingRecipe([BlockId.Gunpowder, BlockId.Feather, null, null], 2);
  assert.equal(rocketRecipe?.output.id, BlockId.FireworkRocket);
  assert.ok((rocketRecipe?.output.count ?? 0) >= 3);

  const purpurRecipe = findMatchingRecipe(
    [BlockId.EndStone, BlockId.EndStone, BlockId.EndStone, BlockId.EndStone],
    2,
  );
  assert.equal(purpurRecipe?.output.id, BlockId.PurpurBlock);

  // 2. Elytra equips in the chestplate slot and toggles isWearingElytra
  let loadout = createEmptyArmorLoadout();
  assert.equal(isWearingElytra(loadout), false);
  const eq = equipArmorPiece(loadout, BlockId.Elytra);
  assert.ok(eq);
  assert.equal(eq.slot, 'chestplate');
  loadout = eq.nextLoadout;
  assert.equal(isWearingElytra(loadout), true);

  // 3. Overworld Stronghold End Portal Sanctuary & completing the 12-frame ring lights the 3x3 End Portal!
  const ow = new VoxelWorld('pack2-stronghold', 'overworld');
  ow.getChunk(2, 1);
  // Find the Stronghold End Portal Frame Y level around (STRONGHOLD_PORTAL_X, STRONGHOLD_PORTAL_Z)
  let portalY = -1;
  for (let y = 10; y < 50; y++) {
    if (ow.getBlock(STRONGHOLD_PORTAL_X, y, STRONGHOLD_PORTAL_Z + 2) === BlockId.EndPortalFrame) {
      portalY = y;
      break;
    }
  }
  assert.ok(portalY > 10, 'Overworld Stronghold generates an End Portal Frame ring');
  // Fill the 3 open front frames with Eyes of Ender -> 3rd Eye lights the 3x3 EndPortal!
  const r1 = placeEyeInPortalFrame(ow, STRONGHOLD_PORTAL_X - 1, portalY, STRONGHOLD_PORTAL_Z + 2);
  assert.equal(r1.slotted, true);
  assert.equal(r1.portalActivated, false);
  const r2 = placeEyeInPortalFrame(ow, STRONGHOLD_PORTAL_X, portalY, STRONGHOLD_PORTAL_Z + 2);
  assert.equal(r2.slotted, true);
  assert.equal(r2.portalActivated, false);
  const r3 = placeEyeInPortalFrame(ow, STRONGHOLD_PORTAL_X + 1, portalY, STRONGHOLD_PORTAL_Z + 2);
  assert.equal(r3.slotted, true);
  assert.equal(r3.portalActivated, true, 'Slotting the 12th Eye of Ender activates the 3x3 End Portal');
  assert.equal(ow.getBlock(STRONGHOLD_PORTAL_X, portalY, STRONGHOLD_PORTAL_Z), BlockId.EndPortal);

  // 4. The End floating End Stone island, Obsidian arrival platform, Bedrock Exit Fountain & 6 Obsidian Pillars
  const endWorld = new VoxelWorld('pack2-end', 'end');
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      endWorld.getChunk(dx, dz);
    }
  }
  assert.equal(endWorld.getBiomeAt(0, 0), 'The End');
  assert.equal(endWorld.getBlock(0, END_ISLAND_BASE_Y, END_ARRIVAL_Z), BlockId.Obsidian, 'Safe Obsidian arrival deck');
  assert.equal(endWorld.getBlock(0, END_ISLAND_BASE_Y + 2, 0), BlockId.Bedrock, 'Central Bedrock Exit Fountain spine');
  assert.equal(endWorld.getBlock(8, END_ISLAND_BASE_Y, 8), BlockId.EndStone, 'Floating End Stone island terrain');
  const pillars = computeEndPillarPositions(END_ISLAND_BASE_Y);
  assert.equal(pillars.length, 6);
  for (const p of pillars) {
    assert.equal(endWorld.getBlock(p.x, p.topY + 1, p.z), BlockId.Bedrock, 'Obsidian spire topped with Bedrock pedestal');
    assert.equal(endWorld.getBlock(p.x, p.topY, p.z), BlockId.Obsidian, 'Obsidian spire shaft');
  }

  // 5. Enderman eye-contact gaze aggro triggers when looking directly at Enderman's eyes, ignores looking away
  assert.equal(
    isPlayerLookingAtEnderman(0, 26.6, 10, 0, 0, -1, 0, 24.2, 0),
    true,
    'Direct gaze at Enderman eyes provokes aggro',
  );
  assert.equal(
    isPlayerLookingAtEnderman(0, 26.6, 10, 1, 0, 0, 0, 24.2, 0),
    false,
    'Looking away does not provoke Enderman',
  );
  assert.equal(isMobLootKind('enderman'), true);
  assert.ok(rollMobLoot('enderman', () => 0.1).some((d) => d.id === BlockId.EnderPearl));

  // 6. Ender Dragon boss AI: End Crystals heal via beam, destroying crystal deals feedback damage, slaying opens Return Portal & Dragon Egg
  const dragon = createInitialEndDragonState(END_ISLAND_BASE_Y);
  assert.equal(dragon.hp, END_DRAGON_MAX_HP);
  assert.equal(dragon.crystals.length, 6);

  // Damage dragon, then verify nearby End Crystal heals it over time
  damageEnderDragon(dragon, 40);
  const hpAfterHit = dragon.hp;
  assert.equal(hpAfterHit, END_DRAGON_MAX_HP - 40);
  let healed = false;
  for (let i = 0; i < 40; i++) {
    stepEnderDragonState(dragon, 0.1, 0, END_ISLAND_BASE_Y + 1, 15, END_ISLAND_BASE_Y);
    if (dragon.hp > hpAfterHit) {
      healed = true;
      break;
    }
  }
  assert.equal(healed, true, 'Alive End Crystal heals wounded Ender Dragon via purple beam');
  assert.ok(dragon.healingCrystalId !== null);

  // Destroying the active healing crystal deals 10 HP feedback shock to the Dragon!
  const activeCrystalId = dragon.healingCrystalId!;
  const hpBeforeShock = dragon.hp;
  const shatter = destroyEndCrystal(dragon, activeCrystalId);
  assert.equal(shatter.destroyed, true);
  assert.equal(shatter.feedbackDamage, 10);
  assert.ok(dragon.hp <= hpBeforeShock - 10 + 1e-6);

  // Slay the Dragon -> transitions to dying -> dead -> defeatedJustNow triggers Return Portal & Dragon Egg!
  damageEnderDragon(dragon, 500);
  assert.equal(dragon.phase, 'dying');
  let defeatedEvent = false;
  for (let i = 0; i < 50; i++) {
    const step = stepEnderDragonState(dragon, 0.1, 0, END_ISLAND_BASE_Y + 1, 15, END_ISLAND_BASE_Y);
    if (step.defeatedJustNow) defeatedEvent = true;
  }
  assert.equal(defeatedEvent, true);
  assert.equal(dragon.phase, 'dead');
  activateEndReturnPortal(endWorld, END_ISLAND_BASE_Y);
  assert.equal(endWorld.getBlock(1, END_ISLAND_BASE_Y + 1, 1), BlockId.EndPortal, 'Return End Portal lights in fountain');
  assert.equal(endWorld.getBlock(0, END_ISLAND_BASE_Y + 4, 0), BlockId.DragonEgg, 'Dragon Egg trophy spawns atop fountain');

  // 7. Elytra aerodynamic gliding + Firework Rocket propulsion
  const glider = createInitialPlayerState(0, 48, 0, 0);
  glider.onGround = false;
  glider.vy = -4;
  // Pressing jump in mid-air while wearing Elytra deploys wings!
  stepPlayerPhysics(
    glider,
    {
      forward: 1,
      strafe: 0,
      jumpHeld: true,
      jumpJustPressed: true,
      sprint: false,
      sneak: false,
      creative: false,
      wearingElytra: true,
    },
    0.05,
    () => BlockId.Air,
  );
  assert.equal(glider.gliding, true, 'Mid-air jump while wearing Elytra engages gliding');
  const preGlideSpeed = Math.hypot(glider.vx, glider.vz);
  const glided = stepElytraGlide({ vx: glider.vx, vy: -6, vz: glider.vz }, 0, -0.3, 0.1);
  assert.ok(Math.hypot(glided.vx, glided.vz) > preGlideSpeed, 'Elytra converts descent into forward glide speed');

  const boosted = applyFireworkBoost(glided, 0, 0.25);
  assert.ok(Math.hypot(boosted.vx, boosted.vy, boosted.vz) >= 18, 'Firework Rocket boosts Elytra into high-speed flight');
  assert.equal(computeFireworkBurstColors(42).length, 3);
});

test('BSL Shaderpack mode calibrates bloom, dawn/sunset god rays, underwater caustics, and living biome atmosphere particles', () => {
  // 1. Disabled shaderpack cleanly zeroes bloom, god rays, and caustics
  const disabled = computeShaderPackParams({
    enabled: false,
    quality: 'high',
    dimension: 'overworld',
    daylight: 0.5,
    twilight: 0.9,
    weatherBlend: 0,
    underwater: false,
  });
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.bloomStrength, 0);
  assert.equal(disabled.godRaysBaseStrength, 0);
  assert.equal(disabled.causticsIntensity, 0);

  // 2. Dawn/Sunset maximizes volumetric God Rays compared to noon & rain; Night boosts selective emissive bloom
  const sunset = computeShaderPackParams({
    enabled: true,
    quality: 'high',
    dimension: 'overworld',
    daylight: 0.42,
    twilight: 0.95,
    weatherBlend: 0,
    underwater: false,
  });
  const noon = computeShaderPackParams({
    enabled: true,
    quality: 'high',
    dimension: 'overworld',
    daylight: 1.0,
    twilight: 0.0,
    weatherBlend: 0,
    underwater: false,
  });
  const storm = computeShaderPackParams({
    enabled: true,
    quality: 'high',
    dimension: 'overworld',
    daylight: 0.42,
    twilight: 0.95,
    weatherBlend: 1.0,
    underwater: false,
  });
  const night = computeShaderPackParams({
    enabled: true,
    quality: 'high',
    dimension: 'overworld',
    daylight: 0.0,
    twilight: 0.0,
    weatherBlend: 0,
    underwater: false,
  });
  assert.ok(sunset.godRaysBaseStrength > noon.godRaysBaseStrength * 2, 'God rays peak strongly at dawn/sunset');
  assert.ok(sunset.godRaysBaseStrength > storm.godRaysBaseStrength * 3, 'Heavy weather dampens god rays');
  assert.ok(night.bloomStrength > noon.bloomStrength, 'Night boosts cozy selective lantern/lava/firefly bloom');
  assert.ok(sunset.sunDiskHdrScale > 2.5, 'Sun disk uses HDR luminance > 2.5 for selective bloom');
  assert.ok(sunset.godRaysColor[0] > sunset.godRaysColor[2], 'Sunset god rays glow warm golden-amber');

  // 3. Underwater boosts caustic projection & activates turquoise grading while suppressing sky god rays
  const underwater = computeShaderPackParams({
    enabled: true,
    quality: 'high',
    dimension: 'overworld',
    daylight: 0.9,
    twilight: 0,
    weatherBlend: 0,
    underwater: true,
  });
  assert.equal(underwater.godRaysBaseStrength, 0);
  assert.equal(underwater.underwaterGrade, 1.0);
  assert.ok(underwater.causticsIntensity > noon.causticsIntensity, 'Diving amplifies underwater caustic visibility');

  // 4. Nether & End suppress caustics & sky god rays while delivering rich emissive bloom
  const nether = computeShaderPackParams({
    enabled: true,
    quality: 'high',
    dimension: 'nether',
    daylight: 0.65,
    twilight: 0,
    weatherBlend: 0,
    underwater: false,
  });
  const theEnd = computeShaderPackParams({
    enabled: true,
    quality: 'high',
    dimension: 'end',
    daylight: 0.72,
    twilight: 0,
    weatherBlend: 0,
    underwater: false,
  });
  assert.equal(nether.causticsIntensity, 0);
  assert.equal(nether.godRaysBaseStrength, 0);
  assert.ok(nether.bloomStrength > 0.5 && nether.emissiveBoost >= 2.0);
  assert.equal(theEnd.causticsIntensity, 0);
  assert.ok(theEnd.bloomStrength > 0.5 && theEnd.emissiveBoost >= 2.0);

  // 5. Directional God Ray alignment responds to camera look vector relative to Sun
  const towardSun = computeGodRayAlignment({ x: 1, y: 0.2, z: 0 }, { x: 1, y: 0.2, z: 0 }, sunset.godRaysBaseStrength);
  const awayFromSun = computeGodRayAlignment({ x: -1, y: 0, z: 0 }, { x: 1, y: 0.2, z: 0 }, sunset.godRaysBaseStrength);
  assert.ok(towardSun.alignment > 0.95 && towardSun.strength > 0.65);
  assert.equal(awayFromSun.strength, 0);

  // 6. Living biome atmosphere selector picks exact particle mood per biome & dimension
  assert.equal(selectBiomeAtmosphere('overworld', 'Oak Forest', 0.1, 0, false), 'fireflies');
  assert.equal(selectBiomeAtmosphere('overworld', 'Swamp', 0.2, 0, false), 'fireflies');
  assert.equal(selectBiomeAtmosphere('overworld', 'Desert', 0.1, 0, false), 'none');
  assert.equal(selectBiomeAtmosphere('overworld', 'Plains', 0.85, 0, false), 'sun_motes');
  assert.equal(selectBiomeAtmosphere('overworld', 'Plains', 0.85, 0.85, false), 'none');
  assert.equal(selectBiomeAtmosphere('overworld', 'Plains', 0.85, 0, true), 'underwater_motes');
  assert.equal(selectBiomeAtmosphere('nether', 'Nether Wastes', 0.65, 0, false), 'nether_ash');
  assert.equal(selectBiomeAtmosphere('end', 'The End', 0.72, 0, false), 'end_spores');

  // 7. Particle simulation wraps around anchor, pulses fireflies, and lifts Nether embers upward
  let seed = 1337;
  const rng = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const pool = createAtmosphereParticlePool(24, 10, 26, -5, rng);
  stepAtmosphereParticles(pool, 0.05, 10, 26, -5, 'fireflies', 0);
  assert.ok(pool.every((p) => p.g > 1.2 && p.alpha > 0), 'Fireflies emit warm HDR glow for bloom');

  const yBefore = pool.map((p) => p.y);
  stepAtmosphereParticles(pool, 0.05, 10, 26, -5, 'nether_ash', 0);
  const risingCount = pool.filter((p, idx) => p.vy > 0 && (p.y > yBefore[idx] || p.y < yBefore[idx] - 10)).length;
  assert.equal(risingCount, pool.length, 'All Nether ash and ember particles drift upward');
  assert.ok(pool.some((p) => p.r > 1.2), 'Nether embers carry HDR brightness for bloom');

  // Moving anchor far away cleanly wraps all particles into the new player volume
  stepAtmosphereParticles(pool, 0.05, 200, 40, -150, 'sun_motes', 0.8);
  for (const p of pool) {
    assert.ok(Math.abs(p.x - 200) <= 15.01, `Particle X wrapped around anchor: ${p.x}`);
    assert.ok(Math.abs(p.z - -150) <= 15.01, `Particle Z wrapped around anchor: ${p.z}`);
  }
});

test('ultra-optimization primitives: 53-bit block keys, ABGR32 packing, SpatialHashGrid2D, TypedMeshBuilder, CooldownLimiter & AdaptivePerformanceController', () => {
  // 1. Lossless 53-bit numeric block key round-trip & collision-freedom across negative, zero, and large coordinates
  const coords: Array<[number, number, number]> = [
    [0, 0, 0],
    [-1, 63, -1],
    [-50000, 32, 49999],
    [123456, 17, -234567],
    [-524288, 0, -524288],
    [524287, 127, 524287],
  ];
  const seenKeys = new Set<number>();
  const unpacked = { x: 0, y: 0, z: 0 };
  for (const [x, y, z] of coords) {
    const k = packBlockKey(x, y, z);
    assert.equal(Number.isSafeInteger(k), true, `Key for (${x},${y},${z}) must be a safe integer`);
    assert.equal(seenKeys.has(k), false, `Key collision at (${x},${y},${z})`);
    seenKeys.add(k);
    unpackBlockKey(k, unpacked);
    assert.deepEqual(unpacked, { x, y, z });
  }

  // 2. Little-endian ABGR32 color encoding matches exact RGBA bytes
  assert.equal(packHexToAbgr32('#112233', 0xff), 0xff332211);
  assert.equal(packHexToAbgr32('ff8040', 0x80), 0x804080ff);

  // 3. SpatialHashGrid2D O(1) broad-phase query & zero-GC bucket pooling
  const grid = new SpatialHashGrid2D<{ id: number; x: number; z: number }>(4);
  const items = [
    { id: 1, x: 1.0, z: 1.0 },
    { id: 2, x: 2.2, z: 1.5 },
    { id: 3, x: -18.5, z: 22.0 },
    { id: 4, x: 3.9, z: 3.9 },
  ];
  for (const it of items) grid.insert(it.x, it.z, it);
  const queryOut: Array<{ id: number; x: number; z: number }> = [];
  grid.queryInto(1.5, 1.5, 2.0, queryOut);
  const foundIds = queryOut.map((q) => q.id).sort((a, b) => a - b);
  assert.deepEqual(foundIds, [1, 2, 4], 'Nearby cells return items 1, 2, 4 and exclude distant item 3');
  assert.ok(grid.bucketCount >= 2);
  grid.clear();
  assert.equal(grid.bucketCount, 0);
  grid.queryInto(1.5, 1.5, 50, queryOut);
  assert.equal(queryOut.length, 0);

  // 4. AdaptivePerformanceController smooths EWMA, clamps tab-switch outliers, scales down under sustained load, and recovers cleanly
  const perf = new AdaptivePerformanceController(16.67, 0.72);
  // Single huge tab-switch spike (> 5000ms) is clamped to 120ms and does NOT immediately drop DPR
  const spike = perf.recordFrame(5000);
  assert.equal(spike.dprScale, 1.0);
  assert.ok(spike.avgFrameMs < 30, 'Single clamped spike must not destabilize EWMA');

  // Sustained heavy load (> 40ms/frame for 60 frames) steps down DPR, particles & chunk budget
  let heavy = spike;
  for (let i = 0; i < 60; i++) heavy = perf.recordFrame(42);
  assert.ok(heavy.dprScale < 1.0 && heavy.dprScale >= 0.72, `Expected DPR step-down under load, got ${heavy.dprScale}`);
  assert.ok(heavy.particleScale < 1.0, `Expected particle step-down under load, got ${heavy.particleScale}`);
  assert.equal(heavy.maxChunksPerFrame, 1, 'Heavy load throttles chunk builds to 1/frame');
  assert.equal(heavy.isHealthy, false);
  const heavyDpr = heavy.dprScale;

  // Sustained smooth frames (12ms for 140 frames) recover DPR, particles & raise chunk budget
  let recovered = heavy;
  for (let i = 0; i < 140; i++) recovered = perf.recordFrame(12);
  assert.ok(recovered.dprScale > heavyDpr, 'Smooth frames recover DPR scale');
  assert.ok(recovered.maxChunksPerFrame >= 3, 'Smooth frames restore high chunk build budget');
  assert.equal(recovered.isHealthy, true);

  // 5. TypedMeshBuilder grows dynamically, resets in O(1), and computes exact analytical AABB & BoundingSphere
  const builder = new TypedMeshBuilder(4, 6);
  builder.ensureVertices(8);
  builder.pushVertex(-2, 0, -3, 0, 1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0);
  builder.pushVertex(6, 4, 5, 0, 1, 0, 1, 0, 0, 0, 1, 1, 1, 1, 1, 0);
  builder.pushVertex(6, 4, -3, 0, 1, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1, 0);
  builder.pushVertex(-2, 0, 5, 0, 1, 0, 0, 1, 0, 0, 1, 1, 1, 1, 1, 0);
  builder.pushQuadIndices(0, false);
  // Push extra vertices beyond initial capacity of 4 to verify dynamic doubling
  builder.pushVertex(0, 10, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0);
  const bounds = builder.computeAnalyticalBounds()!;
  assert.ok(bounds);
  assert.equal(bounds.minX, -2);
  assert.equal(bounds.maxX, 6);
  assert.equal(bounds.minY, 0);
  assert.equal(bounds.maxY, 10);
  assert.equal(bounds.minZ, -3);
  assert.equal(bounds.maxZ, 5);
  assert.equal(bounds.centerX, 2);
  assert.equal(bounds.centerY, 5);
  assert.equal(bounds.centerZ, 1);
  assert.ok(Math.abs(bounds.radius - Math.hypot(4, 5, 4)) < 1e-6);
  builder.reset();
  assert.equal(builder.vertexCount, 0);
  assert.equal(builder.computeAnalyticalBounds(), null);

  // 6. CooldownLimiter throttles rapid triggers cleanly per key
  const limiter = new CooldownLimiter();
  assert.equal(limiter.canTrigger('step', 1000, 80), true);
  assert.equal(limiter.canTrigger('step', 1040, 80), false);
  assert.equal(limiter.canTrigger('mine', 1040, 80), true, 'Separate keys have independent cooldowns');
  assert.equal(limiter.canTrigger('step', 1085, 80), true);
});

test('ultra-optimization parity: flat block LUTs, O(1) chunk heightmap & pruning, zero-GC raycast/tint/light helpers', () => {
  // 1. Flat typed-array block LUTs match ITEMS definitions with 100% parity
  for (const key of Object.keys(ITEMS)) {
    const id = Number(key) as BlockId;
    const def = ITEMS[id];
    if (!def || id < 0 || id >= 256) continue;
    assert.equal(BLOCK_SOLID_LUT[id] === 1, def.solid, `BLOCK_SOLID_LUT mismatch for ${def.name}`);
    assert.equal(isBlockSolid(id), def.solid);
    assert.equal(BLOCK_OPAQUE_LUT[id] === 1, Boolean(def.isBlock && !def.transparent), `BLOCK_OPAQUE_LUT mismatch for ${def.name}`);
    assert.equal(isBlockOpaque(id), Boolean(def.isBlock && !def.transparent));
    assert.equal(BLOCK_EMISSION_LUT[id], def.lightLevel ? Math.min(15, Math.max(0, def.lightLevel)) : 0);
    if (def.faces) {
      assert.equal(BLOCK_TILE_TOP_LUT[id], def.faces.top);
      assert.equal(BLOCK_TILE_BOTTOM_LUT[id], def.faces.bottom);
      assert.equal(BLOCK_TILE_SIDE_LUT[id], def.faces.side);
      assert.equal(BLOCK_TILE_FRONT_LUT[id], def.faces.front ?? def.faces.side);
    }
    assert.ok(BLOCK_MINIMAP_ABGR_LUT[id] > 0, `Minimap ABGR LUT populated for ${def.name}`);
  }
  assert.notEqual(BLOCK_FLAGS_LUT[BlockId.Stone] & BFLAG_FULL_OPAQUE_CUBE, 0);
  assert.equal(BLOCK_FLAGS_LUT[BlockId.Glass] & BFLAG_FULL_OPAQUE_CUBE, 0);
  assert.equal(BLOCK_FLAGS_LUT[BlockId.Water] & BFLAG_FULL_OPAQUE_CUBE, 0);

  // 2. VoxelWorld O(1) heightMap, minimap top-block cache, incremental setBlock updates, and safe chunk pruning
  const world = new VoxelWorld('OPT-WORLD-PARITY');
  world.getChunk(0, 0);
  const beforeTopY = world.findHighestSolidY(4, 4);
  assert.ok(beforeTopY > 0 && beforeTopY < 60);
  const v0 = world.terrainVersion;

  // Placing a high GoldBlock updates O(1) heightMap, minimap cache, and terrainVersion
  world.setBlock(4, 58, 4, BlockId.GoldBlock);
  assert.equal(world.findHighestSolidY(4, 4), 58);
  assert.equal(world.findHighestSolidYIfLoaded(4, 4), 58);
  assert.equal(world.getMinimapTopBlock(4, 4), BlockId.GoldBlock);
  assert.ok(world.terrainVersion > v0);

  // Removing it restores previous surface height
  world.setBlock(4, 58, 4, BlockId.Air);
  assert.equal(world.findHighestSolidY(4, 4), beforeTopY);

  // Load several distant chunks; modify one of them; verify pruneDistantChunks evicts unmodified chunks but preserves player-modified ones
  for (let cx = 6; cx <= 10; cx++) {
    world.getChunk(cx, 0);
  }
  world.setBlock(8 * 16 + 2, 40, 2, BlockId.Bricks); // marks chunk (8, 0) hasPlayerMods = true
  const evicted = world.pruneDistantChunks(0, 0, 2, 2);
  assert.ok(evicted >= 3, `Expected at least 3 distant unmodified chunks evicted, got ${evicted}`);
  assert.ok(world.getChunkIfLoaded(8, 0) !== undefined, 'Player-modified distant chunk must never be evicted');
  assert.equal(world.getChunkIfLoaded(10, 0), undefined, 'Unmodified distant chunk should be evicted cleanly');

  // 3. Zero-GC computeVoxelVertexTintInto & applyBlockLightTintInto match tuple versions bit-for-bit
  const rgbScratch = new Float32Array(3);
  computeVoxelVertexTintInto(rgbScratch, 0.92, 0.72, false, false, 7, -11, true, false);
  const tintTuple = computeVoxelVertexTint(0.92, 0.72, false, false, 7, -11, true, false);
  assert.ok(Math.abs(rgbScratch[0] - tintTuple[0]) < 1e-6);
  assert.ok(Math.abs(rgbScratch[1] - tintTuple[1]) < 1e-6);
  assert.ok(Math.abs(rgbScratch[2] - tintTuple[2]) < 1e-6);

  const lightTuple = applyBlockLightTint(tintTuple[0], tintTuple[1], tintTuple[2], 12);
  applyBlockLightTintInto(rgbScratch, 12);
  assert.ok(Math.abs(rgbScratch[0] - lightTuple[0]) < 1e-6);
  assert.ok(Math.abs(rgbScratch[1] - lightTuple[1]) < 1e-6);
  assert.ok(Math.abs(rgbScratch[2] - lightTuple[2]) < 1e-6);

  // 4. Zero-GC raycastVoxelInto matches raycastVoxel identically and short-circuits outside [0..63]
  const getTestBlock = (x: number, y: number, z: number): BlockId =>
    x === 2 && y === 12 && z === 0 ? BlockId.DiamondBlock : BlockId.Air;
  const hitScratch: VoxelHit = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, blockId: BlockId.Air, distance: 0 };
  const hitOk = raycastVoxelInto(hitScratch, 0.5, 12.5, 0.5, 1, 0, 0, 6, getTestBlock);
  const hitAlloc = raycastVoxel(0.5, 12.5, 0.5, 1, 0, 0, 6, getTestBlock);
  assert.equal(hitOk, true);
  assert.deepEqual(hitScratch, hitAlloc);
  // Looking straight up above y=64 immediately returns false without unnecessary sampling
  let outOfBoundsCalls = 0;
  const missAbove = raycastVoxelInto(hitScratch, 0.5, 66, 0.5, 0, 1, 0, 10, () => {
    outOfBoundsCalls++;
    return BlockId.Stone;
  });
  assert.equal(missAbove, false);
  assert.equal(outOfBoundsCalls, 0);
});

test('ultra-texture LabPBR pipeline: profiles, Worley/ridge tiling, 3x3 Scharr normals, ORM/Material packing, rain wetness & zero-bleed mipmaps', () => {
  // 1. Every tile in TILE has a bounded LabPBR material profile with calibrated shader flags
  const tileValues: number[] = Object.values(TILE);
  assert.ok(tileValues.length >= 100);
  for (const t of tileValues) {
    const p = getTileMaterialProfile(t);
    assert.ok(p.normalStrength >= 0.5 && p.normalStrength <= 4.0, `normalStrength out of range for tile ${t}`);
    assert.ok(p.cavityAoStrength >= 0 && p.cavityAoStrength <= 1.0);
    assert.ok(p.porosity >= 0 && p.porosity <= 1.0);
    assert.ok(p.subsurface >= 0 && p.subsurface <= 1.0);
    assert.ok(
      p.animMode === MAT_ANIM_NONE ||
        p.animMode === MAT_ANIM_LAVA ||
        p.animMode === MAT_ANIM_EMISSIVE_FLICKER ||
        p.animMode === MAT_ANIM_END_PORTAL,
    );
  }
  assert.equal(getTileMaterialProfile(TILE.LAVA).animMode, MAT_ANIM_LAVA);
  assert.equal(getTileMaterialProfile(TILE.END_PORTAL).animMode, MAT_ANIM_END_PORTAL);
  assert.equal(getTileMaterialProfile(TILE.GLOWSTONE).animMode, MAT_ANIM_EMISSIVE_FLICKER);
  assert.ok(getTileMaterialProfile(TILE.OAK_LEAVES).subsurface >= 0.7, 'Leaves have strong backlit SSS');
  assert.ok(getTileMaterialProfile(TILE.CHEST_FRONT).bevelStrength > 0.25, 'Chest gets framed architectural bevel');
  assert.ok(getTileMaterialProfile(TILE.CHISELED_SANDSTONE).bevelStrength > 0.25, 'Chiseled sandstone gets architectural bevel');
  assert.equal(getTileMaterialProfile(TILE.BRICKS).tileWrap, true, 'Bricks wrap seamlessly across faces');

  // 2. Seamless Worley cellular & Ridge noise wrap cleanly across tile period and stay inside [0, 1]
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const w0 = worleyNoise2D(x * 0.5, y * 0.5, 4, 13);
      const wWrapX = worleyNoise2D(x * 0.5 + 4, y * 0.5, 4, 13);
      const wWrapY = worleyNoise2D(x * 0.5, y * 0.5 + 4, 4, 13);
      assert.ok(w0 >= 0 && w0 <= 1);
      assert.ok(Math.abs(w0 - wWrapX) < 1e-6, 'Worley noise must tile seamlessly in X');
      assert.ok(Math.abs(w0 - wWrapY) < 1e-6, 'Worley noise must tile seamlessly in Y');

      const r0 = ridgeNoise2D(x * 0.5, y * 0.5, 4, 29);
      const rWrap = ridgeNoise2D(x * 0.5 + 4, y * 0.5 + 4, 4, 29);
      assert.ok(r0 >= 0 && r0 <= 1);
      assert.ok(Math.abs(r0 - rWrap) < 1e-6, 'Ridge noise must tile seamlessly in X & Y');
    }
  }

  // 3. 3x3 Scharr tangent-space normal math, Cavity AO, Edge Curvature, Micro Color Grading & Roughness Modulation
  assert.deepEqual(computeScharrNormal3x3(128, 128, 128, 128, 128, 128, 128, 128, 2.6), [128, 128, 255]);
  const [nxB, nyB, nzB] = computeScharrNormal3x3(200, 128, 60, 220, 40, 200, 128, 60, 2.8);
  assert.ok(nxB > 170 && Math.abs(nyB - 128) <= 2 && nzB >= 128 && nzB < 255);
  const ux = nxB / 127.5 - 1;
  const uy = nyB / 127.5 - 1;
  const uz = nzB / 127.5 - 1;
  assert.ok(Math.abs(Math.hypot(ux, uy, uz) - 1.0) < 0.03, 'Scharr normal must remain unit-length');

  const cavDeep = computeCavityAO(60, 180, 0.8);
  const cavFlat = computeCavityAO(150, 150, 0.8);
  assert.ok(cavDeep < cavFlat && cavDeep >= 0.45 && cavFlat === 1.0);
  const curveRidge = computeEdgeCurvature(220, 110, 0.5);
  const curveCrevice = computeEdgeCurvature(80, 190, 0.5);
  assert.ok(curveRidge > 0 && curveCrevice < 0);

  const [gr, , gb] = applyMicroColorGrading(120, 120, 120, 0.6, -0.05);
  assert.ok(gb > gr, 'Deep crevices shift subtly cool');
  const [wr, , wb] = applyMicroColorGrading(120, 120, 120, 1.0, 0.12);
  assert.ok(wr > wb, 'Raised convex ridges shift subtly warm');

  const roughRidge = modulateMicroRoughness(0.7, 220, 120, 0.2);
  const roughCrevice = modulateMicroRoughness(0.7, 80, 180, 0.2);
  assert.ok(roughRidge < 0.7 && roughCrevice > 0.7);

  // 4. Dynamic rain surface wetness responds only to overworld rain
  assert.equal(computeSurfaceWetness(0, 'rain', 'overworld'), 0);
  assert.equal(computeSurfaceWetness(1, 'snow', 'overworld'), 0);
  assert.equal(computeSurfaceWetness(1, 'rain', 'nether'), 0);
  assert.equal(computeSurfaceWetness(1, 'rain', 'end'), 0);
  assert.ok(computeSurfaceWetness(1, 'rain', 'overworld') > 0.9);

  // 5. synthesizeTilePbrPass packs ORM (R=CavityAO, G=Roughness, B=Porosity) & Material (R=SSS, G=Anim, B=Metal) cleanly
  const testAtlasPx = ATLAS_PX;
  const pixelTotal = testAtlasPx * testAtlasPx;
  const pxCount = pixelTotal * 4;
  const colorBuf = new Uint8ClampedArray(pxCount);
  const heightVals = new Uint8Array(pixelTotal);
  const bumpBuf = new Uint8ClampedArray(pxCount);
  const normalBuf = new Uint8ClampedArray(pxCount);
  const roughBuf = new Uint8ClampedArray(pxCount);
  const metalBuf = new Uint8ClampedArray(pxCount);
  const emissiveBuf = new Uint8ClampedArray(pxCount);
  heightVals.fill(140);
  for (let i = 0; i < pxCount; i += 4) {
    colorBuf[i] = 140;
    colorBuf[i + 1] = 140;
    colorBuf[i + 2] = 140;
    colorBuf[i + 3] = 255;
    bumpBuf[i] = 140;
    bumpBuf[i + 1] = 140;
    bumpBuf[i + 2] = 140;
    bumpBuf[i + 3] = 255;
    roughBuf[i + 1] = 200;
    roughBuf[i + 3] = 255;
    metalBuf[i + 2] = 180;
    metalBuf[i + 3] = 255;
  }
  const glowCol = TILE.GLOWSTONE % ATLAS_GRID;
  const glowRow = Math.floor(TILE.GLOWSTONE / ATLAS_GRID);
  const glowOx = glowCol * TILE_PX;
  const glowOy = glowRow * TILE_PX;
  // Carve a deep crevice in center of Glowstone tile
  const centerPi = (glowOy + 16) * testAtlasPx + (glowOx + 16);
  const centerIdx = centerPi * 4;
  heightVals[centerPi] = 20;
  bumpBuf[centerIdx] = 20;
  bumpBuf[centerIdx + 1] = 20;
  bumpBuf[centerIdx + 2] = 20;
  // Paint a bright emissive spark right on the right edge of Glowstone tile to verify zero cross-tile halo leak
  const edgeEmissiveIdx = ((glowOy + 16) * testAtlasPx + (glowOx + 31)) * 4;
  emissiveBuf[edgeEmissiveIdx] = 255;
  emissiveBuf[edgeEmissiveIdx + 1] = 160;
  emissiveBuf[edgeEmissiveIdx + 2] = 40;
  emissiveBuf[edgeEmissiveIdx + 3] = 255;

  synthesizeTilePbrPass(
    TILE.GLOWSTONE,
    { colorBuf, heightVals, bumpBuf, normalBuf, roughBuf, metalBuf, emissiveBuf },
    testAtlasPx,
    TILE_PX,
    ATLAS_GRID,
  );
  // Deep crevice has lower ORM.r (Cavity AO) than flat texel
  const flatIdx = ((glowOy + 4) * testAtlasPx + (glowOx + 4)) * 4;
  assert.ok(roughBuf[centerIdx] < roughBuf[flatIdx], 'Carved crevice must bake darker ORM.r cavity AO');
  // Material.g carries MAT_ANIM_EMISSIVE_FLICKER and Material.b preserves metalness
  assert.equal(metalBuf[flatIdx + 1], MAT_ANIM_EMISSIVE_FLICKER);
  assert.equal(metalBuf[flatIdx + 2], 180);
  // Halo illuminates neighbor inside Glowstone tile (30, 16), but NEVER bleeds into adjacent tile (32, 16)!
  const insideNeighborIdx = ((glowOy + 16) * testAtlasPx + (glowOx + 30)) * 4;
  const outsideTileIdx = ((glowOy + 16) * testAtlasPx + (glowOx + 32)) * 4;
  assert.ok(emissiveBuf[insideNeighborIdx] > 0, 'Emissive pre-halo should softly illuminate inside neighbor');
  assert.equal(emissiveBuf[outsideTileIdx], 0, 'Emissive pre-halo must NEVER bleed across tile boundary');

  // 6. Zero-bleed per-tile mipmap pyramid strictly isolates adjacent tiles down to 1 texel/tile
  const mipSrc = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const o = (y * 64 + x) * 4;
      const inTile0 = x < 32 && y < 32;
      const inTile1 = x >= 32 && y < 32;
      if (inTile0) {
        mipSrc[o] = 255;
        mipSrc[o + 1] = 0;
        mipSrc[o + 2] = 0;
        mipSrc[o + 3] = 255;
      } else if (inTile1) {
        mipSrc[o] = 0;
        mipSrc[o + 1] = 0;
        mipSrc[o + 2] = 255;
        mipSrc[o + 3] = 255;
      } else {
        // Cutout foliage checkerboard (50% opaque green, 50% transparent) in bottom-left tile
        const opaque = (x + y) % 2 === 0;
        mipSrc[o] = opaque ? 40 : 0;
        mipSrc[o + 1] = opaque ? 200 : 0;
        mipSrc[o + 2] = opaque ? 40 : 0;
        mipSrc[o + 3] = opaque ? 255 : 0;
      }
    }
  }
  const chain = buildZeroBleedMipChain(mipSrc, 64, 2, 'albedo');
  assert.equal(chain[0].width, 64);
  assert.equal(chain[chain.length - 1].width, 1);
  // Check every level down to 2x2 (1 texel per tile): tile 0 is PURE RED (B=0), tile 1 is PURE BLUE (R=0)
  for (const lvl of chain) {
    if (lvl.width < 2) break;
    const half = lvl.width / 2;
    const t0 = ((half - 1) * lvl.width + (half - 1)) * 4;
    const t1 = ((half - 1) * lvl.width + half) * 4;
    assert.equal(lvl.data[t0], 255, `Mip ${lvl.width}: Tile 0 R must stay 255`);
    assert.equal(lvl.data[t0 + 2], 0, `Mip ${lvl.width}: Tile 0 must have ZERO blue bleed from Tile 1`);
    assert.equal(lvl.data[t1], 0, `Mip ${lvl.width}: Tile 1 must have ZERO red bleed from Tile 0`);
    assert.equal(lvl.data[t1 + 2], 255, `Mip ${lvl.width}: Tile 1 B must stay 255`);
  }
  // Cutout foliage alpha-coverage preservation: 50% opaque checkerboard yields RGB=(40,200,40) (zero dark black halo) and boosted alpha > 128
  const lvl1 = chain[1];
  const leafIdx = ((lvl1.width - 1) * lvl1.width + 0) * 4;
  assert.equal(lvl1.data[leafIdx + 1], 200, 'Alpha-weighted RGB prevents dark halos around cutout leaves');
  assert.ok(lvl1.data[leafIdx + 3] > 130, `Cutout alpha coverage preserved (>130), got ${lvl1.data[leafIdx + 3]}`);

  // Normal mip renormalization maintains unit vector length
  const normMip = downsampleAtlasPerTile(normalBuf, testAtlasPx, ATLAS_GRID, 'normal');
  const halfTile = TILE_PX >> 1;
  const nm0 = ((glowRow * halfTile + 8) * normMip.width + (glowCol * halfTile + 8)) * 4;
  const nmx = normMip.data[nm0] / 127.5 - 1;
  const nmy = normMip.data[nm0 + 1] / 127.5 - 1;
  const nmz = normMip.data[nm0 + 2] / 127.5 - 1;
  assert.ok(Math.abs(Math.hypot(nmx, nmy, nmz) - 1.0) < 0.04, 'Downsampled normal mip must stay unit-length');
});

test('Expansion 1 & 2: Deep Caves (Sculk/Warden acoustic stealth & Sonic Boom), Amethyst/Ancient City worldgen, Conduit Power & Trident Channeling', () => {
  // 1. Sculk vibration stealth: sneaking footsteps are completely silent, sprinting/mining alert Warden
  assert.equal(getVibrationLoudness('step', true), 0);
  assert.ok(getVibrationLoudness('step', false) > 0);
  assert.ok(getVibrationLoudness('mine', false) > getVibrationLoudness('step', false));

  const wardenState = createWardenAcousticState();
  // Sneaking causes zero anger
  const sneakRes = stepWardenAcousticAlert(wardenState, { x: 0, y: 8, z: 0 }, 'step', true, 0.5);
  assert.equal(sneakRes.angerDelta, 0);
  assert.equal(wardenState.anger, 0);
  assert.equal(sneakRes.triggeredWardenSummon, false);

  // Repeated mining/explosions trigger Warden summon once anger >= 80
  stepWardenAcousticAlert(wardenState, { x: 4, y: 8, z: 4 }, 'explosion', false, 0.1);
  assert.equal(wardenState.spawned, false);
  const summonRes = stepWardenAcousticAlert(wardenState, { x: 4, y: 8, z: 4 }, 'explosion', false, 0.1);
  assert.equal(summonRes.triggeredWardenSummon, true);
  assert.equal(wardenState.spawned, true);

  // Sonic Boom pierces armor and has 18-block range cutoff
  assert.equal(computeSonicBoomDamage(20, 0), 0);
  const boomNoArmor = computeSonicBoomDamage(4, 0);
  const boomFullArmor = computeSonicBoomDamage(4, 20);
  assert.ok(boomNoArmor >= 6 && boomFullArmor >= 4 && boomFullArmor < boomNoArmor);

  // 2. Conduit Power requires submerged water + >= 8 Prismarine/SeaLantern ring blocks
  const cWorld = new VoxelWorld('conduit-test', 'overworld');
  const ch = cWorld.getChunk(0, 0);
  ch.blocks.fill(BlockId.Water);
  const getC = (x: number, y: number, z: number) => cWorld.getBlock(x, y, z);
  cWorld.setBlock(8, 20, 8, BlockId.Conduit);
  assert.equal(computeConduitPower(getC, 8, 20, 8).active, false);
  // Build prismarine frame at distance 2 around (8, 20, 8)
  for (let dx = -2; dx <= 2; dx++) {
    cWorld.setBlock(8 + dx, 18, 8, BlockId.Prismarine);
    cWorld.setBlock(8 + dx, 22, 8, BlockId.SeaLantern);
  }
  const activeConduit = computeConduitPower(getC, 8, 20, 8);
  assert.equal(activeConduit.submerged, true);
  assert.ok(activeConduit.frameBlocks >= 10);
  assert.equal(activeConduit.active, true);
  assert.ok(activeConduit.range >= 20);

  // 3. Trident throw velocity & Channeling lightning only in Overworld rain
  const dryThrow = computeTridentThrow(1, 0, 0, false);
  const wetThrow = computeTridentThrow(1, 0, 0, true);
  assert.ok(dryThrow.vx > wetThrow.vx && dryThrow.damage >= 11);
  assert.equal(shouldTriggerChannelingLightning('rain', 'overworld'), true);
  assert.equal(shouldTriggerChannelingLightning('clear', 'overworld'), false);
  assert.equal(shouldTriggerChannelingLightning('rain', 'nether'), false);
  assert.equal(shouldTriggerChannelingLightning('rain', 'end'), false);

  // 4. World generation includes Deepslate at low y, Ancient City Sculk, Sunken Shipwreck & Ocean Monument
  const ow = new VoxelWorld('BLOCKCRAFT-42', 'overworld');
  const spawnChunk = ow.getChunk(0, 0);
  let hasDeepslate = false;
  for (let z = 0; z < 16; z++) {
    for (let x = 0; x < 16; x++) {
      for (let y = 2; y <= 12; y++) {
        if (ow.getBlock(x, y, z) === BlockId.Deepslate) hasDeepslate = true;
      }
    }
  }
  assert.ok(spawnChunk.blocks.length > 0);
  assert.equal(hasDeepslate, true, 'Deep layers (y <= 12) generate Deepslate');

  // Ancient City near (-36, 9, 28) -> chunk (-3, 1)
  ow.getChunk(-3, 1);
  let hasSculk = false;
  for (let z = 16; z < 32; z++) {
    for (let x = -48; x < -32; x++) {
      for (let y = 3; y <= 18; y++) {
        const b = ow.getBlock(x, y, z);
        if (b === BlockId.SculkBlock || b === BlockId.SculkSensor) hasSculk = true;
      }
    }
  }
  assert.equal(hasSculk, true, 'Ancient City chunk generates Sculk blocks/sensors');

  // Ocean Monument near (-38, 14, -36) -> chunk (-3, -3)
  ow.getChunk(-3, -3);
  let hasPrismarine = false;
  for (let z = -48; z < -32; z++) {
    for (let x = -48; x < -32; x++) {
      for (let y = 6; y <= 26; y++) {
        const b = ow.getBlock(x, y, z);
        if (b === BlockId.Prismarine || b === BlockId.SeaLantern) hasPrismarine = true;
      }
    }
  }
  assert.equal(hasPrismarine, true, 'Ocean Monument chunk generates Prismarine/SeaLantern');
});

test('Expansion 3 & 5: Netherite Smithing Table, Lava-Proof gear, Piglin Bartering, Pillager Raids, Hero Discount & Totem of Undying', () => {
  // 1. Smithing Table upgrades Diamond gear -> Netherite preserving enchants & custom anvil name
  assert.equal(isDiamondUpgradeable(BlockId.DiamondSword), true);
  assert.equal(isDiamondUpgradeable(BlockId.IronSword), false);

  const enchantedDiamondSword = {
    id: BlockId.DiamondSword,
    count: 1,
    durability: 120,
    enchants: { sharpness: 4, unbreaking: 3 },
    customName: 'Клинок Края',
  };
  const upgraded = getSmithingUpgradeResult(enchantedDiamondSword, BlockId.NetheriteIngot);
  assert.ok(upgraded);
  assert.equal(upgraded!.id, BlockId.NetheriteSword);
  assert.deepEqual(upgraded!.enchants, { sharpness: 4, unbreaking: 3 });
  assert.equal(upgraded!.customName, 'Клинок Края');
  assert.ok((upgraded!.durability ?? 0) > 1000);
  assert.equal(getSmithingUpgradeResult(enchantedDiamondSword, BlockId.GoldIngot), null);

  // Full Netherite armor exceeds Diamond toughness (16 vs 12) and is lava-proof
  const netheriteTotals = computeArmorTotals({
    helmet: BlockId.NetheriteHelmet,
    chestplate: BlockId.NetheriteChestplate,
    leggings: BlockId.NetheriteLeggings,
    boots: BlockId.NetheriteBoots,
  });
  assert.equal(netheriteTotals.defense, MAX_ARMOR_DEFENSE);
  assert.equal(netheriteTotals.toughness, 16);
  assert.equal(isLavaProofItem(BlockId.NetheriteSword), true);
  assert.equal(isLavaProofItem(BlockId.AncientDebris), true);
  assert.equal(isLavaProofItem(BlockId.OakPlanks), false);

  // 2. Piglin gold bartering yields valid items from loot pool
  const barterA = rollPiglinBarter(() => 0.05);
  const barterB = rollPiglinBarter(() => 0.92);
  assert.ok(barterA.count >= 1 && ITEMS[barterA.id]);
  assert.ok(barterB.count >= 1 && ITEMS[barterB.id]);

  // 3. Nether Bastion generates Blackstone / GildedBlackstone in chunk (1, 1)
  const nether = new VoxelWorld('BLOCKCRAFT-42-NETHER', 'nether');
  const bastionChunk = nether.getChunk(1, 1);
  let hasBlackstone = false;
  for (let i = 0; i < bastionChunk.blocks.length; i++) {
    const b = bastionChunk.blocks[i] as BlockId;
    if (b === BlockId.Blackstone || b === BlockId.GildedBlackstone) {
      hasBlackstone = true;
      break;
    }
  }
  assert.equal(hasBlackstone, true, 'Nether Bastion generates Blackstone structures');

  // 4. Pillager 3-wave Raid state machine progresses through Pillagers -> Evoker -> Ravager -> Victory
  const { state: raid, spawnMobs: wave1 } = startRaidState(24, -12);
  assert.equal(raid.active, true);
  assert.equal(raid.wave, 1);
  assert.equal(wave1.length, 3);

  let wave2Mobs: string[] = [];
  for (let i = 0; i < wave1.length; i++) {
    const step = advanceRaidOnMobKilled(raid);
    if (step.nextWaveMobs.length > 0) wave2Mobs = step.nextWaveMobs;
  }
  assert.equal(raid.wave, 2);
  assert.ok(wave2Mobs.includes('evoker'), 'Wave 2 introduces Evoker');

  let wave3Mobs: string[] = [];
  for (let i = 0; i < wave2Mobs.length; i++) {
    const step = advanceRaidOnMobKilled(raid);
    if (step.nextWaveMobs.length > 0) wave3Mobs = step.nextWaveMobs;
  }
  assert.equal(raid.wave, 3);
  assert.ok(wave3Mobs.includes('ravager'), 'Wave 3 introduces Ravager');

  let won = false;
  for (let i = 0; i < wave3Mobs.length; i++) {
    const step = advanceRaidOnMobKilled(raid);
    if (step.raidVictory) won = true;
  }
  assert.equal(won, true);
  assert.equal(raid.active, false);

  // Hero of the Village grants 35% trade discount (minimum 1)
  assert.equal(applyHeroDiscount(10, false), 10);
  assert.equal(applyHeroDiscount(10, true), 6);
  assert.equal(applyHeroDiscount(1, true), 1);

  // 5. Totem of Undying rescues player from lethal damage (offhand priority, then hotbar)
  const inv = createStarterInventory(false);
  const offhandTotem = { id: BlockId.TotemOfUndying, count: 1 };
  const rescue1 = tryConsumeTotemOfUndying(inv, 0, offhandTotem);
  assert.equal(rescue1.saved, true);
  assert.equal(rescue1.consumedFrom, 'offhand');
  assert.equal(rescue1.nextOffhand, null);

  inv[4] = { id: BlockId.TotemOfUndying, count: 1 };
  const rescue2 = tryConsumeTotemOfUndying(inv, 0, null);
  assert.equal(rescue2.saved, true);
  assert.equal(rescue2.consumedFrom, 'hotbar');
  assert.equal(inv[4], null);

  const noTotem = tryConsumeTotemOfUndying(inv, 0, null);
  assert.equal(noTotem.saved, false);
});

test('Expansion 4: Advanced Redstone (Repeater delay/boost, Observer pulse, Sculk Sensor, Note Block, Dispenser) & Slime Block bounce', () => {
  const rsWorld = new VoxelWorld('adv-rs-seed', 'overworld');
  const ch = rsWorld.getChunk(0, 0);
  ch.blocks.fill(BlockId.Air);
  for (let z = 0; z < 16; z++) {
    for (let x = 0; x < 16; x++) {
      rsWorld.setBlock(x, 10, z, BlockId.Stone);
    }
  }

  const rs = new RedstoneEngine();

  // 1. Repeater delays output by configured ticks and boosts signal back to full 15
  rsWorld.setBlock(2, 11, 5, BlockId.LeverOn);
  rsWorld.setBlock(3, 11, 5, BlockId.RedstoneDust);
  rsWorld.setBlock(4, 11, 5, BlockId.RedstoneRepeater);
  rsWorld.setBlock(5, 11, 5, BlockId.RedstoneDust);
  rs.registerRepeater(4, 11, 5, 'east', 2); // 0.2s delay
  assert.equal(rs.cycleRepeaterDelay(4, 11, 5), 3); // cycles to 3 ticks (0.3s)

  rs.evaluateRegion(rsWorld, [{ x: 2, y: 11, z: 5 }]);
  assert.equal(rs.getRepeaterState(4, 11, 5).outputOn, false, 'Repeater output waits for delay');
  assert.equal(rs.getPower(5, 11, 5), 0);

  rs.stepTimers(rsWorld, 0.35);
  assert.equal(rs.getRepeaterState(4, 11, 5).outputOn, true, 'Repeater activates after delay');
  assert.equal(rs.getPower(5, 11, 5), 15, 'Repeater refreshes signal back to full strength 15');

  // 2. Observer detects block change in front and fires a pulse that triggers Note Block & Dispenser
  rsWorld.setBlock(10, 10, 10, BlockId.GoldBlock); // Gold beneath NoteBlock -> 'bell'
  rsWorld.setBlock(10, 11, 10, BlockId.NoteBlock);
  rsWorld.setBlock(10, 11, 12, BlockId.Dispenser);
  rsWorld.setBlock(10, 11, 11, BlockId.RedstoneObserver);
  rs.registerObserver(10, 11, 11, 'east'); // front faces (11,11,11)
  rs.cycleNoteBlockPitch(10, 11, 10);

  rsWorld.setBlock(11, 11, 11, BlockId.OakPlanks);
  const obsRes = rs.notifyBlockChanged(rsWorld, 11, 11, 11);
  assert.ok((obsRes.noteEvents?.length ?? 0) >= 1, 'Observer pulse triggers adjacent Note Block');
  assert.equal(obsRes.noteEvents?.[0].instrument, 'bell');
  assert.ok((obsRes.dispensedEvents?.length ?? 0) >= 1, 'Observer pulse triggers adjacent Dispenser');

  // 3. Sculk Sensor activates on nearby vibration and lights up an adjacent Redstone Lamp
  rsWorld.setBlock(6, 11, 12, BlockId.SculkSensor);
  rsWorld.setBlock(7, 11, 12, BlockId.RedstoneLampOff);
  const sculkRes = rs.triggerSculkSensorsNear(rsWorld, 6, 11, 12, 6);
  assert.equal(sculkRes.triggered.length, 1);
  assert.equal(rs.isSculkSensorActive(6, 11, 12), true);
  assert.equal(rsWorld.getBlock(7, 11, 12), BlockId.RedstoneLampOn);

  // 4. Slime Block absorbs fall damage and launches player upward cleanly
  const slimeWorld = (_x: number, y: number, _z: number): BlockId => (y <= 10 ? BlockId.SlimeBlock : BlockId.Air);
  const bouncer = createInitialPlayerState(0.5, 22, 0.5, 0);
  bouncer.fallStartY = 22;
  bouncer.vy = -14;
  for (let i = 0; i < 40; i++) {
    stepPlayerPhysics(
      bouncer,
      { forward: 0, strafe: 0, jumpHeld: false, jumpJustPressed: false, sprint: false, sneak: false, creative: false },
      0.04,
      slimeWorld,
    );
    if (bouncer.vy > 6) break;
  }
  assert.equal(bouncer.lastFallDamage, 0, 'Slime Block negates all fall damage');
  assert.ok(bouncer.vy > 6, `Slime Block bounces falling player high, got vy=${bouncer.vy}`);
});

test('Expansion 6: Complete Russian Localization, Slash Command Console & Waypoints Persistence', () => {
  // 1. Every numeric BlockId has an authentic Russian name in RU_ITEM_NAMES
  const missingRu: string[] = [];
  for (const [key, val] of Object.entries(BlockId)) {
    if (typeof val !== 'number') continue;
    if (!RU_ITEM_NAMES[val as BlockId]) {
      missingRu.push(`${key}(${val})`);
    }
  }
  assert.deepEqual(missingRu, [], `Missing Russian translations for BlockIds: ${missingRu.join(', ')}`);
  assert.equal(tItemName(BlockId.NetheriteSword), 'Незеритовый меч');
  assert.equal(tBiome('Oak Forest'), 'Дубовый лес');
  assert.equal(tDimension('nether'), 'Незер');
  assert.equal(tMob('warden'), 'Хранитель (Warden)');
  assert.equal(tEnchant('sharpness'), 'Острота');

  // 2. findItemIdByQuery matches English slug, Russian name, and numeric ID
  assert.equal(findItemIdByQuery('netherite_sword'), BlockId.NetheriteSword);
  assert.equal(findItemIdByQuery('трезубец'), BlockId.Trident);
  assert.equal(findItemIdByQuery(String(BlockId.TotemOfUndying)), BlockId.TotemOfUndying);

  // 3. Slash command parser handles all commands & error hints
  assert.equal(parseChatCommand('обычное сообщение'), null);
  assert.deepEqual(parseChatCommand('/help'), { type: 'help' });
  assert.deepEqual(parseChatCommand('/give netherite_sword 2'), {
    type: 'give',
    itemId: BlockId.NetheriteSword,
    count: 2,
  });
  assert.deepEqual(parseChatCommand('/tp 10 30 -5'), { type: 'tp', x: 10, y: 30, z: -5 });
  assert.deepEqual(parseChatCommand('/time закат'), { type: 'time', preset: 'sunset' });
  assert.deepEqual(parseChatCommand('/weather дождь'), { type: 'weather', weather: 'rain' });
  assert.deepEqual(parseChatCommand('/gm creative'), { type: 'gamemode', mode: 'creative' });
  assert.deepEqual(parseChatCommand('/raid'), { type: 'raid' });
  assert.deepEqual(parseChatCommand('/dim end'), { type: 'dim', dimension: 'end' });
  assert.deepEqual(parseChatCommand('/waypoint Мой Дом'), { type: 'waypoint', name: 'Мой Дом' });
  assert.equal(parseChatCommand('/unknowncmd')?.type, 'error');

  // 4. Landmarks & Waypoints storage roundtrip
  assert.ok(WORLD_LANDMARKS.length >= 8);
  const mem = new Map<string, string>();
  const mockStore = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  saveWaypoints(
    [{ id: 'wp1', name: 'База', x: 12, y: 24, z: -8, dimension: 'overworld', color: '#22c55e' }],
    mockStore,
  );
  const loaded = loadWaypoints(mockStore);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].name, 'База');
});

test('Expansion 7: Server-Authoritative Co-op Multiplayer Room State (Join/Leave, Block Sync, Chat & Room Isolation)', () => {
  assert.equal(sanitizeRoomId('  my room!#1  '), 'MYROOM1');
  assert.equal(sanitizeRoomId('   '), 'MAIN');
  assert.equal(sanitizePlayerName('  <Стив>  '), 'Стив');

  const state = new MultiplayerRoomState();
  const j1 = state.joinPlayer('alpha', 'p1', 'Стив');
  const j2 = state.joinPlayer('alpha', 'p2', 'Алекс');
  assert.equal(j1.alreadyJoined, false);
  assert.equal(j2.alreadyJoined, false);
  assert.equal(state.getRoomSnapshot('alpha').players.length, 2);

  // Room isolation: beta room is separate
  state.joinPlayer('beta', 'p3', 'Шахтёр');
  assert.equal(state.getRoomSnapshot('beta').players.length, 1);
  assert.equal(state.listRooms().length, 2);

  // Last-write-wins block deltas + height clamping
  const d1 = state.applyBlockDelta('alpha', 'p1', 'overworld', 4, 24, -2, BlockId.DiamondBlock);
  assert.ok(d1);
  const d2 = state.applyBlockDelta('alpha', 'p2', 'overworld', 4, 24, -2, BlockId.NetheriteBlock);
  assert.ok(d2);
  assert.equal(state.applyBlockDelta('alpha', 'p1', 'overworld', 4, 0, -2, BlockId.Stone), null);

  const snap = state.getRoomSnapshot('alpha');
  assert.equal(snap.blocks.length, 1, 'Same coordinate overwrites cleanly (last-write-wins)');
  assert.equal(snap.blocks[0].id, BlockId.NetheriteBlock);

  // Pose update & chat history cap (60)
  const updated = state.updatePlayerPose('alpha', 'p1', {
    dimension: 'overworld',
    x: 10.5,
    y: 25,
    z: -4.2,
    yaw: 1.2,
    pitch: -0.1,
    heldItem: BlockId.NetheritePickaxe,
    swinging: true,
    gliding: false,
    sneaking: false,
  });
  assert.equal(updated?.x, 10.5);
  assert.equal(updated?.heldItem, BlockId.NetheritePickaxe);

  for (let i = 0; i < 70; i++) {
    state.addChatMessage('alpha', 'Стив', `Сообщение #${i}`);
  }
  assert.equal(state.getRoomSnapshot('alpha').chat.length, 60, 'Chat history capped at 60 messages');

  // Leave cleanup
  const left = state.removePlayer('alpha', 'p1');
  assert.equal(left?.name, 'Стив');
  assert.equal(state.getRoomSnapshot('alpha').players.length, 1);
});






