import { BlockId, isBlockSolid } from './blocks';

export interface MobVec2 {
  x: number;
  z: number;
}

/**
 * Checks whether stepping to `(nx, mobY, nz)` is safe for a ground mob:
 * - Rejects solid head/body collisions, water, and lava at step height.
 * - Rejects deep cliff drops (> `maxDrop` blocks) or lava pools directly below the step.
 */
export function isStepSafeForMob(
  nx: number,
  mobY: number,
  nz: number,
  getBlock: (bx: number, by: number, bz: number) => BlockId,
  maxDrop = 3,
): boolean {
  const bx = Math.floor(nx);
  const bz = Math.floor(nz);
  const footY = Math.floor(mobY + 0.2);

  const bodyBlock = getBlock(bx, footY, bz);
  if (isBlockSolid(bodyBlock) || bodyBlock === BlockId.Lava || bodyBlock === BlockId.Water) {
    return false;
  }

  const belowFeet = getBlock(bx, Math.floor(mobY - 0.1), bz);
  if (belowFeet === BlockId.Lava || belowFeet === BlockId.Water) {
    return false;
  }
  if (isBlockSolid(belowFeet)) {
    return true;
  }

  // Scan downward up to `maxDrop` blocks to ensure there is safe solid footing (no cliff plunge or lava pit)
  const startScanY = Math.floor(mobY - 0.1) - 1;
  for (let drop = 1; drop <= maxDrop; drop++) {
    const checkY = startScanY - drop + 1;
    if (checkY < 1) return false;
    const b = getBlock(bx, checkY, bz);
    if (b === BlockId.Lava || b === BlockId.Water) return false;
    if (isBlockSolid(b)) return true;
  }
  return false;
}

/**
 * Computes passive mob panic-flee heading away from attacker `(fromX, fromZ)` with
 * subtle deterministic zig-zag jitter so fleeing animals scatter naturally like Minecraft Java.
 */
export function computePanicFleeYaw(
  mobX: number,
  mobZ: number,
  fromX: number,
  fromZ: number,
  jitterRad = 0,
): number {
  const dx = mobX - fromX;
  const dz = mobZ - fromZ;
  if (dx * dx + dz * dz < 1e-6) {
    return jitterRad;
  }
  return Math.atan2(dx, dz) + jitterRad;
}

/**
 * Computes tactical strafing velocity for ranged mobs (Skeleton, Pillager, Evoker, Blaze).
 * Writes into caller-provided `out` object (zero GC).
 */
export function computeRangedStrafeVelocityInto(
  out: MobVec2,
  dxToPlayer: number,
  dzToPlayer: number,
  dist: number,
  minDist: number,
  maxDist: number,
  approachSpeed: number,
  retreatSpeed: number,
  strafeSpeed: number,
  strafeSign: number,
): void {
  const invDist = dist > 1e-4 ? 1 / dist : 1;
  const nx = dxToPlayer * invDist;
  const nz = dzToPlayer * invDist;
  const s = strafeSign >= 0 ? 1 : -1;

  if (dist > maxDist) {
    // Advance while slightly weaving
    out.x = nx * approachSpeed + (-nz * s) * (strafeSpeed * 0.3);
    out.z = nz * approachSpeed + (nx * s) * (strafeSpeed * 0.3);
  } else if (dist < minDist) {
    // Backpedal + strafe so ranged mobs don't walk straight backwards into corners
    out.x = -nx * retreatSpeed + (-nz * s) * (strafeSpeed * 0.55);
    out.z = -nz * retreatSpeed + (nx * s) * (strafeSpeed * 0.55);
  } else {
    // Optimal firing band: circle-strafe
    out.x = (-nz * s) * strafeSpeed;
    out.z = (nx * s) * strafeSpeed;
  }
}

/**
 * Computes gentle horizontal separation impulse away from neighboring mobs within `radius`
 * so herds & zombie packs spread naturally instead of stacking on the same coordinate.
 */
export function accumulateMobSeparation(
  out: MobVec2,
  mobX: number,
  mobZ: number,
  otherX: number,
  otherZ: number,
  radius = 1.05,
  strength = 2.4,
): void {
  const dx = mobX - otherX;
  const dz = mobZ - otherZ;
  const distSq = dx * dx + dz * dz;
  if (distSq <= 1e-5 || distSq >= radius * radius) return;
  const dist = Math.sqrt(distSq);
  const push = ((radius - dist) / radius) * strength;
  out.x += (dx / dist) * push;
  out.z += (dz / dist) * push;
}

/**
 * Computes authentic eye-contact vertical head pitch (radians) when a mob looks at the player.
 * Clamped to comfortable anatomical neck limits `[-0.48, 0.48]`.
 */
export function computeEyeContactPitch(
  mobEyeY: number,
  playerEyeY: number,
  horizDist: number,
  maxDist = 8.5,
): number {
  if (horizDist <= 0.1 || horizDist > maxDist) return 0;
  const dy = playerEyeY - mobEyeY;
  const rawPitch = -Math.atan2(dy, horizDist);
  const fade = Math.max(0, Math.min(1, 1 - (horizDist - 4.0) / Math.max(0.5, maxDist - 4.0)));
  const clamped = Math.max(-0.48, Math.min(0.48, rawPitch));
  return clamped * fade;
}
