import { BlockId, isBlockSolid } from './blocks';
import type { DimensionId } from './dimensions';
import type { SpatialListener, SpatialSource } from './spatialAudio';

export type AcousticZoneId =
  | 'outdoor'
  | 'forest'
  | 'wood_room'
  | 'stone_cave'
  | 'deep_cavern'
  | 'nether'
  | 'end'
  | 'underwater';

export interface AcousticProfile {
  zone: AcousticZoneId;
  labelRu: string;
  /** 0 = completely open sky, 1 = fully enclosed space */
  enclosure: number;
  /** Mean ray bounce distance in blocks */
  avgReflectDist: number;
  /** Share of nearby solid hits that are stone/mineral */
  stoneRatio: number;
  /** Share of nearby solid hits that are wood/planks */
  woodRatio: number;
  /** Share of nearby hits that are leaves/foliage */
  foliageRatio: number;
  /** Convolution reverb send weights (smoothly crossfaded in AudioManager) */
  outdoorReverbSend: number;
  roomReverbSend: number;
  caveReverbSend: number;
  /** Master low-pass cutoff (20000Hz open air, ~420Hz submerged underwater) */
  masterLpfHz: number;
  /** Subterranean cave ambience bed target gain */
  caveAmbienceGain: number;
  /** Nether/End dimension drone gain */
  dimensionDroneGain: number;
}

export interface SoundOcclusionResult {
  /** 0 = clear line of sight, 1 = deeply occluded behind thick stone walls */
  occlusionFactor: number;
  /** Effective low-pass cutoff combining wall occlusion + distance air absorption */
  filterHz: number;
  /** Multiplicative gain attenuation from solid obstacles */
  gainMul: number;
  /** Number of solid barrier units crossed */
  barrierWeight: number;
}

export interface NearbyWorldEmitters {
  campfire: { x: number; y: number; z: number; dist: number } | null;
  water: { x: number; y: number; z: number; dist: number } | null;
  lava: { x: number; y: number; z: number; dist: number } | null;
}

export const ACOUSTIC_ZONE_LABELS_RU: Record<AcousticZoneId, string> = {
  outdoor: 'Открытый воздух',
  forest: 'Лесная крона',
  wood_room: 'Помещение',
  stone_cave: 'Каменная пещера',
  deep_cavern: 'Глубокий грот',
  nether: 'Незер (эхо)',
  end: 'Край (пустота)',
  underwater: 'Под водой',
};

const PROBE_DIRS: ReadonlyArray<readonly [number, number, number]> = [
  // 8 horizontal compass directions
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0.707, 0, 0.707],
  [-0.707, 0, 0.707],
  [0.707, 0, -0.707],
  [-0.707, 0, -0.707],
  // 4 upper diagonal canopy/ceiling rays
  [0.577, 0.577, 0.577],
  [-0.577, 0.577, 0.577],
  [0.577, 0.577, -0.577],
  [-0.577, 0.577, -0.577],
  // Straight up & down
  [0, 1, 0],
  [0, -1, 0],
];

function isWoodMaterial(id: BlockId): boolean {
  return (
    id === BlockId.OakLog ||
    id === BlockId.OakPlanks ||
    id === BlockId.OakSlab ||
    id === BlockId.OakStairs ||
    id === BlockId.OakFence ||
    id === BlockId.BirchLog ||
    id === BlockId.SpruceLog ||
    id === BlockId.CraftingTable ||
    id === BlockId.Chest ||
    id === BlockId.Bookshelf ||
    id === BlockId.DoorClosed ||
    id === BlockId.DoorOpen ||
    id === BlockId.Jukebox ||
    id === BlockId.NoteBlock
  );
}

function isFoliageMaterial(id: BlockId): boolean {
  return (
    id === BlockId.OakLeaves ||
    id === BlockId.BirchLeaves ||
    id === BlockId.SpruceLeaves ||
    id === BlockId.MossBlock
  );
}

