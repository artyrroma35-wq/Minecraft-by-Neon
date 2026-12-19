import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId } from './blocks';
import { CHUNK_HEIGHT, CHUNK_SIZE, blockIndex } from './world';
import {
  carveUndergroundCryptInChunk,
  createDungeonRegistryState,
  findNearestDungeonCrypt,
  generateCryptLootSlots,
  getDungeonForChunk,
  markDungeonCleared,
  markDungeonDiscovered,
} from './dungeons';

test('starter crypt is deterministically guaranteed near spawn', () => {
  const starter = getDungeonForChunk('MINECRAFT-42', 1, -2);
  assert.ok(starter);
  assert.equal(starter.id, 'crypt_1_-2');
  assert.equal(starter.tier, 'crypt');

  const nearest = findNearestDungeonCrypt('MINECRAFT-42', 0, 0, []);
  assert.ok(nearest);
  assert.equal(nearest.id, 'crypt_1_-2');
  assert.ok(nearest.distance < 45);
});

test('carving underground crypt creates entrance shaft, chests, brewing stand, and boss altar', () => {
  const blocks = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
  blocks.fill(BlockId.Stone);
  const heights = new Int16Array(CHUNK_SIZE * CHUNK_SIZE);
  heights.fill(26);

  const crypt = carveUndergroundCryptInChunk(blocks, 1, -2, heights, 'MINECRAFT-42');
  assert.ok(crypt);

  const fy = crypt.floorY;
  // Altar in boss sanctuary
  assert.equal(blocks[blockIndex(11, fy + 1, 11)], BlockId.DungeonAltar);
  assert.equal(blocks[blockIndex(11, fy, 11)], BlockId.Obsidian);
  assert.equal(blocks[blockIndex(10, fy, 11)], BlockId.SoulSand);

  // Alchemy Brewing Stand & 2 Treasure Vault chests
  assert.equal(blocks[blockIndex(11, fy + 1, 3)], BlockId.BrewingStand);
  assert.equal(blocks[blockIndex(12, fy + 1, 3)], BlockId.Chest);
  assert.equal(blocks[blockIndex(4, fy + 1, 12)], BlockId.Chest);

  // Wide central doorway (4 blocks wide >= 2 blocks wide rule)
  for (let lz = 6; lz <= 9; lz++) {
    assert.equal(blocks[blockIndex(7, fy + 1, lz)], BlockId.Air);
    assert.equal(blocks[blockIndex(7, fy + 2, lz)], BlockId.Air);
  }

  // Entrance ladder shaft down to chamber
  assert.equal(blocks[blockIndex(3, fy + 2, 2)], BlockId.Ladder);
  assert.equal(blocks[blockIndex(3, fy + 2, 3)], BlockId.Air);
});

test('crypt vault loot includes alchemy supplies and Wither Skeleton Skulls', () => {
  const slots = generateCryptLootSlots('crypt_1_-2', 0);
  assert.equal(slots.length, 27);
  assert.ok(slots.some((s) => s?.id === BlockId.WitherSkeletonSkull && s.count >= 1));
  assert.ok(slots.some((s) => s?.id === BlockId.BlazePowder));
  assert.ok(slots.some((s) => s?.id === BlockId.WaterBottle));
  assert.ok(slots.some((s) => s?.id === BlockId.BrewingStand));
});

test('dungeon discovery and clear registry skips cleared crypts in locator', () => {
  let reg = createDungeonRegistryState();
  const d1 = markDungeonDiscovered(reg, 'crypt_1_-2');
  assert.equal(d1.isNew, true);
  reg = d1.state;
  const d2 = markDungeonCleared(reg, 'crypt_1_-2');
  assert.equal(d2.isNew, true);
  reg = d2.state;

  const nextTarget = findNearestDungeonCrypt('MINECRAFT-42', 0, 0, reg.clearedIds);
  assert.ok(nextTarget);
  assert.notEqual(nextTarget.id, 'crypt_1_-2');
});
