export interface LatLngPoint {
  lat: number;
  lng: number;
}

export function isMapsQuotaError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'object') {
    const obj = err as { status?: unknown; code?: unknown; message?: unknown };
    if (obj.status === 429 || obj.code === 429) return true;
    const statusStr = typeof obj.status === 'string' ? obj.status : '';
    if (statusStr === 'RESOURCE_EXHAUSTED' || statusStr === 'OVER_QUERY_LIMIT') {
      return true;
    }
  }
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('QuotaExceededError') ||
    /\b429\b/.test(msg)
  );
}

export function coordsToMinecraftSeed(lat: number, lng: number, label?: string): string {
  const latNum = Number.isFinite(lat) ? lat : 0;
  const lngNum = Number.isFinite(lng) ? lng : 0;
  const latTag = `${Math.abs(latNum).toFixed(2).replace('.', '')}${latNum >= 0 ? 'N' : 'S'}`;
  const lngTag = `${Math.abs(lngNum).toFixed(2).replace('.', '')}${lngNum >= 0 ? 'E' : 'W'}`;
  const cleanLabel = (label || '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '')
    .toUpperCase()
    .slice(0, 10);
  const base = cleanLabel ? `GEO-${cleanLabel}-${latTag}-${lngTag}` : `GEO-${latTag}-${lngTag}`;
  return base.slice(0, 32);
}

export function formatLatLngRu(lat: number, lng: number): string {
  const latDir = lat >= 0 ? 'с.ш.' : 'ю.ш.';
  const lngDir = lng >= 0 ? 'в.д.' : 'з.д.';
  return `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lng).toFixed(4)}° ${lngDir}`;
}

export function formatDistanceMeters(meters: number | null | undefined): string {
  if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) {
    return '—';
  }
  if (meters < 1000) {
    return `${Math.round(meters)} м`;
  }
  const km = meters / 1000;
  return `${km >= 100 ? Math.round(km) : km.toFixed(1)} км`;
}

export function formatDurationSeconds(seconds: number | null | undefined): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  if (totalMinutes < 60) {
    return `${totalMinutes} мин`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours} ч ${mins} мин` : `${hours} ч`;
}

export function parseRouteDurationSeconds(duration: unknown): number | null {
  if (typeof duration === 'number' && Number.isFinite(duration)) {
    return duration;
  }
  if (typeof duration === 'string') {
    const match = duration.match(/^(\d+(?:\.\d+)?)s$/);
    if (match) return Number(match[1]);
  }
  if (duration && typeof duration === 'object' && 'seconds' in duration) {
    const sec = Number((duration as { seconds?: unknown }).seconds);
    if (Number.isFinite(sec)) return sec;
  }
  return null;
}

export function sanitizeMapsWaypointName(label: string, lat: number, lng: number): string {
  const trimmed = label.trim().slice(0, 40);
  if (trimmed.length > 0) return trimmed;
  return `Точка ${lat.toFixed(2)}, ${lng.toFixed(2)}`;
}
