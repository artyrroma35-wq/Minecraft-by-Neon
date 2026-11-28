import { BlockId } from '../../game/blocks';
import { getNextWheatStage, isFarmlandHydrated } from '../../game/farming';
import { FluidSimulation, type FluidTickResult } from '../../game/fluids';
import { RedstoneEngine, type RedstoneEvalResult } from '../../game/redstone';
import type { VoxelWorld } from '../../game/world';

export interface WorldSimEntityPos {
  x: number;
  y: number;
  z: number;
}

export interface WorldSimFluidCallbacks {
  onMarkLightDirty: (x: number, z: number) => void;
  onSpawnDrop: (id: BlockId, count: number, x: number, y: number, z: number) => void;
  onPlaySteamHiss: () => void;
  onUnlockHydrodynamics: () => void;
  onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
}

export interface WorldSimRedstoneCallbacks {
  world: VoxelWorld;
  playerX: number;
  playerZ: number;
  onMarkLightDirty: (x: number, z: number) => void;
  onIgniteTnt: (x: number, y: number, z: number, fuseSeconds: number) => void;
  onPlayNoteBlock: (pitch: number, instrument: 'harp' | 'bass' | 'snare' | 'bell') => void;
  onFireDispenserArrow: (x: number, y: number, z: number, vx: number, vy: number, vz: number) => void;
  onPlayBowShoot: () => void;
  onPlayDoorToggle: (open: boolean) => void;
  onPlayPiston: (extended: boolean) => void;
  onUnlockRedstoneEngineer: () => void;
  onUnlockRedstoneMaster: () => void;
  onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
}

export interface WorldSimStepContext {
  dt: number;
  world: VoxelWorld;
  playerX: number;
  playerY: number;
  playerZ: number;
  pressurePlateEntities: WorldSimEntityPos[];
  onPlayRedstoneClick: (pressed: boolean) => void;
  fluidCallbacks: WorldSimFluidCallbacks;
  redstoneCallbacks: WorldSimRedstoneCallbacks;
}

/**
 * Coordinates tick-driven voxel world simulations:
 * random-tick crop growth, cellular-automata water/lava flow & cobblestone/obsidian reactions,
 * timed redstone buttons, entity-triggered pressure plates, dispensers, note blocks, and pistons.
 */
export class WorldSimulationSystem {
  readonly fluids = new FluidSimulation();
  readonly redstone = new RedstoneEngine();
  private cropGrowthAccum = 0;
  private plateCheckAccum = 0;
  private waterTickAccum = 0;
  private lavaTickAccum = 0;

  resetTimers(): void {
    this.cropGrowthAccum = 0;
    this.plateCheckAccum = 0;
    this.waterTickAccum = 0;
    this.lavaTickAccum = 0;
  }

  tickNearbyCrops(dt: number, world: VoxelWorld, playerX: number, playerY: number, playerZ: number): number {
    this.cropGrowthAccum += dt;
    if (this.cropGrowthAccum < 1.5) return 0;
    this.cropGrowthAccum = 0;

    const px = Math.floor(playerX);
    const py = Math.floor(playerY);
    const pz = Math.floor(playerZ);
    let grownCount = 0;

    // Random-tick 28 nearby surface/farm coordinates around player
    for (let i = 0; i < 28; i++) {
      const wx = px + Math.floor((Math.random() - 0.5) * 24);
      const wz = pz + Math.floor((Math.random() - 0.5) * 24);
      for (let dy = -4; dy <= 5; dy++) {
        const wy = py + dy;
        if (wy < 2 || wy > 60) continue;
        const id = world.getBlock(wx, wy, wz);
        const nextStage = getNextWheatStage(id);
        if (nextStage !== null) {
          const hydrated = isFarmlandHydrated(world, wx, wy - 1, wz);
          if (Math.random() < (hydrated ? 0.55 : 0.18)) {
            world.setBlock(wx, wy, wz, nextStage);
            grownCount++;
          }
          break;
        }
      }
    }
    return grownCount;
  }

