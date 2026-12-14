import { BlockId, isBlockSolid } from './blocks';

export interface BrokenDependentBlock {
  x: number;
  y: number;
  z: number;
  blockId: BlockId;
}

/**
 * Returns true if the block requires a supporting block directly underneath it
 * (flowers, tall grass, crops, cacti, torches, rails, pressure plates, redstone wire, etc.).
 */
export function needsGroundSupport(id: BlockId): boolean {
  switch (id) {
    case BlockId.FlowerRed:
    case BlockId.FlowerYellow:
    case BlockId.TallGrass:
    case BlockId.WheatStage0:
    case BlockId.WheatStage1:
    case BlockId.WheatStage2:
    case BlockId.Cactus:
    case BlockId.Torch:
    case BlockId.RedstoneTorch:
    case BlockId.RedstoneDust:
    case BlockId.RedstoneRepeater:
    case BlockId.Rail:
    case BlockId.PoweredRail:
    case BlockId.PressurePlate:
    case BlockId.PressurePlatePressed:
    case BlockId.StoneButton:
    case BlockId.StoneButtonPressed:
    case BlockId.LeverOff:
    case BlockId.LeverOn:
    case BlockId.Campfire:
    case BlockId.DoorClosed:
    case BlockId.DoorOpen:
      return true;
    default:
      return false;
  }
}

/**
 * Checks whether `supportId` directly below `dependentId` can keep `dependentId` placed.
 */
export function canBlockSupportDependent(supportId: BlockId, dependentId: BlockId): boolean {
  if (supportId === BlockId.Air || supportId === BlockId.Water || supportId === BlockId.Lava) {
    return false;
  }
  switch (dependentId) {
    case BlockId.FlowerRed:
    case BlockId.FlowerYellow:
    case BlockId.TallGrass:
      return (
        supportId === BlockId.Grass ||
        supportId === BlockId.Dirt ||
        supportId === BlockId.Farmland ||
        supportId === BlockId.MossBlock
      );
    case BlockId.WheatStage0:
    case BlockId.WheatStage1:
    case BlockId.WheatStage2:
      return supportId === BlockId.Farmland;
    case BlockId.Cactus:
      return supportId === BlockId.Sand || supportId === BlockId.Cactus;
    default:
      return isBlockSolid(supportId);
  }
}

/**
 * Walks upward from (x, startY, z) and collects all stacked ground-dependent blocks
 * that lost their support (e.g., breaking dirt under a flower, tall grass, crop, or cactus column).
 */
export function collectUnsupportedColumnBlocks(
  x: number,
  startY: number,
  z: number,
  getBlock: (bx: number, by: number, bz: number) => BlockId,
  maxHeight = 16,
): BrokenDependentBlock[] {
  const broken: BrokenDependentBlock[] = [];
  let belowId = getBlock(x, startY - 1, z);

  for (let dy = 0; dy < maxHeight; dy++) {
    const y = startY + dy;
    const currentId = getBlock(x, y, z);
    if (currentId === BlockId.Air) break;
    if (!needsGroundSupport(currentId)) break;
    if (canBlockSupportDependent(belowId, currentId)) break;

    broken.push({ x, y, z, blockId: currentId });
    belowId = BlockId.Air;
  }

  return broken;
}

export interface LavaBurnState {
  /** Cooldown before next direct lava contact damage (0 = damages immediately on contact) */
  lavaCooldownSec: number;
  /** Remaining lingering fire duration in seconds after touching lava */
  fireRemainingSec: number;
  /** Accumulator for 1s fire afterburn ticks */
  fireTickAccumSec: number;
}

export function createInitialLavaBurnState(): LavaBurnState {
  return {
    lavaCooldownSec: 0,
    fireRemainingSec: 0,
    fireTickAccumSec: 0,
  };
}

export interface LavaBurnStepResult {
  damage: number;
  source: 'none' | 'lava' | 'fire';
  emitEmbers: boolean;
}

/**
 * Pure Minecraft-accurate lava & afterburn damage tick.
 * - Immediate 4 HP damage on first lava contact, then 4 HP every 0.5s while touching lava.
 * - Never resets progress if the player bobs briefly while holding Jump!
 * - Ignites player for 6 seconds of lingering fire (1 HP/sec) extinguished immediately by Water or Fire Resistance.
 */
export function stepLavaBurnDamage(
  state: LavaBurnState,
  params: {
    dt: number;
    inLava: boolean;
    inWater: boolean;
    fireResistant: boolean;
  },
): LavaBurnStepResult {
  const dt = Math.max(0, Math.min(params.dt, 0.2));

  if (params.fireResistant) {
    state.lavaCooldownSec = Math.max(0, state.lavaCooldownSec - dt);
    state.fireRemainingSec = 0;
    state.fireTickAccumSec = 0;
    return { damage: 0, source: 'none', emitEmbers: false };
  }

  if (state.lavaCooldownSec > 0) {
    state.lavaCooldownSec = Math.max(0, state.lavaCooldownSec - dt);
  }

  if (params.inLava) {
    // Refresh lingering ignition whenever touching lava
    state.fireRemainingSec = 6.0;
    state.fireTickAccumSec = 0;
    if (state.lavaCooldownSec <= 0) {
      state.lavaCooldownSec = 0.5;
      return { damage: 4, source: 'lava', emitEmbers: true };
    }
    return { damage: 0, source: 'none', emitEmbers: false };
  }

  if (params.inWater) {
    state.fireRemainingSec = 0;
    state.fireTickAccumSec = 0;
    return { damage: 0, source: 'none', emitEmbers: false };
  }

  if (state.fireRemainingSec > 0) {
    state.fireRemainingSec = Math.max(0, state.fireRemainingSec - dt);
    state.fireTickAccumSec += dt;
    if (state.fireTickAccumSec >= 1.0) {
      state.fireTickAccumSec -= 1.0;
      return { damage: 1, source: 'fire', emitEmbers: true };
    }
  } else {
    state.fireTickAccumSec = 0;
  }

  return { damage: 0, source: 'none', emitEmbers: false };
}
