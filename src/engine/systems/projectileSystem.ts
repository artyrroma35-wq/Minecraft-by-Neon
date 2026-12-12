import * as THREE from 'three/webgpu';
import { BlockId, getItemDef, isBlockSolid } from '../../game/blocks';
import { type DimensionId } from '../../game/dimensions';
import { type ActiveStatusEffect, hasStatusEffect } from '../../game/enchanting';
import { damageEnderDragon, type EnderDragonState } from '../../game/endDimension';

export type ProjectileOwner = 'player' | 'mob';
export type ProjectileKind = 'arrow' | 'fireball' | 'pearl';

export interface FlyingProjectile {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  stuck: boolean;
  owner: ProjectileOwner;
  kind: ProjectileKind;
  damage: number;
  mesh: THREE.Group;
}

export interface ProjectileMobTarget {
  x: number;
  y: number;
  z: number;
  dead: boolean;
  dyingTimer: number;
}

export interface ProjectileUpdateContext<TMob extends ProjectileMobTarget> {
  dt: number;
  dimension: DimensionId;
  mode: 'survival' | 'creative';
  player: { x: number; y: number; z: number; vx: number; vy: number; vz: number };
  statusEffects: ActiveStatusEffect[];
  endDragon: EnderDragonState;
  mobs: readonly TMob[];
  getBlock: (x: number, y: number, z: number) => BlockId;
  damageMob: (mob: TMob, amount: number, fromX: number, fromZ: number) => boolean;
  onMobKilled: (mob: TMob) => void;
  onEndCrystalDestroyed: (crystalId: number) => void;
  onDamagePlayer: (amount: number, bypassArmor?: boolean) => void;
  onPlayHurt: () => void;
  onPlayAdvancement: () => void;
  onPlayMineTick: (sound: ReturnType<typeof getItemDef>['sound']) => void;
  onSpawnParticles: (x: number, y: number, z: number, hexColor: string, count: number) => void;
  onToast: (msg: string) => void;
  onHudDirty: () => void;
}

interface SharedProjectileResources {
  fireballCoreGeo: THREE.BoxGeometry;
  fireballCoreMat: THREE.MeshStandardMaterial;
  fireballAuraGeo: THREE.BoxGeometry;
  fireballAuraMat: THREE.MeshBasicMaterial;
  pearlGeo: THREE.BoxGeometry;
  pearlMat: THREE.MeshStandardMaterial;
  arrowShaftGeo: THREE.BoxGeometry;
  arrowShaftPlayerMat: THREE.MeshStandardMaterial;
  arrowShaftMobMat: THREE.MeshStandardMaterial;
  arrowTipGeo: THREE.BoxGeometry;
  arrowTipPlayerMat: THREE.MeshStandardMaterial;
  arrowTipMobMat: THREE.MeshStandardMaterial;
  arrowFletchGeo: THREE.BoxGeometry;
  arrowFletchMat: THREE.MeshStandardMaterial;
}

/**
 * Manages flying arrows, fireballs, and Ender Pearls using shared cached GPU
 * geometries & materials (zero per-shot WebGL allocations).
 */
