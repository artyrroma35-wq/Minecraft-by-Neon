import type { BlockId } from '../game/blocks';
import { tBiome, tDimension, tItemName } from '../game/i18n';
import type { WorldWaypoint } from '../game/expansions';
import type { BiomeType } from '../game/world';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';

export interface SpreadsheetSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface SheetTabMeta {
  sheetId: number;
  title: string;
  rowCount: number;
  columnCount: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: SheetTabMeta[];
}

export interface SheetWorldStatsInput {
  seed: string;
  mode: 'survival' | 'creative';
  dimension: 'overworld' | 'nether' | 'end';
  dayCount: number;
  biome: BiomeType;
  x: number;
  y: number;
  z: number;
  blocksMined: number;
  blocksPlaced: number;
  mobsDefeated: number;
  xpLevel: number;
  advancementsUnlocked: number;
  advancementsTotal: number;
}

export interface SheetInventorySlotLike {
  id: BlockId;
  count: number;
  durability?: number;
  maxDurability?: number;
  customName?: string;
  enchantments?: Record<string, number>;
}

export class SheetsAuthError extends Error {
  constructor(message = 'Сессия Google Таблиц истекла или не выданы права. Войдите через Google снова.') {
    super(message);
    this.name = 'SheetsAuthError';
  }
}

export const STATS_SHEET_TITLE = 'Статистика';
export const INVENTORY_SHEET_TITLE = 'Инвентарь';
export const WAYPOINTS_SHEET_TITLE = 'Метки';

export const STATS_HEADERS = [
  'Дата',
  'Сид',
  'Режим',
  'Измерение',
  'День',
  'Биом',
  'Координаты (X, Y, Z)',
  'Добыто блоков',
  'Поставлено блоков',
  'Побеждено мобов',
  'Уровень XP',
  'Достижения',
] as const;

export const INVENTORY_HEADERS = [
  'Слот',
  'Предмет',
  'ID блока',
  'Количество',
  'Прочность',
  'Зачарования',
] as const;

export const WAYPOINTS_HEADERS = [
  'Название',
  'X',
  'Y',
  'Z',
  'Измерение',
  'Цвет',
] as const;

/** Safely wraps any Google Sheets tab name in single quotes for A1 notation */
export function quoteSheetTitle(sheetTitle: string): string {
  const escaped = sheetTitle.replace(/'/g, "''");
  return `'${escaped}'`;
}

/** Builds a valid A1 range string without hardcoding 'Sheet1' */
export function buildA1Range(sheetTitle: string, cellRange = 'A1:Z200'): string {
  return `${quoteSheetTitle(sheetTitle)}!${cellRange}`;
}

/** Extracts a Google Spreadsheet ID from either a full docs.google.com URL or a raw ID */
export function parseSpreadsheetIdFromInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]{10,})/);
  if (urlMatch) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{16,}$/.test(trimmed)) return trimmed;
  return null;
}

/** Serializes current Minecraft session statistics into a single Google Sheets row */
export function buildWorldStatsRow(stats: SheetWorldStatsInput, timestampIso = new Date().toISOString()): (string | number)[] {
  const dateStr = timestampIso.replace('T', ' ').slice(0, 19);
  const modeLabel = stats.mode === 'creative' ? 'Творчество' : 'Выживание';
  const coords = `${Math.round(stats.x)}, ${Math.round(stats.y)}, ${Math.round(stats.z)}`;
  return [
    dateStr,
    stats.seed,
    modeLabel,
    tDimension(stats.dimension),
    stats.dayCount,
    tBiome(stats.biome),
    coords,
    stats.blocksMined,
    stats.blocksPlaced,
    stats.mobsDefeated,
    stats.xpLevel,
    `${stats.advancementsUnlocked}/${stats.advancementsTotal}`,
  ];
}

