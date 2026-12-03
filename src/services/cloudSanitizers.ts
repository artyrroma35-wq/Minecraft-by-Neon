/**
 * Defensive payload sanitizers synchronized verbatim with firebase-blueprint.json & firestore.rules.
 * Kept dependency-free so the main game bundle can validate room codes and seeds without eagerly loading Firebase SDKs.
 */
export function sanitizeCloudRoomCode(raw: string): string {
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 24);
  return cleaned.length >= 2 ? cleaned : 'SURVIVAL-1';
}

export function sanitizeCloudSeed(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_ -]/g, '')
    .slice(0, 48)
    .trim();
  return cleaned.length >= 1 ? cleaned : 'MINECRAFT-42';
}

export function sanitizeCloudName(raw: string): string {
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 24);
  return cleaned.length >= 1 ? cleaned : 'Стив';
}

export function sanitizeCloudChatText(raw: string): string {
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 240);
}

export function formatBlockDocId(dimension: string, x: number, y: number, z: number): string {
  return `${dimension}_${Math.trunc(x)}_${Math.trunc(y)}_${Math.trunc(z)}`;
}
