import { BlockId } from './blocks';

export type RailTopology =
  | 'ns'
  | 'ew'
  | 'slope_n'
  | 'slope_s'
  | 'slope_e'
  | 'slope_w'
  | 'curve_ne'
  | 'curve_nw'
  | 'curve_se'
  | 'curve_sw';

export function isRailBlock(id: BlockId): boolean {
  return id === BlockId.Rail || id === BlockId.PoweredRail;
}

/**
 * Resolves automatic rail alignment, curves, and 45-degree slopes from neighboring rail voxels.
 * Slopes ascend toward the connected neighbor at y + 1 (e.g., 'slope_n' rises toward -Z).
 */
export function computeRailTopology(
  getBlock: (x: number, y: number, z: number) => BlockId,
  x: number,
  y: number,
  z: number,
): RailTopology {
  const nUp = isRailBlock(getBlock(x, y + 1, z - 1));
  const sUp = isRailBlock(getBlock(x, y + 1, z + 1));
  const eUp = isRailBlock(getBlock(x + 1, y + 1, z));
  const wUp = isRailBlock(getBlock(x - 1, y + 1, z));

  if (nUp) return 'slope_n';
  if (sUp) return 'slope_s';
  if (eUp) return 'slope_e';
  if (wUp) return 'slope_w';

  const hasN = isRailBlock(getBlock(x, y, z - 1)) || isRailBlock(getBlock(x, y - 1, z - 1));
  const hasS = isRailBlock(getBlock(x, y, z + 1)) || isRailBlock(getBlock(x, y - 1, z + 1));
  const hasE = isRailBlock(getBlock(x + 1, y, z)) || isRailBlock(getBlock(x + 1, y - 1, z));
  const hasW = isRailBlock(getBlock(x - 1, y, z)) || isRailBlock(getBlock(x - 1, y - 1, z));

  if (hasN && hasE && !hasS && !hasW) return 'curve_ne';
  if (hasN && hasW && !hasS && !hasE) return 'curve_nw';
  if (hasS && hasE && !hasN && !hasW) return 'curve_se';
  if (hasS && hasW && !hasN && !hasE) return 'curve_sw';

  if ((hasE || hasW) && !(hasN || hasS)) return 'ew';
  return 'ns';
}

export interface MinecartPhysicsState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
}

/**
 * Pure Minecart track-following physics step:
 * - Aligns smoothly to rail centerline & slope height
 * - Guides velocity cleanly around 90-degree rail curves
 * - Boosts momentum on PoweredRail up to 13.5 m/s
 * - Responds to player forward/back throttle along track axis
 */
