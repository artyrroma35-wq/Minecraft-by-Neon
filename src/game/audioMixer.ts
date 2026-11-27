import { EffectivePrecipitation } from './weatherSim';
import { BiomeType } from './world';

export type AudioChannel = 'master' | 'sfx' | 'ambient' | 'music';

export interface AudioSettings {
  master: number;
  sfx: number;
  ambient: number;
  music: number;
  muted: boolean;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  master: 0.85,
  sfx: 0.9,
  ambient: 0.7,
  music: 0.55,
  muted: false,
};

export interface AmbientEnvironmentState {
  biome: BiomeType;
  weather: EffectivePrecipitation;
  weatherIntensity: number;
  isNight: boolean;
  underwater: boolean;
  sheltered: boolean;
  altitude: number;
}

export type WildlifeMode = 'none' | 'birds' | 'crickets';

export interface AmbientMixTargets {
  rainGain: number;
  rainFilterHz: number;
  windGain: number;
  windFilterHz: number;
  underwaterGain: number;
  wildlifeMode: WildlifeMode;
}

export type MovementSfxKind = 'none' | 'land_soft' | 'land_heavy' | 'splash_enter' | 'splash_exit';

export function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export function computeBusGain(master: number, channel: number, muted: boolean): number {
  if (muted) return 0;
  return clampVolume(master) * clampVolume(channel);
}

/**
 * Pure environmental soundscape mixer computing continuous gain & filter targets
 * for rain, wind, underwater ambience, and biome/time-of-day wildlife.
 */
export function computeAmbientMix(env: AmbientEnvironmentState): AmbientMixTargets {
  if (env.underwater) {
    return {
      rainGain: 0,
      rainFilterHz: 400,
      windGain: 0,
      windFilterHz: 250,
      underwaterGain: 0.24,
      wildlifeMode: 'none',
    };
  }

  const intensity = clampVolume(env.weatherIntensity);

  // Continuous rain bed (warmer & muffled indoors under roofs)
  const rainActive = env.weather === 'rain' && intensity > 0.05;
  const rainGain = rainActive ? (env.sheltered ? 0.045 : 0.13) * intensity : 0;
  const rainFilterHz = env.sheltered ? 580 : 1650;

  // Continuous wind bed (gentle breeze normally; stronger in snow, Desert, or high Snowy Peaks)
  const altBoost = Math.max(0, Math.min(1, (env.altitude - 30) / 18));
  let baseWind = 0.018 + altBoost * 0.035;
  if (env.biome === 'Snowy Peaks') baseWind += 0.025;
  else if (env.biome === 'Desert') baseWind += 0.015;
  if (env.weather === 'snow') baseWind += 0.055 * intensity;
  else if (env.weather === 'rain') baseWind += 0.02 * intensity;

  const windGain = env.sheltered ? baseWind * 0.35 : baseWind;
  const windFilterHz =
    env.weather === 'snow' || env.biome === 'Snowy Peaks'
      ? env.sheltered
        ? 380
        : 760
      : env.sheltered
        ? 300
        : 520;

  // Wildlife chorus: daytime birds in lush temperate biomes, nighttime crickets when clear & outdoors
  const temperate = env.biome === 'Plains' || env.biome === 'Oak Forest' || env.biome === 'Birch Forest';
  let wildlifeMode: WildlifeMode = 'none';
  if (temperate && !env.sheltered && env.weather === 'none') {
    wildlifeMode = env.isNight ? 'crickets' : 'birds';
  }

  return {
    rainGain,
    rainFilterHz,
    windGain,
    windFilterHz,
    underwaterGain: 0,
    wildlifeMode,
  };
}

/**
 * Classifies frame-to-frame player locomotion transitions for landing & water splash SFX.
 */
export function getMovementSfxKind(
  wasOnGround: boolean,
  isOnGround: boolean,
  wasInWater: boolean,
  isInWater: boolean,
  fallDistance: number,
): MovementSfxKind {
  if (!wasInWater && isInWater) return 'splash_enter';
  if (wasInWater && !isInWater) return 'splash_exit';
  if (!wasOnGround && isOnGround && !isInWater) {
    if (fallDistance >= 3.2) return 'land_heavy';
    if (fallDistance >= 0.45) return 'land_soft';
  }
  return 'none';
}

export function serializeAudioSettings(settings: AudioSettings): string {
  return JSON.stringify({
    master: clampVolume(settings.master),
    sfx: clampVolume(settings.sfx),
    ambient: clampVolume(settings.ambient),
    music: clampVolume(settings.music),
    muted: Boolean(settings.muted),
  });
}

export function parseAudioSettings(raw: string | null): AudioSettings {
  if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      master: parsed.master !== undefined ? clampVolume(Number(parsed.master)) : DEFAULT_AUDIO_SETTINGS.master,
      sfx: parsed.sfx !== undefined ? clampVolume(Number(parsed.sfx)) : DEFAULT_AUDIO_SETTINGS.sfx,
      ambient: parsed.ambient !== undefined ? clampVolume(Number(parsed.ambient)) : DEFAULT_AUDIO_SETTINGS.ambient,
      music: parsed.music !== undefined ? clampVolume(Number(parsed.music)) : DEFAULT_AUDIO_SETTINGS.music,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_AUDIO_SETTINGS.muted,
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}
