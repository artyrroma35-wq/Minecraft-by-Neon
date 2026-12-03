import assert from 'node:assert/strict';
import test from 'node:test';
import { BlockId } from './blocks';
import {
  applyAmplifiedRelief,
  computeNeoArchipelagoHeight,
  computeSkyblockColumnBounds,
  cycleWorldPreset,
  getSkyblockIslandForColumn,
  getSuperflatBlockAtY,
  normalizeWorldPreset,
  parseWorldPresetToken,
  SKYBLOCK_SPAWN_ISLAND_Y,
  SUPERFLAT_SURFACE_Y,
} from './worldPresets';

test('cycleWorldPreset and parseWorldPresetToken handle all 5 presets and Russian aliases', () => {
  assert.equal(cycleWorldPreset('default'), 'amplified');
  assert.equal(cycleWorldPreset('amplified'), 'superflat');
  assert.equal(cycleWorldPreset('superflat'), 'skyblock');
  assert.equal(cycleWorldPreset('skyblock'), 'neo_archipelago');
  assert.equal(cycleWorldPreset('neo_archipelago'), 'default');

  assert.equal(parseWorldPresetToken('плоский'), 'superflat');
  assert.equal(parseWorldPresetToken('скайблок'), 'skyblock');
  assert.equal(parseWorldPresetToken('усиленный'), 'amplified');
  assert.equal(parseWorldPresetToken('архипелаг'), 'neo_archipelago');
  assert.equal(parseWorldPresetToken('archipelago'), 'neo_archipelago');
  assert.equal(parseWorldPresetToken('unknown'), null);
  assert.equal(normalizeWorldPreset('invalid'), 'default');

  // Starter island at (0,0) in Neo Archipelago is always well above SEA_LEVEL (12)
  const spawnIslandY = computeNeoArchipelagoHeight(0, 0, 0.2, 0.3, 12, 64);
  assert.ok(spawnIslandY >= 20 && spawnIslandY <= 58);
  // Deep lagoon far from origin with negative island noise drops below sea level
  const lagoonY = computeNeoArchipelagoHeight(120, 120, -0.45, -0.2, 12, 64);
  assert.ok(lagoonY < 12 && lagoonY >= 4);
});

test('getSuperflatBlockAtY builds Bedrock -> Stone -> Dirt -> Grass -> Air layers', () => {
  assert.equal(getSuperflatBlockAtY(0), BlockId.Bedrock);
  assert.equal(getSuperflatBlockAtY(2), BlockId.Stone);
  assert.equal(getSuperflatBlockAtY(5), BlockId.Dirt);
  assert.equal(getSuperflatBlockAtY(SUPERFLAT_SURFACE_Y), BlockId.Grass);
  assert.equal(getSuperflatBlockAtY(SUPERFLAT_SURFACE_Y + 1), BlockId.Air);
});

test('applyAmplifiedRelief boosts highland elevation while clamping inside CHUNK_HEIGHT', () => {
  const high = applyAmplifiedRelief(32, 22, 64);
  assert.ok(high > 40 && high <= 59);
  const capped = applyAmplifiedRelief(60, 22, 64);
  assert.equal(capped, 59);
});

test('Skyblock generates a starter island at (0,0) with tapered underside and void outside', () => {
  const starter = getSkyblockIslandForColumn(0, 0);
  assert.ok(starter);
  assert.equal(starter.topY, SKYBLOCK_SPAWN_ISLAND_Y);
  const centerBounds = computeSkyblockColumnBounds(starter, 0, 0);
  const edgeBounds = computeSkyblockColumnBounds(starter, 5, 0);
  assert.ok(centerBounds && edgeBounds);
  assert.ok(centerBounds.bottomY < edgeBounds.bottomY, 'center should hang deeper than rim');

  // Empty void just outside the starter island
  assert.equal(getSkyblockIslandForColumn(10, 0), null);
});

test('Distant Horizons LOD omits distant pillars in Skyblock and avoids sea flooding in Superflat', async () => {
  const { buildLodRingBuffers } = await import('./distantHorizons');
  const spec = { ringIndex: 0, innerChunks: 2, outerChunks: 4, cellBlocks: 8 };

  const skyblockLod = buildLodRingBuffers(
    {
      dimension: 'overworld',
      worldPreset: 'skyblock',
      getBiomeAt: () => 'Plains',
      getSurfaceHeightAt: () => 0,
    },
    0,
    0,
    spec,
  );
  assert.equal(skyblockLod.opaque, null);
  assert.equal(skyblockLod.water, null);
  assert.equal(skyblockLod.cellCount, 0);

  const superflatLod = buildLodRingBuffers(
    {
      dimension: 'overworld',
      worldPreset: 'superflat',
      getBiomeAt: () => 'Desert',
      getSurfaceHeightAt: () => SUPERFLAT_SURFACE_Y,
    },
    0,
    0,
    spec,
  );
  assert.ok(superflatLod.opaque && superflatLod.opaque.vertexCount > 0);
  assert.equal(superflatLod.water, null, 'Superflat LOD must never flood y=6 with ocean water');
  assert.equal(superflatLod.opaque.maxY, SUPERFLAT_SURFACE_Y + 1);
});
