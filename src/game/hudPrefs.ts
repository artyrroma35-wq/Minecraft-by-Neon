export const COORDS_PREF_STORAGE_KEY = 'blockcraft_coords_visible_v1';

export type PrimaryCardinal = 'N' | 'E' | 'S' | 'W';

/**
 * Formats integer voxel coordinates for the compact HUD navigation display,
 * normalizing -0 to 0 so stationary axes never flicker a negative sign.
 */
export function formatCoordinates(x: number, y: number, z: number): string {
  const rx = Math.round(x) || 0;
  const ry = Math.round(y) || 0;
  const rz = Math.round(z) || 0;
  return `X: ${rx}  Y: ${ry}  Z: ${rz}`;
}

/**
 * Converts player camera yaw (radians, where yaw=0 faces North -Z)
 * into a normalized compass heading in integer degrees [0, 359].
 * 0° = North, 90° = East, 180° = South, 270° = West.
 */
export function computeHeadingDegrees(yaw: number): number {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const deg = ((Math.atan2(fx, -fz) * 180) / Math.PI + 360) % 360;
  return Math.round(deg) % 360;
}

/**
 * Resolves a compass heading in degrees [0, 359] to its primary cardinal orientation (N, E, S, W).
 */
export function getPrimaryCardinal(headingDeg: number): PrimaryCardinal {
  const norm = ((headingDeg % 360) + 360) % 360;
  if (norm >= 45 && norm < 135) return 'E';
  if (norm >= 135 && norm < 225) return 'S';
  if (norm >= 225 && norm < 315) return 'W';
  return 'N';
}

export function serializeCoordsVisiblePref(visible: boolean): string {
  return visible ? '1' : '0';
}

export function parseCoordsVisiblePref(raw: string | null | undefined, fallback = true): boolean {
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return fallback;
}
