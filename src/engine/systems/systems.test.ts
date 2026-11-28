import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BlockId } from '../../game/blocks';
import { createInitialEndDragonState, END_ISLAND_BASE_Y } from '../../game/endDimension';
import { VoxelWorld } from '../../game/world';
import { CampfireJukeboxSystem } from './campfireJukeboxSystem';
import { ChatCommandSystem } from './chatCommandSystem';
import { EndDimensionSystem, type EndBossSceneController } from './endDimensionSystem';
import { ExplosionLightSystem } from './explosionLightSystem';
import { HorseRidingSystem } from './horseSystem';
import { WorldSimulationSystem } from './worldSimulationSystem';

test('CampfireJukeboxSystem cooks food on campfires, emits smoke, and ejects jukebox discs when broken', () => {
  const sys = new CampfireJukeboxSystem();
  sys.enqueueCook(3, 10, 3, BlockId.CookedBeef, 0.2);

  const drops: Array<{ id: BlockId; count: number }> = [];
  let sizzles = 0;
  let smokeCount = 0;

  for (let i = 0; i < 5; i++) {
    sys.updateCampfires({
      dt: 0.1,
      playerX: 3,
      playerY: 10,
      playerZ: 3,
      getBlock: (x, y, z) => (x === 3 && y === 10 && z === 3 ? BlockId.Campfire : BlockId.Air),
      onSpawnParticles: () => {},
      onEmitSmoke: () => {
        smokeCount++;
      },
      onSpawnDrop: (id, count) => drops.push({ id, count }),
      onPlaySizzle: () => {
        sizzles++;
      },
    });
  }

  assert.equal(sys.campfireCooks.length, 0);
  assert.equal(drops.length, 1);
  assert.equal(drops[0].id, BlockId.CookedBeef);
  assert.equal(sizzles, 1);
  assert.ok(smokeCount >= 1);

  // Jukebox lifecycle: starts, ticks audio + note particles, and triggers onStopMissing when block disappears
  sys.startJukebox(5, 10, 5, BlockId.DiscCat);
  assert.equal(sys.isJukeboxAt(5, 10, 5), true);

  let audioTicks = 0;
  let notes = 0;
  let stoppedMissing = false;

  sys.updateJukebox({
    dt: 0.5,
    getBlock: (x, y, z) => (x === 5 && y === 10 && z === 5 ? BlockId.Jukebox : BlockId.Air),
    onStepAudio: () => {
      audioTicks++;
    },
    onSpawnParticles: () => {
      notes++;
    },
    onStopMissing: () => {
      stoppedMissing = true;
    },
  });
  assert.equal(audioTicks, 1);
  assert.equal(notes, 1);
  assert.equal(stoppedMissing, false);

  sys.updateJukebox({
    dt: 0.1,
    getBlock: () => BlockId.Air,
    onStepAudio: () => {},
    onSpawnParticles: () => {},
    onStopMissing: () => {
      stoppedMissing = true;
      sys.takeActiveJukebox();
    },
  });
  assert.equal(stoppedMissing, true);
  assert.equal(sys.activeJukebox, null);
});

