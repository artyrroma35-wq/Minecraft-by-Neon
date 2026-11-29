export interface SpatialListener {
  x: number;
  y: number;
  z: number;
  /** Horizontal look yaw in radians (matching camera / player yaw). */
  yaw: number;
}

export interface SpatialSource {
  x: number;
  y: number;
  z: number;
}

export interface SpatialAudioParams {
  audible: boolean;
  /** Smooth distance attenuation in [0, 1]. */
  gainScale: number;
  /** Stereo pan in [-0.85, 0.85] (-left, +right). */
  pan: number;
  distance: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Computes smooth distance attenuation and stereo left/right panning from a 3D sound source
 * relative to the player's position and look yaw.
 *
 * Uses Three.js right-handed Y-up convention where forward = (-sin(yaw), 0, -cos(yaw))
 * and listener right = (cos(yaw), 0, -sin(yaw)).
 */
export function computeSpatialAudioParams(
  listener: SpatialListener,
  source: SpatialSource,
  maxDistance = 28,
): SpatialAudioParams {
  const dx = source.x - listener.x;
  const dy = source.y - listener.y;
  const dz = source.z - listener.z;
  const dist = Math.hypot(dx, dy, dz);
  const safeMax = Math.max(1, maxDistance);

  if (!Number.isFinite(dist) || dist >= safeMax) {
    return { audible: false, gainScale: 0, pan: 0, distance: Number.isFinite(dist) ? dist : safeMax };
  }

  // Smooth quadratic-blended rolloff (stays punchy up close, fades softly at edge)
  const norm = 1 - dist / safeMax;
  const gainScale = clamp(norm * (0.35 + 0.65 * norm), 0.02, 1);

  const horizDist = Math.hypot(dx, dz);
  if (horizDist < 0.05) {
    return { audible: true, gainScale, pan: 0, distance: dist };
  }

  // Listener right vector in Three.js camera yaw space:
  // yaw = 0 faces -Z, so +X is to the right -> right = (cos(yaw), -sin(yaw))
  const rightX = Math.cos(listener.yaw);
  const rightZ = -Math.sin(listener.yaw);
  const dot = (dx / horizDist) * rightX + (dz / horizDist) * rightZ;
  const pan = clamp(dot * 0.85, -0.85, 0.85);

  return { audible: true, gainScale, pan, distance: dist };
}
