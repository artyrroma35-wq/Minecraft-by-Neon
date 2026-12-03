import { BlockId, isBlockSolid } from './blocks';

/**
 * Deterministic Overworld Stronghold End Portal room center coordinates.
 * Reachable on foot (~42 blocks SE of spawn) or by following thrown Eyes of Ender!
 */
export const STRONGHOLD_PORTAL_X = 38;
export const STRONGHOLD_PORTAL_Z = 22;

/**
 * Guaranteed-safe End Island geometry constants (centered at 0, 0).
 */
export const END_ISLAND_BASE_Y = 24;
export const END_ISLAND_RADIUS = 33;
export const END_ARRIVAL_Z = 24;
export const END_DRAGON_MAX_HP = 200;

export interface EndWorldAdapter {
  getBlock(x: number, y: number, z: number): BlockId;
  setBlock(x: number, y: number, z: number, id: BlockId): boolean;
}

export interface EndPortalActivationResult {
  slotted: boolean;
  portalActivated: boolean;
  portalBlocks: number;
  center: { x: number; y: number; z: number } | null;
}

/**
 * Checks whether a 5x5 End Portal ring centered at (cx, cy, cz) has all 12 border frames
 * filled with Eyes of Ender, and fills the 3x3 interior with BlockId.EndPortal!
 */
export function tryActivateEndPortalRing(
  world: EndWorldAdapter,
  cx: number,
  cy: number,
  cz: number,
): boolean {
  for (let d = -1; d <= 1; d++) {
    if (world.getBlock(cx + d, cy, cz - 2) !== BlockId.EndPortalFrameEye) return false;
    if (world.getBlock(cx + d, cy, cz + 2) !== BlockId.EndPortalFrameEye) return false;
    if (world.getBlock(cx - 2, cy, cz + d) !== BlockId.EndPortalFrameEye) return false;
    if (world.getBlock(cx + 2, cy, cz + d) !== BlockId.EndPortalFrameEye) return false;
  }

  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      world.setBlock(cx + dx, cy, cz + dz, BlockId.EndPortal);
    }
  }
  return true;
}

/**
 * Inserts an Eye of Ender into an EndPortalFrame at (fx, fy, fz),
 * then scans candidate 5x5 ring centers around that frame to light the 3x3 starry End Portal!
 */
export function placeEyeInPortalFrame(
  world: EndWorldAdapter,
  fx: number,
  fy: number,
  fz: number,
): EndPortalActivationResult {
  const cur = world.getBlock(fx, fy, fz);
  if (cur !== BlockId.EndPortalFrame) {
    return { slotted: false, portalActivated: false, portalBlocks: 0, center: null };
  }

  world.setBlock(fx, fy, fz, BlockId.EndPortalFrameEye);

  // A frame on one of the 4 sides can be offset by (+/-2, +/-1..1) from the 3x3 center
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      if (Math.abs(dx) !== 2 && Math.abs(dz) !== 2) continue;
      if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
      const cx = fx + dx;
      const cz = fz + dz;
      if (tryActivateEndPortalRing(world, cx, fy, cz)) {
        return {
          slotted: true,
          portalActivated: true,
          portalBlocks: 9,
          center: { x: cx + 0.5, y: fy + 0.85, z: cz + 0.5 },
        };
      }
    }
  }

  return { slotted: true, portalActivated: false, portalBlocks: 0, center: null };
}

/**
 * Activates the central Bedrock Exit Fountain in The End at (0, baseY, 0)
 * with a glowing 3x3 EndPortal and crowns the center pillar with the Dragon Egg trophy!
 */
export function activateEndReturnPortal(
  world: EndWorldAdapter,
  baseY = END_ISLAND_BASE_Y,
): void {
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      if (dx === 0 && dz === 0) continue;
      world.setBlock(dx, baseY + 1, dz, BlockId.EndPortal);
    }
  }
  // Place iconic Dragon Egg atop the central bedrock spire!
  world.setBlock(0, baseY + 4, 0, BlockId.DragonEgg);
}

export interface EndPillarSpec {
  index: number;
  x: number;
  z: number;
  radius: number;
  topY: number;
  crystalY: number;
  caged: boolean;
}

/**
 * Deterministic 6 Obsidian Pillars encircling the End Island arena.
 * Each spire holds a floating End Crystal that heals the Ender Dragon until destroyed!
 */
