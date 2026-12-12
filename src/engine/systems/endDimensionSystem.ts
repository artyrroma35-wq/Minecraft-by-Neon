import * as THREE from 'three/webgpu';
import { BlockId, isBlockSolid } from '../../game/blocks';
import type { DimensionId } from '../../game/dimensions';
import {
  END_ISLAND_BASE_Y,
  activateEndReturnPortal,
  computeFireworkBurstColors,
  destroyEndCrystal,
  stepEnderDragonState,
  type EnderDragonState,
} from '../../game/endDimension';
import type { VoxelWorld } from '../../game/world';
import type { EndBossRenderer } from '../endBoss';

export type EndBossSceneController = Pick<
  EndBossRenderer,
  | 'fireworks'
  | 'thrownEyes'
  | 'breathOrbs'
  | 'acidClouds'
  | 'syncDragon'
  | 'spawnBreathOrb'
  | 'spawnAcidCloud'
  | 'spawnFireworkRocket'
>;

export interface EndCrystalDestroyContext {
  endDragon: EnderDragonState;
  crystalId: number;
  onPlayExplosion: () => void;
  onAddCameraTrauma: (amount: number) => void;
  onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
  onToast: (msg: string) => void;
  onHudDirty: () => void;
}

export interface EndDimensionUpdateContext {
  dt: number;
  activePlay: boolean;
  dimension: DimensionId;
  mode: 'survival' | 'creative';
  scene: THREE.Scene;
  endBoss: EndBossSceneController;
  endDragon: EnderDragonState;
  endWorld: VoxelWorld;
  player: { x: number; y: number; z: number; vy: number };
  getBlock: (x: number, y: number, z: number) => BlockId;
  onSetActiveBoss: (boss: { name: string; hp: number; maxHp: number }) => void;
  onPlayFireworkBurst: () => void;
  onPlayDragonRoar: () => void;
  onPlayEndPortalActivate: () => void;
  onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
  onDamagePlayer: (amount: number, bypassArmor: boolean) => void;
  onRebuildChunk: (cx: number, cz: number) => void;
  onGrantDragonVictoryRewards: () => void;
  onToast: (msg: string) => void;
  onHudDirty: () => void;
}

/**
 * Coordinates End dimension encounters and airborne specialty projectiles:
 * firework rockets, thrown Eyes of Ender, Ender Dragon boss AI & crystal destruction,
 * Dragon Breath orbs, lingering acid clouds, victory portal opening, and void safety.
 */
export class EndDimensionSystem {
  returnPortalOpened = false;
  private dragonAcidAccum = 0;
  private voidDamageAccum = 0;

  resetForNewWorld(): void {
    this.returnPortalOpened = false;
    this.dragonAcidAccum = 0;
    this.voidDamageAccum = 0;
  }

  handleCrystalDestroyed(ctx: EndCrystalDestroyContext): boolean {
    const res = destroyEndCrystal(ctx.endDragon, ctx.crystalId);
    if (!res.destroyed || !res.pos) return false;
    const { x, y, z } = res.pos;
    ctx.onPlayExplosion();
    ctx.onAddCameraTrauma(0.45);
    ctx.onSpawnParticles(x, y, z, '#f0abfc', 30);
    ctx.onSpawnParticles(x, y + 0.4, z, '#f97316', 18);
    const remaining = ctx.endDragon.crystals.filter((c) => c.alive).length;
    if (res.feedbackDamage > 0) {
      ctx.onToast(
        `Кристалл Края разрушен! Дракон получил урон (-${res.feedbackDamage} HP) · Осталось: ${remaining}`,
      );
    } else {
      ctx.onToast(`Кристалл Края уничтожен! (Осталось: ${remaining})`);
    }
    ctx.onHudDirty();
    return true;
  }