test('HorseRidingSystem mounts, charges jump, steps up 1-block ledges, and dismounts cleanly', () => {
  const horses = new HorseRidingSystem();
  const horse = { id: 7, x: 2.5, y: 10, z: 2.5, vx: 0, vy: 0, vz: 0, yaw: 0, dead: false, riderControlled: false };
  const player = { x: 0, y: 10, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, onGround: true };

  horses.mount(horse, player);
  assert.equal(horses.isRiding, true);
  assert.equal(horse.riderControlled, true);
  assert.equal(player.y, 11.02);

  // Charge and release jump while on solid ground
  horses.beginJumpCharge();
  horses.update({
    dt: 0.36,
    forward: 1,
    strafe: 0,
    activePlay: true,
    wantsDismount: false,
    mobs: [horse],
    player,
    getBlock: (_x, y) => (y <= 9 ? BlockId.Grass : BlockId.Air),
    onDismounted: () => {},
  });
  assert.ok(horses.activeJumpCharge > 0.5);
  assert.ok(horse.z < 2.5, 'Horse should gallop forward along -Z when yaw=0');

  let jumped = false;
  const launched = horses.releaseJump({
    mobs: [horse],
    getBlock: (_x, y) => (y <= 9 ? BlockId.Grass : BlockId.Air),
    onJumpLaunched: () => {
      jumped = true;
    },
    onHudDirty: () => {},
  });
  assert.equal(launched, true);
  assert.equal(jumped, true);
  assert.ok(horse.vy > 8);

  // Dismount resets rider state
  let dismounted = false;
  horses.update({
    dt: 0.05,
    forward: 0,
    strafe: 0,
    activePlay: true,
    wantsDismount: true,
    mobs: [horse],
    player,
    getBlock: () => BlockId.Air,
    onDismounted: () => {
      dismounted = true;
    },
  });
  assert.equal(dismounted, true);
  assert.equal(horses.isRiding, false);
  assert.equal(horse.riderControlled, false);
});

test('EndDimensionSystem destroys crystals, applies void protection in creative, and applies void damage in survival', () => {
  const scene = new THREE.Scene();
  const endBoss: EndBossSceneController = {
    fireworks: [],
    thrownEyes: [],
    breathOrbs: [],
    acidClouds: [],
    syncDragon: () => {},
    spawnBreathOrb: () => {},
    spawnAcidCloud: () => {},
    spawnFireworkRocket: () => {},
  };
  const endDragon = createInitialEndDragonState(END_ISLAND_BASE_Y);
  const endWorld = new VoxelWorld('END-SYS-TEST', 'end');
  const sys = new EndDimensionSystem();

  const targetCrystal = endDragon.crystals[0];
  let explosionPlayed = false;
  let toastMsg = '';
  const destroyed = sys.handleCrystalDestroyed({
    endDragon,
    crystalId: targetCrystal.id,
    onPlayExplosion: () => {
      explosionPlayed = true;
    },
    onAddCameraTrauma: () => {},
    onSpawnParticles: () => {},
    onToast: (msg) => {
      toastMsg = msg;
    },
    onHudDirty: () => {},
  });
  assert.equal(destroyed, true);
  assert.equal(explosionPlayed, true);
  assert.match(toastMsg, /Кристалл/);

  // Creative mode rescues player from the cosmic void
  const creativePlayer = { x: 0, y: -10, z: 0, vy: -12 };
  sys.update({
    dt: 0.1,
    activePlay: true,
    dimension: 'end',
    mode: 'creative',
    scene,
    endBoss,
    endDragon,
    endWorld,
    player: creativePlayer,
    getBlock: () => BlockId.Air,
    onSetActiveBoss: () => {},
    onPlayFireworkBurst: () => {},
    onPlayDragonRoar: () => {},
    onPlayEndPortalActivate: () => {},
    onSpawnParticles: () => {},
    onDamagePlayer: () => {},
    onRebuildChunk: () => {},
    onGrantDragonVictoryRewards: () => {},
    onToast: () => {},
    onHudDirty: () => {},
  });
  assert.equal(creativePlayer.y, END_ISLAND_BASE_Y + 4);
  assert.equal(creativePlayer.vy, 0);

  // Survival mode deals void damage below y < -4
  let voidDmg = 0;
  const survivalPlayer = { x: 0, y: -10, z: 0, vy: -5 };
  sys.update({
    dt: 0.5,
    activePlay: true,
    dimension: 'end',
    mode: 'survival',
    scene,
    endBoss,
    endDragon,
    endWorld,
    player: survivalPlayer,
    getBlock: () => BlockId.Air,
    onSetActiveBoss: () => {},
    onPlayFireworkBurst: () => {},
    onPlayDragonRoar: () => {},
    onPlayEndPortalActivate: () => {},
    onSpawnParticles: () => {},
    onDamagePlayer: (amount) => {
      voidDmg += amount;
    },
    onRebuildChunk: () => {},
    onGrantDragonVictoryRewards: () => {},
    onToast: () => {},
    onHudDirty: () => {},
  });
  assert.equal(voidDmg, 4);
});

