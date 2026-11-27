import { BlockId, isBlockSolid } from './blocks';
import { packBlockKey, unpackBlockKey, type UnpackedCoord } from './perfOptimizer';

export type FacingDir = 'up' | 'down' | 'north' | 'south' | 'east' | 'west';

export const FACING_VECTORS: Record<FacingDir, { dx: number; dy: number; dz: number }> = {
  up: { dx: 0, dy: 1, dz: 0 },
  down: { dx: 0, dy: -1, dz: 0 },
  north: { dx: 0, dy: 0, dz: -1 },
  south: { dx: 0, dy: 0, dz: 1 },
  east: { dx: 1, dy: 0, dz: 0 },
  west: { dx: -1, dy: 0, dz: 0 },
};

export const MAX_PISTON_PUSH = 12;
export const MAX_REDSTONE_POWER = 15;

export interface RedstoneWorldAdapter {
  getBlock(x: number, y: number, z: number): BlockId;
  setBlock(x: number, y: number, z: number, id: BlockId): boolean;
}

export interface RedstoneEvalResult {
  changedBlocks: Array<{ x: number; y: number; z: number; id: BlockId }>;
  ignitedTnt: Array<{ x: number; y: number; z: number }>;
  pistonEvents: Array<{ x: number; y: number; z: number; extended: boolean; sticky: boolean }>;
  noteEvents?: Array<{ x: number; y: number; z: number; pitch: number; instrument: 'harp' | 'bass' | 'bell' | 'snare' }>;
  dispensedEvents?: Array<{ x: number; y: number; z: number; facing: FacingDir }>;
  doorToggled: boolean;
  lampToggled: boolean;
}

const NEIGHBORS_6: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

const HORIZONTAL_4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function redstoneKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function parseRedstoneKey(key: string): [number, number, number] {
  const parts = key.split(',');
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])];
}

/**
 * Computes piston push facing so a newly placed piston faces TOWARD the player (classic Minecraft UX).
 */
export function facingFromLook(lookX: number, lookY: number, lookZ: number): FacingDir {
  if (lookY < -0.68) return 'up';
  if (lookY > 0.68) return 'down';
  if (Math.abs(lookX) > Math.abs(lookZ)) {
    return lookX > 0 ? 'west' : 'east';
  }
  return lookZ > 0 ? 'north' : 'south';
}

export function isRedstoneSource(id: BlockId): boolean {
  return (
    id === BlockId.LeverOn ||
    id === BlockId.StoneButtonPressed ||
    id === BlockId.PressurePlatePressed ||
    id === BlockId.RedstoneTorch
  );
}

export function isRedstoneDust(id: BlockId): boolean {
  return id === BlockId.RedstoneDust;
}

export function isPistonBlock(id: BlockId): boolean {
  return id === BlockId.Piston || id === BlockId.StickyPiston;
}

export function isRedstoneActuator(id: BlockId): boolean {
  return (
    id === BlockId.RedstoneLampOff ||
    id === BlockId.RedstoneLampOn ||
    id === BlockId.DoorClosed ||
    id === BlockId.DoorOpen ||
    id === BlockId.TNT ||
    id === BlockId.Piston ||
    id === BlockId.StickyPiston ||
    id === BlockId.PoweredRail ||
    id === BlockId.NoteBlock ||
    id === BlockId.Dispenser
  );
}

export function isRedstoneConnectable(id: BlockId): boolean {
  return (
    id === BlockId.RedstoneDust ||
    id === BlockId.RedstoneTorch ||
    id === BlockId.RedstoneRepeater ||
    id === BlockId.RedstoneObserver ||
    id === BlockId.SculkSensor ||
    id === BlockId.LeverOff ||
    id === BlockId.LeverOn ||
    id === BlockId.StoneButton ||
    id === BlockId.StoneButtonPressed ||
    id === BlockId.PressurePlate ||
    id === BlockId.PressurePlatePressed ||
    isRedstoneActuator(id)
  );
}

export function isPushableByPiston(id: BlockId): boolean {
  if (id === BlockId.Air) return false;
  switch (id) {
    case BlockId.Bedrock:
    case BlockId.Obsidian:
    case BlockId.Chest:
    case BlockId.Furnace:
    case BlockId.Anvil:
    case BlockId.Beacon:
    case BlockId.EnchantingTable:
    case BlockId.NetherPortal:
    case BlockId.PistonHead:
    case BlockId.Water:
    case BlockId.Lava:
      return false;
    default:
      return true;
  }
}

export function isPistonHeadReplaceable(id: BlockId): boolean {
  return (
    id === BlockId.Air ||
    id === BlockId.Water ||
    id === BlockId.Lava ||
    id === BlockId.TallGrass ||
    id === BlockId.FlowerRed ||
    id === BlockId.FlowerYellow
  );
}

/**
 * Full Redstone signal propagation & mechanical actuator solver:
 * - 0..15 BFS signal propagation across RedstoneDust (including 1-block vertical step-up/step-down)
 * - Power sources: Lever (ON), Stone Button (1.2s pulse), Pressure Plate (entity-activated), Redstone Torch
 * - Actuators: Redstone Lamps, Automatic Doors, TNT ignition, Pistons & Sticky Pistons (push/pull up to 12 blocks!)
 */