export function stepMinecartOnRails(
  cart: MinecartPhysicsState,
  getBlock: (x: number, y: number, z: number) => BlockId,
  throttle: number,
  lookYaw: number,
  dt: number,
): { onRail: boolean; onPoweredRail: boolean; speed: number } {
  const safeDt = Math.max(0.001, Math.min(0.05, dt));
  const bx = Math.floor(cart.x);
  let by = Math.floor(cart.y + 0.25);
  const bz = Math.floor(cart.z);

  let railId = getBlock(bx, by, bz);
  if (!isRailBlock(railId)) {
    if (isRailBlock(getBlock(bx, by - 1, bz))) {
      by -= 1;
      railId = getBlock(bx, by, bz);
    } else if (isRailBlock(getBlock(bx, by + 1, bz))) {
      by += 1;
      railId = getBlock(bx, by, bz);
    }
  }

  if (!isRailBlock(railId)) {
    // Off-rail friction coasting
    const drag = Math.exp(-6.5 * safeDt);
    cart.vx *= drag;
    cart.vz *= drag;
    cart.x += cart.vx * safeDt;
    cart.z += cart.vz * safeDt;
    return { onRail: false, onPoweredRail: false, speed: Math.hypot(cart.vx, cart.vz) };
  }

  const topo = computeRailTopology(getBlock, bx, by, bz);
  const onPoweredRail = railId === BlockId.PoweredRail;
  const cx = bx + 0.5;
  const cz = bz + 0.5;
  const lx = cart.x - bx; // 0..1
  const lz = cart.z - bz; // 0..1

  // Determine track tangent axis (ax, az)
  let ax = 0;
  let az = 1;
  if (topo === 'ew' || topo === 'slope_e' || topo === 'slope_w') {
    ax = 1;
    az = 0;
  } else if (topo === 'curve_ne') {
    // Connects North (0.5, 0) <-> East (1, 0.5): tangent along (1, 1)
    ax = Math.SQRT1_2;
    az = Math.SQRT1_2;
  } else if (topo === 'curve_sw') {
    ax = Math.SQRT1_2;
    az = Math.SQRT1_2;
  } else if (topo === 'curve_nw' || topo === 'curve_se') {
    ax = Math.SQRT1_2;
    az = -Math.SQRT1_2;
  }

  // Project existing velocity onto track tangent while preserving kinetic speed around curves
  const prevSpeed = Math.hypot(cart.vx, cart.vz);
  let signedSpeed = cart.vx * ax + cart.vz * az;
  if (prevSpeed > 0.15) {
    const sign = signedSpeed >= 0 ? 1 : -1;
    signedSpeed = sign * prevSpeed;
  }

  // Player throttle aligned with camera facing projected onto track axis
  if (Math.abs(throttle) > 0.01) {
    const lookX = -Math.sin(lookYaw);
    const lookZ = -Math.cos(lookYaw);
    const align = lookX * ax + lookZ * az;
    const dir = align >= 0 ? 1 : -1;
    signedSpeed += throttle * dir * 11.5 * safeDt;
  }

  // Gravity along slopes
  const slopeAccel = 6.2 * safeDt;
  if (topo === 'slope_n') signedSpeed += slopeAccel; // +Z is downhill
  else if (topo === 'slope_s') signedSpeed -= slopeAccel;
  else if (topo === 'slope_e') signedSpeed -= slopeAccel; // -X is downhill
  else if (topo === 'slope_w') signedSpeed += slopeAccel;

  // Powered rail speed boost
  if (onPoweredRail) {
    let dir = signedSpeed >= 0 ? 1 : -1;
    if (Math.abs(signedSpeed) < 0.25) {
      const lookX = -Math.sin(lookYaw);
      const lookZ = -Math.cos(lookYaw);
      dir = lookX * ax + lookZ * az >= 0 ? 1 : -1;
    }
    signedSpeed += dir * 18.0 * safeDt;
  } else {
    // Low rolling resistance on normal rails
    signedSpeed *= Math.exp(-0.55 * safeDt);
  }

  const maxSpeed = onPoweredRail ? 13.5 : 10.5;
  signedSpeed = Math.max(-maxSpeed, Math.min(maxSpeed, signedSpeed));

  cart.vx = ax * signedSpeed;
  cart.vz = az * signedSpeed;
  cart.x += cart.vx * safeDt;
  cart.z += cart.vz * safeDt;

  // Centerline pull on straight & sloped sections so cart never derails
  const snap = 1 - Math.exp(-14 * safeDt);
  if (topo === 'ns' || topo === 'slope_n' || topo === 'slope_s') {
    cart.x += (cx - cart.x) * snap;
  } else if (topo === 'ew' || topo === 'slope_e' || topo === 'slope_w') {
    cart.z += (cz - cart.z) * snap;
  }

  // Elevation along sloped rails
  let targetY = by + 0.08;
  if (topo === 'slope_n') targetY = by + 0.08 + (1 - Math.max(0, Math.min(1, lz)));
  else if (topo === 'slope_s') targetY = by + 0.08 + Math.max(0, Math.min(1, lz));
  else if (topo === 'slope_e') targetY = by + 0.08 + Math.max(0, Math.min(1, lx));
  else if (topo === 'slope_w') targetY = by + 0.08 + (1 - Math.max(0, Math.min(1, lx)));
  cart.y = targetY;

  if (Math.abs(signedSpeed) > 0.12) {
    cart.yaw = Math.atan2(cart.vx, cart.vz);
  }

  return { onRail: true, onPoweredRail, speed: Math.abs(signedSpeed) };
}
