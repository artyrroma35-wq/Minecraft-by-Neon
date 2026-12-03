import { BlockId } from '../../game/blocks';
import type { MusicDiscId } from '../../game/jukebox';

export interface CampfireCookJob {
  x: number;
  y: number;
  z: number;
  resultId: BlockId;
  timer: number;
}

export interface ActiveJukeboxState {
  x: number;
  y: number;
  z: number;
  discId: MusicDiscId;
  noteAccum: number;
}

export interface CampfireUpdateContext {
  dt: number;
  playerX: number;
  playerY: number;
  playerZ: number;
  getBlock: (x: number, y: number, z: number) => BlockId;
  onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
  onEmitSmoke: (x: number, y: number, z: number, hexColor: string, count: number) => void;
  onSpawnDrop: (
    id: BlockId,
    count: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    pickupDelay: number,
  ) => void;
  onPlaySizzle: () => void;
}

export interface JukeboxUpdateContext {
  dt: number;
  getBlock: (x: number, y: number, z: number) => BlockId;
  onStepAudio: (dt: number) => void;
  onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
  onStopMissing: () => void;
}

const NOTE_PALETTE = ['#4ade80', '#38bdf8', '#facc15', '#f472b6', '#c084fc'];

/**
 * Manages active campfire food cooking timers, ambient campfire smoke/ember plumes,
 * and active jukebox playback state with floating musical note particles.
 */
export class CampfireJukeboxSystem {
  readonly campfireCooks: CampfireCookJob[] = [];
  activeJukebox: ActiveJukeboxState | null = null;
  private campfireSmokeAccum = 0;

  enqueueCook(x: number, y: number, z: number, resultId: BlockId, timer = 3.0): void {
    this.campfireCooks.push({ x, y, z, resultId, timer });
  }

  clearCampfires(): void {
    this.campfireCooks.length = 0;
    this.campfireSmokeAccum = 0;
  }

  startJukebox(x: number, y: number, z: number, discId: MusicDiscId): void {
    this.activeJukebox = { x, y, z, discId, noteAccum: 0 };
  }

  isJukeboxAt(x: number, y: number, z: number): boolean {
    return (
      this.activeJukebox !== null &&
      this.activeJukebox.x === x &&
      this.activeJukebox.y === y &&
      this.activeJukebox.z === z
    );
  }

  takeActiveJukebox(): ActiveJukeboxState | null {
    const current = this.activeJukebox;
    this.activeJukebox = null;
    return current;
  }

  updateCampfires(ctx: CampfireUpdateContext): void {
    const {
      dt,
      playerX,
      playerY,
      playerZ,
      getBlock,
      onSpawnParticles,
      onEmitSmoke,
      onSpawnDrop,
      onPlaySizzle,
    } = ctx;

    for (let i = this.campfireCooks.length - 1; i >= 0; i--) {
      const job = this.campfireCooks[i];
      job.timer -= dt;
      if (Math.random() < dt * 8) {
        onSpawnParticles(job.x + 0.5, job.y + 0.58, job.z + 0.5, '#fb923c', 1);
      }
      if (job.timer <= 0) {
        this.campfireCooks.splice(i, 1);
        if (getBlock(job.x, job.y, job.z) === BlockId.Campfire) {
          onSpawnDrop(
            job.resultId,
            1,
            job.x + 0.5,
            job.y + 0.62,
            job.z + 0.5,
            (Math.random() - 0.5) * 1.2,
            3.6,
            (Math.random() - 0.5) * 1.2,
            0.2,
          );
          onPlaySizzle();
          onSpawnParticles(job.x + 0.5, job.y + 0.65, job.z + 0.5, '#fde047', 8);
        }
      }
    }

    this.campfireSmokeAccum += dt;
    if (this.campfireSmokeAccum >= 0.42) {
      this.campfireSmokeAccum = 0;
      const px = Math.floor(playerX);
      const py = Math.floor(playerY);
      const pz = Math.floor(playerZ);
      let emitted = 0;
      for (let dy = -3; dy <= 3 && emitted < 2; dy++) {
        for (let dz = -10; dz <= 10 && emitted < 2; dz++) {
          for (let dx = -10; dx <= 10 && emitted < 2; dx++) {
            if (getBlock(px + dx, py + dy, pz + dz) === BlockId.Campfire) {
              onEmitSmoke(px + dx + 0.5, py + dy + 0.68, pz + dz + 0.5, '#94a3b8', 2);
              if (Math.random() < 0.6) {
                onSpawnParticles(px + dx + 0.5, py + dy + 0.45, pz + dz + 0.5, '#ff8c2e', 1);
              }
              emitted++;
            }
          }
        }
      }
    }
  }

  updateJukebox(ctx: JukeboxUpdateContext): void {
    const jb = this.activeJukebox;
    if (!jb) return;
    if (ctx.getBlock(jb.x, jb.y, jb.z) !== BlockId.Jukebox) {
      ctx.onStopMissing();
      return;
    }
    ctx.onStepAudio(ctx.dt);
    jb.noteAccum += ctx.dt;
    if (jb.noteAccum >= 0.48) {
      jb.noteAccum = 0;
      const color = NOTE_PALETTE[Math.floor(Math.random() * NOTE_PALETTE.length)];
      ctx.onSpawnParticles(
        jb.x + 0.5 + (Math.random() - 0.5) * 0.35,
        jb.y + 1.15,
        jb.z + 0.5 + (Math.random() - 0.5) * 0.35,
        color,
        2,
      );
    }
  }
}