const RS_UNPACK: UnpackedCoord = { x: 0, y: 0, z: 0 };
const EMPTY_REDSTONE_RESULT: RedstoneEvalResult = Object.freeze({
  changedBlocks: [],
  ignitedTnt: [],
  pistonEvents: [],
  doorToggled: false,
  lampToggled: false,
}) as RedstoneEvalResult;

export class RedstoneEngine {
  private readonly powerMap = new Map<number, number>();
  private readonly pistonFacings = new Map<number, FacingDir>();
  private readonly pistonExtended = new Set<number>();
  private readonly pistonHeadSticky = new Map<number, boolean>();
  private readonly timedButtons = new Map<number, number>();
  private readonly activePlates = new Set<number>();
  private readonly doorPoweredState = new Map<number, boolean>();
  private readonly pressedNowScratch = new Set<number>();
  // Advanced Redstone state: Repeaters, Observers, Sculk Sensors, Note Blocks, Dispensers
  private readonly repeaterMeta = new Map<number, { facing: FacingDir; delayTicks: 1 | 2 | 3 | 4; outputOn: boolean; pendingTarget: boolean; timer: number }>();
  private readonly observerFacing = new Map<number, FacingDir>();
  private readonly observerPulses = new Map<number, number>();
  private readonly sculkPulses = new Map<number, number>();
  private readonly notePitches = new Map<number, number>();
  private readonly notePoweredState = new Map<number, boolean>();
  private readonly dispenserPoweredState = new Map<number, boolean>();

  clear(): void {
    this.powerMap.clear();
    this.pistonFacings.clear();
    this.pistonExtended.clear();
    this.pistonHeadSticky.clear();
    this.timedButtons.clear();
    this.activePlates.clear();
    this.doorPoweredState.clear();
    this.repeaterMeta.clear();
    this.observerFacing.clear();
    this.observerPulses.clear();
    this.sculkPulses.clear();
    this.notePitches.clear();
    this.notePoweredState.clear();
    this.dispenserPoweredState.clear();
  }

  getPower(x: number, y: number, z: number): number {
    return this.powerMap.get(packBlockKey(x, y, z)) ?? 0;
  }

  isPowered(x: number, y: number, z: number): boolean {
    return this.getPower(x, y, z) > 0;
  }

  registerPiston(x: number, y: number, z: number, facing: FacingDir): void {
    this.pistonFacings.set(packBlockKey(x, y, z), facing);
  }

  getPistonFacing(x: number, y: number, z: number): FacingDir {
    return this.pistonFacings.get(packBlockKey(x, y, z)) ?? 'up';
  }

  isPistonExtended(x: number, y: number, z: number): boolean {
    return this.pistonExtended.has(packBlockKey(x, y, z));
  }

  isPistonHeadSticky(x: number, y: number, z: number): boolean {
    return this.pistonHeadSticky.get(packBlockKey(x, y, z)) ?? false;
  }

  registerRepeater(x: number, y: number, z: number, facing: FacingDir, delayTicks: 1 | 2 | 3 | 4 = 1): void {
    const horiz: FacingDir = facing === 'up' || facing === 'down' ? 'north' : facing;
    this.repeaterMeta.set(packBlockKey(x, y, z), {
      facing: horiz,
      delayTicks,
      outputOn: false,
      pendingTarget: false,
      timer: 0,
    });
  }

  cycleRepeaterDelay(x: number, y: number, z: number): 1 | 2 | 3 | 4 {
    const key = packBlockKey(x, y, z);
    const meta = this.repeaterMeta.get(key) ?? {
      facing: 'north' as FacingDir,
      delayTicks: 1 as 1 | 2 | 3 | 4,
      outputOn: false,
      pendingTarget: false,
      timer: 0,
    };
    meta.delayTicks = ((meta.delayTicks % 4) + 1) as 1 | 2 | 3 | 4;
    this.repeaterMeta.set(key, meta);
    return meta.delayTicks;
  }

  getRepeaterState(x: number, y: number, z: number): { facing: FacingDir; delayTicks: 1 | 2 | 3 | 4; outputOn: boolean } {
    const meta = this.repeaterMeta.get(packBlockKey(x, y, z));
    return meta
      ? { facing: meta.facing, delayTicks: meta.delayTicks, outputOn: meta.outputOn }
      : { facing: 'north', delayTicks: 1, outputOn: false };
  }

  registerObserver(x: number, y: number, z: number, facing: FacingDir): void {
    this.observerFacing.set(packBlockKey(x, y, z), facing);
  }

  getObserverFacing(x: number, y: number, z: number): FacingDir {
    return this.observerFacing.get(packBlockKey(x, y, z)) ?? 'north';
  }

  cycleNoteBlockPitch(x: number, y: number, z: number): number {
    const key = packBlockKey(x, y, z);
    const next = ((this.notePitches.get(key) ?? -1) + 1) % 25;
    this.notePitches.set(key, next);
    return next;
  }

  getNoteBlockPitch(x: number, y: number, z: number): number {
    return this.notePitches.get(packBlockKey(x, y, z)) ?? 0;
  }