export function computeEndPillarPositions(baseY = END_ISLAND_BASE_Y): EndPillarSpec[] {
  const count = 6;
  const ringRadius = 18;
  const heights = [12, 16, 14, 18, 13, 16];
  const pillars: EndPillarSpec[] = [];
  for (let i = 0; i < count; i++) {
    // 0°, 60°, 120°, 180°, 240°, 300° — symmetrically frames the player's North vista without blocking (0, +24)!
    const angle = (i / count) * Math.PI * 2;
    const x = Math.round(Math.cos(angle) * ringRadius);
    const z = Math.round(Math.sin(angle) * ringRadius);
    const h = heights[i % heights.length];
    const topY = baseY + h;
    pillars.push({
      index: i,
      x,
      z,
      radius: i % 2 === 0 ? 1 : 2,
      topY,
      crystalY: topY + 2.6,
      caged: i === 1 || i === 4,
    });
  }
  return pillars;
}

// ============================================================================
// Enderman Gaze-Aggro & Teleportation Logic
// ============================================================================

/**
 * Returns true if the player's camera ray is aimed directly at an Enderman's head/eyes
 * within 24 blocks (authentic Minecraft Enderman eye-contact aggro!).
 */
export function isPlayerLookingAtEnderman(
  eyeX: number,
  eyeY: number,
  eyeZ: number,
  lookX: number,
  lookY: number,
  lookZ: number,
  enderX: number,
  enderY: number,
  enderZ: number,
): boolean {
  const headY = enderY + 2.55;
  const dx = enderX - eyeX;
  const dy = headY - eyeY;
  const dz = enderZ - eyeZ;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq < 1.2 || distSq > 24 * 24) return false;
  const dist = Math.sqrt(distSq);
  const lookLen = Math.hypot(lookX, lookY, lookZ) || 1;
  const dot = (dx * lookX + dy * lookY + dz * lookZ) / (dist * lookLen);
  // Tight ~7.5 degree cone around the Enderman's eyes
  return dot > 0.991;
}

/**
 * Finds a safe solid ground destination near (anchorX, anchorZ) with 3 blocks of
 * vertical air clearance (and no water/lava) for an Enderman teleport blink.
 */
export function findEndermanTeleportTarget(
  world: EndWorldAdapter,
  anchorX: number,
  anchorY: number,
  anchorZ: number,
  minRadius: number,
  maxRadius: number,
  rng: () => number,
): { x: number; y: number; z: number } | null {
  for (let attempt = 0; attempt < 16; attempt++) {
    const angle = rng() * Math.PI * 2;
    const dist = minRadius + rng() * Math.max(0.5, maxRadius - minRadius);
    const tx = Math.floor(anchorX + Math.cos(angle) * dist);
    const tz = Math.floor(anchorZ + Math.sin(angle) * dist);
    const baseY = Math.max(2, Math.min(58, Math.floor(anchorY)));

    for (let dy = 6; dy >= -6; dy--) {
      const y = baseY + dy;
      if (y < 2 || y > 58) continue;
      const floor = world.getBlock(tx, y - 1, tz);
      const b0 = world.getBlock(tx, y, tz);
      const b1 = world.getBlock(tx, y + 1, tz);
      const b2 = world.getBlock(tx, y + 2, tz);
      if (
        isBlockSolid(floor) &&
        b0 === BlockId.Air &&
        b1 === BlockId.Air &&
        b2 === BlockId.Air
      ) {
        return { x: tx + 0.5, y: y + 0.02, z: tz + 0.5 };
      }
    }
  }
  return null;
}

// ============================================================================
// Ender Dragon Final Boss & End Crystal State Machine
// ============================================================================

export type EnderDragonPhase = 'orbit' | 'strafe' | 'perch' | 'dying' | 'dead';

export interface EndCrystalState {
  id: number;
  x: number;
  y: number;
  z: number;
  alive: boolean;
  spinPhase: number;
}

export interface EnderDragonState {
  hp: number;
  maxHp: number;
  phase: EnderDragonPhase;
  phaseTimer: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  bankRoll: number;
  orbitAngle: number;
  wingPhase: number;
  hitFlash: number;
  breathCooldown: number;
  healingCrystalId: number | null;
  deathTimer: number;
  crystals: EndCrystalState[];
}

export interface EnderDragonStepResult {
  fireBreathOrb?: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
  };
  perchBreathActive: boolean;
  roared: boolean;
  defeatedJustNow: boolean;
}

