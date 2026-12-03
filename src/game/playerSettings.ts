export interface PlayerSettings {
  /** Base horizontal/vertical field of view in degrees (60..110, default 72). */
  fov: number;
  /** Mouse look sensitivity multiplier (0.25..2.0, default 1.0). */
  mouseSensitivity: number;
  /** Invert vertical mouse look axis. */
  invertY: boolean;
  /** Automatically jump onto 1-block ledges when walking forward on ground. */
  autoJump: boolean;
}

export const PLAYER_SETTINGS_STORAGE_KEY = 'minecraft_by_neon_player_settings_v1';

export const MIN_FOV = 60;
export const MAX_FOV = 110;
export const DEFAULT_FOV = 72;

export const MIN_MOUSE_SENSITIVITY = 0.25;
export const MAX_MOUSE_SENSITIVITY = 2.0;
export const DEFAULT_MOUSE_SENSITIVITY = 1.0;

export const DEFAULT_PLAYER_SETTINGS: Readonly<PlayerSettings> = Object.freeze({
  fov: DEFAULT_FOV,
  mouseSensitivity: DEFAULT_MOUSE_SENSITIVITY,
  invertY: false,
  autoJump: false,
});

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

/**
 * Sanitizes a partial or untrusted PlayerSettings payload into safe bounded defaults.
 */
export function sanitizePlayerSettings(raw?: Partial<PlayerSettings> | null): PlayerSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PLAYER_SETTINGS };
  }
  return {
    fov: Math.round(clampNumber(raw.fov, MIN_FOV, MAX_FOV, DEFAULT_FOV)),
    mouseSensitivity:
      Math.round(clampNumber(raw.mouseSensitivity, MIN_MOUSE_SENSITIVITY, MAX_MOUSE_SENSITIVITY, DEFAULT_MOUSE_SENSITIVITY) * 20) /
      20,
    invertY: Boolean(raw.invertY),
    autoJump: Boolean(raw.autoJump),
  };
}

export function loadPlayerSettings(storage?: Pick<Storage, 'getItem'> | null): PlayerSettings {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return { ...DEFAULT_PLAYER_SETTINGS };
  try {
    const text = store.getItem(PLAYER_SETTINGS_STORAGE_KEY);
    if (!text) return { ...DEFAULT_PLAYER_SETTINGS };
    const parsed = JSON.parse(text) as Partial<PlayerSettings>;
    return sanitizePlayerSettings(parsed);
  } catch {
    return { ...DEFAULT_PLAYER_SETTINGS };
  }
}

export function savePlayerSettings(
  settings: PlayerSettings,
  storage?: Pick<Storage, 'setItem'> | null,
): PlayerSettings {
  const clean = sanitizePlayerSettings(settings);
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (store) {
    try {
      store.setItem(PLAYER_SETTINGS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Ignore quota / privacy mode errors
    }
  }
  return clean;
}

/**
 * Computes effective base FOV taking portrait viewport aspect ratio into account.
 */
export function computeEffectiveBaseFov(fovDeg: number, aspect: number): number {
  const cleanFov = clampNumber(fovDeg, MIN_FOV, MAX_FOV, DEFAULT_FOV);
  if (Number.isFinite(aspect) && aspect > 0 && aspect < 1) {
    return Math.min(MAX_FOV + 5, cleanFov + 10);
  }
  return cleanFov;
}

/**
 * Computes mouse look rotation step (radians per CSS pixel) with zoom scaling and invert-Y sign.
 */
export function computeMouseLookStep(
  settings: PlayerSettings,
  zoomMode: 'none' | 'quick' | 'spyglass',
): { yawRadPerPx: number; pitchRadPerPx: number } {
  const zoomScale = zoomMode === 'spyglass' ? 0.28 : zoomMode === 'quick' ? 0.48 : 1.0;
  const baseRad = 0.0022 * clampNumber(settings.mouseSensitivity, MIN_MOUSE_SENSITIVITY, MAX_MOUSE_SENSITIVITY, 1.0) * zoomScale;
  return {
    yawRadPerPx: baseRad,
    pitchRadPerPx: settings.invertY ? -baseRad : baseRad,
  };
}

export interface AutoJumpProbeInput {
  enabled: boolean;
  onGround: boolean;
  flying: boolean;
  sneaking: boolean;
  inWater: boolean;
  forwardInput: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  isSolidAt: (bx: number, by: number, bz: number) => boolean;
}

/**
 * Determines whether Minecraft-style auto-jump should trigger for a 1-block climbable ledge
 * directly ahead of the player while walking forward on solid ground.
 */
export function shouldTriggerAutoJump(input: AutoJumpProbeInput): boolean {
  if (!input.enabled || !input.onGround || input.flying || input.sneaking || input.inWater) {
    return false;
  }
  if (input.forwardInput <= 0.25) {
    return false;
  }
  const dirX = -Math.sin(input.yaw);
  const dirZ = -Math.cos(input.yaw);
  const probeDist = 0.68;
  const px = Math.floor(input.x + dirX * probeDist);
  const pz = Math.floor(input.z + dirZ * probeDist);
  const feetY = Math.floor(input.y + 0.05);

  const stepSolid = input.isSolidAt(px, feetY, pz);
  if (!stepSolid) return false;

  // Require 2 blocks of headroom above the ledge + headroom directly above current head
  const ledgeHead1Clear = !input.isSolidAt(px, feetY + 1, pz);
  const ledgeHead2Clear = !input.isSolidAt(px, feetY + 2, pz);
  const currentCeilingClear = !input.isSolidAt(Math.floor(input.x), feetY + 2, Math.floor(input.z));

  return ledgeHead1Clear && ledgeHead2Clear && currentCeilingClear;
}
