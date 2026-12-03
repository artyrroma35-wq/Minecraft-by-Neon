import type { DimensionId } from './world';

export interface TrackedWaypointTarget {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  dimension: DimensionId;
  color: string;
  isLandmark?: boolean;
}

export interface WaypointNavReadout {
  horizontalDist: number;
  verticalDelta: number;
  /** Absolute compass bearing in degrees [0..360), 0=North (-Z), 90=East (+X) */
  bearingDeg: number;
  /** Signed relative angle to player facing in (-180..180] */
  relativeDeg: number;
  /** 8-way directional arrow relative to where player is looking */
  arrow: string;
  arrived: boolean;
  distanceLabel: string;
  elevationLabel: string;
}

const DIRECTION_ARROWS = ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'] as const;

export function formatDistanceMeters(blocks: number): string {
  const rounded = Math.max(0, Math.round(blocks));
  if (rounded >= 1000) {
    return `${(rounded / 1000).toFixed(1)} км`;
  }
  return `${rounded} м`;
}

/**
 * Computes live HUD navigation guidance from player position & compass heading toward a target waypoint.
 * Heading convention: 0° = North (-Z), 90° = East (+X), 180° = South (+Z), 270° = West (-X).
 */
export function computeWaypointNavigation(
  playerX: number,
  playerY: number,
  playerZ: number,
  headingDeg: number,
  target: Pick<TrackedWaypointTarget, 'x' | 'y' | 'z'>,
  arrivalRadius = 5.5,
): WaypointNavReadout {
  const dx = target.x - playerX;
  const dz = target.z - playerZ;
  const dy = Math.round(target.y - playerY);
  const horizontalDist = Math.hypot(dx, dz);

  // Bearing in [0..360): atan2(dx, -dz) maps (0,-1)->0° North, (1,0)->90° East, (0,1)->180° South, (-1,0)->270° West
  const bearingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  const normHeading = ((headingDeg % 360) + 360) % 360;

  let relativeDeg = ((bearingDeg - normHeading + 540) % 360) - 180;
  if (relativeDeg <= -180) relativeDeg += 360;

  const octant = Math.round(((relativeDeg + 360) % 360) / 45) % 8;
  const arrived = horizontalDist <= arrivalRadius && Math.abs(dy) <= 12;
  const arrow = arrived ? '★' : DIRECTION_ARROWS[octant];

  let elevationLabel = '';
  if (dy >= 4) elevationLabel = `▲+${dy}`;
  else if (dy <= -4) elevationLabel = `▼${dy}`;

  return {
    horizontalDist,
    verticalDelta: dy,
    bearingDeg: Math.round(bearingDeg),
    relativeDeg: Math.round(relativeDeg),
    arrow,
    arrived,
    distanceLabel: formatDistanceMeters(horizontalDist),
    elevationLabel,
  };
}

/**
 * Converts a normalized [0..1] click/hover position on the WorldMap canvas to integer world (X, Z) coordinates.
 */
export function mapCanvasToWorldCoords(
  normX: number,
  normY: number,
  centerX: number,
  centerZ: number,
  radius: number,
): { x: number; z: number } {
  const clampedX = Math.max(0, Math.min(1, normX));
  const clampedY = Math.max(0, Math.min(1, normY));
  return {
    x: Math.round(centerX - radius + clampedX * radius * 2),
    z: Math.round(centerZ - radius + clampedY * radius * 2),
  };
}
