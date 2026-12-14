import assert from 'node:assert/strict';
import test from 'node:test';
import { BlockId } from './blocks';
import {
  generateTrueStereoIR,
  probeVoxelAcoustics,
  scanNearbyWorldEmitters,
  traceSoundOcclusion,
} from './acoustics';

test('probeVoxelAcoustics distinguishes open air, wooden room, stone cave, and underwater', () => {
  // 1. Open sunlit grass plain (only ground at y <= 24)
  const openPlain = probeVoxelAcoustics(0, 26.5, 0, 'overworld', false, (_x, y, _z) =>
    y <= 24 ? BlockId.Grass : BlockId.Air,
  );
  assert.equal(openPlain.zone, 'outdoor');
  assert.ok(openPlain.enclosure < 0.25);
  assert.ok(openPlain.caveReverbSend < 0.1);
  assert.equal(openPlain.masterLpfHz, 20000);

  // 2. Enclosed wooden cabin (walls & roof of Oak Planks around player)
  const woodCabin = probeVoxelAcoustics(0, 26.5, 0, 'overworld', false, (x, y, z) => {
    if (y <= 24 || y >= 29) return BlockId.OakPlanks;
    if (Math.abs(x) >= 3 || Math.abs(z) >= 3) return BlockId.OakPlanks;
    return BlockId.Air;
  });
  assert.equal(woodCabin.zone, 'wood_room');
  assert.ok(woodCabin.roomReverbSend >= 0.35);
  assert.ok(woodCabin.woodRatio > 0.8);

  // 3. Deep stone cavern (y = 10 surrounded by Stone)
  const stoneCavern = probeVoxelAcoustics(0, 10.5, 0, 'overworld', false, (x, y, z) => {
    if (y <= 8 || y >= 15) return BlockId.Stone;
    if (Math.abs(x) >= 6 || Math.abs(z) >= 6) return BlockId.Stone;
    return BlockId.Air;
  });
  assert.equal(stoneCavern.zone, 'deep_cavern');
  assert.ok(stoneCavern.caveReverbSend >= 0.55);
  assert.ok(stoneCavern.caveAmbienceGain >= 0.15);

  // 4. Underwater submersion applies heavy LPF muffling across all audio
  const submerged = probeVoxelAcoustics(0, 18, 0, 'overworld', true, () => BlockId.Water);
  assert.equal(submerged.zone, 'underwater');
  assert.ok(submerged.masterLpfHz <= 450);
});

test('traceSoundOcclusion keeps clear sounds crisp and heavily muffles sounds behind stone walls', () => {
  const listener = { x: 0.5, y: 26.5, z: 0.5, yaw: 0 };
  const source = { x: 8.5, y: 26.5, z: 0.5 };

  const clear = traceSoundOcclusion(listener, source, () => BlockId.Air, 32);
  assert.equal(clear.occlusionFactor, 0);
  assert.equal(clear.gainMul, 1);
  assert.ok(clear.filterHz > 12000);

  // Two thick stone walls at x = 3 and x = 5 between listener and sound
  const occluded = traceSoundOcclusion(
    listener,
    source,
    (x) => (x === 3 || x === 4 || x === 5 ? BlockId.Stone : BlockId.Air),
    32,
  );
  assert.ok(occluded.occlusionFactor >= 0.75, `Expected heavy occlusion, got ${occluded.occlusionFactor}`);
  assert.ok(occluded.filterHz < 1600, `Expected muffled low-pass filter, got ${occluded.filterHz}Hz`);
  assert.ok(occluded.gainMul < 0.6);
});

test('generateTrueStereoIR produces finite, non-clipping, decorrelated stereo impulse responses', () => {
  for (const preset of ['outdoor', 'room', 'cave'] as const) {
    const ir = generateTrueStereoIR(44100, preset);
    assert.equal(ir.left.length, ir.length);
    assert.equal(ir.right.length, ir.length);

    let peak = 0;
    let diffSum = 0;
    for (let i = 0; i < ir.length; i++) {
      assert.ok(Number.isFinite(ir.left[i]) && Number.isFinite(ir.right[i]));
      peak = Math.max(peak, Math.abs(ir.left[i]), Math.abs(ir.right[i]));
      diffSum += Math.abs(ir.left[i] - ir.right[i]);
    }
    assert.ok(peak > 0.5 && peak <= 0.75, `Unexpected IR peak ${peak} for ${preset}`);
    assert.ok(diffSum > 10, `Expected true stereo decorrelation for ${preset}`);
  }
});

test('scanNearbyWorldEmitters finds nearest campfire, water, and lava coordinates', () => {
  const emitters = scanNearbyWorldEmitters(0, 26, 0, (x, y, z) => {
    if (x === 3 && y === 26 && z === -2) return BlockId.Campfire;
    if (x === -4 && y === 25 && z === 4) return BlockId.Water;
    if (x === 6 && y === 25 && z === 6) return BlockId.Lava;
    return BlockId.Air;
  });

  assert.ok(emitters.campfire);
  assert.equal(emitters.campfire.x, 3.5);
  assert.equal(emitters.campfire.z, -1.5);
  assert.ok(emitters.water);
  assert.ok(emitters.lava);
});