export function createInitialEndDragonState(baseY = END_ISLAND_BASE_Y): EnderDragonState {
  const pillars = computeEndPillarPositions(baseY);
  return {
    hp: END_DRAGON_MAX_HP,
    maxHp: END_DRAGON_MAX_HP,
    phase: 'orbit',
    phaseTimer: 7.5,
    x: -10,
    y: baseY + 16,
    z: -14,
    yaw: -Math.PI * 0.35,
    pitch: 0,
    bankRoll: 0.22,
    orbitAngle: -Math.PI * 0.68,
    wingPhase: 0,
    hitFlash: 0,
    breathCooldown: 3.2,
    healingCrystalId: pillars[4]?.index ?? 0,
    deathTimer: 0,
    crystals: pillars.map((p) => ({
      id: p.index,
      x: p.x + 0.5,
      y: p.crystalY,
      z: p.z + 0.5,
      alive: true,
      spinPhase: p.index * 1.1,
    })),
  };
}

/**
 * Destroys an End Crystal by ID. If the Ender Dragon was actively channeling a heal beam
 * from this crystal, deals 10 HP feedback shock damage to the Dragon!
 */
export function destroyEndCrystal(
  dragon: EnderDragonState,
  crystalId: number,
): { destroyed: boolean; feedbackDamage: number; pos: { x: number; y: number; z: number } | null } {
  const crystal = dragon.crystals.find((c) => c.id === crystalId);
  if (!crystal || !crystal.alive) {
    return { destroyed: false, feedbackDamage: 0, pos: null };
  }
  crystal.alive = false;
  let feedbackDamage = 0;
  if (dragon.healingCrystalId === crystalId && dragon.phase !== 'dying' && dragon.phase !== 'dead') {
    dragon.healingCrystalId = null;
    feedbackDamage = 10;
    dragon.hp = Math.max(1, dragon.hp - feedbackDamage);
    dragon.hitFlash = 0.35;
  }
  return {
    destroyed: true,
    feedbackDamage,
    pos: { x: crystal.x, y: crystal.y, z: crystal.z },
  };
}

export function damageEnderDragon(dragon: EnderDragonState, amount: number): boolean {
  if (dragon.phase === 'dying' || dragon.phase === 'dead' || amount <= 0) return false;
  dragon.hp = Math.max(0, dragon.hp - amount);
  dragon.hitFlash = 0.24;
  if (dragon.hp <= 0) {
    dragon.phase = 'dying';
    dragon.deathTimer = 3.2;
    dragon.healingCrystalId = null;
    return true;
  }
  return false;
}

/**
 * Pure simulation step for the Ender Dragon boss:
 * - Channels purple heal beams from the nearest alive End Crystal (+3.5 HP/s)
 * - Cycles majestically between 'orbit', 'strafe' (ranged Dragon Fireball), and 'perch' (fountain melee window)
 * - Handles dramatic ascending 'dying' finale before transitioning to 'dead'
 */
