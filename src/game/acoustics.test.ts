import assert from 'node:assert/strict';
import test from 'node:test';
import { BlockId } from './blocks';
import {
  generateTrueStereoIR,
  probeVoxelAcoustics,
  resolveAudioEngineCapabilities,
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

test('generateTrueStereoIR produces finite, non-clipping, decorrelated stereo impulse responses up to 192 kHz', () => {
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

  // v1 Beta true 192 kHz Hi-Res cave convolution IR (2.35s * 192000 = 451200 samples)
  const ir192 = generateTrueStereoIR(192000, 'cave');
  assert.equal(ir192.length, Math.floor(192000 * 2.35));
  assert.equal(ir192.left.length, 451200);
  assert.equal(ir192.right.length, 451200);
  let peak192 = 0;
  let diff192 = 0;
  for (let i = 0; i < ir192.length; i += 17) {
    assert.ok(Number.isFinite(ir192.left[i]) && Number.isFinite(ir192.right[i]));
    peak192 = Math.max(peak192, Math.abs(ir192.left[i]), Math.abs(ir192.right[i]));
    diff192 += Math.abs(ir192.left[i] - ir192.right[i]);
  }
  assert.ok(peak192 <= 0.75 && diff192 > 50, `Expected crisp decorrelated 192kHz IR, peak=${peak192}`);
});

test('resolveAudioEngineCapabilities negotiates v1 Beta 24-bit/192kHz 7.1 & Rust 32-bit 655kHz DSP', () => {
  const discrete192 = resolveAudioEngineCapabilities({
    hardwareSampleRate: 192000,
    maxChannelCount: 8,
    sound2Enabled: true,
    rustWasmReady: true,
  });
  assert.equal(discrete192.sampleRateHz, 192000);
  assert.equal(discrete192.irSampleRateHz, 192000);
  assert.equal(discrete192.channelLayout, '7.1 Discrete');
  assert.equal(discrete192.bitDepth, 32);
  assert.equal(discrete192.lfeEnabled, true);
  assert.equal(discrete192.rustDsp655kActive, true);
  assert.ok(discrete192.badgeLabel.includes('192 кГц') && discrete192.badgeLabel.includes('7.1 Discrete'));

  const hrtf192 = resolveAudioEngineCapabilities({
    hardwareSampleRate: 192000,
    maxChannelCount: 2,
    sound2Enabled: true,
    rustWasmReady: false,
  });
  assert.equal(hrtf192.channelLayout, '7.1 HRTF');
  assert.equal(hrtf192.bitDepth, 24);
  assert.equal(hrtf192.rustDsp655kActive, false);

  const dac48WithRust = resolveAudioEngineCapabilities({
    hardwareSampleRate: 48000,
    maxChannelCount: 2,
    sound2Enabled: true,
    rustWasmReady: true,
  });
  assert.equal(dac48WithRust.sampleRateHz, 48000);
  assert.equal(dac48WithRust.channelLayout, '7.1 HRTF');
  assert.equal(dac48WithRust.rustDsp655kActive, true);
  assert.ok(dac48WithRust.badgeLabel.includes('48кГц DAC') && dac48WithRust.badgeLabel.includes('655кГц Rust'));

  const stereoOff = resolveAudioEngineCapabilities({
    hardwareSampleRate: 48000,
    maxChannelCount: 8,
    sound2Enabled: false,
    rustWasmReady: true,
  });
  assert.equal(stereoOff.channelLayout, 'Stereo');
  assert.equal(stereoOff.lfeEnabled, false);
  assert.equal(stereoOff.rustDsp655kActive, false);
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
