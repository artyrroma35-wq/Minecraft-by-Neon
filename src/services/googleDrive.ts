import type { SavedWorldData } from '../engine/MinecraftEngine';
import { hasDangerousObjectKeys } from '../utils/safeUrl';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const MINECRAFT_FOLDER_NAME = 'Minecraft Миры';
const WORLD_FILE_SUFFIX = '.mcworld.json';

export interface DriveFileEntry {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export class DriveAuthError extends Error {
  constructor(message = 'Сессия Google Диска истекла. Войдите через Google снова.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

export function formatDriveWorldFileName(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 64)
    .trim();
  const base = cleaned.length > 0 ? cleaned : 'Мир Minecraft';
  return base.toLowerCase().endsWith(WORLD_FILE_SUFFIX) ? base : `${base}${WORLD_FILE_SUFFIX}`;
}

export function stripWorldFileExtension(fileName: string): string {
  if (fileName.toLowerCase().endsWith(WORLD_FILE_SUFFIX)) {
    return fileName.slice(0, -WORLD_FILE_SUFFIX.length);
  }
  return fileName;
}

export function isMinecraftWorldFile(file: Pick<DriveFileEntry, 'name' | 'mimeType'>): boolean {
  const lower = file.name.toLowerCase();
  return lower.endsWith(WORLD_FILE_SUFFIX) || (lower.endsWith('.json') && file.mimeType === 'application/json');
}

export function isScreenshotImageFile(file: Pick<DriveFileEntry, 'name' | 'mimeType'>): boolean {
  return file.mimeType.startsWith('image/') || /\.(png|jpg|jpeg|webp)$/i.test(file.name);
}

export function formatDriveFileSize(rawSize?: string | number): string {
  const bytes = typeof rawSize === 'string' ? Number(rawSize) : rawSize;
  if (!Number.isFinite(bytes) || bytes === undefined || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

const MAX_SNAPSHOT_EDITS = 100_000;

export function validateWorldSnapshot(raw: unknown): SavedWorldData {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Файл не содержит корректных данных мира Minecraft.');
  }
  if (hasDangerousObjectKeys(raw)) {
    throw new Error('Файл сохранения содержит недопустимые служебные ключи.');
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.seed !== 'string' ||
    obj.seed.trim().length === 0 ||
    obj.seed.length > 128 ||
    !obj.player ||
    typeof obj.player !== 'object' ||
    Array.isArray(obj.player)
  ) {
    throw new Error('Неверный формат сохранения мира (отсутствует seed или позиция игрока).');
  }
  const p = obj.player as Record<string, unknown>;
  if (
    typeof p.x !== 'number' ||
    typeof p.y !== 'number' ||
    typeof p.z !== 'number' ||
    !Number.isFinite(p.x) ||
    !Number.isFinite(p.y) ||
    !Number.isFinite(p.z) ||
    Math.abs(p.x) > 100_000 ||
    Math.abs(p.z) > 100_000 ||
    p.y < -128 ||
    p.y > 1024
  ) {
    throw new Error('Повреждённые координаты игрока в файле сохранения.');
  }
  if (obj.edits !== undefined) {
    if (!Array.isArray(obj.edits) || obj.edits.length > MAX_SNAPSHOT_EDITS) {
      throw new Error('Некорректный или слишком большой список изменений блоков в файле сохранения.');
    }
  }
  return raw as SavedWorldData;
}

async function driveFetch(url: string, accessToken: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${accessToken}`);
  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    let detail = '';
    try {
      const errJson = (await res.json()) as { error?: { message?: string } };
      detail = errJson.error?.message ? `: ${errJson.error.message}` : '';
    } catch {
      // ignore non-json error body
    }
    if (res.status === 403 && /insufficient|scope|permission/i.test(detail)) {
      throw new DriveAuthError('Нет разрешения на доступ к Google Диску. Войдите через Google и выдайте доступ.');
    }
    throw new Error(`Ошибка Google Диска (${res.status})${detail}`);
  }
  return res;
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/** Finds or creates the dedicated "Minecraft Миры" folder in the user's Google Drive */
export async function ensureMinecraftFolder(accessToken: string): Promise<string> {
  const q = `name = '${escapeDriveQueryValue(MINECRAFT_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const params = new URLSearchParams({
    q,
    fields: 'files(id, name)',
    pageSize: '1',
    spaces: 'drive',
  });
  const searchRes = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, accessToken);
  const searchJson = (await searchRes.json()) as { files?: Array<{ id: string; name: string }> };
  if (searchJson.files && searchJson.files.length > 0) {
    return searchJson.files[0].id;
  }