test('WorldSimulationSystem dispatches fluid reactions and redstone TNT/note/dispenser events cleanly', () => {
  const sim = new WorldSimulationSystem();
  const world = new VoxelWorld('WORLD-SIM-TEST', 'overworld');
  world.setBlock(4, 20, 4, BlockId.TNT);

  let steamPlayed = false;
  let hydroUnlocked = false;
  let lightMarks = 0;

  sim.applyFluidResult(
    {
      changed: [{ x: 4, y: 20, z: 5, id: BlockId.Cobblestone }],
      reactions: [{ x: 4, y: 20, z: 5, result: BlockId.Cobblestone }],
      washedDrops: [{ x: 4, y: 20, z: 6, id: BlockId.Torch }],
    },
    {
      onMarkLightDirty: () => {
        lightMarks++;
      },
      onSpawnDrop: () => {},
      onPlaySteamHiss: () => {
        steamPlayed = true;
      },
      onUnlockHydrodynamics: () => {
        hydroUnlocked = true;
      },
      onSpawnParticles: () => {},
    },
  );
  assert.equal(steamPlayed, true);
  assert.equal(hydroUnlocked, true);
  assert.equal(lightMarks, 1);

  let ignited = 0;
  let notesPlayed = 0;
  let arrowsFired = 0;
  let masterUnlocked = false;

  sim.applyRedstoneResult(
    {
      changedBlocks: [{ x: 4, y: 20, z: 3, id: BlockId.RedstoneLampOn }],
      ignitedTnt: [{ x: 4, y: 20, z: 4 }],
      pistonEvents: [],
      doorToggled: false,
      lampToggled: true,
      noteEvents: [{ x: 2, y: 20, z: 2, pitch: 12, instrument: 'harp' }],
      dispensedEvents: [{ x: 6, y: 20, z: 6, facing: 'south' }],
    },
    {
      world,
      playerX: 10,
      playerZ: 6,
      onMarkLightDirty: () => {},
      onIgniteTnt: () => {
        ignited++;
      },
      onPlayNoteBlock: () => {
        notesPlayed++;
      },
      onFireDispenserArrow: () => {
        arrowsFired++;
      },
      onPlayBowShoot: () => {},
      onPlayDoorToggle: () => {},
      onPlayPiston: () => {},
      onUnlockRedstoneEngineer: () => {},
      onUnlockRedstoneMaster: () => {
        masterUnlocked = true;
      },
      onSpawnParticles: () => {},
    },
  );

  assert.equal(ignited, 1);
  assert.equal(notesPlayed, 1);
  assert.equal(arrowsFired, 1);
  assert.equal(masterUnlocked, true);
});