export function stepEnderDragonState(
  dragon: EnderDragonState,
  dt: number,
  playerX: number,
  playerY: number,
  playerZ: number,
  baseY = END_ISLAND_BASE_Y,
): EnderDragonStepResult {
  const result: EnderDragonStepResult = {
    perchBreathActive: false,
    roared: false,
    defeatedJustNow: false,
  };

  for (const c of dragon.crystals) {
    if (c.alive) c.spinPhase += dt * 1.9;
  }

  if (dragon.hitFlash > 0) dragon.hitFlash = Math.max(0, dragon.hitFlash - dt);

  if (dragon.phase === 'dead') return result;

  if (dragon.phase === 'dying') {
    dragon.wingPhase += dt * 8.5;
    dragon.y += dt * 2.2;
    dragon.yaw += dt * 2.6;
    dragon.bankRoll = 0.25;
    dragon.deathTimer -= dt;
    if (dragon.deathTimer <= 0) {
      dragon.phase = 'dead';
      result.defeatedJustNow = true;
    }
    return result;
  }

  // 1. Find nearest alive End Crystal within 34 blocks and channel healing beam
  let nearestId: number | null = null;
  let nearestDistSq = 34 * 34;
  for (const c of dragon.crystals) {
    if (!c.alive) continue;
    const dx = c.x - dragon.x;
    const dy = c.y - dragon.y;
    const dz = c.z - dragon.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq < nearestDistSq) {
      nearestDistSq = dSq;
      nearestId = c.id;
    }
  }
  dragon.healingCrystalId = nearestId;
  if (nearestId !== null && dragon.hp < dragon.maxHp) {
    dragon.hp = Math.min(dragon.maxHp, dragon.hp + dt * 3.5);
  }

  // 2. Wing flap speed & phase transitions
  dragon.wingPhase += dt * (dragon.phase === 'perch' ? 4.2 : 5.6);
  dragon.phaseTimer -= dt;
  dragon.breathCooldown -= dt;

  let targetX = 0;
  let targetY = baseY + 18;
  let targetZ = 0;
  let moveSpeed = 12.5;
  let desiredRoll = 0;

  if (dragon.phase === 'orbit') {
    dragon.orbitAngle += dt * 0.52;
    const radius = 21;
    targetX = Math.cos(dragon.orbitAngle) * radius;
    targetZ = Math.sin(dragon.orbitAngle) * radius;
    targetY = baseY + 17 + Math.sin(dragon.orbitAngle * 2.0) * 3.2;
    desiredRoll = 0.28;
    if (dragon.phaseTimer <= 0) {
      dragon.phase = 'strafe';
      dragon.phaseTimer = 6.0;
      result.roared = true;
    }
  } else if (dragon.phase === 'strafe') {
    // Swoop toward an elevated vantage overlooking the player
    const toPX = playerX - dragon.x;
    const toPZ = playerZ - dragon.z;
    const horizDist = Math.hypot(toPX, toPZ) || 1;
    targetX = playerX - (toPX / horizDist) * 10;
    targetZ = playerZ - (toPZ / horizDist) * 10;
    targetY = Math.max(baseY + 9, playerY + 7.5);
    moveSpeed = 15.0;
    desiredRoll = -0.18;

    if (dragon.breathCooldown <= 0 && horizDist < 38) {
      dragon.breathCooldown = 2.6;
      const aimDx = playerX - dragon.x;
      const aimDy = playerY + 1.0 - dragon.y;
      const aimDz = playerZ - dragon.z;
      const aimLen = Math.hypot(aimDx, aimDy, aimDz) || 1;
      const orbSpeed = 17.5;
      result.fireBreathOrb = {
        x: dragon.x + (aimDx / aimLen) * 3.2,
        y: dragon.y - 0.3,
        z: dragon.z + (aimDz / aimLen) * 3.2,
        vx: (aimDx / aimLen) * orbSpeed,
        vy: (aimDy / aimLen) * orbSpeed,
        vz: (aimDz / aimLen) * orbSpeed,
      };
    }

    if (dragon.phaseTimer <= 0) {
      dragon.phase = 'perch';
      dragon.phaseTimer = 5.5;
      result.roared = true;
    }
  } else if (dragon.phase === 'perch') {
    // Hover low over central Bedrock Fountain (0, baseY + 5.2, 0) for melee strikes
    targetX = 0.5;
    targetY = baseY + 5.2;
    targetZ = 0.5;
    moveSpeed = 11.5;
    desiredRoll = 0;

    const distToPerch = Math.hypot(targetX - dragon.x, targetY - dragon.y, targetZ - dragon.z);
    if (distToPerch < 2.5) {
      result.perchBreathActive = true;
    }

    if (dragon.phaseTimer <= 0) {
      dragon.phase = 'orbit';
      dragon.phaseTimer = 8.0;
    }
  }

  // Smooth kinematic pursuit toward phase target
  const dx = targetX - dragon.x;
  const dy = targetY - dragon.y;
  const dz = targetZ - dragon.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > 0.15) {
    const step = Math.min(dist, moveSpeed * dt);
    dragon.x += (dx / dist) * step;
    dragon.y += (dy / dist) * step;
    dragon.z += (dz / dist) * step;

    const desiredYaw =
      dragon.phase === 'perch' && dist < 2.5
        ? Math.atan2(-(playerX - dragon.x), -(playerZ - dragon.z))
        : Math.atan2(-dx, -dz);
    let diff = desiredYaw - dragon.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    dragon.yaw += diff * Math.min(1, dt * 4.5);

    const desiredPitch = Math.max(-0.45, Math.min(0.45, Math.atan2(dy, Math.hypot(dx, dz) || 1)));
    dragon.pitch += (desiredPitch - dragon.pitch) * Math.min(1, dt * 4.0);
  }
  dragon.bankRoll += (desiredRoll - dragon.bankRoll) * Math.min(1, dt * 3.5);

  return result;
}

// ============================================================================
// Elytra Aerodynamic Gliding & Firework Rocket Boost
// ============================================================================

export interface ElytraVelocity {
  vx: number;
  vy: number;
  vz: number;
}