  const createRes = await driveFetch(`${DRIVE_API_BASE}/files?fields=id`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: MINECRAFT_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

/** Lists files inside the Minecraft folder (or across the user's Drive when scopeAll is true) */
export async function listDriveFiles(
  accessToken: string,
  folderId: string | null,
  options: { search?: string; scopeAll?: boolean } = {},
): Promise<DriveFileEntry[]> {
  const clauses: string[] = ['trashed = false', "mimeType != 'application/vnd.google-apps.folder'"];
  if (!options.scopeAll && folderId) {
    clauses.push(`'${escapeDriveQueryValue(folderId)}' in parents`);
  }
  if (options.search && options.search.trim().length > 0) {
    clauses.push(`name contains '${escapeDriveQueryValue(options.search.trim())}'`);
  }
  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id, name, mimeType, size, modifiedTime, webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '40',
    spaces: 'drive',
  });
  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, accessToken);
  const data = (await res.json()) as { files?: DriveFileEntry[] };
  return Array.isArray(data.files) ? data.files : [];
}

/** Uploads a brand-new Minecraft world save file into the user's Google Drive folder */
export async function createDriveWorldFile(
  accessToken: string,
  folderId: string,
  worldName: string,
  snapshot: SavedWorldData,
): Promise<DriveFileEntry> {
  const fileName = formatDriveWorldFileName(worldName);
  const boundary = `mc_drive_boundary_${Date.now()}`;
  const metadata = {
    name: fileName,
    mimeType: 'application/json',
    parents: [folderId],
    description: `Minecraft World Save · Seed: ${snapshot.seed} · Mode: ${snapshot.mode}`,
  };
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(snapshot)}\r\n` +
    `--${boundary}--`;

  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    },
  );
  return (await res.json()) as DriveFileEntry;
}

/** Overwrites an existing Minecraft world file in Google Drive (call ONLY after user confirmation!) */
export async function updateDriveWorldFile(
  accessToken: string,
  fileId: string,
  snapshot: SavedWorldData,
): Promise<DriveFileEntry> {
  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(snapshot),
    },
  );
  return (await res.json()) as DriveFileEntry;
}

/** Downloads and validates a saved Minecraft world JSON file from Google Drive */
export async function downloadDriveWorldFile(
  accessToken: string,
  fileId: string,
): Promise<SavedWorldData> {
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media`,
    accessToken,
  );
  const json: unknown = await res.json();
  return validateWorldSnapshot(json);
}

/** Uploads a PNG screenshot captured from the live 3D WebGL canvas to Google Drive */
export async function uploadDriveScreenshot(
  accessToken: string,
  folderId: string,
  fileName: string,
  pngBlob: Blob,
): Promise<DriveFileEntry> {
  const metadata = {
    name: fileName.endsWith('.png') ? fileName : `${fileName}.png`,
    mimeType: 'image/png',
    parents: [folderId],
    description: 'Minecraft 3D Screenshot',
  };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', pngBlob, metadata.name);

  const res = await driveFetch(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    accessToken,
    {
      method: 'POST',
      body: form,
    },
  );
  return (await res.json()) as DriveFileEntry;
}

/** Renames an existing file in Google Drive (call ONLY after user confirmation!) */
export async function renameDriveFile(
  accessToken: string,
  fileId: string,
  newName: string,
): Promise<DriveFileEntry> {
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,modifiedTime,webViewLink`,
    accessToken,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ name: newName }),
    },
  );
  return (await res.json()) as DriveFileEntry;
}

/** Deletes a file from Google Drive (call ONLY after user confirmation!) */
export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}`, accessToken, {
    method: 'DELETE',
  });
}