  stepFluidsAndRedstone(ctx: WorldSimStepContext): void {
    const { dt, world, pressurePlateEntities, onPlayRedstoneClick, fluidCallbacks, redstoneCallbacks } = ctx;

    // 1. Timed Redstone Buttons (1.2s pulse release)
    const timerRes = this.redstone.stepTimers(world, dt);
    if (timerRes.changedBlocks.length > 0) {
      this.applyRedstoneResult(timerRes, redstoneCallbacks);
      onPlayRedstoneClick(false);
    }

    // 2. Entity-triggered Stone Pressure Plates (Player, Mobs, Dropped Items)
    this.plateCheckAccum += dt;
    if (this.plateCheckAccum >= 0.08) {
      this.plateCheckAccum = 0;
      const plateRes = this.redstone.updatePressurePlates(world, pressurePlateEntities);
      if (plateRes.changedBlocks.length > 0) {
        this.applyRedstoneResult(plateRes, redstoneCallbacks);
        const pressed = plateRes.changedBlocks.some((b) => b.id === BlockId.PressurePlatePressed);
        onPlayRedstoneClick(pressed);
      }
    }

    // 3. Cellular-automata Water spreading, waterfalls, infinite sources & reactions
    this.waterTickAccum += dt;
    if (this.waterTickAccum >= 0.16) {
      this.waterTickAccum = 0;
      const waterRes = this.fluids.stepWater(world, 48);
      this.applyFluidResult(waterRes, fluidCallbacks);
    }

    // 4. Cellular-automata Lava spreading, lavafalls & automatic Cobblestone generators
    this.lavaTickAccum += dt;
    if (this.lavaTickAccum >= 0.42) {
      this.lavaTickAccum = 0;
      const lavaRes = this.fluids.stepLava(world, 24);
      this.applyFluidResult(lavaRes, fluidCallbacks);
    }
  }

  applyFluidResult(res: FluidTickResult, cb: WorldSimFluidCallbacks): void {
    if (res.changed.length === 0 && res.reactions.length === 0 && res.washedDrops.length === 0) return;
    for (const c of res.changed) {
      cb.onMarkLightDirty(c.x, c.z);
    }
    for (const drop of res.washedDrops) {
      cb.onSpawnDrop(drop.id, 1, drop.x + 0.5, drop.y + 0.35, drop.z + 0.5);
    }
    if (res.reactions.length > 0) {
      cb.onPlaySteamHiss();
      cb.onUnlockHydrodynamics();
      for (const r of res.reactions) {
        cb.onSpawnParticles(r.x + 0.5, r.y + 0.85, r.z + 0.5, '#e2e8f0', 10);
      }
    }
  }

  applyRedstoneResult(res: RedstoneEvalResult, cb: WorldSimRedstoneCallbacks): void {
    const noteEvents = res.noteEvents ?? [];
    const dispensedEvents = res.dispensedEvents ?? [];
    if (
      res.changedBlocks.length === 0 &&
      res.ignitedTnt.length === 0 &&
      res.pistonEvents.length === 0 &&
      noteEvents.length === 0 &&
      dispensedEvents.length === 0
    ) {
      return;
    }

    for (const b of res.changedBlocks) {
      cb.onMarkLightDirty(b.x, b.z);
      this.fluids.onBlockChanged(cb.world, b.x, b.y, b.z);
    }

    for (const tnt of res.ignitedTnt) {
      if (cb.world.getBlock(tnt.x, tnt.y, tnt.z) === BlockId.TNT) {
        cb.onIgniteTnt(tnt.x, tnt.y, tnt.z, 2.2);
      }
    }

    for (const note of noteEvents) {
      cb.onPlayNoteBlock(note.pitch, note.instrument);
      cb.onSpawnParticles(note.x + 0.5, note.y + 1.1, note.z + 0.5, '#f472b6', 6);
    }

    for (const disp of dispensedEvents) {
      const dx = cb.playerX - (disp.x + 0.5);
      const dz = cb.playerZ - (disp.z + 0.5);
      const len = Math.hypot(dx, dz) || 1;
      cb.onFireDispenserArrow(
        disp.x + 0.5 + (dx / len) * 0.7,
        disp.y + 0.7,
        disp.z + 0.5 + (dz / len) * 0.7,
        (dx / len) * 18,
        3.2,
        (dz / len) * 18,
      );
      cb.onPlayBowShoot();
      cb.onSpawnParticles(disp.x + 0.5, disp.y + 0.7, disp.z + 0.5, '#e2e8f0', 6);
      cb.onUnlockRedstoneMaster();
    }

    if (res.doorToggled) {
      cb.onPlayDoorToggle(true);
    }

    if (res.pistonEvents.length > 0) {
      cb.onUnlockRedstoneEngineer();
      for (const ev of res.pistonEvents) {
        cb.onPlayPiston(ev.extended);
        cb.onSpawnParticles(
          ev.x + 0.5,
          ev.y + 0.65,
          ev.z + 0.5,
          ev.sticky ? '#76c442' : '#d6b37c',
          8,
        );
      }
    } else if (res.lampToggled) {
      cb.onUnlockRedstoneEngineer();
    }
  }
}
