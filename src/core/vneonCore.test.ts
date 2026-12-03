import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ABILITY_COSTS,
  createAbilityState,
  registerCombatHit,
  stepAbilityState,
  tryActivateOverdrive,
  tryCastBlink,
  tryCastDash,
  tryCastShockwave,
} from './abilities';
import { BlockId, computeBreakTime, getBlockDef, parseBlockToken } from './blocks';
import {
  BLUEPRINTS,
  generateBlueprintEdits,
  generateFillEdits,
  generateRingEdits,
  generateSphereEdits,
} from './blueprints';
import { HERO_CLASSES, HERO_CLASS_ORDER, parseHeroClassToken } from './classes';
import { matchSlashCommands, SLASH_COMMANDS } from './commands';
import {
  addItemToInventory,
  CRAFT_RECIPES,
  craftRecipe,
  createEmptyInventory,
  countItemInInventory,
  sortBackpack,
} from './crafting';
import { buildChunkMesh, computeChunkLight } from './mesher';
import { sanitizePlayerName, sanitizeRoomCode } from './protocol';
import {
  evaluateMastery,
  parseWorldEventToken,
  TRIGGERABLE_EVENTS,
  WORLD_EVENTS,
} from './worldEvents';
import {
  CHUNK_HEIGHT,
  CHUNK_SIZE,
  chunkIndex,
  SEA_LEVEL,
  VoxelWorldGenerator,
  WORLD_ARCHETYPE_ORDER,
} from './worldGen';

