import {
  readSavedWorldFromStorage,
  type SavedWorldData,
  writeSavedWorldToStorage,
} from './savePersistence';

export interface SavedWorldSlotMeta {
  id: string;
  name: string;
  seed: string;
  mode: 'survival' | 'creative';
  dayCount: number;
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  createdAt: number;
  updatedAt: number;
}

export interface SavedWorldSlotRecord {
  meta: SavedWorldSlotMeta;
  data: SavedWorldData;
}

export interface ExportedWorldFileV1 {
  format: 'minecraft-by-neon-world';
  version: 1;
  exportedAt: string;
  meta: SavedWorldSlotMeta;
  data: SavedWorldData;
}

const DB_NAME = 'minecraft_by_neon_worlds_v1';
const DB_VERSION = 1;
const STORE_SLOTS = 'world_slots';
const FALLBACK_KEY = 'minecraft_by_neon_world_slots_fallback_v1';
const MAX_WORLD_NAME_LEN = 36;

export function sanitizeWorldSlotName(raw: string, fallbackSeed = 'MINECRAFT-42'): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_WORLD_NAME_LEN);
  return cleaned.length > 0 ? cleaned : `Мир ${fallbackSeed.slice(0, 14)}`;
}

export function formatWorldExportFilename(name: string): string {
  const slug = sanitizeWorldSlotName(name, 'world')
    .toLowerCase()
    .replace(/[^a-z0-9а-яё_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return `${slug || 'minecraft-world'}.mcworld.json`;
}

export function buildExportedWorldFile(meta: SavedWorldSlotMeta, data: SavedWorldData): ExportedWorldFileV1 {
  return {
    format: 'minecraft-by-neon-world',
    version: 1,
    exportedAt: new Date().toISOString(),
    meta: { ...meta },
    data,
  };
}

export function isValidSavedWorldData(val: unknown): val is SavedWorldData {
  if (!val || typeof val !== 'object') return false;
  const obj = val as Record<string, unknown>;
  if (typeof obj.seed !== 'string' || obj.seed.trim().length === 0) return false;
  if (obj.mode !== 'survival' && obj.mode !== 'creative') return false;
  if (!obj.player || typeof obj.player !== 'object') return false;
  const p = obj.player as Record<string, unknown>;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) return false;
  if (!Array.isArray(obj.inventory) || !Array.isArray(obj.modifications)) return false;
  return true;
}

export function parseImportedWorldFile(rawText: string): { name: string; data: SavedWorldData } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Файл не является корректным JSON.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Пустой или повреждённый файл мира.');
  }
  const obj = parsed as Record<string, unknown>;

  // Wrapped v1 export format
  if (obj.format === 'minecraft-by-neon-world' && obj.data && isValidSavedWorldData(obj.data)) {
    const metaName =
      obj.meta && typeof obj.meta === 'object' && typeof (obj.meta as Record<string, unknown>).name === 'string'
        ? ((obj.meta as Record<string, unknown>).name as string)
        : `Импорт (${obj.data.seed})`;
    return {
      name: sanitizeWorldSlotName(metaName, obj.data.seed),
      data: obj.data,
    };
  }

  // Direct SavedWorldData JSON (compatible with Google Drive exports too!)
  if (isValidSavedWorldData(obj)) {
    return {
      name: sanitizeWorldSlotName(`Импорт (${obj.seed})`, obj.seed),
      data: obj,
    };
  }

  throw new Error('Неподдерживаемый формат файла мира (.mcworld.json).');
}