  update(ctx: EndDimensionUpdateContext): void {
    const { dt, activePlay, dimension, mode, scene, endBoss, endDragon, endWorld, player, getBlock } = ctx;

    // 1. Step colorful Firework Rockets in all dimensions
    for (let i = endBoss.fireworks.length - 1; i >= 0; i--) {
      const f = endBoss.fireworks[i];
      f.fuse -= dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;
      f.mesh.position.set(f.x, f.y, f.z);
      if (Math.random() < dt * 28) {
        ctx.onSpawnParticles(f.x, f.y - 0.25, f.z, '#fef08a', 2);
      }
      if (f.fuse <= 0) {
        ctx.onPlayFireworkBurst();
        for (const col of f.colors) {
          ctx.onSpawnParticles(f.x, f.y, f.z, col, 14);
        }
        scene.remove(f.mesh);
        endBoss.fireworks.splice(i, 1);
      }
    }

    // 2. Step floating Thrown Eyes of Ender guiding toward the Stronghold
    for (let i = endBoss.thrownEyes.length - 1; i >= 0; i--) {
      const e = endBoss.thrownEyes[i];
      e.ttl -= dt;
      const dx = e.targetX - e.x;
      const dz = e.targetZ - e.z;
      const horiz = Math.hypot(dx, dz) || 1;
      e.x += (dx / horiz) * 7.5 * dt;
      e.z += (dz / horiz) * 7.5 * dt;
      e.y += (e.ttl > 1.2 ? 1.8 : -0.6) * dt;
      e.mesh.position.set(e.x, e.y, e.z);
      e.mesh.rotation.y += dt * 5;
      if (Math.random() < dt * 20) {
        ctx.onSpawnParticles(e.x, e.y, e.z, Math.random() > 0.4 ? '#34d399' : '#c084fc', 1);
      }
      if (e.ttl <= 0) {
        ctx.onSpawnParticles(e.x, e.y, e.z, '#34d399', 12);
        scene.remove(e.mesh);
        endBoss.thrownEyes.splice(i, 1);
      }
    }

    if (dimension !== 'end') return;

    // 3. Step Ender Dragon Boss AI, Crystal Healing Beam & Fireball Breath Attacks
    const dragonTick = stepEnderDragonState(
      endDragon,
      dt,
      player.x,
      player.y,
      player.z,
      END_ISLAND_BASE_Y,
    );
    endBoss.syncDragon(endDragon, true);

    if (endDragon.phase !== 'dead') {
      ctx.onSetActiveBoss({
        name: 'Ender Dragon',
        hp: Math.max(0, Math.ceil(endDragon.hp)),
        maxHp: endDragon.maxHp,
      });
    }

    if (dragonTick.roared && activePlay) {
      ctx.onPlayDragonRoar();
    }

    if (dragonTick.fireBreathOrb && activePlay) {
      const b = dragonTick.fireBreathOrb;
      endBoss.spawnBreathOrb(b.x, b.y, b.z, b.vx, b.vy, b.vz);
      ctx.onPlayDragonRoar();
    }

    // Update Dragon Breath Orbs -> spawn lingering Dragon's Breath acid clouds on impact
    for (let i = endBoss.breathOrbs.length - 1; i >= 0; i--) {
      const o = endBoss.breathOrbs[i];
      o.ttl -= dt;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      o.z += o.vz * dt;
      o.mesh.position.set(o.x, o.y, o.z);
      o.mesh.rotation.x += dt * 6;
      o.mesh.rotation.y += dt * 8;
      if (Math.random() < dt * 22) {
        ctx.onSpawnParticles(o.x, o.y, o.z, '#d946ef', 1);
      }
      const hitSolid = isBlockSolid(getBlock(Math.floor(o.x), Math.floor(o.y), Math.floor(o.z)));
      if (hitSolid || o.y <= END_ISLAND_BASE_Y + 0.5 || o.ttl <= 0) {
        endBoss.spawnAcidCloud(o.x, Math.max(END_ISLAND_BASE_Y + 1, Math.floor(o.y) + 1), o.z);
        ctx.onSpawnParticles(o.x, o.y, o.z, '#e879f9', 16);
        scene.remove(o.mesh);
        endBoss.breathOrbs.splice(i, 1);
      }
    }

    // Update lingering Acid Clouds
    let inAcid = false;
    for (let i = endBoss.acidClouds.length - 1; i >= 0; i--) {
      const c = endBoss.acidClouds[i];
      c.ttl -= dt;
      const mat = c.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(0.45, c.ttl * 0.12);
      if (Math.random() < dt * 10) {
        const ang = Math.random() * Math.PI * 2;
        const r = Math.random() * c.radius;
        ctx.onSpawnParticles(c.x + Math.cos(ang) * r, c.y + 0.25, c.z + Math.sin(ang) * r, '#d946ef', 1);
      }
      if (
        activePlay &&
        mode === 'survival' &&
        Math.hypot(player.x - c.x, player.z - c.z) < c.radius &&
        Math.abs(player.y - c.y) < 2.2
      ) {
        inAcid = true;
      }
      if (c.ttl <= 0) {
        scene.remove(c.mesh);
        mat.dispose();
        endBoss.acidClouds.splice(i, 1);
      }
    }
    if (inAcid) {
      this.dragonAcidAccum += dt;
      if (this.dragonAcidAccum >= 0.7) {
        this.dragonAcidAccum = 0;
        ctx.onDamagePlayer(2, true);
      }
    } else {
      this.dragonAcidAccum = 0;
    }

    // Victory Finale: Activate Return Portal + Dragon Egg + Reward Elytra & Firework Rockets
    if (dragonTick.defeatedJustNow && !this.returnPortalOpened) {
      this.returnPortalOpened = true;
      activateEndReturnPortal(endWorld, END_ISLAND_BASE_Y);
      for (const [cx, cz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
        ctx.onRebuildChunk(cx, cz);
      }
      ctx.onGrantDragonVictoryRewards();
      ctx.onPlayEndPortalActivate();
      ctx.onPlayFireworkBurst();
      const celebColors = computeFireworkBurstColors(777);
      for (let k = -1; k <= 1; k++) {
        endBoss.spawnFireworkRocket(
          k * 3.5,
          END_ISLAND_BASE_Y + 4,
          0,
          k * 1.2,
          13,
          0,
          0.85 + Math.abs(k) * 0.2,
          celebColors,
        );
      }
      ctx.onToast('Дракон Края повержен! Награда: Элитры и 16 фейерверков · Портал возврата открыт!');
      ctx.onHudDirty();
    }

    // Cosmic Void safety below the floating End island
    if (activePlay && player.y < -4) {
      if (mode === 'creative') {
        player.y = END_ISLAND_BASE_Y + 4;
        player.vy = 0;
      } else {
        this.voidDamageAccum += dt;
        if (this.voidDamageAccum >= 0.45) {
          this.voidDamageAccum = 0;
          ctx.onDamagePlayer(4, true);
        }
      }
    } else {
      this.voidDamageAccum = 0;
    }
  }
}