test('WorldGen generates all 5 archetypes deterministically with clear spawn plaza and Aether Spire landmark', () => {
  for (const arch of WORLD_ARCHETYPE_ORDER) {
    const gen = new VoxelWorldGenerator('VNEON-500', arch);
    const spawnY = gen.getSurfaceHeightAt(0, 0);
    assert.ok(spawnY >= SEA_LEVEL, `${arch} spawnY should be >= SEA_LEVEL, got ${spawnY}`);
    const chunk0 = gen.generateChunk(0, 0);
    assert.equal(chunk0.length, CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    // Air directly above spawn plaza (0, spawnY+1, 0) so player never suffocates
    assert.equal(chunk0[chunkIndex(0, spawnY + 1, 0)], BlockId.Air);
    assert.equal(chunk0[chunkIndex(0, spawnY + 2, 0)], BlockId.Air);

    // Determinism check
    const chunk0Again = gen.generateChunk(0, 0);
    assert.deepEqual(chunk0, chunk0Again);
  }

  // Aether Crystal Spire beacon stands tall in chunk (0, -2) at local (0, *, 8) => world (0, *, -24)
  const gen = new VoxelWorldGenerator('VNEON-500', 'aether_archipelago');
  const spireChunk = gen.generateChunk(0, -2);
  let hasBeacon = false;
  for (let y = 1; y < CHUNK_HEIGHT; y++) {
    if (spireChunk[chunkIndex(0, y, 8)] === BlockId.NeonBeacon) {
      hasBeacon = true;
      break;
    }
  }
  assert.equal(hasBeacon, true, 'Aether Crystal Spire crown beacon should exist at (0, *, -24)');
});

test('Chunk Mesher produces smooth AO opaque, water, and emissive buffers with 3D BFS light', () => {
  const gen = new VoxelWorldGenerator('VNEON-500', 'aether_archipelago');
  const blocks = gen.generateChunk(0, 0);
  const light = computeChunkLight(blocks);
  assert.equal(light.length, blocks.length);

  // Sky above terrain has full skylight (15)
  assert.equal(light[chunkIndex(0, CHUNK_HEIGHT - 1, 0)] >> 4, 15);

  const mesh = buildChunkMesh(blocks, { px: null, nx: null, pz: null, nz: null });
  assert.ok(mesh.opaque.vertexCount > 100, 'opaque chunk mesh should have vertices');
  assert.ok(mesh.emissive.vertexCount > 0, 'plaza lanterns/prismarine should produce emissive vertices');
  assert.equal(mesh.opaque.positions.length, mesh.opaque.vertexCount * 3);
  assert.equal(mesh.opaque.tileRects.length, mesh.opaque.vertexCount * 4);
  assert.equal(mesh.opaque.colors.length, mesh.opaque.vertexCount * 3);
});

test('RPG Classes, 4-Skill Action-RPG abilities, and Combat Combo math work accurately', () => {
  assert.equal(HERO_CLASS_ORDER.length, 4);
  assert.equal(parseHeroClassToken('архитектор'), 'architect');
  assert.equal(parseHeroClassToken('клинок'), 'striker');
  assert.ok(HERO_CLASSES.architect.reachMeters > HERO_CLASSES.vanguard.reachMeters);
  assert.ok(HERO_CLASSES.striker.damageMult > 1.25);

  const ab = createAbilityState();
  assert.equal(tryCastDash(ab), true);
  assert.equal(ab.energy, 100 - ABILITY_COSTS.dash);
  assert.equal(tryCastDash(ab), false, 'dash should respect cooldown');

  stepAbilityState(ab, 2.0, HERO_CLASSES.vanguard.energyRegenMult);
  assert.equal(ab.dashCooldown, 0);
  assert.equal(tryCastBlink(ab), true);
  assert.equal(ab.blinksUsed, 1);

  stepAbilityState(ab, 4.0, 1.5);
  assert.equal(tryCastShockwave(ab), true);
  assert.equal(ab.shockwavesUsed, 1);

  // Charge Overdrive to 100% and activate
  ab.overdriveCharge = 100;
  assert.equal(tryActivateOverdrive(ab), true);
  assert.ok(ab.overdriveRemaining > 9.5);
  assert.equal(ab.energy, 100);

  const hit1 = registerCombatHit(ab, 10, false, HERO_CLASSES.striker.damageMult);
  const hit2 = registerCombatHit(ab, 10, true, HERO_CLASSES.striker.damageMult);
  assert.equal(hit1.combo, 1);
  assert.equal(hit2.combo, 2);
  assert.ok(hit2.finalDamage > hit1.finalDamage, 'air crit + higher combo should deal more damage');
});

test('Inventory stacking, backpack sorting, and 27 crafting recipes execute cleanly', () => {
  const inv = createEmptyInventory();
  addItemToInventory(inv, BlockId.OakLog, 4);
  const planksRecipe = CRAFT_RECIPES.find((r) => r.id === 'planks')!;
  assert.equal(craftRecipe(inv, planksRecipe, 2), true);
  assert.equal(countItemInInventory(inv, BlockId.OakLog), 2);
  assert.equal(countItemInInventory(inv, BlockId.OakPlanks), 8);

  // Put unsorted items into backpack (slots >= 9) while keeping hotbar slot 0 untouched
  inv[0] = { id: BlockId.NeonBlade, count: 1 };
  inv[10] = { id: BlockId.Stone, count: 10 };
  inv[14] = { id: BlockId.Stone, count: 12 };
  inv[18] = { id: BlockId.Dirt, count: 5 };
  sortBackpack(inv);
  assert.equal(inv[0]?.id, BlockId.NeonBlade, 'hotbar slot 0 must never be disturbed');
  assert.equal(inv[9]?.id, BlockId.Dirt);
  assert.equal(inv[10]?.id, BlockId.Stone);
  assert.equal(inv[10]?.count, 22);
});

test('World Events, 10 Mastery Challenges, 8 Blueprints, and 20 Slash Commands are consistent', () => {
  assert.equal(TRIGGERABLE_EVENTS.length, 4);
  assert.equal(parseWorldEventToken('сияние'), 'aether_aurora');
  assert.equal(parseWorldEventToken('blood'), 'blood_moon');
  assert.ok(WORLD_EVENTS.aether_aurora.energyRegenMult === 2.0);

  const mastery = evaluateMastery({
    blocksMined: 20,
    blocksPlaced: 30,
    mobsDefeated: 6,
    distanceMeters: 200,
    structuresBuilt: 2,
    bestCombo: 4,
    dashesUsed: 6,
    blinksUsed: 4,
    overdrivesUsed: 2,
    eventsTriggered: 1,
  });
  assert.equal(mastery.completedCount, 10);
  assert.equal(mastery.rankRu, 'Легенда vNeon');

  assert.equal(BLUEPRINTS.length, 8);
  for (const bp of BLUEPRINTS) {
    const edits = generateBlueprintEdits(bp.id, 0, 20, 0);
    assert.ok(edits.length >= 40, `blueprint ${bp.id} should generate rich 3D edits`);
  }
  assert.equal(generateFillEdits(0, 20, 0, 2, BlockId.Stone).length, 25);
  assert.ok(generateSphereEdits(0, 25, 0, 4, BlockId.Glass, true).length > 30);
  assert.ok(generateRingEdits(0, 20, 0, 5, 3, BlockId.Obsidian).length > 40);

  assert.equal(SLASH_COMMANDS.length, 20);
  assert.ok(matchSlashCommands('/ov').some((c) => c.command === '/overdrive'));
  assert.equal(parseBlockToken('obsidian'), BlockId.Obsidian);
  assert.ok(
    computeBreakTime(BlockId.Stone, BlockId.NeonPickaxe) <
      computeBreakTime(BlockId.Stone, BlockId.WoodPickaxe),
  );
  assert.equal(getBlockDef(BlockId.NeonBeacon).lightLevel, 15);
  assert.equal(sanitizeRoomCode(' my room! '), 'MYROOM');
  assert.equal(sanitizePlayerName('  Неон 5  '), 'Неон 5');
});