function generateSlotId(): string {
  return `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Multi-World persistence manager inspired by IndexedDB world-slot storage.
 * Uses IndexedDB in modern browsers for large worlds (hundreds of thousands of block edits)
 * with an automatic memory/localStorage fallback for headless tests and restricted environments.
 */
export class MultiWorldStorage {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private readonly memoryFallback = new Map<string, SavedWorldSlotRecord>();
  private readonly useIndexedDb: boolean;
  private migratedLegacy = false;

  constructor(options: { useIndexedDb?: boolean } = {}) {
    this.useIndexedDb = options.useIndexedDb ?? (typeof indexedDB !== 'undefined');
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (!this.useIndexedDb || typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_SLOTS)) {
              db.createObjectStore(STORE_SLOTS, { keyPath: 'meta.id' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.dbPromise;
  }

  private readFallbackRecords(): SavedWorldSlotRecord[] {
    if (this.memoryFallback.size > 0) {
      return Array.from(this.memoryFallback.values());
    }
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(FALLBACK_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as SavedWorldSlotRecord[];
          if (Array.isArray(parsed)) {
            for (const rec of parsed) {
              if (rec?.meta?.id && isValidSavedWorldData(rec.data)) {
                this.memoryFallback.set(rec.meta.id, rec);
              }
            }
          }
        }
      }
    } catch {
      // ignore storage access errors
    }
    return Array.from(this.memoryFallback.values());
  }

  private flushFallbackRecords(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        const list = Array.from(this.memoryFallback.values());
        localStorage.setItem(FALLBACK_KEY, JSON.stringify(list));
      }
    } catch {
      // ignore quota errors in fallback mode; memoryFallback still works for current session
    }
  }

  private async ensureLegacyMigrated(): Promise<void> {
    if (this.migratedLegacy) return;
    this.migratedLegacy = true;
    const existing = await this.readAllRecordsRaw();
    if (existing.length > 0) return;
    const legacy = readSavedWorldFromStorage();
    if (legacy && isValidSavedWorldData(legacy)) {
      await this.saveWorldSlot({
        id: 'legacy_primary',
        name: `Основной мир (${legacy.seed})`,
        data: legacy,
      });
    }
  }

  private async readAllRecordsRaw(): Promise<SavedWorldSlotRecord[]> {
    const db = await this.openDb();
    if (!db) {
      return this.readFallbackRecords();
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_SLOTS, 'readonly');
        const store = tx.objectStore(STORE_SLOTS);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as SavedWorldSlotRecord[]) ?? []);
        req.onerror = () => resolve(this.readFallbackRecords());
      } catch {
        resolve(this.readFallbackRecords());
      }
    });
  }

  async listWorlds(): Promise<SavedWorldSlotMeta[]> {
    await this.ensureLegacyMigrated();
    const records = await this.readAllRecordsRaw();
    return records
      .map((r) => ({ ...r.meta }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async loadWorldSlot(id: string): Promise<SavedWorldSlotRecord | null> {
    await this.ensureLegacyMigrated();
    const db = await this.openDb();
    if (!db) {
      this.readFallbackRecords();
      return this.memoryFallback.get(id) ?? null;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_SLOTS, 'readonly');
        const req = tx.objectStore(STORE_SLOTS).get(id);
        req.onsuccess = () => resolve((req.result as SavedWorldSlotRecord | undefined) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async saveWorldSlot(input: {
    id?: string | null;
    name: string;
    data: SavedWorldData;
  }): Promise<SavedWorldSlotMeta> {
    const now = Date.now();
    const existing = input.id ? await this.loadWorldSlot(input.id) : null;
    const id = existing?.meta.id ?? input.id ?? generateSlotId();
    const meta: SavedWorldSlotMeta = {
      id,
      name: sanitizeWorldSlotName(input.name, input.data.seed),
      seed: input.data.seed,
      mode: input.data.mode,
      dayCount: input.data.dayCount,
      blocksMined: input.data.blocksMined,
      blocksPlaced: input.data.blocksPlaced,
      mobsDefeated: input.data.mobsDefeated,
      createdAt: existing?.meta.createdAt ?? now,
      updatedAt: now,
    };
    const record: SavedWorldSlotRecord = { meta, data: input.data };

    // Also mirror latest world to legacy quick-continue key for seamless backwards compatibility
    writeSavedWorldToStorage(input.data);

    const db = await this.openDb();
    if (!db) {
      this.readFallbackRecords();
      this.memoryFallback.set(id, record);
      this.flushFallbackRecords();
      return meta;
    }

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_SLOTS, 'readwrite');
        tx.objectStore(STORE_SLOTS).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    return meta;
  }

  async deleteWorldSlot(id: string): Promise<boolean> {
    const db = await this.openDb();
    if (!db) {
      this.readFallbackRecords();
      const deleted = this.memoryFallback.delete(id);
      this.flushFallbackRecords();
      return deleted;
    }
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_SLOTS, 'readwrite');
        tx.objectStore(STORE_SLOTS).delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch {
        resolve(false);
      }
    });
  }
}

export const multiWorldStorage = new MultiWorldStorage();
