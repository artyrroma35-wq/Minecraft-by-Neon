import assert from 'node:assert/strict';
import test from 'node:test';
import { BlockId } from './blocks';
import {
  collectUnsupportedColumnBlocks,
  createInitialLavaBurnState,
  stepLavaBurnDamage,
} from './blockSupport';
import { createInitialPlayerState, stepPlayerPhysics } from './physics';

test('Bug #1 fix: breaking dirt/grass under flowers, tall grass, crops, torches, or cacti pops unsupported blocks', () => {
  const blocks = new Map<string, BlockId>();
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const getBlock = (x: number, y: number, z: number) => blocks.get(key(x, y, z)) ?? BlockId.Air;

  // Flower on Grass -> break Grass (now Air at y=10) -> FlowerRed at y=11 pops!
  blocks.set(key(0, 11, 0), BlockId.FlowerRed);
  const flowerPopped = collectUnsupportedColumnBlocks(0, 11, 0, getBlock);
  assert.equal(flowerPopped.length, 1);
  assert.equal(flowerPopped[0].blockId, BlockId.FlowerRed);

  // Yellow flower & TallGrass also pop when Dirt beneath becomes Air
  blocks.set(key(1, 11, 0), BlockId.FlowerYellow);
  assert.equal(collectUnsupportedColumnBlocks(1, 11, 0, getBlock)[0]?.blockId, BlockId.FlowerYellow);
  blocks.set(key(2, 11, 0), BlockId.TallGrass);
  assert.equal(collectUnsupportedColumnBlocks(2, 11, 0, getBlock)[0]?.blockId, BlockId.TallGrass);

  // Flower resting on valid Grass does NOT pop
  blocks.set(key(3, 10, 0), BlockId.Grass);
  blocks.set(key(3, 11, 0), BlockId.FlowerRed);
  assert.equal(collectUnsupportedColumnBlocks(3, 11, 0, getBlock).length, 0);

  // 3-block tall Cactus column collapses completely when Sand underneath is broken
  blocks.set(key(4, 11, 0), BlockId.Cactus);
  blocks.set(key(4, 12, 0), BlockId.Cactus);
  blocks.set(key(4, 13, 0), BlockId.Cactus);
  const cactusPopped = collectUnsupportedColumnBlocks(4, 11, 0, getBlock);
  assert.equal(cactusPopped.length, 3);
  assert.deepEqual(
    cactusPopped.map((b) => b.y),
    [11, 12, 13],
  );
});

test('Bug #2 fix: falling into a 1-block-deep lava pool and holding Jump continuously still deals lethal lava/burn damage', () => {
  // 1-block deep lava pool at y=10 with solid stone floor at y=9 and air at y>=11
  const getBlock = (_x: number, y: number, _z: number): BlockId => {
    if (y <= 9) return BlockId.Stone;
    if (y === 10) return BlockId.Lava;
    return BlockId.Air;
  };

  const player = createInitialPlayerState(0.5, 10.2, 0.5, 0);
  const burnState = createInitialLavaBurnState();
  let totalDamage = 0;

  // Simulate 3 full seconds (180 frames at 60 FPS) of player holding Spacebar (jumpHeld = true)
  const dt = 1 / 60;
  for (let i = 0; i < 180; i++) {
    stepPlayerPhysics(
      player,
      {
        forward: 0,
        strafe: 0,
        jumpHeld: true,
        jumpJustPressed: i === 0,
        sprint: false,
        sneak: false,
        creative: false,
      },
      dt,
      getBlock,
    );
    const res = stepLavaBurnDamage(burnState, {
      dt,
      inLava: player.inLava,
      inWater: player.inWater,
      fireResistant: false,
    });
    totalDamage += res.damage;
  }

  assert.ok(
    totalDamage >= 12,
    `Expected >= 12 lava/fire damage over 3s while holding Jump in lava, got ${totalDamage}`,
  );
});

test('Fire Resistance negates lava damage and Water extinguishes lingering fire', () => {
  const burn = createInitialLavaBurnState();
  // Touch lava -> immediate 4 HP + 6s fire
  const hit1 = stepLavaBurnDamage(burn, { dt: 0.016, inLava: true, inWater: false, fireResistant: false });
  assert.equal(hit1.damage, 4);
  assert.ok(burn.fireRemainingSec >= 5.9);

  // Jump into water -> fire extinguished immediately
  const inWaterRes = stepLavaBurnDamage(burn, { dt: 0.016, inLava: false, inWater: true, fireResistant: false });
  assert.equal(inWaterRes.damage, 0);
  assert.equal(burn.fireRemainingSec, 0);

  // Fire Resistance potion blocks all lava damage
  const resState = createInitialLavaBurnState();
  const immune = stepLavaBurnDamage(resState, { dt: 0.5, inLava: true, inWater: false, fireResistant: true });
  assert.equal(immune.damage, 0);
});