export class ProjectileSystem {
  readonly projectiles: FlyingProjectile[] = [];
  private readonly scene: THREE.Scene;
  private sharedRes: SharedProjectileResources | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  private getResources(): SharedProjectileResources {
    if (!this.sharedRes) {
      this.sharedRes = {
        fireballCoreGeo: new THREE.BoxGeometry(0.34, 0.34, 0.34),
        fireballCoreMat: new THREE.MeshStandardMaterial({
          color: 0xffb324,
          emissive: 0xff5500,
          emissiveIntensity: 2.55,
          roughness: 0.2,
        }),
        fireballAuraGeo: new THREE.BoxGeometry(0.48, 0.48, 0.48),
        fireballAuraMat: new THREE.MeshBasicMaterial({
          color: 0xff7b10,
          transparent: true,
          opacity: 0.42,
          toneMapped: false,
        }),
        pearlGeo: new THREE.BoxGeometry(0.26, 0.26, 0.26),
        pearlMat: new THREE.MeshStandardMaterial({
          color: 0x0f766e,
          emissive: 0x2dd4bf,
          emissiveIntensity: 1.1,
          roughness: 0.2,
          metalness: 0.4,
        }),
        arrowShaftGeo: new THREE.BoxGeometry(0.045, 0.045, 0.62),
        arrowShaftPlayerMat: new THREE.MeshStandardMaterial({ color: 0x8f663a, roughness: 0.8 }),
        arrowShaftMobMat: new THREE.MeshStandardMaterial({ color: 0x6f5133, roughness: 0.8 }),
        arrowTipGeo: new THREE.BoxGeometry(0.085, 0.085, 0.12),
        arrowTipPlayerMat: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.55 }),
        arrowTipMobMat: new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35, metalness: 0.55 }),
        arrowFletchGeo: new THREE.BoxGeometry(0.14, 0.14, 0.14),
        arrowFletchMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 }),
      };
    }
    return this.sharedRes;
  }

  spawn(
    sx: number,
    sy: number,
    sz: number,
    vx: number,
    vy: number,
    vz: number,
    owner: ProjectileOwner,
    kind: ProjectileKind = 'arrow',
    damage = owner === 'mob' ? 3 : 8,
  ): FlyingProjectile {
    const group = new THREE.Group();
    const res = this.getResources();
    if (kind === 'fireball') {
      const core = new THREE.Mesh(res.fireballCoreGeo, res.fireballCoreMat);
      const aura = new THREE.Mesh(res.fireballAuraGeo, res.fireballAuraMat);
      group.add(core, aura);
    } else if (kind === 'pearl') {
      const orb = new THREE.Mesh(res.pearlGeo, res.pearlMat);
      group.add(orb);
    } else {
      const shaft = new THREE.Mesh(
        res.arrowShaftGeo,
        owner === 'mob' ? res.arrowShaftMobMat : res.arrowShaftPlayerMat,
      );
      const tip = new THREE.Mesh(
        res.arrowTipGeo,
        owner === 'mob' ? res.arrowTipMobMat : res.arrowTipPlayerMat,
      );
      tip.position.z = 0.34;
      const fletch = new THREE.Mesh(res.arrowFletchGeo, res.arrowFletchMat);
      fletch.position.z = -0.28;
      group.add(shaft, tip, fletch);
    }
    group.position.set(sx, sy, sz);
    group.lookAt(sx + vx, sy + vy, sz + vz);
    this.scene.add(group);

    const record: FlyingProjectile = {
      x: sx,
      y: sy,
      z: sz,
      vx,
      vy,
      vz,
      life: kind === 'arrow' ? 10 : 6,
      stuck: false,
      owner,
      kind,
      damage,
      mesh: group,
    };
    this.projectiles.push(record);
    return record;
  }

  removeAt(idx: number): void {
    const [a] = this.projectiles.splice(idx, 1);
    if (!a) return;
    this.scene.remove(a.mesh);
  }

  clear(): void {
    while (this.projectiles.length > 0) {
      this.removeAt(this.projectiles.length - 1);
    }
  }

  update<TMob extends ProjectileMobTarget>(ctx: ProjectileUpdateContext<TMob>): void {
    const { dt, player } = ctx;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const a = this.projectiles[i];
      a.life -= dt;
      if (a.life <= 0) {
        this.removeAt(i);
        continue;
      }
      if (a.stuck) continue;

      const grav = a.kind === 'fireball' ? 1.5 : a.kind === 'pearl' ? 19 : 18;
      a.vy -= grav * dt;
      const prevX = a.x;
      const prevY = a.y;
      const prevZ = a.z;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.z += a.vz * dt;
      a.mesh.position.set(a.x, a.y, a.z);
      if (a.kind === 'arrow') {
        a.mesh.lookAt(a.x + a.vx, a.y + a.vy, a.z + a.vz);
      } else {
        a.mesh.rotation.x += dt * 7;
        a.mesh.rotation.y += dt * 9;
        if (Math.random() < dt * 18) {
          ctx.onSpawnParticles(a.x, a.y, a.z, a.kind === 'fireball' ? '#ff7b00' : '#a855f7', 1);
        }
      }

      if (a.owner === 'mob') {
        const pHoriz = Math.hypot(player.x - a.x, player.z - a.z);
        if (pHoriz < 0.68 && a.y >= player.y && a.y <= player.y + 1.9) {
          if (a.kind === 'fireball') {
            if (!hasStatusEffect(ctx.statusEffects, 'fire_resistance')) {
              ctx.onDamagePlayer(a.damage);
            }
            ctx.onSpawnParticles(a.x, a.y, a.z, '#ff6b00', 14);
          } else {
            ctx.onDamagePlayer(a.damage);
          }
          this.removeAt(i);
          continue;
        }
      } else if (a.kind === 'arrow') {
        if (ctx.dimension === 'end') {
          let hitEndTarget = false;
          for (const c of ctx.endDragon.crystals) {
            if (!c.alive) continue;
            if (Math.hypot(c.x - a.x, c.y - a.y, c.z - a.z) < 1.75) {
              ctx.onEndCrystalDestroyed(c.id);
              hitEndTarget = true;
              break;
            }
          }
          if (!hitEndTarget && ctx.endDragon.phase !== 'dying' && ctx.endDragon.phase !== 'dead') {
            if (Math.hypot(ctx.endDragon.x - a.x, ctx.endDragon.y - a.y, ctx.endDragon.z - a.z) < 3.9) {
              damageEnderDragon(ctx.endDragon, a.damage);
              ctx.onPlayHurt();
              ctx.onSpawnParticles(a.x, a.y, a.z, '#f0abfc', 16);
              ctx.onHudDirty();
              hitEndTarget = true;
            }
          }
          if (hitEndTarget) {
            this.removeAt(i);
            continue;
          }
        }

        let hitEntity = false;
        for (const m of ctx.mobs) {
          if (m.dead || m.dyingTimer > 0) continue;
          const horiz = Math.hypot(m.x - a.x, m.z - a.z);
          if (horiz < 0.9 && a.y >= m.y - 0.1 && a.y <= m.y + 2.2) {
            const killed = ctx.damageMob(m, a.damage, a.x - a.vx, a.z - a.vz);
            ctx.onPlayHurt();
            ctx.onSpawnParticles(m.x, m.y + 0.9, m.z, '#ffe066', killed ? 16 : 9);
            if (killed) ctx.onMobKilled(m);
            hitEntity = true;
            break;
          }
        }
        if (hitEntity) {
          this.removeAt(i);
          continue;
        }
      }

      const hitBlock = ctx.getBlock(Math.floor(a.x), Math.floor(a.y), Math.floor(a.z));
      if (isBlockSolid(hitBlock)) {
        if (a.kind === 'pearl') {
          player.x = prevX;
          player.y = Math.max(2, prevY + 0.15);
          player.z = prevZ;
          player.vx = 0;
          player.vy = 0;
          player.vz = 0;
          ctx.onPlayAdvancement();
          ctx.onSpawnParticles(player.x, player.y + 0.9, player.z, '#c084fc', 22);
          if (ctx.mode === 'survival') {
            ctx.onDamagePlayer(2, true);
          }
          ctx.onToast('Телепортация Жемчугом Края!');
          this.removeAt(i);
          continue;
        }
        if (a.kind === 'fireball') {
          ctx.onSpawnParticles(a.x, a.y, a.z, '#ff8c00', 12);
          this.removeAt(i);
          continue;
        }
        a.stuck = true;
        a.life = Math.min(a.life, 6.5);
        ctx.onPlayMineTick(getItemDef(hitBlock).sound);
        ctx.onSpawnParticles(a.x, a.y, a.z, getItemDef(hitBlock).particleColor, 4);
      }
    }
  }

  dispose(): void {
    this.clear();
    if (!this.sharedRes) return;
    this.sharedRes.fireballCoreGeo.dispose();
    this.sharedRes.fireballCoreMat.dispose();
    this.sharedRes.fireballAuraGeo.dispose();
    this.sharedRes.fireballAuraMat.dispose();
    this.sharedRes.pearlGeo.dispose();
    this.sharedRes.pearlMat.dispose();
    this.sharedRes.arrowShaftGeo.dispose();
    this.sharedRes.arrowShaftPlayerMat.dispose();
    this.sharedRes.arrowShaftMobMat.dispose();
    this.sharedRes.arrowTipGeo.dispose();
    this.sharedRes.arrowTipPlayerMat.dispose();
    this.sharedRes.arrowTipMobMat.dispose();
    this.sharedRes.arrowFletchGeo.dispose();
    this.sharedRes.arrowFletchMat.dispose();
    this.sharedRes = null;
  }
}
