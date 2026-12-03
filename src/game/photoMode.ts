export const PHOTO_MIN_FOV = 30;
export const PHOTO_MAX_FOV = 110;

export function clampPhotoFov(fov: number): number {
  if (!Number.isFinite(fov)) return 72;
  return Math.max(PHOTO_MIN_FOV, Math.min(PHOTO_MAX_FOV, Math.round(fov)));
}

export function normalizePhotoTime(t: number): number {
  if (!Number.isFinite(t)) return 0.22;
  const mod = ((t % 1) + 1) % 1;
  return Math.round(mod * 1000) / 1000;
}

/**
 * Formats normalized [0..1) time-of-day (0 = 06:00 sunrise, 0.25 = 12:00 noon, 0.5 = 18:00 sunset)
 * into a 24-hour clock string HH:MM and Russian phase label for the Photo Mode HUD.
 */
export function formatPhotoClock(timeOfDay: number): { clock: string; phaseRu: string } {
  const norm = normalizePhotoTime(timeOfDay);
  const totalMinutes = Math.floor(((norm * 24 + 6) % 24) * 60);
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  const clock = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;

  let phaseRu = 'Ночь';
  if (norm < 0.08) phaseRu = 'Рассвет';
  else if (norm < 0.42) phaseRu = 'День';
  else if (norm < 0.55) phaseRu = 'Закат';
  else if (norm >= 0.94) phaseRu = 'Предрассвет';

  return { clock, phaseRu };
}