/** Serializes non-empty player inventory slots (plus optional offhand) into Google Sheets rows */
export function buildInventoryRows(
  inventory: ReadonlyArray<SheetInventorySlotLike | null>,
  offhand?: SheetInventorySlotLike | null,
): (string | number)[][] {
  const rows: (string | number)[][] = [[...INVENTORY_HEADERS]];
  const formatSlot = (label: string, slot: SheetInventorySlotLike) => {
    const name = slot.customName?.trim() ? `${slot.customName.trim()} (${tItemName(slot.id)})` : tItemName(slot.id);
    const durabilityText =
      typeof slot.durability === 'number' && typeof slot.maxDurability === 'number' && slot.maxDurability > 0
        ? `${slot.durability}/${slot.maxDurability}`
        : '—';
    const enchEntries = slot.enchantments ? Object.entries(slot.enchantments).filter(([, lvl]) => lvl > 0) : [];
    const enchText = enchEntries.length > 0 ? enchEntries.map(([k, v]) => `${k} ${v}`).join(', ') : '—';
    rows.push([label, name, slot.id, slot.count, durabilityText, enchText]);
  };

  if (offhand && offhand.count > 0) {
    formatSlot('Левая рука', offhand);
  }
  inventory.forEach((slot, idx) => {
    if (!slot || slot.count <= 0) return;
    const label = idx < 9 ? `Хотбар #${idx + 1}` : `Рюкзак #${idx - 8}`;
    formatSlot(label, slot);
  });
  return rows;
}

/** Serializes world waypoints into Google Sheets rows with headers */
export function buildWaypointsRows(waypoints: ReadonlyArray<WorldWaypoint>): (string | number)[][] {
  const rows: (string | number)[][] = [[...WAYPOINTS_HEADERS]];
  for (const wp of waypoints) {
    rows.push([
      wp.name,
      Math.round(wp.x),
      Math.round(wp.y),
      Math.round(wp.z),
      wp.dimension,
      wp.color,
    ]);
  }
  return rows;
}

const VALID_HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function normalizeDimension(raw: unknown): 'overworld' | 'nether' | 'end' {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'nether' || s === 'незер' || s === 'ад') return 'nether';
  if (s === 'end' || s === 'энд' || s === 'край') return 'end';
  return 'overworld';
}

/** Parses waypoint rows downloaded from a Google Sheet (tolerates header row & localized dimension names) */
export function parseWaypointsFromSheetRows(rows: ReadonlyArray<ReadonlyArray<unknown>>): WorldWaypoint[] {
  const parsed: WorldWaypoint[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length < 4) continue;
    const rawName = String(row[0] ?? '').trim();
    const x = Number(row[1]);
    const y = Number(row[2]);
    const z = Number(row[3]);
    if (!rawName || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      // Automatically skips header rows like ['Название', 'X', 'Y', 'Z', ...] and malformed lines
      continue;
    }
    const cleanName = rawName.slice(0, 24);
    const dimension = normalizeDimension(row[4]);
    const rawColor = String(row[5] ?? '').trim();
    const color = VALID_HEX_COLOR.test(rawColor) ? rawColor : '#38bdf8';
    parsed.push({
      id: `sheet_${Date.now()}_${i}_${Math.round(x)}_${Math.round(z)}`,
      name: cleanName,
      x: Math.max(-10000, Math.min(10000, Math.round(x))),
      y: Math.max(1, Math.min(255, Math.round(y))),
      z: Math.max(-10000, Math.min(10000, Math.round(z))),
      dimension,
      color,
    });
  }
  return parsed;
}

async function googleFetch(url: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    throw new SheetsAuthError();
  }
  if (!res.ok) {
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      detail = errJson.error?.message ? `: ${errJson.error.message}` : '';
    } catch {
      // ignore non-json error body
    }
    if (res.status === 403 && /insufficient|scope|permission|not been used|disabled/i.test(detail)) {
      throw new SheetsAuthError(
        `Нет доступа к Google Таблицам${detail}. Войдите через Google снова и подтвердите права.`,
      );
    }
    throw new Error(`Ошибка Google Таблиц (${res.status})${detail}`);
  }
  return res;
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/** Lists spreadsheets owned by or shared with the user in Google Drive */
export async function listUserSpreadsheets(
  accessToken: string,
  search?: string,
): Promise<SpreadsheetSummary[]> {
  const clauses = [
    "mimeType = 'application/vnd.google-apps.spreadsheet'",
    'trashed = false',
  ];
  if (search && search.trim().length > 0) {
    clauses.push(`name contains '${escapeDriveQueryValue(search.trim())}'`);
  }
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id, name, modifiedTime, webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '25',
    spaces: 'drive',
  });
  const res = await googleFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, accessToken);
  const data = (await res.json()) as { files?: SpreadsheetSummary[] };
  return Array.isArray(data.files) ? data.files : [];
}

