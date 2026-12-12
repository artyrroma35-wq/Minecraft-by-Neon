import * as THREE from 'three/webgpu';
import { BlockId, isBlockSolid } from '../../game/blocks';
import { computeHorseJumpVelocity } from '../../game/jukebox';

export interface RideableHorseEntity {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  dead?: boolean;
  riderControlled?: boolean;
}

export interface HorseRiderState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  onGround: boolean;
}

export interface HorseUpdateContext {
  dt: number;
  forward: number;
  strafe: number;
  activePlay: boolean;
  wantsDismount: boolean;
  mobs: RideableHorseEntity[];
  player: HorseRiderState;
  getBlock: (x: number, y: number, z: number) => BlockId;
  onDismounted: () => void;
}

export interface HorseJumpReleaseContext {
  mobs: RideableHorseEntity[];
  getBlock: (x: number, y: number, z: number) => BlockId;
  onJumpLaunched: (x: number, y: number, z: number) => void;
  onHudDirty: () => void;
}

/**
 * Manages mounted horse riding state: saddle mounting, charged jumping,
 * gallop kinematics, automatic 1-block step-up, heading alignment, and dismounting.
 */
export class HorseRidingSystem {
  ridingHorseId: number | null = null;
  jumpCharging = false;
  jumpCharge = 0;

  get isRiding(): boolean {
    return this.ridingHorseId !== null;
  }

  get activeJumpCharge(): number {
    return this.jumpCharging ? this.jumpCharge : 0;
  }

  mount(horse: RideableHorseEntity, player: HorseRiderState): void {
    horse.riderControlled = true;
    this.ridingHorseId = horse.id;
    this.jumpCharging = false;
    this.jumpCharge = 0;
    player.x = horse.x;
    player.y = horse.y + 1.02;
    player.z = horse.z;
  }

  beginJumpCharge(): void {
    if (this.ridingHorseId === null) return;
    this.jumpCharging = true;
    this.jumpCharge = 0.08;
  }

  resetJumpCharge(): void {
    this.jumpCharging = false;
    this.jumpCharge = 0;
  }

  dismount(mobs: RideableHorseEntity[], player: HorseRiderState): boolean {
    if (this.ridingHorseId === null) return false;
    const horse = mobs.find((m) => m.id === this.ridingHorseId);
    if (horse) {
      horse.riderControlled = false;
      player.x = horse.x + 0.9;
      player.y = horse.y + 0.4;
      player.z = horse.z;
    }
    this.ridingHorseId = null;
    this.jumpCharging = false;
    this.jumpCharge = 0;
    return true;
  }

  releaseJump(ctx: HorseJumpReleaseContext): boolean {
    this.jumpCharging = false;
    const charge = this.jumpCharge;
    this.jumpCharge = 0;
    if (this.ridingHorseId === null) return false;
    const horse = ctx.mobs.find((m) => m.id === this.ridingHorseId);
    if (!horse || horse.dead) {
      ctx.onHudDirty();
      return false;
    }
    const onGround = isBlockSolid(
      ctx.getBlock(Math.floor(horse.x), Math.floor(horse.y - 0.12), Math.floor(horse.z)),
    );
    if (onGround) {
      horse.vy = computeHorseJumpVelocity(charge);
      ctx.onJumpLaunched(horse.x, horse.y + 0.15, horse.z);
    }
    ctx.onHudDirty();
    return onGround;
  }

  update(ctx: HorseUpdateContext): void {
    if (this.ridingHorseId === null) return;
    const { dt, forward, strafe, activePlay, wantsDismount, mobs, player, getBlock, onDismounted } = ctx;
    const horse = mobs.find((m) => m.id === this.ridingHorseId);
    if (!horse || horse.dead) {
      this.ridingHorseId = null;
      this.jumpCharging = false;
      this.jumpCharge = 0;
      return;
    }

    if (activePlay && wantsDismount) {
      this.dismount(mobs, player);
      onDismounted();
      return;
    }

    if (this.jumpCharging) {
      this.jumpCharge = Math.min(1, this.jumpCharge + dt / 0.72);
    }

    const gallopSpeed = 9.4;
    const sinY = Math.sin(player.yaw);
    const cosY = Math.cos(player.yaw);
    const dirX = -sinY * forward + cosY * strafe;
    const dirZ = -cosY * forward - sinY * strafe;
    const len = Math.hypot(dirX, dirZ);
    const targetVx = len > 0.01 ? (dirX / len) * gallopSpeed : 0;
    const targetVz = len > 0.01 ? (dirZ / len) * gallopSpeed : 0;

    horse.vx = THREE.MathUtils.damp(horse.vx, targetVx, 9, dt);
    horse.vz = THREE.MathUtils.damp(horse.vz, targetVz, 9, dt);

    const nx = horse.x + horse.vx * dt;
    const nz = horse.z + horse.vz * dt;
    const curFootY = Math.floor(horse.y + 0.15);

    const blockedX = isBlockSolid(getBlock(Math.floor(nx), curFootY, Math.floor(horse.z)));
    const headClearX = !isBlockSolid(getBlock(Math.floor(nx), curFootY + 1, Math.floor(horse.z)));
    if (!blockedX) {
      horse.x = nx;
    } else if (headClearX && !isBlockSolid(getBlock(Math.floor(nx), curFootY + 2, Math.floor(horse.z)))) {
      // Automatic 1-block horse step-up
      horse.x = nx;
      horse.y = curFootY + 1.02;
      horse.vy = Math.max(0, horse.vy);
    } else {
      horse.vx = 0;
    }

    const blockedZ = isBlockSolid(getBlock(Math.floor(horse.x), curFootY, Math.floor(nz)));
    const headClearZ = !isBlockSolid(getBlock(Math.floor(horse.x), curFootY + 1, Math.floor(nz)));
    if (!blockedZ) {
      horse.z = nz;
    } else if (headClearZ && !isBlockSolid(getBlock(Math.floor(horse.x), curFootY + 2, Math.floor(nz)))) {
      horse.z = nz;
      horse.y = curFootY + 1.02;
      horse.vy = Math.max(0, horse.vy);
    } else {
      horse.vz = 0;
    }

    // Gravity & floor collision
    horse.vy -= 26 * dt;
    const ny = horse.y + horse.vy * dt;
    const groundBelow = getBlock(Math.floor(horse.x), Math.floor(ny - 0.05), Math.floor(horse.z));
    if (horse.vy <= 0 && isBlockSolid(groundBelow)) {
      horse.y = Math.floor(ny - 0.05) + 1.0;
      horse.vy = 0;
    } else {
      horse.y = Math.max(2, ny);
    }

    // Smoothly align horse heading toward travel direction or rider view
    const desiredYaw = Math.hypot(horse.vx, horse.vz) > 0.4 ? Math.atan2(-horse.vx, -horse.vz) : player.yaw;
    let diff = desiredYaw - horse.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    horse.yaw += diff * Math.min(1, dt * 10);

    // Sync player seated on saddle
    player.x = horse.x;
    player.y = horse.y + 1.02;
    player.z = horse.z;
    player.vx = horse.vx;
    player.vy = horse.vy;
    player.vz = horse.vz;
    player.onGround = horse.vy === 0;
  }
}