function isReflectiveStone(id: BlockId): boolean {
  return (
    id === BlockId.Stone ||
    id === BlockId.Cobblestone ||
    id === BlockId.CobbleSlab ||
    id === BlockId.CobbleStairs ||
    id === BlockId.MossyCobble ||
    id === BlockId.Bricks ||
    id === BlockId.Bedrock ||
    id === BlockId.Deepslate ||
    id === BlockId.Obsidian ||
    id === BlockId.Netherrack ||
    id === BlockId.NetherBricks ||
    id === BlockId.Blackstone ||
    id === BlockId.GildedBlackstone ||
    id === BlockId.EndStone ||
    id === BlockId.PurpurBlock ||
    id === BlockId.CoalOre ||
    id === BlockId.IronOre ||
    id === BlockId.GoldOre ||
    id === BlockId.DiamondOre ||
    id === BlockId.RedstoneOre ||
    id === BlockId.QuartzOre ||
    id === BlockId.EmeraldOre ||
    id === BlockId.AmethystBlock ||
    id === BlockId.Prismarine ||
    id === BlockId.Sandstone ||
    id === BlockId.ChiseledSandstone ||
    id === BlockId.Furnace ||
    id === BlockId.Anvil
  );
}

function blockAcousticBarrierWeight(id: BlockId): number {
  if (!isBlockSolid(id)) return 0;
  if (id === BlockId.Glass || isFoliageMaterial(id)) return 0.28;
  if (isWoodMaterial(id)) return 0.58;
  if (isReflectiveStone(id)) return 1.0;
  return 0.78; // Dirt, Sand, Grass, Snow, etc.
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Sound Physics Remastered-style real-time 3D voxel acoustic raycaster.
 * Casts 14 lightweight rays around the listener's head to detect open air, forest canopy,
 * cozy wooden interiors, echoing stone caves, deep caverns, Nether/End dimensions, and underwater submersion.
 */
export function probeVoxelAcoustics(
  px: number,
  py: number,
  pz: number,
  dimension: DimensionId,
  underwater: boolean,
  getBlock: (x: number, y: number, z: number) => BlockId,
  maxDist = 14,
): AcousticProfile {
  if (underwater) {
    return {
      zone: 'underwater',
      labelRu: ACOUSTIC_ZONE_LABELS_RU.underwater,
      enclosure: 1.0,
      avgReflectDist: 3.5,
      stoneRatio: 0,
      woodRatio: 0,
      foliageRatio: 0,
      outdoorReverbSend: 0.05,
      roomReverbSend: 0.25,
      caveReverbSend: 0.35,
      masterLpfHz: 420,
      caveAmbienceGain: 0,
      dimensionDroneGain: 0,
    };
  }

  let hits = 0;
  let upperHits = 0;
  let totalDist = 0;
  let stoneHits = 0;
  let woodHits = 0;
  let foliageHits = 0;

  for (let ri = 0; ri < PROBE_DIRS.length; ri++) {
    const [dx, dy, dz] = PROBE_DIRS[ri];
    let hitDist = maxDist;
    let hitBlock = BlockId.Air;

    for (let step = 1; step <= maxDist; step++) {
      const bx = Math.floor(px + dx * step);
      const by = Math.floor(py + dy * step);
      const bz = Math.floor(pz + dz * step);
      const b = getBlock(bx, by, bz);
      if (b !== BlockId.Air && b !== BlockId.Water && b !== BlockId.Lava && (isBlockSolid(b) || isFoliageMaterial(b))) {
        hitDist = step;
        hitBlock = b;
        break;
      }
    }

    totalDist += hitDist;
    if (hitBlock !== BlockId.Air) {
      hits++;
      if (dy > 0.2) upperHits++;
      if (isReflectiveStone(hitBlock)) stoneHits++;
      else if (isWoodMaterial(hitBlock)) woodHits++;
      else if (isFoliageMaterial(hitBlock)) foliageHits++;
    }
  }

  const rayCount = PROBE_DIRS.length;
  const hitFrac = hits / rayCount;
  const avgReflectDist = totalDist / rayCount;
  const solidTotal = Math.max(1, hits);
  const stoneRatio = stoneHits / solidTotal;
  const woodRatio = woodHits / solidTotal;
  const foliageRatio = foliageHits / solidTotal;

  // Enclosure considers both fraction of blocked rays AND proximity of enclosing walls/ceiling
  const distFactor = clamp(1 - (avgReflectDist - 2.0) / (maxDist - 2.0), 0, 1);
  const roofClosed = upperHits >= 3 ? 1 : upperHits / 3;
  const enclosure = clamp(hitFrac * 0.58 + distFactor * 0.24 + roofClosed * 0.18, 0, 1);

  if (dimension === 'nether') {
    return {
      zone: 'nether',
      labelRu: ACOUSTIC_ZONE_LABELS_RU.nether,
      enclosure: Math.max(0.55, enclosure),
      avgReflectDist,
      stoneRatio: Math.max(0.6, stoneRatio),
      woodRatio,
      foliageRatio,
      outdoorReverbSend: 0.08,
      roomReverbSend: 0.14,
      caveReverbSend: clamp(0.42 + enclosure * 0.32, 0.35, 0.78),
      masterLpfHz: 18500,
      caveAmbienceGain: 0.18,
      dimensionDroneGain: 0.22,
    };
  }

  if (dimension === 'end') {
    return {
      zone: 'end',
      labelRu: ACOUSTIC_ZONE_LABELS_RU.end,
      enclosure: 0.25,
      avgReflectDist,
      stoneRatio,
      woodRatio,
      foliageRatio,
      outdoorReverbSend: 0.2,
      roomReverbSend: 0.08,
      caveReverbSend: 0.48,
      masterLpfHz: 20000,
      caveAmbienceGain: 0.08,
      dimensionDroneGain: 0.2,
    };
  }

  // Classify Overworld acoustic zone
  let zone: AcousticZoneId = 'outdoor';
  if (enclosure >= 0.58 && (stoneRatio >= 0.42 || py < 18)) {
    zone = py < 16 || avgReflectDist >= 5.2 ? 'deep_cavern' : 'stone_cave';
  } else if (enclosure >= 0.52 && (woodRatio >= 0.28 || upperHits >= 4)) {
    zone = 'wood_room';
  } else if (foliageRatio >= 0.28 && hits >= 4) {
    zone = 'forest';
  }

  let outdoorReverbSend = 0.14;
  let roomReverbSend = 0.04;
  let caveReverbSend = 0.02;
  let caveAmbienceGain = 0;

  if (zone === 'deep_cavern') {
    outdoorReverbSend = 0.02;
    roomReverbSend = 0.12;
    caveReverbSend = clamp(0.55 + enclosure * 0.3, 0.55, 0.85);
    caveAmbienceGain = clamp(0.16 + (1 - Math.min(1, py / 22)) * 0.18, 0.12, 0.34);
  } else if (zone === 'stone_cave') {
    outdoorReverbSend = 0.04;
    roomReverbSend = 0.18;
    caveReverbSend = clamp(0.38 + stoneRatio * 0.34, 0.35, 0.72);
    caveAmbienceGain = clamp(0.1 + enclosure * 0.14, 0.08, 0.24);
  } else if (zone === 'wood_room') {
    outdoorReverbSend = 0.04;
    roomReverbSend = clamp(0.28 + enclosure * 0.28, 0.26, 0.56);
    caveReverbSend = 0.04;
    caveAmbienceGain = 0;
  } else if (zone === 'forest') {
    outdoorReverbSend = 0.22;
    roomReverbSend = 0.1;
    caveReverbSend = 0.03;
    caveAmbienceGain = 0;
  } else {
    // Open sky / plains / mountain peaks: subtle crisp natural outdoor slapback
    outdoorReverbSend = clamp(0.11 + hitFrac * 0.12, 0.1, 0.24);
    roomReverbSend = clamp(enclosure * 0.16, 0, 0.16);
    caveReverbSend = clamp(stoneRatio * enclosure * 0.28, 0, 0.24);
  }

  return {
    zone,
    labelRu: ACOUSTIC_ZONE_LABELS_RU[zone],
    enclosure,
    avgReflectDist,
    stoneRatio,
    woodRatio,
    foliageRatio,
    outdoorReverbSend,
    roomReverbSend,
    caveReverbSend,
    masterLpfHz: 20000,
    caveAmbienceGain,
    dimensionDroneGain: 0,
  };
}

/**
 * Traces a lightweight 3D voxel ray from `source` to `listener` to compute physically
 * plausible wall occlusion muffling + distance air absorption.
 */
export function traceSoundOcclusion(
  listener: SpatialListener,
  source: SpatialSource,
  getBlock?: (x: number, y: number, z: number) => BlockId,
  maxDistance = 32,
): SoundOcclusionResult {
  const dx = source.x - listener.x;
  const dy = source.y - listener.y;
  const dz = source.z - listener.z;
  const dist = Math.hypot(dx, dy, dz);

  // Distance-based high-frequency air absorption (far explosions/thunder lose highs naturally)
  const distRatio = clamp(dist / Math.max(1, maxDistance), 0, 1);
  const airAbsorptionHz = 18500 * Math.pow(0.26, distRatio * distRatio);

  if (!getBlock || dist < 1.35) {
    return {
      occlusionFactor: 0,
      filterHz: Math.round(airAbsorptionHz),
      gainMul: 1,
      barrierWeight: 0,
    };
  }

  // Sample every ~0.75 blocks along the line between listener ears and sound origin,
  // skipping the endpoints themselves so block breaks on a wall aren't self-occluded.
  const steps = Math.min(28, Math.max(2, Math.floor((dist - 1.1) / 0.75)));
  let barrierWeight = 0;
  let lastBx = Number.NaN;
  let lastBy = Number.NaN;
  let lastBz = Number.NaN;

  for (let i = 1; i <= steps; i++) {
    const t = (i / (steps + 1));
    const bx = Math.floor(listener.x + dx * t);
    const by = Math.floor(listener.y + dy * t);
    const bz = Math.floor(listener.z + dz * t);
    if (bx === lastBx && by === lastBy && bz === lastBz) continue;
    lastBx = bx;
    lastBy = by;
    lastBz = bz;

    const w = blockAcousticBarrierWeight(getBlock(bx, by, bz));
    if (w > 0) {
      barrierWeight += w;
      if (barrierWeight >= 4.0) break;
    }
  }

  const occlusionFactor = clamp(barrierWeight / 3.0, 0, 1);
  const occlusionHz = 18500 * Math.pow(460 / 18500, occlusionFactor);
  const filterHz = Math.round(Math.max(420, Math.min(airAbsorptionHz, occlusionHz)));
  const gainMul = clamp(1 - occlusionFactor * 0.64, 0.3, 1);

  return {
    occlusionFactor,
    filterHz,
    gainMul,
    barrierWeight,
  };
}

export interface AudioQualitySpec {
  /** Requested target sample rate for v1 Beta Hi-Res audio (192 kHz) */
  targetSampleRateHz: number;
  /** Actual negotiated WebAudio hardware/context sample rate */
  sampleRateHz: number;
  /** Effective bit depth label (24-bit PCM / 32-bit float Rust DSP) */
  bitDepth: 24 | 32;
  /** Output speaker/spatialization topology */
  channelLayout: '7.1 Discrete' | '7.1 HRTF' | 'Stereo';
  /** Dedicated LFE 58 Hz sub-bass crossover active */
  lfeEnabled: boolean;
  /** Impulse response synthesis sample rate (up to 192 kHz) */
  irSampleRateHz: number;
  /** Rust WASM 32-bit float / 655.35 kHz 7.1 DSP core loaded */
  rustDsp655kActive: boolean;
  /** Compact user-facing quality badge for HUD / Pause Audio Mixer / F3 */
  badgeLabel: string;
}

export interface AudioCapabilityInput {
  hardwareSampleRate: number | null;
  maxChannelCount: number | null;
  sound2Enabled: boolean;
  rustWasmReady: boolean;
}

/**
 * Pure capability negotiator for Minecraft v1 Beta Studio Hi-Res Audio:
 * - Target: 24-bit / 192 kHz Hi-Res + 192 kHz True-Stereo Convolution Reverb IR
 * - Surround: 7.1 Discrete on 8-channel DACs, or 7.1 HRTF Binaural + LFE sub-bass on stereo headsets
 * - v1.1 Rust WASM DSP Core: 32-bit float / 655.35 kHz 7.1 Surround engine when WASM kernel is ready
 */
export function resolveAudioEngineCapabilities(input: AudioCapabilityInput): AudioQualitySpec {
  const targetSampleRateHz = 192000;
  const rawSr =
    typeof input.hardwareSampleRate === 'number' && Number.isFinite(input.hardwareSampleRate) && input.hardwareSampleRate >= 8000
      ? Math.round(input.hardwareSampleRate)
      : targetSampleRateHz;
  const maxCh =
    typeof input.maxChannelCount === 'number' && Number.isFinite(input.maxChannelCount) && input.maxChannelCount >= 1
      ? Math.floor(input.maxChannelCount)
      : 2;

  const isHiRes192 = rawSr >= 176400;
  const channelLayout: AudioQualitySpec['channelLayout'] = !input.sound2Enabled
    ? 'Stereo'
    : maxCh >= 8
      ? '7.1 Discrete'
      : '7.1 HRTF';
  const lfeEnabled = input.sound2Enabled;
  const irSampleRateHz = Math.max(8000, Math.min(192000, rawSr));
  const rustDsp655kActive = Boolean(input.rustWasmReady && input.sound2Enabled);
  const bitDepth: 24 | 32 = rustDsp655kActive ? 32 : 24;

  const srKhz = Math.round(rawSr / 1000);
  const badgeLabel = !input.sound2Enabled
    ? `24-bit / ${srKhz} кГц · Stereo`
    : isHiRes192
      ? rustDsp655kActive
        ? `24-bit / 192 кГц · ${channelLayout} · 32f 655кГц Rust DSP`
        : `24-bit / 192 кГц · ${channelLayout}`
      : rustDsp655kActive
        ? `24-bit / 192 кГц (${srKhz}кГц DAC) · ${channelLayout} · 32f 655кГц Rust`
        : `24-bit / 192 кГц (${srKhz}кГц DAC) · ${channelLayout}`;

  return {
    targetSampleRateHz,
    sampleRateHz: rawSr,
    bitDepth,
    channelLayout,
    lfeEnabled,
    irSampleRateHz,
    rustDsp655kActive,
    badgeLabel,
  };
}

/**
 * Generates deterministic, studio-quality true-stereo Impulse Response buffers
 * (`left` and `right` decorrelated channels with physically modeled early reflections
 * and frequency-damped diffuse late tails) for WebAudio `ConvolverNode`, supporting up to 192 kHz Hi-Res.
 */
export function generateTrueStereoIR(
  sampleRate: number,
  preset: 'outdoor' | 'room' | 'cave',
): { left: Float32Array; right: Float32Array; length: number } {
  const sr = Math.max(8000, Math.min(192000, Math.round(sampleRate)));
  const durationSec = preset === 'cave' ? 2.35 : preset === 'room' ? 0.85 : 0.55;
  const decayRate = preset === 'cave' ? 2.35 : preset === 'room' ? 6.2 : 8.5;
  const preDelayMs = preset === 'cave' ? 22 : preset === 'room' ? 7 : 14;
  const damping = preset === 'cave' ? 0.34 : preset === 'room' ? 0.55 : 0.25;
  const length = Math.max(128, Math.floor(sr * durationSec));

  const left = new Float32Array(length);
  const right = new Float32Array(length);

  // Deterministic PRNG (Mulberry32) so IR synthesis is reproducible and unit-testable
  let seed = preset === 'cave' ? 0x517cc1b7 : preset === 'room' ? 0x2f6e2b1 : 0x9e3779b9;
  const nextRand = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  };

  // 1. Discrete spatial early reflection taps (stereo-offset for natural 3D width)
  const earlyTaps: ReadonlyArray<readonly [number, number, number]> =
    preset === 'cave'
      ? [
          [0.018, 0.52, 0.35],
          [0.031, 0.32, 0.58],
          [0.049, 0.44, 0.26],
          [0.068, 0.22, 0.46],
          [0.095, 0.36, 0.31],
          [0.132, 0.25, 0.34],
        ]
      : preset === 'room'
        ? [
            [0.008, 0.58, 0.38],
            [0.015, 0.34, 0.54],
            [0.024, 0.42, 0.28],
            [0.037, 0.24, 0.36],
            [0.052, 0.22, 0.19],
          ]
        : [
            [0.016, 0.34, 0.22],
            [0.034, 0.18, 0.3],
            [0.058, 0.16, 0.14],
          ];

  for (const [timeSec, gL, gR] of earlyTaps) {
    const idx = Math.min(length - 1, Math.floor(timeSec * sr));
    left[idx] += gL;
    right[idx] += gR;
  }

  // 2. Smooth frequency-damped diffuse late tail (1-pole LPF progressively darkens tail like real walls & air)
  const preDelaySamples = Math.floor((preDelayMs / 1000) * sr);
  let lpL = 0;
  let lpR = 0;

  for (let i = preDelaySamples; i < length; i++) {
    const t = (i - preDelaySamples) / sr;
    const env = Math.exp(-decayRate * t) * Math.min(1, (i - preDelaySamples) / Math.max(1, sr * 0.022));
    // Air absorption increases over time so late cave reverb feels warm, never harsh/hissy
    const alpha = clamp(1 - damping - (t / durationSec) * 0.45, 0.08, 0.85);
    const nL = nextRand();
    const nR = nextRand();
    lpL += alpha * (nL - lpL);
    lpR += alpha * (nR - lpR);
    left[i] += lpL * env * 0.42;
    right[i] += lpR * env * 0.42;
  }

  // Normalize peak safely to ~0.72 so ConvolverNode has generous headroom with zero clipping
  let peak = 0;
  for (let i = 0; i < length; i++) {
    const aL = Math.abs(left[i]);
    const aR = Math.abs(right[i]);
    if (aL > peak) peak = aL;
    if (aR > peak) peak = aR;
  }
  if (peak > 0.0001) {
    const scale = 0.72 / peak;
    for (let i = 0; i < length; i++) {
      left[i] *= scale;
      right[i] *= scale;
    }
  }

  return { left, right, length };
}