  /**
   * Checks 6 neighbors around a changed block; any Observer facing that coordinate fires a sharp 15-power pulse!
   */
  notifyBlockChanged(
    world: RedstoneWorldAdapter,
    x: number,
    y: number,
    z: number,
  ): RedstoneEvalResult {
    const triggeredSeeds: Array<{ x: number; y: number; z: number }> = [];
    for (const [dx, dy, dz] of NEIGHBORS_6) {
      const ox = x + dx;
      const oy = y + dy;
      const oz = z + dz;
      if (world.getBlock(ox, oy, oz) !== BlockId.RedstoneObserver) continue;
      const facing = this.getObserverFacing(ox, oy, oz);
      const fv = FACING_VECTORS[facing];
      // Observer's front face looks at (ox + fv.dx, oy + fv.dy, oz + fv.dz)
      if (ox + fv.dx === x && oy + fv.dy === y && oz + fv.dz === z) {
        this.observerPulses.set(packBlockKey(ox, oy, oz), 0.3);
        triggeredSeeds.push({ x: ox, y: oy, z: oz });
      }
    }
    if (triggeredSeeds.length === 0) return EMPTY_REDSTONE_RESULT;
    return this.evaluateRegion(world, triggeredSeeds);
  }

  /**
   * Triggers all Sculk Sensors within `radius` blocks of an acoustic vibration!
   */
  triggerSculkSensorsNear(
    world: RedstoneWorldAdapter,
    cx: number,
    cy: number,
    cz: number,
    radius = 8,
  ): { triggered: Array<{ x: number; y: number; z: number }>; evalResult: RedstoneEvalResult } {
    const triggered: Array<{ x: number; y: number; z: number }> = [];
    const r = Math.min(10, Math.max(1, Math.floor(radius)));
    const bx = Math.floor(cx);
    const by = Math.floor(cy);
    const bz = Math.floor(cz);
    for (let dy = -r; dy <= r; dy++) {
      const y = by + dy;
      if (y < 1 || y > 62) continue;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dy * dy + dz * dz > r * r) continue;
          const x = bx + dx;
          const z = bz + dz;
          if (world.getBlock(x, y, z) === BlockId.SculkSensor) {
            this.sculkPulses.set(packBlockKey(x, y, z), 1.2);
            triggered.push({ x, y, z });
          }
        }
      }
    }
    if (triggered.length === 0) {
      return { triggered, evalResult: EMPTY_REDSTONE_RESULT };
    }
    return { triggered, evalResult: this.evaluateRegion(world, triggered) };
  }

  isSculkSensorActive(x: number, y: number, z: number): boolean {
    return (this.sculkPulses.get(packBlockKey(x, y, z)) ?? 0) > 0;
  }

  /**
   * Cleans up metadata when a block is broken or replaced manually (including removing an extended PistonHead).
   */
  onBlockBroken(world: RedstoneWorldAdapter, x: number, y: number, z: number): RedstoneEvalResult {
    const key = packBlockKey(x, y, z);
    const wasExtended = this.pistonExtended.has(key);
    const oldFacing = this.pistonFacings.get(key);

    this.pistonFacings.delete(key);
    this.pistonExtended.delete(key);
    this.pistonHeadSticky.delete(key);
    this.timedButtons.delete(key);
    this.activePlates.delete(key);
    this.doorPoweredState.delete(key);
    this.repeaterMeta.delete(key);
    this.observerFacing.delete(key);
    this.observerPulses.delete(key);
    this.sculkPulses.delete(key);
    this.notePitches.delete(key);
    this.notePoweredState.delete(key);
    this.dispenserPoweredState.delete(key);

    const extraChanged: Array<{ x: number; y: number; z: number; id: BlockId }> = [];
    if (wasExtended && oldFacing) {
      const vec = FACING_VECTORS[oldFacing];
      const hx = x + vec.dx;
      const hy = y + vec.dy;
      const hz = z + vec.dz;
      if (world.getBlock(hx, hy, hz) === BlockId.PistonHead) {
        world.setBlock(hx, hy, hz, BlockId.Air);
        const hKey = packBlockKey(hx, hy, hz);
        this.pistonFacings.delete(hKey);
        this.pistonHeadSticky.delete(hKey);
        extraChanged.push({ x: hx, y: hy, z: hz, id: BlockId.Air });
      }
    }

    const res = this.evaluateRegion(world, [{ x, y, z }]);
    res.changedBlocks.unshift(...extraChanged);
    return res;
  }

  /**
   * Presses a Stone Button for `duration` seconds (default 1.2s) and immediately fires the connected circuit.
   */
  pressButton(world: RedstoneWorldAdapter, x: number, y: number, z: number, duration = 1.2): RedstoneEvalResult {
    const id = world.getBlock(x, y, z);
    if (id !== BlockId.StoneButton && id !== BlockId.StoneButtonPressed) {
      return EMPTY_REDSTONE_RESULT;
    }
    world.setBlock(x, y, z, BlockId.StoneButtonPressed);
    this.timedButtons.set(packBlockKey(x, y, z), Math.max(0.25, duration));
    const res = this.evaluateRegion(world, [{ x, y, z }]);
    res.changedBlocks.unshift({ x, y, z, id: BlockId.StoneButtonPressed });
    return res;
  }

  /**
   * Advances timed Stone Buttons and releases any whose pulse expired.
   */
  stepTimers(world: RedstoneWorldAdapter, dt: number): RedstoneEvalResult {
    if (
      this.timedButtons.size === 0 &&
      this.observerPulses.size === 0 &&
      this.sculkPulses.size === 0 &&
      this.repeaterMeta.size === 0
    ) {
      return EMPTY_REDSTONE_RESULT;
    }
    const result: RedstoneEvalResult = {
      changedBlocks: [],
      ignitedTnt: [],
      pistonEvents: [],
      noteEvents: [],
      dispensedEvents: [],
      doorToggled: false,
      lampToggled: false,
    };

    const expired: Array<{ x: number; y: number; z: number }> = [];
    for (const [key, remaining] of this.timedButtons.entries()) {
      const next = remaining - dt;
      if (next <= 0) {
        this.timedButtons.delete(key);
        unpackBlockKey(key, RS_UNPACK);
        const x = RS_UNPACK.x;
        const y = RS_UNPACK.y;
        const z = RS_UNPACK.z;
        if (world.getBlock(x, y, z) === BlockId.StoneButtonPressed) {
          world.setBlock(x, y, z, BlockId.StoneButton);
          result.changedBlocks.push({ x, y, z, id: BlockId.StoneButton });
          expired.push({ x, y, z });
        }
      } else {
        this.timedButtons.set(key, next);
      }
    }

    // Observer short pulses
    for (const [key, remaining] of this.observerPulses.entries()) {
      const next = remaining - dt;
      if (next <= 0) {
        this.observerPulses.delete(key);
        unpackBlockKey(key, RS_UNPACK);
        expired.push({ x: RS_UNPACK.x, y: RS_UNPACK.y, z: RS_UNPACK.z });
      } else {
        this.observerPulses.set(key, next);
      }
    }

    // Sculk Sensor acoustic pulses
    for (const [key, remaining] of this.sculkPulses.entries()) {
      const next = remaining - dt;
      if (next <= 0) {
        this.sculkPulses.delete(key);
        unpackBlockKey(key, RS_UNPACK);
        expired.push({ x: RS_UNPACK.x, y: RS_UNPACK.y, z: RS_UNPACK.z });
      } else {
        this.sculkPulses.set(key, next);
      }
    }

    // Repeater delayed state flips
    for (const [key, meta] of this.repeaterMeta.entries()) {
      if (meta.timer > 0) {
        meta.timer -= dt;
        if (meta.timer <= 0) {
          meta.timer = 0;
          if (meta.outputOn !== meta.pendingTarget) {
            meta.outputOn = meta.pendingTarget;
            unpackBlockKey(key, RS_UNPACK);
            result.changedBlocks.push({
              x: RS_UNPACK.x,
              y: RS_UNPACK.y,
              z: RS_UNPACK.z,
              id: BlockId.RedstoneRepeater,
            });
            expired.push({ x: RS_UNPACK.x, y: RS_UNPACK.y, z: RS_UNPACK.z });
          }
        }
      }
    }

    if (expired.length > 0) {
      const evalRes = this.evaluateRegion(world, expired);
      this.mergeResults(result, evalRes);
    }
    return result;
  }

  /**
   * Updates Stone Pressure Plates under players, mobs, and dropped loot items.
   */
  updatePressurePlates(
    world: RedstoneWorldAdapter,
    entities: ReadonlyArray<{ x: number; y: number; z: number }>,
  ): RedstoneEvalResult {
    const pressedNow = this.pressedNowScratch;
    pressedNow.clear();
    let changedSeeds: Array<{ x: number; y: number; z: number }> | null = null;
    let changedBlocks: Array<{ x: number; y: number; z: number; id: BlockId }> | null = null;

    for (let i = 0; i < entities.length; i++) {
      const ent = entities[i];
      const bx = Math.floor(ent.x);
      const bz = Math.floor(ent.z);
      const by0 = Math.floor(ent.y + 0.08);
      const by1 = Math.floor(ent.y - 0.12);
      for (let yi = 0; yi < 2; yi++) {
        const by = yi === 0 ? by0 : by1;
        if (yi === 1 && by1 === by0) continue;
        const id = world.getBlock(bx, by, bz);
        if (id === BlockId.PressurePlate || id === BlockId.PressurePlatePressed) {
          const key = packBlockKey(bx, by, bz);
          pressedNow.add(key);
          if (id === BlockId.PressurePlate) {
            world.setBlock(bx, by, bz, BlockId.PressurePlatePressed);
            if (!changedBlocks) changedBlocks = [];
            if (!changedSeeds) changedSeeds = [];
            changedBlocks.push({ x: bx, y: by, z: bz, id: BlockId.PressurePlatePressed });
            changedSeeds.push({ x: bx, y: by, z: bz });
          }
          this.activePlates.add(key);
        }
      }
    }

    if (this.activePlates.size > 0) {
      for (const key of this.activePlates) {
        if (!pressedNow.has(key)) {
          this.activePlates.delete(key);
          unpackBlockKey(key, RS_UNPACK);
          const x = RS_UNPACK.x;
          const y = RS_UNPACK.y;
          const z = RS_UNPACK.z;
          if (world.getBlock(x, y, z) === BlockId.PressurePlatePressed) {
            world.setBlock(x, y, z, BlockId.PressurePlate);
            if (!changedBlocks) changedBlocks = [];
            if (!changedSeeds) changedSeeds = [];
            changedBlocks.push({ x, y, z, id: BlockId.PressurePlate });
            changedSeeds.push({ x, y, z });
          }
        }
      }
    }

    if (!changedSeeds || changedSeeds.length === 0) {
      return EMPTY_REDSTONE_RESULT;
    }

    const result: RedstoneEvalResult = {
      changedBlocks: changedBlocks ?? [],
      ignitedTnt: [],
      pistonEvents: [],
      doorToggled: false,
      lampToggled: false,
    };
    const evalRes = this.evaluateRegion(world, changedSeeds);
    this.mergeResults(result, evalRes);
    return result;
  }

  /**
   * Recomputes Redstone power across the local connected circuit around `seeds`
   * and updates all Lamps, Doors, TNT, and Pistons touched by that circuit.
   */
  evaluateRegion(
    world: RedstoneWorldAdapter,
    seeds: ReadonlyArray<{ x: number; y: number; z: number }>,
  ): RedstoneEvalResult {
    const result: RedstoneEvalResult = {
      changedBlocks: [],
      ignitedTnt: [],
      pistonEvents: [],
      doorToggled: false,
      lampToggled: false,
    };
    if (seeds.length === 0) return result;

    // 1. Discover local connected bounding box / components within radius 18 of seeds
    const regionMinX = Math.min(...seeds.map((s) => s.x)) - 18;
    const regionMaxX = Math.max(...seeds.map((s) => s.x)) + 18;
    const regionMinY = Math.max(1, Math.min(...seeds.map((s) => s.y)) - 8);
    const regionMaxY = Math.min(62, Math.max(...seeds.map((s) => s.y)) + 8);
    const regionMinZ = Math.min(...seeds.map((s) => s.z)) - 18;
    const regionMaxZ = Math.max(...seeds.map((s) => s.z)) + 18;

    const sources: Array<[number, number, number]> = [];
    const dustCoords: Array<[number, number, number]> = [];
    const repeaterCoords: Array<[number, number, number]> = [];
    const actuators: Array<[number, number, number, BlockId]> = [];

    for (let y = regionMinY; y <= regionMaxY; y++) {
      for (let z = regionMinZ; z <= regionMaxZ; z++) {
        for (let x = regionMinX; x <= regionMaxX; x++) {
          const id = world.getBlock(x, y, z);
          if (id === BlockId.Air) continue;
          const pk = packBlockKey(x, y, z);
          if (isRedstoneSource(id)) {
            sources.push([x, y, z]);
          } else if (id === BlockId.SculkSensor && (this.sculkPulses.get(pk) ?? 0) > 0) {
            sources.push([x, y, z]);
          } else if (id === BlockId.RedstoneObserver && (this.observerPulses.get(pk) ?? 0) > 0) {
            sources.push([x, y, z]);
          } else if (id === BlockId.RedstoneRepeater) {
            repeaterCoords.push([x, y, z]);
          } else if (id === BlockId.RedstoneDust) {
            dustCoords.push([x, y, z]);
          } else if (isRedstoneActuator(id)) {
            actuators.push([x, y, z, id]);
          }
        }
      }
    }

    // Clear stale power values inside this region before recalculating
    for (const [x, y, z] of dustCoords) {
      const pk = packBlockKey(x, y, z);
      const prev = this.powerMap.get(pk) ?? 0;
      if (prev !== 0) {
        this.powerMap.set(pk, 0);
      }
    }
    const localPower = new Map<number, number>();
    const strongPower = new Map<number, number>(); // power conducted into solid blocks touching sources

    const queue: Array<[number, number, number, number]> = [];

    // Seed strength 15 from every active power source
    for (const [sx, sy, sz] of sources) {
      const sKey = packBlockKey(sx, sy, sz);
      localPower.set(sKey, MAX_REDSTONE_POWER);
      queue.push([sx, sy, sz, MAX_REDSTONE_POWER]);

      // Strongly power solid block directly underneath a pressure plate/lever/button (enables under-floor hidden wiring!)
      const belowId = world.getBlock(sx, sy - 1, sz);
      if (isBlockSolid(belowId)) {
        strongPower.set(packBlockKey(sx, sy - 1, sz), MAX_REDSTONE_POWER);
        // Dust adjacent to the strongly powered block receives power 15
        for (const [dx, dy, dz] of NEIGHBORS_6) {
          const nx = sx + dx;
          const ny = sy - 1 + dy;
          const nz = sz + dz;
          if (world.getBlock(nx, ny, nz) === BlockId.RedstoneDust) {
            const nk = packBlockKey(nx, ny, nz);
            if ((localPower.get(nk) ?? 0) < MAX_REDSTONE_POWER) {
              localPower.set(nk, MAX_REDSTONE_POWER);
              queue.push([nx, ny, nz, MAX_REDSTONE_POWER]);
            }
          }
        }
      }
    }

    // Seed active Repeaters: output full strength 15 out their front facing direction!
    for (const [rx, ry, rz] of repeaterCoords) {
      const rk = packBlockKey(rx, ry, rz);
      const meta = this.repeaterMeta.get(rk);
      if (meta?.outputOn) {
        const fv = FACING_VECTORS[meta.facing];
        const ox = rx + fv.dx;
        const oy = ry + fv.dy;
        const oz = rz + fv.dz;
        const ok = packBlockKey(ox, oy, oz);
        localPower.set(ok, MAX_REDSTONE_POWER);
        if (world.getBlock(ox, oy, oz) === BlockId.RedstoneDust) {
          queue.push([ox, oy, oz, MAX_REDSTONE_POWER]);
        } else if (isBlockSolid(world.getBlock(ox, oy, oz))) {
          strongPower.set(ok, MAX_REDSTONE_POWER);
        }
      }
    }

    // 2. BFS signal propagation across RedstoneDust (with 1-block climb/descend support!)
    let head = 0;
    while (head < queue.length) {
      const [cx, cy, cz, strength] = queue[head++];
      if (strength <= 1) continue;
      const curId = world.getBlock(cx, cy, cz);
      const nextStrength = isRedstoneSource(curId) ? MAX_REDSTONE_POWER : strength - 1;

      // Direct 6 neighbors (source -> adjacent dust, or dust -> adjacent dust)
      for (const [dx, dy, dz] of NEIGHBORS_6) {
        const nx = cx + dx;
        const ny = cy + dy;
        const nz = cz + dz;
        if (world.getBlock(nx, ny, nz) !== BlockId.RedstoneDust) continue;
        const nk = packBlockKey(nx, ny, nz);
        if ((localPower.get(nk) ?? 0) < nextStrength) {
          localPower.set(nk, nextStrength);
          queue.push([nx, ny, nz, nextStrength]);
        }
      }

      // Dust-to-dust 1-block step-up and step-down along horizontal cardinal neighbors
      if (curId === BlockId.RedstoneDust) {
        const aboveClear = !isBlockSolid(world.getBlock(cx, cy + 1, cz));
        for (const [dx, dz] of HORIZONTAL_4) {
          // Step up onto ledge (provided block above current dust is non-solid)
          if (aboveClear) {
            const ux = cx + dx;
            const uy = cy + 1;
            const uz = cz + dz;
            if (world.getBlock(ux, uy, uz) === BlockId.RedstoneDust) {
              const uk = packBlockKey(ux, uy, uz);
              if ((localPower.get(uk) ?? 0) < nextStrength) {
                localPower.set(uk, nextStrength);
                queue.push([ux, uy, uz, nextStrength]);
              }
            }
          }
          // Step down off ledge (provided block beside current dust is non-solid)
          if (!isBlockSolid(world.getBlock(cx + dx, cy, cz + dz))) {
            const dxPos = cx + dx;
            const dyPos = cy - 1;
            const dzPos = cz + dz;
            if (world.getBlock(dxPos, dyPos, dzPos) === BlockId.RedstoneDust) {
              const dk = packBlockKey(dxPos, dyPos, dzPos);
              if ((localPower.get(dk) ?? 0) < nextStrength) {
                localPower.set(dk, nextStrength);
                queue.push([dxPos, dyPos, dzPos, nextStrength]);
              }
            }
          }
        }
      }
    }

    // Persist new dust power values & record dust blocks whose visual glow state toggled
    for (const [x, y, z] of dustCoords) {
      const k = packBlockKey(x, y, z);
      const oldP = this.powerMap.get(k) ?? 0;
      const newP = localPower.get(k) ?? 0;
      if (newP > 0) this.powerMap.set(k, newP);
      else this.powerMap.delete(k);
      if ((oldP > 0) !== (newP > 0)) {
        result.changedBlocks.push({ x, y, z, id: BlockId.RedstoneDust });
      }
    }

    // Schedule Repeater input checks (rear input -> delayed 1..4 tick output flip)
    for (const [rx, ry, rz] of repeaterCoords) {
      const rk = packBlockKey(rx, ry, rz);
      let meta = this.repeaterMeta.get(rk);
      if (!meta) {
        meta = { facing: 'north', delayTicks: 1, outputOn: false, pendingTarget: false, timer: 0 };
        this.repeaterMeta.set(rk, meta);
      }
      const fv = FACING_VECTORS[meta.facing];
      const ix = rx - fv.dx;
      const iy = ry - fv.dy;
      const iz = rz - fv.dz;
      const ik = packBlockKey(ix, iy, iz);
      const inputPowered = (localPower.get(ik) ?? 0) > 0 || (strongPower.get(ik) ?? 0) > 0;
      if (inputPowered !== meta.outputOn && meta.pendingTarget !== inputPowered) {
        meta.pendingTarget = inputPowered;
        meta.timer = meta.delayTicks * 0.1; // 1 tick = 0.1s
      }
    }

    // Helper: is an actuator at (ax, ay, az) receiving Redstone power?
    const isActuatorPowered = (ax: number, ay: number, az: number): boolean => {
      for (const [dx, dy, dz] of NEIGHBORS_6) {
        const nx = ax + dx;
        const ny = ay + dy;
        const nz = az + dz;
        const nk = packBlockKey(nx, ny, nz);
        if ((localPower.get(nk) ?? 0) > 0 || (strongPower.get(nk) ?? 0) > 0) {
          return true;
        }
        // Check if an adjacent solid block has powered dust sitting directly on top of it
        if (isBlockSolid(world.getBlock(nx, ny, nz))) {
          const topKey = packBlockKey(nx, ny + 1, nz);
          if (world.getBlock(nx, ny + 1, nz) === BlockId.RedstoneDust && (localPower.get(topKey) ?? 0) > 0) {
            return true;
          }
        }
      }
      return false;
    };

    // 3. Drive every actuator inside the region
    for (const [ax, ay, az, id] of actuators) {
      // Re-verify block wasn't already shifted by an earlier piston in this same tick
      const liveId = world.getBlock(ax, ay, az);
      if (liveId !== id) continue;
      const powered = isActuatorPowered(ax, ay, az);

      if (id === BlockId.RedstoneLampOff && powered) {
        world.setBlock(ax, ay, az, BlockId.RedstoneLampOn);
        result.changedBlocks.push({ x: ax, y: ay, z: az, id: BlockId.RedstoneLampOn });
        result.lampToggled = true;
      } else if (id === BlockId.RedstoneLampOn && !powered) {
        world.setBlock(ax, ay, az, BlockId.RedstoneLampOff);
        result.changedBlocks.push({ x: ax, y: ay, z: az, id: BlockId.RedstoneLampOff });
        result.lampToggled = true;
      } else if (id === BlockId.DoorClosed || id === BlockId.DoorOpen) {
        const dk = packBlockKey(ax, ay, az);
        const prevPowered = this.doorPoweredState.get(dk) ?? false;
        if (powered !== prevPowered) {
          this.doorPoweredState.set(dk, powered);
          const nextDoor = powered ? BlockId.DoorOpen : BlockId.DoorClosed;
          if (liveId !== nextDoor) {
            world.setBlock(ax, ay, az, nextDoor);
            result.changedBlocks.push({ x: ax, y: ay, z: az, id: nextDoor });
            result.doorToggled = true;
          }
        }
      } else if (id === BlockId.TNT && powered) {
        result.ignitedTnt.push({ x: ax, y: ay, z: az });
      } else if (id === BlockId.Piston || id === BlockId.StickyPiston) {
        const pk = packBlockKey(ax, ay, az);
        const sticky = id === BlockId.StickyPiston;
        const alreadyExtended = this.pistonExtended.has(pk);
        if (powered && !alreadyExtended) {
          const moved = this.tryExtendPiston(world, ax, ay, az, sticky);
          if (moved) {
            result.changedBlocks.push(...moved);
            result.pistonEvents.push({ x: ax, y: ay, z: az, extended: true, sticky });
          }
        } else if (!powered && alreadyExtended) {
          const moved = this.retractPiston(world, ax, ay, az, sticky);
          if (moved) {
            result.changedBlocks.push(...moved);
            result.pistonEvents.push({ x: ax, y: ay, z: az, extended: false, sticky });
          }
        }
      } else if (id === BlockId.NoteBlock) {
        const nk = packBlockKey(ax, ay, az);
        const wasPowered = this.notePoweredState.get(nk) ?? false;
        this.notePoweredState.set(nk, powered);
        if (powered && !wasPowered) {
          const below = world.getBlock(ax, ay - 1, az);
          const instrument: 'harp' | 'bass' | 'bell' | 'snare' =
            below === BlockId.GoldBlock
              ? 'bell'
              : below === BlockId.OakPlanks || below === BlockId.OakLog
                ? 'bass'
                : below === BlockId.Sand || below === BlockId.Gravel
                  ? 'snare'
                  : 'harp';
          if (!result.noteEvents) result.noteEvents = [];
          result.noteEvents.push({
            x: ax,
            y: ay,
            z: az,
            pitch: this.getNoteBlockPitch(ax, ay, az),
            instrument,
          });
        }
      } else if (id === BlockId.Dispenser) {
        const dk = packBlockKey(ax, ay, az);
        const wasPowered = this.dispenserPoweredState.get(dk) ?? false;
        this.dispenserPoweredState.set(dk, powered);
        if (powered && !wasPowered) {
          if (!result.dispensedEvents) result.dispensedEvents = [];
          result.dispensedEvents.push({
            x: ax,
            y: ay,
            z: az,
            facing: this.pistonFacings.get(dk) ?? 'north',
          });
        }
      }
    }

    return result;
  }

  private tryExtendPiston(
    world: RedstoneWorldAdapter,
    px: number,
    py: number,
    pz: number,
    sticky: boolean,
  ): Array<{ x: number; y: number; z: number; id: BlockId }> | null {
    const facing = this.getPistonFacing(px, py, pz);
    const { dx, dy, dz } = FACING_VECTORS[facing];

    // Scan push chain up to MAX_PISTON_PUSH blocks
    const chain: Array<{ x: number; y: number; z: number; id: BlockId }> = [];
    for (let step = 1; step <= MAX_PISTON_PUSH + 1; step++) {
      const cx = px + dx * step;
      const cy = py + dy * step;
      const cz = pz + dz * step;
      if (cy <= 1 || cy >= 62) return null;

      const cid = world.getBlock(cx, cy, cz);
      if (isPistonHeadReplaceable(cid)) {
        break; // Found empty space to push into!
      }
      if (step > MAX_PISTON_PUSH) {
        return null; // Too many blocks (> 12)
      }
      if (!isPushableByPiston(cid)) {
        return null; // Hit immovable block (Obsidian, Bedrock, Chest, etc.)
      }
      // Cannot push an already-extended piston
      if (isPistonBlock(cid) && this.pistonExtended.has(packBlockKey(cx, cy, cz))) {
        return null;
      }
      chain.push({ x: cx, y: cy, z: cz, id: cid });
    }

    const changed: Array<{ x: number; y: number; z: number; id: BlockId }> = [];

    // Shift blocks from farthest to nearest so nothing overwrites
    for (let i = chain.length - 1; i >= 0; i--) {
      const b = chain[i];
      const tx = b.x + dx;
      const ty = b.y + dy;
      const tz = b.z + dz;
      world.setBlock(tx, ty, tz, b.id);
      if (isPistonBlock(b.id)) {
        const oldKey = packBlockKey(b.x, b.y, b.z);
        const prevFacing = this.pistonFacings.get(oldKey) ?? 'up';
        this.pistonFacings.delete(oldKey);
        this.pistonFacings.set(packBlockKey(tx, ty, tz), prevFacing);
      }
      changed.push({ x: tx, y: ty, z: tz, id: b.id });
    }

    // Place PistonHead directly in front of the piston base
    const hx = px + dx;
    const hy = py + dy;
    const hz = pz + dz;
    world.setBlock(hx, hy, hz, BlockId.PistonHead);
    const hKey = packBlockKey(hx, hy, hz);
    this.pistonFacings.set(hKey, facing);
    this.pistonHeadSticky.set(hKey, sticky);
    this.pistonExtended.add(packBlockKey(px, py, pz));

    changed.push({ x: hx, y: hy, z: hz, id: BlockId.PistonHead });
    changed.push({ x: px, y: py, z: pz, id: sticky ? BlockId.StickyPiston : BlockId.Piston });
    return changed;
  }

  private retractPiston(
    world: RedstoneWorldAdapter,
    px: number,
    py: number,
    pz: number,
    sticky: boolean,
  ): Array<{ x: number; y: number; z: number; id: BlockId }> | null {
    const facing = this.getPistonFacing(px, py, pz);
    const { dx, dy, dz } = FACING_VECTORS[facing];
    const pk = packBlockKey(px, py, pz);
    this.pistonExtended.delete(pk);

    const changed: Array<{ x: number; y: number; z: number; id: BlockId }> = [];
    const hx = px + dx;
    const hy = py + dy;
    const hz = pz + dz;
    const hKey = packBlockKey(hx, hy, hz);

    if (world.getBlock(hx, hy, hz) === BlockId.PistonHead) {
      world.setBlock(hx, hy, hz, BlockId.Air);
      this.pistonFacings.delete(hKey);
      this.pistonHeadSticky.delete(hKey);
      changed.push({ x: hx, y: hy, z: hz, id: BlockId.Air });
    }

    // Sticky Piston pulls the single attached block 2 steps away back into step 1!
    if (sticky) {
      const pullX = px + dx * 2;
      const pullY = py + dy * 2;
      const pullZ = pz + dz * 2;
      const pullId = world.getBlock(pullX, pullY, pullZ);
      if (
        pullId !== BlockId.Air &&
        isPushableByPiston(pullId) &&
        !(isPistonBlock(pullId) && this.pistonExtended.has(packBlockKey(pullX, pullY, pullZ))) &&
        world.getBlock(hx, hy, hz) === BlockId.Air
      ) {
        world.setBlock(hx, hy, hz, pullId);
        world.setBlock(pullX, pullY, pullZ, BlockId.Air);
        if (isPistonBlock(pullId)) {
          const oldKey = packBlockKey(pullX, pullY, pullZ);
          const prevFacing = this.pistonFacings.get(oldKey) ?? 'up';
          this.pistonFacings.delete(oldKey);
          this.pistonFacings.set(hKey, prevFacing);
        }
        changed.push({ x: hx, y: hy, z: hz, id: pullId });
        changed.push({ x: pullX, y: pullY, z: pullZ, id: BlockId.Air });
      }
    }

    changed.push({ x: px, y: py, z: pz, id: sticky ? BlockId.StickyPiston : BlockId.Piston });
    return changed;
  }

  private mergeResults(target: RedstoneEvalResult, src: RedstoneEvalResult): void {
    target.changedBlocks.push(...src.changedBlocks);
    target.ignitedTnt.push(...src.ignitedTnt);
    target.pistonEvents.push(...src.pistonEvents);
    if (src.noteEvents?.length) {
      if (!target.noteEvents) target.noteEvents = [];
      target.noteEvents.push(...src.noteEvents);
    }
    if (src.dispensedEvents?.length) {
      if (!target.dispensedEvents) target.dispensedEvents = [];
      target.dispensedEvents.push(...src.dispensedEvents);
    }
    target.doorToggled = target.doorToggled || src.doorToggled;
    target.lampToggled = target.lampToggled || src.lampToggled;
  }
}
