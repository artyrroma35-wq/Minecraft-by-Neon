import test from 'node:test';
import assert from 'node:assert/strict';
import { BlockId, BLOCK_MINIMAP_HEX_LUT } from '../../game/blocks';
import { MinimapSampler, sampleWorldMapGrid } from './mapSampler';

test('MinimapSampler caches terrain grid and recomputes only on move, terrain bump, or dimension change', () => {
  const sampler = new MinimapSampler(5, 2);
  let calls = 0;
  let terrainVersion = 1;
  const world = {
    get terrainVersion() {
      return terrainVersion;
    },
    getMinimapTopBlock(wx: number, wz: number): BlockId {
      calls++;
      return (wx + wz) % 2 === 0 ? BlockId.Grass : BlockId.Water;
    },
  };

  const s1 = sampler.sample(world, 'overworld', 10.2, -4.8, 0.5, [], []);
  assert.equal(calls, 25);
  assert.equal(s1.terrainVersion, 1);
  assert.equal(s1.gridSize, 5);
  assert.equal(s1.colors.length, 25);

  // Sub-block movement with unchanged terrainVersion should hit cache (0 new reads)
  const s2 = sampler.sample(world, 'overworld', 10.9, -4.1, 1.2, [], []);
  assert.equal(calls, 25);
  assert.equal(s2.terrainVersion, 1);
  assert.equal(s2.yaw, 1.2);

  // Moving to another integer block invalidates cache
  const s3 = sampler.sample(world, 'overworld', 11.1, -4.1, 1.2, [], []);
  assert.equal(calls, 50);
  assert.equal(s3.terrainVersion, 2);

  // Terrain edit version bump invalidates cache
  terrainVersion = 2;
  const s4 = sampler.sample(world, 'overworld', 11.1, -4.1, 1.2, [], []);
  assert.equal(calls, 75);
  assert.equal(s4.terrainVersion, 3);

  // Dimension change invalidates cache
  const s5 = sampler.sample(world, 'nether', 11.1, -4.1, 1.2, [], []);
  assert.equal(calls, 100);
  assert.equal(s5.terrainVersion, 4);
});

test('MinimapSampler filters dead mobs, out-of-range markers, and cross-dimension players', () => {
  const sampler = new MinimapSampler(21, 2); // half = 10, maxRange = 20
  const world = {
    terrainVersion: 1,
    getMinimapTopBlock: () => BlockId.Grass,
  };

  const data = sampler.sample(
    world,
    'overworld',
    0,
    0,
    0,
    [
      { x: 10, z: -10, dead: false, dyingTimer: 0, hostile: true },
      { x: 5, z: 5, dead: true, dyingTimer: 0, hostile: false },
      { x: 5, z: 5, dead: false, dyingTimer: 0.4, hostile: false },
      { x: 25, z: 0, dead: false, dyingTimer: 0, hostile: true }, // out of range (> 20)
    ],
    [
      { x: -10, z: 10, dimension: 'overworld', color: '#38bdf8' },
      { x: 2, z: 2, dimension: 'nether', color: '#f97316' },
      { x: 40, z: 0, dimension: 'overworld', color: '#a855f7' }, // out of range
    ],
  );

  assert.equal(data.mobs.length, 1);
  assert.deepEqual(data.mobs[0], { dx: 0.5, dz: -0.5, hostile: true });
  assert.equal(data.players.length, 1);
  assert.deepEqual(data.players[0], { dx: -0.5, dz: 0.5, color: '#38bdf8' });
});

test('sampleWorldMapGrid uses loaded surface blocks and falls back to biome palette for unloaded chunks', () => {
  const world = {
    findHighestSolidYIfLoaded(wx: number, wz: number): number {
      return wx === 0 && wz === 0 ? 32 : 0;
    },
    getBlock(): BlockId {
      return BlockId.Sand;
    },
    getBiomeAt(wx: number): 'Desert' | 'Snowy Peaks' | 'Plains' {
      if (wx < 0) return 'Desert';
      if (wx > 0) return 'Snowy Peaks';
      return 'Plains';
    },
  };

  const sample = sampleWorldMapGrid(world, 0, 0, 2, 2); // 3x3 grid: wx/wz in [-2, 0, 2]
  assert.equal(sample.size, 3);
  assert.equal(sample.colors.length, 9);
  assert.equal(sample.colors[0], '#c2b280'); // wx=-2 -> Desert
  assert.equal(sample.colors[4], BLOCK_MINIMAP_HEX_LUT[BlockId.Sand]); // center (0,0) loaded block
  assert.equal(sample.colors[8], '#cbd5e1'); // wx=2 -> Snowy Peaks
});