/**
 * Scans a lightweight local cube around the player to locate the nearest active
 * Campfire, Water shore, and Lava pool for continuous 3D HRTF environmental emitters.
 */
export function scanNearbyWorldEmitters(
  px: number,
  py: number,
  pz: number,
  getBlock: (x: number, y: number, z: number) => BlockId,
  radius = 7,
): NearbyWorldEmitters {
  const cx = Math.floor(px);
  const cy = Math.floor(py);
  const cz = Math.floor(pz);

  let campfire: NearbyWorldEmitters['campfire'] = null;
  let water: NearbyWorldEmitters['water'] = null;
  let lava: NearbyWorldEmitters['lava'] = null;

  for (let dy = -2; dy <= 2; dy++) {
    const y = cy + dy;
    for (let dz = -radius; dz <= radius; dz++) {
      const z = cz + dz;
      for (let dx = -radius; dx <= radius; dx++) {
        const x = cx + dx;
        const b = getBlock(x, y, z);
        if (b !== BlockId.Campfire && b !== BlockId.Water && b !== BlockId.Lava) continue;
        const dist = Math.hypot(x + 0.5 - px, y + 0.5 - py, z + 0.5 - pz);
        if (b === BlockId.Campfire && (!campfire || dist < campfire.dist)) {
          campfire = { x: x + 0.5, y: y + 0.5, z: z + 0.5, dist };
        } else if (b === BlockId.Water && (!water || dist < water.dist)) {
          water = { x: x + 0.5, y: y + 0.5, z: z + 0.5, dist };
        } else if (b === BlockId.Lava && (!lava || dist < lava.dist)) {
          lava = { x: x + 0.5, y: y + 0.5, z: z + 0.5, dist };
        }
      }
    }
  }

  return { campfire, water, lava };
}
