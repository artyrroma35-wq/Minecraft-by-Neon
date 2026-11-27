import { BlockId } from './blocks';

export type MusicDiscId = BlockId.DiscCat | BlockId.DiscStal | BlockId.DiscPigstep;

export interface MusicDiscInfo {
  id: MusicDiscId;
  title: string;
  subtitle: string;
  accent: string;
  tempoBpm: number;
  wave: 'triangle' | 'sine' | 'sawtooth';
  /** Melody frequencies in Hz (0 = rest) */
  melody: readonly number[];
  /** Bass frequencies in Hz (0 = rest) */
  bass: readonly number[];
}

export const MUSIC_DISCS: Record<MusicDiscId, MusicDiscInfo> = {
  [BlockId.DiscCat]: {
    id: BlockId.DiscCat,
    title: 'Meadow Sunrise',
    subtitle: 'Chip-Marimba Overworld Theme',
    accent: '#4ade80',
    tempoBpm: 118,
    wave: 'triangle',
    melody: [
      523.25, 659.25, 783.99, 659.25, 880.0, 783.99, 659.25, 587.33,
      523.25, 587.33, 659.25, 783.99, 1046.5, 880.0, 783.99, 0,
    ],
    bass: [
      130.81, 0, 196.0, 0, 174.61, 0, 196.0, 0,
      130.81, 0, 164.81, 0, 196.0, 0, 146.83, 0,
    ],
  },
  [BlockId.DiscStal]: {
    id: BlockId.DiscStal,
    title: 'Midnight Lounge',
    subtitle: 'Smoky Lantern Jazz',
    accent: '#60a5fa',
    tempoBpm: 96,
    wave: 'sine',
    melody: [
      392.0, 466.16, 523.25, 0, 587.33, 523.25, 466.16, 392.0,
      349.23, 440.0, 523.25, 0, 466.16, 392.0, 349.23, 0,
    ],
    bass: [
      116.54, 146.83, 174.61, 146.83, 130.81, 164.81, 196.0, 164.81,
      116.54, 146.83, 174.61, 196.0, 130.81, 0, 146.83, 0,
    ],
  },
  [BlockId.DiscPigstep]: {
    id: BlockId.DiscPigstep,
    title: 'Pigstep Groove',
    subtitle: 'Nether Synth Bassline',
    accent: '#f59e0b',
    tempoBpm: 132,
    wave: 'sawtooth',
    melody: [
      440.0, 0, 523.25, 587.33, 659.25, 0, 587.33, 523.25,
      440.0, 392.0, 440.0, 0, 659.25, 783.99, 659.25, 523.25,
    ],
    bass: [
      110.0, 110.0, 0, 130.81, 146.83, 0, 130.81, 98.0,
      110.0, 110.0, 0, 164.81, 146.83, 130.81, 110.0, 98.0,
    ],
  },
};

export function isMusicDisc(id: BlockId | null | undefined): id is MusicDiscId {
  return id === BlockId.DiscCat || id === BlockId.DiscStal || id === BlockId.DiscPigstep;
}

export function getMusicDiscInfo(id: BlockId | null | undefined): MusicDiscInfo | null {
  if (!isMusicDisc(id)) return null;
  return MUSIC_DISCS[id];
}

/**
 * Maps raw food items to their cooked counterparts when roasted directly over a Campfire.
 */
export function getCampfireCookResult(id: BlockId | null | undefined): BlockId | null {
  switch (id) {
    case BlockId.RawBeef:
      return BlockId.CookedBeef;
    case BlockId.RawPorkchop:
      return BlockId.CookedPorkchop;
    case BlockId.RawChicken:
      return BlockId.CookedChicken;
    case BlockId.RawFish:
      return BlockId.CookedFish;
    default:
      return null;
  }
}

/**
 * Returns dynamic handheld light intensity (0..1) for items held in main hand or offhand.
 */
export function getDynamicHeldLightStrength(id: BlockId | null | undefined): number {
  switch (id) {
    case BlockId.Lantern:
    case BlockId.Glowstone:
    case BlockId.Beacon:
    case BlockId.Campfire:
    case BlockId.LavaBucket:
      return 1.0;
    case BlockId.Torch:
    case BlockId.GlowVines:
      return 0.85;
    case BlockId.BlazeRod:
    case BlockId.NetherStar:
      return 0.65;
    default:
      return 0;
  }
}

/**
 * Computes Horse leap vertical velocity (m/s) from normalized jump charge bar (0..1).
 * A full charge reaches ~3.6 blocks high (clearing fences & hills effortlessly).
 */
export function computeHorseJumpVelocity(charge01: number): number {
  const c = Math.max(0, Math.min(1, charge01));
  return 8.6 + c * 6.4;
}
