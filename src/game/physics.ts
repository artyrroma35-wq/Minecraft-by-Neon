import { BlockId, getItemDef, isBlockSolid } from './blocks';
import { stepElytraGlide } from './endDimension';

export const PLAYER_HALF_WIDTH = 0.3;
export const PLAYER_HEIGHT = 1.8;
export const PLAYER_EYE_HEIGHT = 1.62;
export const GRAVITY = 28.0;
export const JUMP_VELOCITY = 9.05;
export const WALK_SPEED = 4.6;
export const SPRINT_SPEED = 6.7;
export const SNEAK_SPEED = 2.1;
export const FLY_SPEED = 11.5;

export interface PlayerPhysicsState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  onGround: boolean;
  inWater: boolean;
  inLava: boolean;
  onLadder: boolean;
  headInWater: boolean;
  flying: boolean;
  gliding: boolean;
  sprinting: boolean;
  sneaking: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  fallStartY: number;
  lastFallDamage: number;
}

export interface MovementInput {
  forward: number; // -1..1
  strafe: number; // -1..1
  jumpHeld: boolean;
  jumpJustPressed: boolean;
  sprint: boolean;
  sneak: boolean;
  creative: boolean;
  speedMultiplier?: number;
  fluidCurrent?: { vx: number; vy: number; vz: number };
  wearingElytra?: boolean;
}

export function createInitialPlayerState(x: number, y: number, z: number, yaw = 0): PlayerPhysicsState {
  return {
    x,
    y,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw,
    pitch: -0.08,
    onGround: false,
    inWater: false,
    inLava: false,
    onLadder: false,
    headInWater: false,
    flying: false,
    gliding: false,
    sprinting: false,
    sneaking: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    fallStartY: y,
    lastFallDamage: 0,
  };
}

function getSolidBlockHeight(id: BlockId): number {
  if (!isBlockSolid(id)) return 0;
  const shape = getItemDef(id).shape;
  if (shape === 'slab') return 0.5;
  if (shape === 'enchant') return 0.75;
  if (shape === 'fence') return 1.35;
  return 1.0;
}

export function aabbIntersectsSolid(
  x: number,
  y: number,
  z: number,
  getBlock: (bx: number, by: number, bz: number) => BlockId,
): boolean {
  const minX = Math.floor(x - PLAYER_HALF_WIDTH);
  const maxX = Math.floor(x + PLAYER_HALF_WIDTH);
  const minY = Math.floor(y - 0.5);
  const maxY = Math.floor(y + PLAYER_HEIGHT - 0.001);
  const minZ = Math.floor(z - PLAYER_HALF_WIDTH);
  const maxZ = Math.floor(z + PLAYER_HALF_WIDTH);

  for (let by = minY; by <= maxY; by++) {
    for (let bz = minZ; bz <= maxZ; bz++) {
      for (let bx = minX; bx <= maxX; bx++) {
        const h = getSolidBlockHeight(getBlock(bx, by, bz));
        if (h <= 0) continue;
        const blockTop = by + h;
        if (blockTop > y + 0.001 && by < y + PLAYER_HEIGHT - 0.001) {
          return true;
        }
      }
    }
  }
  return false;
}

function findHighestFloorTop(
  x: number,
  y: number,
  z: number,
  getBlock: (bx: number, by: number, bz: number) => BlockId,
): number {
  const minX = Math.floor(x - PLAYER_HALF_WIDTH);
  const maxX = Math.floor(x + PLAYER_HALF_WIDTH);
  const minY = Math.floor(y - 0.5);
  const maxY = Math.floor(y + PLAYER_HEIGHT - 0.001);
  const minZ = Math.floor(z - PLAYER_HALF_WIDTH);
  const maxZ = Math.floor(z + PLAYER_HALF_WIDTH);
  let highest = Math.floor(y) + 1;
  let found = false;
  for (let by = minY; by <= maxY; by++) {
    for (let bz = minZ; bz <= maxZ; bz++) {
      for (let bx = minX; bx <= maxX; bx++) {
        const h = getSolidBlockHeight(getBlock(bx, by, bz));
        if (h <= 0) continue;
        const top = by + h;
        if (top > y + 0.001 && by < y + PLAYER_HEIGHT - 0.001) {
          if (!found || top > highest) {
            highest = top;
            found = true;
          }
        }
      }
    }
  }
  return highest;
}

export function blockIntersectsPlayer(
  bx: number,
  by: number,
  bz: number,
  px: number,
  py: number,
  pz: number,
): boolean {
  return (
    bx + 1 > px - PLAYER_HALF_WIDTH &&
    bx < px + PLAYER_HALF_WIDTH &&
    by + 1 > py &&
    by < py + PLAYER_HEIGHT &&
    bz + 1 > pz - PLAYER_HALF_WIDTH &&
    bz < pz + PLAYER_HALF_WIDTH
  );
}