/** Fetches real tab metadata for a spreadsheet so we NEVER hardcode 'Sheet1' */
export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string,
): Promise<SpreadsheetMetadata> {
  const params = new URLSearchParams({
    fields: 'spreadsheetId,properties.title,spreadsheetUrl,sheets.properties(sheetId,title,gridProperties)',
  });
  const res = await googleFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?${params.toString()}`,
    accessToken,
  );
  const json = (await res.json()) as {
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  };
  return {
    spreadsheetId: json.spreadsheetId,
    title: json.properties?.title || 'Без названия',
    spreadsheetUrl:
      json.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${json.spreadsheetId}/edit`,
    sheets: (json.sheets || []).map((s, idx) => ({
      sheetId: s.properties?.sheetId ?? idx,
      title: s.properties?.title || `Лист ${idx + 1}`,
      rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
      columnCount: s.properties?.gridProperties?.columnCount ?? 26,
    })),
  };
}

/** Creates a brand-new structured Minecraft Journal Google Spreadsheet with 3 ready-to-use tabs */
export async function createMinecraftSpreadsheet(
  accessToken: string,
  title: string,
): Promise<SpreadsheetMetadata> {
  const cleanTitle = title.trim().slice(0, 80) || 'Minecraft Журнал';
  const res = await googleFetch(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify({
      properties: { title: cleanTitle },
      sheets: [
        { properties: { title: STATS_SHEET_TITLE, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: INVENTORY_SHEET_TITLE, gridProperties: { frozenRowCount: 1 } } },
        { properties: { title: WAYPOINTS_SHEET_TITLE, gridProperties: { frozenRowCount: 1 } } },
      ],
    }),
  });
  const created = (await res.json()) as {
    spreadsheetId: string;
    spreadsheetUrl?: string;
    properties?: { title?: string };
    sheets?: Array<{
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }>;
  };

  // Seed header rows in all 3 tabs in a single batchUpdate
  await googleFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(created.spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: buildA1Range(STATS_SHEET_TITLE, 'A1:L1'), values: [[...STATS_HEADERS]] },
          { range: buildA1Range(INVENTORY_SHEET_TITLE, 'A1:F1'), values: [[...INVENTORY_HEADERS]] },
          { range: buildA1Range(WAYPOINTS_SHEET_TITLE, 'A1:F1'), values: [[...WAYPOINTS_HEADERS]] },
        ],
      }),
    },
  );

  return {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || cleanTitle,
    spreadsheetUrl:
      created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${created.spreadsheetId}/edit`,
    sheets: (created.sheets || []).map((s, idx) => ({
      sheetId: s.properties?.sheetId ?? idx,
      title: s.properties?.title || `Лист ${idx + 1}`,
      rowCount: s.properties?.gridProperties?.rowCount ?? 1000,
      columnCount: s.properties?.gridProperties?.columnCount ?? 26,
    })),
  };
}

/** Reads cell values from the selected tab */
export async function readSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  cellRange = 'A1:L100',
): Promise<string[][]> {
  const range = encodeURIComponent(buildA1Range(sheetTitle, cellRange));
  const res = await googleFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${range}`,
    accessToken,
  );
  const json = (await res.json()) as { values?: unknown[][] };
  if (!Array.isArray(json.values)) return [];
  return json.values.map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : []));
}

/** Appends rows to the selected tab (call ONLY after user confirmation!) */
export async function appendSheetRows(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  rows: (string | number)[][],
): Promise<void> {
  const range = encodeURIComponent(buildA1Range(sheetTitle, 'A1'));
  await googleFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ values: rows }),
    },
  );
}

/** Clears and writes fresh table rows into the selected tab (call ONLY after user confirmation!) */
export async function replaceSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  rows: (string | number)[][],
): Promise<void> {
  const clearRange = encodeURIComponent(buildA1Range(sheetTitle, 'A1:Z1000'));
  await googleFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${clearRange}:clear`,
    accessToken,
    { method: 'POST' },
  );
  const writeRange = encodeURIComponent(buildA1Range(sheetTitle, 'A1'));
  await googleFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${writeRange}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ values: rows }),
    },
  );
}
