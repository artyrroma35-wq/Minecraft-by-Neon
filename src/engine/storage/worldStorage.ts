import type { HeroClassId } from '../../core/classes';
import type { InventoryArray } from '../../core/crafting';
import type { WorldArchetypeId } from '../../core/worldGen';

export interface SavedWorldPayload {
  version: 5;
  savedAt: number;
  seed: string;
  archetype: WorldArchetypeId;
  mode: 'survival' | 'creative';
  heroClass: HeroClassId;
  player: { x: number; y: number; z: number; yaw: number; pitch: number; hp: number; food: number; xpLevel: number };
  timeOfDay: number;
  dayCount: number;
  inventory: InventoryArray;
  modifiedBlocks: [number, number, number, number][];
}

const STORAGE_KEY = 'vneon5_saved_world_v1';

export function saveWorldToLocal(payload: SavedWorldPayload): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadWorldFromLocal(): SavedWorldPayload | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedWorldPayload>;
    if (parsed.version !== 5 || !parsed.seed || !parsed.player) return null;
    return parsed as SavedWorldPayload;
  } catch {
    return null;
  }
}

export function hasSavedWorld(): boolean {
  return loadWorldFromLocal() !== null;
}

export function exportWorldJson(payload: SavedWorldPayload): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vneon5-${payload.seed.toLowerCase()}.vneon.json`;
  a.click();
  URL.revokeObjectURL(url);
}
