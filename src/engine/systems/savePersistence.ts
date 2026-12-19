import type { AdvancementId } from '../../game/advancements';
import type { ArmorLoadout } from '../../game/armor';
import type { BeaconEffectId } from '../../game/beacon';
import type { ChestStorageRecord } from '../../game/chestStorage';
import type { InventorySlot } from '../../game/crafting';
import type { DifficultyId } from '../../game/difficulty';
import type { GameRulesState } from '../../game/gamerules';
import type { ColorGradeId } from '../../game/neoRemaster';
import type { BiomeType, WorldModification } from '../../game/world';
import type { WorldPresetId } from '../../game/worldPresets';
import type { PersistedWorldStats } from '../../game/worldStats';
import type { BrewingStandsRecord } from '../../game/brewing';
import type { DungeonRegistryState } from '../../game/dungeons';
import type { QuestJournalState } from '../../game/quests';
import type { WeatherType } from '../sky';

export const SAVE_STORAGE_KEY = 'blockcraft_world_save_v1';

export interface SavedWorldData {
  seed: string;
  mode: 'survival' | 'creative';
  difficulty?: DifficultyId;
  worldPreset?: WorldPresetId;
  colorGrade?: ColorGradeId;
  structuresBuilt?: number;
  biomesVisited?: BiomeType[];
  bestComboStreak?: number;
  gameRules?: GameRulesState;
  stats?: PersistedWorldStats;
  player: { x: number; y: number; z: number; yaw: number; pitch: number };
  spawnPoint?: { x: number; y: number; z: number };
  weather?: WeatherType;
  openedChests?: string[];
  chests?: ChestStorageRecord;
  advancements?: AdvancementId[];
  hp: number;
  hunger: number;
  xpLevel: number;
  xpProgress: number;
  timeOfDay: number;
  dayCount: number;
  inventory: InventorySlot[];
  offhandSlot?: InventorySlot;
  beacons?: Array<{ x: number; y: number; z: number; effect: BeaconEffectId | null }>;
  armor?: ArmorLoadout;
  selectedSlot: number;
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  modifications: WorldModification[];
  brewingStands?: BrewingStandsRecord;
  dungeons?: DungeonRegistryState;
  quests?: QuestJournalState;
}

export function hasSavedWorld(): boolean {
  try {
    return Boolean(localStorage.getItem(SAVE_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function writeSavedWorldToStorage(data: SavedWorldData): boolean {
  try {
    localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function readSavedWorldFromStorage(): SavedWorldData | null {
  try {
    const raw = localStorage.getItem(SAVE_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SavedWorldData;
  } catch {
    return null;
  }
}