/**
 * Pure aerodynamic Minecraft-inspired Elytra glide solver:
 * - Pitching downward (pitch < 0) converts gravity into exhilarating forward speed
 * - Pitching upward (pitch > 0) converts horizontal speed into soaring lift/altitude
 * - Maintains gentle air drag and steers smoothly toward player yaw
 */
export function stepElytraGlide(
  vel: ElytraVelocity,
  yaw: number,
  pitch: number,
  dt: number,
): ElytraVelocity {
  const clampedDt = Math.min(0.05, Math.max(0.001, dt));
  const cosPitch = Math.cos(pitch);
  const sinPitch = Math.sin(pitch);
  // Forward look unit vector (matches player camera: -sin(yaw), sin(pitch), -cos(yaw))
  const lookX = -Math.sin(yaw) * cosPitch;
  const lookY = sinPitch;
  const lookZ = -Math.cos(yaw) * cosPitch;
  const lookHoriz = Math.max(0.05, Math.hypot(lookX, lookZ));

  let vx = vel.vx;
  let vy = vel.vy;
  let vz = vel.vz;
  const horizSpeed = Math.hypot(vx, vz);

  // Gravity mitigated by horizontal pitch cosine (wings generate lift!)
  const cos2 = cosPitch * cosPitch;
  vy += (-16.0 + cos2 * 14.2) * clampedDt;

  // Diving (lookY < 0): convert fall energy into forward airspeed!
  if (vy < 0 && lookHoriz > 0.05) {
    const diveTransfer = -vy * 0.42 * cos2 * clampedDt * 8.0;
    vx += (lookX / lookHoriz) * diveTransfer;
    vz += (lookZ / lookHoriz) * diveTransfer;
    vy += diveTransfer * 0.65;
  }

  // Pulling up (lookY > 0): trade forward speed for soaring climb!
  if (lookY > 0.04 && horizSpeed > 2.5) {
    const lift = horizSpeed * lookY * 0.45 * clampedDt * 6.0;
    vy += lift;
    const decel = Math.max(0.55, 1 - lift * 0.14);
    vx *= decel;
    vz *= decel;
  }

  // Smooth aerodynamic steering toward facing direction
  const newHoriz = Math.hypot(vx, vz);
  const minGlideSpeed = 5.4;
  const targetSpeed = Math.max(minGlideSpeed, Math.min(34, newHoriz));
  const steerBlend = Math.min(1, clampedDt * 4.5);
  const desiredVx = (lookX / lookHoriz) * targetSpeed;
  const desiredVz = (lookZ / lookHoriz) * targetSpeed;
  vx += (desiredVx - vx) * steerBlend;
  vz += (desiredVz - vz) * steerBlend;

  // Subtle air drag & terminal fall cap
  const drag = Math.pow(0.96, clampedDt * 20);
  vx *= drag;
  vz *= drag;
  vy = Math.max(-22, Math.min(20, vy * Math.pow(0.985, clampedDt * 20)));

  return { vx, vy, vz };
}

/**
 * Applies an instant Firework Rocket propulsion impulse along the player's look vector!
 */
export function applyFireworkBoost(
  vel: ElytraVelocity,
  yaw: number,
  pitch: number,
  thrust = 18.5,
): ElytraVelocity {
  const cosPitch = Math.cos(pitch);
  const lookX = -Math.sin(yaw) * cosPitch;
  const lookY = Math.sin(pitch);
  const lookZ = -Math.cos(yaw) * cosPitch;

  return {
    vx: Math.max(-32, Math.min(32, vel.vx * 0.55 + lookX * thrust)),
    vy: Math.max(-12, Math.min(20, vel.vy * 0.45 + lookY * thrust + 3.2)),
    vz: Math.max(-32, Math.min(32, vel.vz * 0.55 + lookZ * thrust)),
  };
}

/**
 * Deterministic festive firework burst hex color palette for colorful sky explosions!
 */
export function computeFireworkBurstColors(seed: number): string[] {
  const palettes: string[][] = [
    ['#ff3b6b', '#ffd166', '#ffffff'],
    ['#38bdf8', '#a855f7', '#f472b6'],
    ['#34d399', '#facc15', '#fb923c'],
    ['#f43f5e', '#22d3ee', '#fde047'],
    ['#c084fc', '#f472b6', '#67e8f9'],
  ];
  const idx = Math.abs(Math.floor(seed)) % palettes.length;
  return palettes[idx];
}