export function stepPlayerPhysics(
  state: PlayerPhysicsState,
  input: MovementInput,
  dt: number,
  getBlock: (bx: number, by: number, bz: number) => BlockId,
): PlayerPhysicsState {
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);
  state.lastFallDamage = 0;

  // Water, Lava & Ladder detection
  const feetBlock = getBlock(Math.floor(state.x), Math.floor(state.y + 0.15), Math.floor(state.z));
  const midBlock = getBlock(Math.floor(state.x), Math.floor(state.y + 0.9), Math.floor(state.z));
  const eyeBlock = getBlock(Math.floor(state.x), Math.floor(state.y + PLAYER_EYE_HEIGHT), Math.floor(state.z));
  state.inWater = feetBlock === BlockId.Water || midBlock === BlockId.Water;
  state.inLava = feetBlock === BlockId.Lava || midBlock === BlockId.Lava;
  state.onLadder = feetBlock === BlockId.Ladder || midBlock === BlockId.Ladder;
  state.headInWater = eyeBlock === BlockId.Water;

  if (!input.creative) {
    state.flying = false;
  }

  // Elytra glide toggle: press Jump while airborne wearing Elytra
  if (!input.wearingElytra || state.flying || state.onGround || state.inWater || state.inLava || state.onLadder) {
    state.gliding = false;
  } else if (!state.gliding && input.jumpJustPressed && state.coyoteTimer <= 0 && state.vy < 3.0) {
    state.gliding = true;
    state.jumpBufferTimer = 0;
    // Give gentle initial forward launch along facing yaw
    const horiz = Math.hypot(state.vx, state.vz);
    if (horiz < 6.0) {
      state.vx = -Math.sin(state.yaw) * 6.5;
      state.vz = -Math.cos(state.yaw) * 6.5;
    }
  }

  // Coyote time & jump input buffer
  if (state.onGround) {
    state.coyoteTimer = 0.1;
  } else {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - clampedDt);
  }

  if (input.jumpJustPressed) {
    state.jumpBufferTimer = 0.12;
  } else {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - clampedDt);
  }

  state.sneaking = input.sneak && !state.flying;
  state.sprinting = input.sprint && input.forward > 0 && !state.sneaking && !state.inWater && !state.inLava;

  // Horizontal direction from yaw
  const sinYaw = Math.sin(state.yaw);
  const cosYaw = Math.cos(state.yaw);
  let moveX = -sinYaw * input.forward + cosYaw * input.strafe;
  let moveZ = -cosYaw * input.forward - sinYaw * input.strafe;
  const mag = Math.hypot(moveX, moveZ);
  if (mag > 1e-4) {
    moveX /= mag;
    moveZ /= mag;
  }

  const potionBoost = Math.max(0.5, input.speedMultiplier ?? 1);
  const speed = state.flying
    ? FLY_SPEED * (input.sprint ? 1.5 : 1)
    : state.inLava
      ? WALK_SPEED * 0.45
      : state.inWater
        ? WALK_SPEED * 0.65 * potionBoost
        : state.sneaking
          ? SNEAK_SPEED * potionBoost
          : state.sprinting
            ? SPRINT_SPEED * potionBoost
            : WALK_SPEED * potionBoost;

  if (state.gliding) {
    const nextVel = stepElytraGlide(
      { vx: state.vx, vy: state.vy, vz: state.vz },
      state.yaw,
      state.pitch,
      clampedDt,
    );
    state.vx = nextVel.vx;
    state.vy = nextVel.vy;
    state.vz = nextVel.vz;
    if (state.vy > -10.5) {
      state.fallStartY = state.y;
    }
  } else {
    const flow = !state.flying && (state.inWater || state.inLava) ? input.fluidCurrent : undefined;
    const targetVx = moveX * speed + (flow?.vx ?? 0);
    const targetVz = moveZ * speed + (flow?.vz ?? 0);
    const accel = state.onGround || state.flying || state.onLadder ? 18 : 6.5;
    const blend = 1 - Math.exp(-accel * clampedDt);
    state.vx += (targetVx - state.vx) * blend;
    state.vz += (targetVz - state.vz) * blend;

    // Vertical forces
    if (state.flying) {
      let targetVy = 0;
      if (input.jumpHeld) targetVy += FLY_SPEED * 0.75;
      if (input.sneak) targetVy -= FLY_SPEED * 0.75;
      state.vy += (targetVy - state.vy) * (1 - Math.exp(-14 * clampedDt));
      state.fallStartY = state.y;
    } else if (state.onLadder) {
      if (input.jumpHeld || input.forward > 0.25) {
        state.vy = 3.8;
      } else if (input.sneak) {
        state.vy = 0;
      } else if (input.forward < -0.25) {
        state.vy = -3.4;
      } else {
        state.vy = -1.2;
      }
      state.fallStartY = state.y;
    } else if (state.inWater || state.inLava) {
      state.vy -= GRAVITY * (state.inLava ? 0.22 : 0.28) * clampedDt;
      if (flow && flow.vy !== 0) {
        state.vy += flow.vy * 4.5 * clampedDt;
      }
      if (input.jumpHeld) {
        state.vy = Math.min(state.inLava ? 3.2 : 4.2, state.vy + 18 * clampedDt);
      }
      state.vy = Math.max(state.inLava ? -3.0 : -4.5, state.vy);
      state.fallStartY = state.y;
    } else {
      // Jump execution with coyote + buffer
      if (state.jumpBufferTimer > 0 && state.coyoteTimer > 0) {
        state.vy = JUMP_VELOCITY;
        state.onGround = false;
        state.coyoteTimer = 0;
        state.jumpBufferTimer = 0;
      } else if (input.jumpHeld && state.onGround) {
        // Allow holding space to hop seamlessly up voxel steps
        state.vy = JUMP_VELOCITY;
        state.onGround = false;
        state.coyoteTimer = 0;
      }
      state.vy -= GRAVITY * clampedDt;
      if (state.vy < -42) state.vy = -42;
    }
  }

  // Move X with collision, slab/stair step-up & sneak ledge-guard
  const nextX = state.x + state.vx * clampedDt;
  if (!aabbIntersectsSolid(nextX, state.y, state.z, getBlock)) {
    if (state.sneaking && state.onGround && !hasSupportBelow(nextX, state.y, state.z, getBlock)) {
      state.vx = 0;
    } else {
      state.x = nextX;
    }
  } else if (
    state.onGround &&
    !state.sneaking &&
    !aabbIntersectsSolid(nextX, state.y + 0.55, state.z, getBlock)
  ) {
    state.x = nextX;
    state.y += 0.52;
  } else {
    state.vx = 0;
  }

  // Move Z with collision, slab/stair step-up & sneak ledge-guard
  const nextZ = state.z + state.vz * clampedDt;
  if (!aabbIntersectsSolid(state.x, state.y, nextZ, getBlock)) {
    if (state.sneaking && state.onGround && !hasSupportBelow(state.x, state.y, nextZ, getBlock)) {
      state.vz = 0;
    } else {
      state.z = nextZ;
    }
  } else if (
    state.onGround &&
    !state.sneaking &&
    !aabbIntersectsSolid(state.x, state.y + 0.55, nextZ, getBlock)
  ) {
    state.z = nextZ;
    state.y += 0.52;
  } else {
    state.vz = 0;
  }

  // Move Y with collision & fall damage
  const wasOnGround = state.onGround;
  const nextY = state.y + state.vy * clampedDt;
  if (!aabbIntersectsSolid(state.x, nextY, state.z, getBlock)) {
    if (wasOnGround && state.vy <= 0) {
      state.fallStartY = state.y;
    } else if (state.vy > 0) {
      state.fallStartY = Math.max(state.fallStartY, nextY);
    }
    state.y = nextY;
    state.onGround = false;
  } else {
    if (state.vy < 0) {
      // Snapped to floor top (supports half-height slabs & enchanting tables)
      const prevVy = state.vy;
      const floorY = findHighestFloorTop(state.x, nextY, state.z, getBlock);
      state.y = floorY;
      const landedBlock = getBlock(Math.floor(state.x), Math.floor(floorY - 0.15), Math.floor(state.z));
      if (landedBlock === BlockId.SlimeBlock) {
        // Slime Block absorbs all fall damage and bounces player high unless sneaking!
        state.fallStartY = state.y;
        state.gliding = false;
        if (!state.sneaking && prevVy < -3.2) {
          state.vy = Math.min(18.5, Math.max(8.5, -prevVy * 0.86));
          state.onGround = false;
          return state;
        }
        state.onGround = true;
        state.vy = 0;
        return state;
      }
      if (!wasOnGround && !input.creative && !state.inWater && !state.inLava && !state.onLadder && !state.gliding) {
        const fallDistance = state.fallStartY - state.y;
        if (fallDistance > 3.5) {
          state.lastFallDamage = Math.floor(fallDistance - 3);
        }
      }
      state.onGround = true;
      state.gliding = false;
      state.fallStartY = state.y;
    } else {
      // Hit ceiling
      state.y = Math.floor(nextY + PLAYER_HEIGHT) - PLAYER_HEIGHT - 0.001;
    }
    state.vy = 0;
  }

  return state;
}

function hasSupportBelow(
  x: number,
  y: number,
  z: number,
  getBlock: (bx: number, by: number, bz: number) => BlockId,
): boolean {
  const belowY = Math.floor(y - 0.08);
  const minX = Math.floor(x - PLAYER_HALF_WIDTH);
  const maxX = Math.floor(x + PLAYER_HALF_WIDTH);
  const minZ = Math.floor(z - PLAYER_HALF_WIDTH);
  const maxZ = Math.floor(z + PLAYER_HALF_WIDTH);
  for (let bz = minZ; bz <= maxZ; bz++) {
    for (let bx = minX; bx <= maxX; bx++) {
      if (isBlockSolid(getBlock(bx, belowY, bz))) return true;
    }
  }
  return false;
}