test('ExplosionLightSystem carves craters, preserves obsidian/bedrock, chains TNT, and tracks held/placed warm lights', () => {
  const sys = new ExplosionLightSystem();
  const world = new VoxelWorld('EXPLOSION-LIGHT-TEST', 'overworld');
  world.setBlock(10, 30, 10, BlockId.Stone);
  world.setBlock(11, 30, 10, BlockId.Obsidian);
  world.setBlock(10, 30, 11, BlockId.TNT);

  let chainedTnt = 0;
  let mobDmg = 0;
  let playerDmg = 0;
  const destroyed = sys.detonate({
    cx: 10.5,
    cy: 30.5,
    cz: 10.5,
    radius: 2.2,
    world,
    mobs: [{ x: 11, y: 30, z: 10 }],
    player: { x: 10.5, y: 31, z: 10.5 },
    onPlayExplosion: () => {},
    onAddCameraTrauma: () => {},
    onSpawnParticles: () => {},
    onEmitSmokeBurst: () => {},
    onChainIgniteTnt: () => {
      chainedTnt++;
    },
    onSettleGravityColumn: () => {},
    onDamageMob: (_m, dmg) => {
      mobDmg += dmg;
    },
    onDamagePlayer: (dmg) => {
      playerDmg += dmg;
    },
  });

  assert.ok(destroyed >= 1);
  assert.equal(world.getBlock(10, 30, 10), BlockId.Air);
  assert.equal(world.getBlock(11, 30, 10), BlockId.Obsidian, 'Obsidian must resist explosions');
  assert.equal(chainedTnt, 1, 'Adjacent TNT must chain-ignite');
  assert.ok(mobDmg >= 4);
  assert.ok(playerDmg >= 2);

  // Dynamic warm light follows held Torch, then placed Glowstone when hands are empty
  const torchLight = new THREE.PointLight(0xffb454, 0, 15, 1.5);
  sys.updateDynamicLight({
    dt: 0.05,
    nowMs: 1000,
    activePlay: true,
    heldMainId: BlockId.Torch,
    heldOffhandId: null,
    player: { x: 4, y: 20, z: 6 },
    world,
    torchLight,
    onSpawnParticles: () => {},
  });
  assert.ok(torchLight.intensity > 2.0);
  assert.equal(torchLight.position.x, 4);

  world.setBlock(5, 21, 6, BlockId.Glowstone);
  sys.resetLightCache();
  sys.updateDynamicLight({
    dt: 0.05,
    nowMs: 1200,
    activePlay: true,
    heldMainId: null,
    heldOffhandId: null,
    player: { x: 4, y: 20, z: 6 },
    world,
    torchLight,
    onSpawnParticles: () => {},
  });
  assert.ok(torchLight.intensity > 2.0);
  assert.equal(torchLight.position.x, 5.5);
});

test('ChatCommandSystem routes slash commands (/seed, /heal, /spawn, /clear, /give, /day) and local/multiplayer chat', () => {
  const sys = new ChatCommandSystem();
  const sysLogs: string[] = [];
  const chatLogs: string[] = [];
  const mpLogs: string[] = [];
  let healed = 0;
  let spawned = 0;
  let cleared = 0;
  let lastTime: string | null = null;
  const given: Array<{ id: BlockId; count: number }> = [];

  const makeCtx = (mpConnected = false) => ({
    seed: 'NEON-130',
    dimension: 'overworld' as const,
    playerName: 'Стив',
    mpConnected,
    sendMultiplayerChat: (t: string) => mpLogs.push(t),
    pushChatMessage: (m: { text: string }) => chatLogs.push(m.text),
    pushSystemChat: (t: string) => sysLogs.push(t),
    clearChatMessages: () => {
      cleared++;
      sysLogs.length = 0;
    },
    teleportTo: () => {},
    teleportToSpawn: () => {
      spawned++;
    },
    giveItem: (id: BlockId, count: number) => given.push({ id, count }),
    setTimeOfDay: (p: 'dawn' | 'day' | 'sunset' | 'night') => {
      lastTime = p;
    },
    setWeather: () => {},
    setGameMode: () => {},
    healPlayer: () => {
      healed++;
    },
    summonMobAhead: () => {},
    startPillagerRaid: () => {},
    travelToDimension: () => {},
    addWaypoint: () => {},
  });

  assert.equal(sys.execute('   ', makeCtx()), false);
  assert.equal(sys.execute('Привет мир!', makeCtx(false)), true);
  assert.deepEqual(chatLogs, ['Привет мир!']);

  assert.equal(sys.execute('Онлайн тест', makeCtx(true)), true);
  assert.deepEqual(mpLogs, ['Онлайн тест']);

  sys.execute('/seed', makeCtx());
  assert.ok(sysLogs.some((l) => l.includes('NEON-130')));

  sys.execute('/heal', makeCtx());
  assert.equal(healed, 1);

  sys.execute('/spawn', makeCtx());
  assert.equal(spawned, 1);

  sys.execute('/day', makeCtx());
  assert.equal(lastTime, 'day');

  sys.execute('/give diamond 3', makeCtx());
  assert.equal(given.length, 1);
  assert.equal(given[0].count, 3);

  sys.execute('/clear', makeCtx());
  assert.equal(cleared, 1);
  assert.equal(sysLogs.length, 1);
});

