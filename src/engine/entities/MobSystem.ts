import * as THREE from 'three';
import { BlockId } from '../../core/blocks';

export type MobKind = 'slime' | 'archer' | 'golem' | 'boss' | 'sheep';

export interface MobActor {
  id: number;
  kind: MobKind;
  nameRu: string;
  hostile: boolean;
  isBoss: boolean;
  hp: number;
  maxHp: number;
  attackDamage: number;
  moveSpeed: number;
  radius: number;
  height: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  animTime: number;
  hitFlash: number;
  attackCooldown: number;
  telegraphTimer: number;
  dyingTimer: number;
  group: THREE.Group;
  bodyParts: THREE.Mesh[];
  limbs: THREE.Object3D[];
  telegraphRing: THREE.Mesh;
  dropItem: BlockId;
}

interface EnergyBolt {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  damage: number;
  mesh: THREE.Mesh;
}

const MAX_CONCURRENT_ATTACKERS = 3;

function buildCompositeMobMesh(kind: MobKind): {
  group: THREE.Group;
  bodyParts: THREE.Mesh[];
  limbs: THREE.Object3D[];
  telegraphRing: THREE.Mesh;
} {
  const group = new THREE.Group();
  const bodyParts: THREE.Mesh[] = [];
  const limbs: THREE.Object3D[] = [];

  const addPart = (
    geo: THREE.BufferGeometry,
    color: number,
    roughness: number,
    metalness: number,
    px: number,
    py: number,
    pz: number,
    emissive = 0x000000,
    emissiveIntensity = 0,
  ): THREE.Mesh => {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      emissive,
      emissiveIntensity,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(px, py, pz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    bodyParts.push(mesh);
    return mesh;
  };

  // Grounded soft radial contact shadow disc (always at y=0.02 so nothing floats)
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x02060d,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(kind === 'golem' ? 0.95 : kind === 'boss' ? 1.25 : 0.62, 16), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  group.add(shadow);

  // Visible ground telegraph ring for windup attacks
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xf43f5e,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const telegraphRing = new THREE.Mesh(new THREE.RingGeometry(0.7, 1.05, 24), ringMat);
  telegraphRing.rotation.x = -Math.PI / 2;
  telegraphRing.position.y = 0.05;
  group.add(telegraphRing);

  if (kind === 'slime') {
    // Composite 7-part Neon Crystal Stalker / Slime-Guardian
    addPart(new THREE.BoxGeometry(0.92, 0.72, 0.92), 0x0d9488, 0.25, 0.2, 0, 0.42, 0, 0x0f766e, 0.35);
    addPart(new THREE.BoxGeometry(0.54, 0.44, 0.54), 0x5eead4, 0.15, 0.4, 0, 0.44, 0, 0x2dd4bf, 0.9);
    // Glowing eyes + crest crystal
    addPart(new THREE.BoxGeometry(0.16, 0.14, 0.08), 0xfef08a, 0.1, 0.1, -0.22, 0.56, 0.46, 0xfacc15, 1.4);
    addPart(new THREE.BoxGeometry(0.16, 0.14, 0.08), 0xfef08a, 0.1, 0.1, 0.22, 0.56, 0.46, 0xfacc15, 1.4);
    addPart(new THREE.OctahedronGeometry(0.24, 0), 0x22d3ee, 0.15, 0.6, 0, 0.96, 0, 0x06b6d4, 0.8);
    const l1 = addPart(new THREE.BoxGeometry(0.24, 0.18, 0.34), 0x134e4a, 0.7, 0.1, -0.34, 0.09, 0.15);
    const l2 = addPart(new THREE.BoxGeometry(0.24, 0.18, 0.34), 0x134e4a, 0.7, 0.1, 0.34, 0.09, 0.15);
    limbs.push(l1, l2);
  } else if (kind === 'archer') {
    // Composite 9-part Crystal Archer (Kiter/Ranged)
    addPart(new THREE.BoxGeometry(0.56, 0.74, 0.34), 0x1e293b, 0.65, 0.25, 0, 1.05, 0);
    addPart(new THREE.BoxGeometry(0.62, 0.22, 0.4), 0x334155, 0.35, 0.65, 0, 1.32, 0); // Pauldron armor
    addPart(new THREE.BoxGeometry(0.44, 0.44, 0.44), 0xe2e8f0, 0.75, 0.05, 0, 1.66, 0); // Head
    addPart(new THREE.BoxGeometry(0.48, 0.14, 0.48), 0x0f172a, 0.4, 0.5, 0, 1.88, 0); // Hood visor
    addPart(new THREE.BoxGeometry(0.32, 0.09, 0.06), 0x38bdf8, 0.1, 0.2, 0, 1.67, 0.22, 0x0ea5e9, 1.5); // Visor glow
    const legL = addPart(new THREE.BoxGeometry(0.2, 0.68, 0.22), 0x0f172a, 0.7, 0.2, -0.15, 0.34, 0);
    const legR = addPart(new THREE.BoxGeometry(0.2, 0.68, 0.22), 0x0f172a, 0.7, 0.2, 0.15, 0.34, 0);
    const armL = addPart(new THREE.BoxGeometry(0.18, 0.62, 0.18), 0x334155, 0.5, 0.35, -0.39, 1.06, 0.15);
    const armR = addPart(new THREE.BoxGeometry(0.18, 0.62, 0.18), 0x334155, 0.5, 0.35, 0.39, 1.06, 0.25);
    // Glowing Aether Bow held in front
    addPart(new THREE.BoxGeometry(0.08, 0.86, 0.12), 0x22d3ee, 0.15, 0.5, 0.42, 1.15, 0.52, 0x06b6d4, 1.1);
    limbs.push(legL, legR, armL, armR);
  } else if (kind === 'golem') {
    // Composite 10-part Obsidian Crystal Golem (Charger/Tank)
    addPart(new THREE.BoxGeometry(1.18, 1.15, 0.76), 0x1e1b2e, 0.72, 0.25, 0, 1.48, 0);
    addPart(new THREE.BoxGeometry(0.46, 0.46, 0.18), 0xa855f7, 0.18, 0.5, 0, 1.55, 0.36, 0x9333ea, 1.4); // Core
    addPart(new THREE.BoxGeometry(0.62, 0.56, 0.58), 0x2a243d, 0.62, 0.3, 0, 2.3, 0.08);
    addPart(new THREE.BoxGeometry(0.42, 0.12, 0.08), 0xf43f5e, 0.15, 0.2, 0, 2.34, 0.36, 0xe11d48, 1.6);
    addPart(new THREE.ConeGeometry(0.22, 0.55, 5), 0xc084fc, 0.2, 0.55, -0.45, 2.18, 0, 0x9333ea, 0.9);
    addPart(new THREE.ConeGeometry(0.22, 0.55, 5), 0xc084fc, 0.2, 0.55, 0.45, 2.18, 0, 0x9333ea, 0.9);
    const legL = addPart(new THREE.BoxGeometry(0.4, 0.92, 0.44), 0x151222, 0.78, 0.2, -0.34, 0.46, 0);
    const legR = addPart(new THREE.BoxGeometry(0.4, 0.92, 0.44), 0x151222, 0.78, 0.2, 0.34, 0.46, 0);
    const armL = addPart(new THREE.BoxGeometry(0.38, 1.32, 0.42), 0x262138, 0.6, 0.35, -0.82, 1.35, 0.1);
    const armR = addPart(new THREE.BoxGeometry(0.38, 1.32, 0.42), 0x262138, 0.6, 0.35, 0.82, 1.35, 0.1);
    limbs.push(legL, legR, armL, armR);
  } else if (kind === 'boss') {
    // Composite 9-part Floating Aether Warden Boss (Orbiter)
    addPart(new THREE.OctahedronGeometry(0.95, 0), 0x161c2e, 0.25, 0.72, 0, 2.5, 0, 0x0e7490, 0.5);
    addPart(new THREE.OctahedronGeometry(0.55, 0), 0x2dd4bf, 0.12, 0.5, 0, 2.5, 0, 0x14b8a6, 1.8);
    const ring1 = addPart(new THREE.TorusGeometry(1.55, 0.1, 8, 24), 0xc084fc, 0.2, 0.75, 0, 2.5, 0, 0x9333ea, 1.1);
    const ring2 = addPart(new THREE.TorusGeometry(1.22, 0.08, 8, 20), 0x38bdf8, 0.18, 0.75, 0, 2.5, 0, 0x0284c7, 1.1);
    ring2.rotation.x = Math.PI / 2;
    const crown = addPart(new THREE.ConeGeometry(0.48, 0.9, 6), 0xf59e0b, 0.2, 0.85, 0, 3.7, 0, 0xd97706, 0.9);
    // 4 orbiting crystal satellites
    const s1 = addPart(new THREE.OctahedronGeometry(0.32, 0), 0x22d3ee, 0.15, 0.6, 1.8, 2.5, 0, 0x06b6d4, 1.3);
    const s2 = addPart(new THREE.OctahedronGeometry(0.32, 0), 0xf43f5e, 0.15, 0.6, -1.8, 2.5, 0, 0xe11d48, 1.3);
    limbs.push(ring1, ring2, crown, s1, s2);
  } else {
    // Composite 8-part Meadow Sheep (Peaceful Fauna)
    addPart(new THREE.BoxGeometry(0.76, 0.64, 1.06), 0xf1f5f9, 0.92, 0.0, 0, 0.74, 0);
    addPart(new THREE.BoxGeometry(0.44, 0.42, 0.52), 0xd6bfa4, 0.82, 0.0, 0, 0.96, 0.66);
    addPart(new THREE.BoxGeometry(0.1, 0.1, 0.06), 0x0f172a, 0.3, 0.1, -0.14, 1.02, 0.92);
    addPart(new THREE.BoxGeometry(0.1, 0.1, 0.06), 0x0f172a, 0.3, 0.1, 0.14, 1.02, 0.92);
    const l1 = addPart(new THREE.BoxGeometry(0.18, 0.46, 0.18), 0x947961, 0.85, 0.0, -0.22, 0.23, 0.34);
    const l2 = addPart(new THREE.BoxGeometry(0.18, 0.46, 0.18), 0x947961, 0.85, 0.0, 0.22, 0.23, 0.34);
    const l3 = addPart(new THREE.BoxGeometry(0.18, 0.46, 0.18), 0x947961, 0.85, 0.0, -0.22, 0.23, -0.34);
    const l4 = addPart(new THREE.BoxGeometry(0.18, 0.46, 0.18), 0x947961, 0.85, 0.0, 0.22, 0.23, -0.34);
    limbs.push(l1, l2, l3, l4);
  }

  return { group, bodyParts, limbs, telegraphRing };
}

export class MobSystem {
  readonly mobs: MobActor[] = [];
  private readonly bolts: EnergyBolt[] = [];
  private nextId = 1;
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    const boltGeo = new THREE.OctahedronGeometry(0.18, 0);
    for (let i = 0; i < 16; i++) {
      const boltMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
      const mesh = new THREE.Mesh(boltGeo, boltMat);
      mesh.visible = false;
      scene.add(mesh);
      this.bolts.push({
        active: false,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        damage: 3,
        mesh,
      });
    }
  }

  spawn(kind: MobKind, x: number, y: number, z: number): MobActor {
    const built = buildCompositeMobMesh(kind);
    built.group.position.set(x, y, z);
    this.scene.add(built.group);

    const spec: Record<
      MobKind,
      { nameRu: string; hostile: boolean; isBoss: boolean; hp: number; dmg: number; spd: number; r: number; h: number; drop: BlockId }
    > = {
      slime: { nameRu: 'Страж-Слайм', hostile: true, isBoss: false, hp: 22, dmg: 3, spd: 3.8, r: 0.6, h: 1.0, drop: BlockId.AetherShard },
      archer: { nameRu: 'Кристальный Лучник', hostile: true, isBoss: false, hp: 28, dmg: 4, spd: 3.1, r: 0.55, h: 1.9, drop: BlockId.Diamond },
      golem: { nameRu: 'Обсидиановый Голем', hostile: true, isBoss: false, hp: 62, dmg: 7, spd: 2.3, r: 0.85, h: 2.6, drop: BlockId.Obsidian },
      boss: { nameRu: 'Хранитель Эфира', hostile: true, isBoss: true, hp: 160, dmg: 8, spd: 4.0, r: 1.25, h: 3.8, drop: BlockId.NeonBeacon },
      sheep: { nameRu: 'Луговая овца', hostile: false, isBoss: false, hp: 14, dmg: 0, spd: 1.6, r: 0.55, h: 1.2, drop: BlockId.CrystalSteak },
    };

    const s = spec[kind];
    const mob: MobActor = {
      id: this.nextId++,
      kind,
      nameRu: s.nameRu,
      hostile: s.hostile,
      isBoss: s.isBoss,
      hp: s.hp,
      maxHp: s.hp,
      attackDamage: s.dmg,
      moveSpeed: s.spd,
      radius: s.r,
      height: s.h,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: Math.random() * Math.PI * 2,
      animTime: Math.random() * 10,
      hitFlash: 0,
      attackCooldown: 1.2,
      telegraphTimer: 0,
      dyingTimer: 0,
      group: built.group,
      bodyParts: built.bodyParts,
      limbs: built.limbs,
      telegraphRing: built.telegraphRing,
      dropItem: s.drop,
    };
    this.mobs.push(mob);
    return mob;
  }

  damageMob(
    mob: MobActor,
    damage: number,
    knockX: number,
    knockZ: number,
    knockUp = 4.6,
  ): { killed: boolean; dropItem: BlockId } {
    if (mob.dyingTimer > 0) return { killed: false, dropItem: mob.dropItem };
    mob.hp = Math.max(0, mob.hp - damage);
    mob.hitFlash = 0.14;
    mob.vx += knockX;
    mob.vz += knockZ;
    mob.vy = Math.max(mob.vy, knockUp);
    if (mob.hp <= 0) {
      mob.dyingTimer = 0.36;
      return { killed: true, dropItem: mob.dropItem };
    }
    return { killed: false, dropItem: mob.dropItem };
  }

  private fireBolt(fromX: number, fromY: number, fromZ: number, toX: number, toY: number, toZ: number, damage: number, colorHex: number): void {
    const slot = this.bolts.find((b) => !b.active);
    if (!slot) return;
    const dx = toX - fromX;
    const dy = toY - fromY;
    const dz = toZ - fromZ;
    const len = Math.max(0.01, Math.hypot(dx, dy, dz));
    const speed = 15.5;
    slot.active = true;
    slot.x = fromX;
    slot.y = fromY;
    slot.z = fromZ;
    slot.vx = (dx / len) * speed;
    slot.vy = (dy / len) * speed;
    slot.vz = (dz / len) * speed;
    slot.life = 2.5;
    slot.damage = damage;
    (slot.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
    slot.mesh.position.set(fromX, fromY, fromZ);
    slot.mesh.visible = true;
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    isCreative: boolean,
    bloodMoonMult: number,
    getGroundY: (x: number, z: number) => number,
    onPlayerHit: (damage: number, sourceName: string, pushX: number, pushZ: number) => void,
  ): void {
    let activeAttackTokens = 0;

    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      m.animTime += dt;

      // KO topple & dissolve transition (never instant splice)
      if (m.dyingTimer > 0) {
        m.dyingTimer -= dt;
        const p = 1 - Math.max(0, m.dyingTimer) / 0.36;
        m.group.rotation.z = p * 1.45;
        m.group.scale.setScalar(Math.max(0.05, 1 - p * 0.7));
        if (m.dyingTimer <= 0) {
          this.disposeMob(m);
          this.mobs.splice(i, 1);
        }
        continue;
      }

      // Hit emissive flash decay
      if (m.hitFlash > 0) {
        m.hitFlash = Math.max(0, m.hitFlash - dt);
        const flashIntensity = m.hitFlash > 0 ? 1.5 : 0;
        for (const part of m.bodyParts) {
          const mat = part.material as THREE.MeshStandardMaterial;
          if (flashIntensity > 0) {
            mat.emissive.setHex(0xffffff);
            mat.emissiveIntensity = flashIntensity;
          } else {
            mat.emissiveIntensity = m.kind === 'boss' || m.kind === 'slime' ? 0.4 : 0;
          }
        }
      }

      const dx = playerPos.x - m.x;
      const dz = playerPos.z - m.z;
      const dist = Math.hypot(dx, dz);
      const dirX = dist > 0.01 ? dx / dist : 0;
      const dirZ = dist > 0.01 ? dz / dist : 1;

      m.attackCooldown = Math.max(0, m.attackCooldown - dt);
      let desiredVx = 0;
      let desiredVz = 0;

      const canAggro = m.hostile && !isCreative && dist < (m.isBoss ? 34 : 20);

      if (!canAggro) {
        // Gentle wandering
        const wanderAngle = Math.sin(m.animTime * 0.45 + m.id * 1.7) * Math.PI;
        desiredVx = Math.sin(wanderAngle) * m.moveSpeed * 0.32;
        desiredVz = Math.cos(wanderAngle) * m.moveSpeed * 0.32;
        m.yaw = Math.atan2(desiredVx, desiredVz);
        m.telegraphTimer = 0;
      } else if (m.kind === 'archer') {
        // Policy 2: Kiter / Ranged
        m.yaw = Math.atan2(dirX, dirZ);
        if (dist < 7.5) {
          desiredVx = -dirX * m.moveSpeed;
          desiredVz = -dirZ * m.moveSpeed;
        } else if (dist > 14) {
          desiredVx = dirX * m.moveSpeed;
          desiredVz = dirZ * m.moveSpeed;
        } else {
          // Strafe sideways while aiming
          desiredVx = -dirZ * m.moveSpeed * 0.55;
          desiredVz = dirX * m.moveSpeed * 0.55;
        }
        if (m.attackCooldown <= 0 && activeAttackTokens < MAX_CONCURRENT_ATTACKERS) {
          activeAttackTokens++;
          m.telegraphTimer += dt;
          if (m.telegraphTimer >= 0.5) {
            this.fireBolt(m.x, m.y + 1.3, m.z, playerPos.x, playerPos.y + 1.1, playerPos.z, Math.round(m.attackDamage * bloodMoonMult), 0x38bdf8);
            m.telegraphTimer = 0;
            m.attackCooldown = 2.4;
          }
        }
      } else if (m.kind === 'boss') {
        // Policy 4: Orbiter Boss circling overhead with telegraphed barrages
        m.yaw = Math.atan2(dirX, dirZ);
        const orbitAngle = m.animTime * 0.85 + m.id;
        const targetX = playerPos.x + Math.cos(orbitAngle) * 11;
        const targetZ = playerPos.z + Math.sin(orbitAngle) * 11;
        desiredVx = THREE.MathUtils.clamp((targetX - m.x) * 1.5, -m.moveSpeed, m.moveSpeed);
        desiredVz = THREE.MathUtils.clamp((targetZ - m.z) * 1.5, -m.moveSpeed, m.moveSpeed);
        if (m.attackCooldown <= 0) {
          m.telegraphTimer += dt;
          if (m.telegraphTimer >= 0.65) {
            this.fireBolt(m.x, m.y + 2.5, m.z, playerPos.x, playerPos.y + 1.0, playerPos.z, Math.round(m.attackDamage * bloodMoonMult), 0xf43f5e);
            m.telegraphTimer = 0;
            m.attackCooldown = 2.1;
          }
        }
      } else if (m.kind === 'golem') {
        // Policy 3: Charger / Ground-Slam Tank
        m.yaw = Math.atan2(dirX, dirZ);
        if (dist > 2.4) {
          desiredVx = dirX * m.moveSpeed;
          desiredVz = dirZ * m.moveSpeed;
          m.telegraphTimer = Math.max(0, m.telegraphTimer - dt * 2);
        } else if (m.attackCooldown <= 0 && activeAttackTokens < MAX_CONCURRENT_ATTACKERS) {
          activeAttackTokens++;
          m.telegraphTimer += dt;
          if (m.telegraphTimer >= 0.55) {
            onPlayerHit(Math.round(m.attackDamage * bloodMoonMult), m.nameRu, dirX * 9, dirZ * 9);
            m.telegraphTimer = 0;
            m.attackCooldown = 2.2;
          }
        }
      } else {
        // Policy 1: Slime Swarmer / Leaper
        m.yaw = Math.atan2(dirX, dirZ);
        if (dist > 1.7) {
          desiredVx = dirX * m.moveSpeed;
          desiredVz = dirZ * m.moveSpeed;
        }
        if (dist < 2.2 && m.attackCooldown <= 0 && activeAttackTokens < MAX_CONCURRENT_ATTACKERS) {
          activeAttackTokens++;
          m.telegraphTimer += dt;
          if (m.telegraphTimer >= 0.35) {
            onPlayerHit(Math.round(m.attackDamage * bloodMoonMult), m.nameRu, dirX * 5.5, dirZ * 5.5);
            m.telegraphTimer = 0;
            m.attackCooldown = 1.45;
          }
        }
      }

      // Telegraph ground ring visual feedback
      const ringMat = m.telegraphRing.material as THREE.MeshBasicMaterial;
      if (m.telegraphTimer > 0.02) {
        const pulse = Math.min(1, m.telegraphTimer / 0.5);
        ringMat.opacity = 0.25 + pulse * 0.65;
        m.telegraphRing.scale.setScalar(0.85 + pulse * 0.55);
      } else {
        ringMat.opacity = 0;
      }

      // Smooth velocity damping & grounded height
      m.vx = THREE.MathUtils.damp(m.vx, desiredVx, 6, dt);
      m.vz = THREE.MathUtils.damp(m.vz, desiredVz, 6, dt);
      m.x += m.vx * dt;
      m.z += m.vz * dt;

      const groundY = getGroundY(m.x, m.z);
      if (m.kind === 'boss') {
        const targetY = groundY + 1.4 + Math.sin(m.animTime * 2.2) * 0.6;
        m.y = THREE.MathUtils.damp(m.y, targetY, 4, dt);
      } else {
        m.vy -= 22 * dt;
        m.y += m.vy * dt;
        if (m.y <= groundY) {
          m.y = groundY;
          m.vy = 0;
          if (m.kind === 'slime' && canAggro && Math.sin(m.animTime * 4.5) > 0.85) {
            m.vy = 6.2; // Signature slime hop!
          }
        }
      }

      m.group.position.set(m.x, m.y, m.z);
      m.group.rotation.y = m.yaw;

      // Distance-synced limb animation
      const speedMag = Math.hypot(m.vx, m.vz);
      if (m.kind === 'boss') {
        m.limbs[0].rotation.z += dt * 1.4;
        m.limbs[1].rotation.y -= dt * 1.8;
        m.limbs[3].position.x = Math.cos(m.animTime * 2.5) * 1.85;
        m.limbs[3].position.z = Math.sin(m.animTime * 2.5) * 1.85;
        m.limbs[4].position.x = -Math.cos(m.animTime * 2.5) * 1.85;
        m.limbs[4].position.z = -Math.sin(m.animTime * 2.5) * 1.85;
      } else if (m.limbs.length >= 2) {
        const swing = Math.sin(m.animTime * 8) * Math.min(0.6, speedMag * 0.16);
        m.limbs[0].rotation.x = swing;
        m.limbs[1].rotation.x = -swing;
        if (m.limbs.length >= 4) {
          m.limbs[2].rotation.x = -swing * 0.85;
          m.limbs[3].rotation.x = swing * 0.85;
        }
      }
    }

    // Update ranged energy bolts
    for (const b of this.bolts) {
      if (!b.active) continue;
      b.life -= dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
      b.mesh.position.set(b.x, b.y, b.z);
      b.mesh.rotation.y += dt * 8;
      const distPlayer = Math.hypot(b.x - playerPos.x, b.y - (playerPos.y + 1.0), b.z - playerPos.z);
      if (distPlayer < 0.95 && !isCreative) {
        onPlayerHit(b.damage, 'Энергетический заряд', b.vx * 0.3, b.vz * 0.3);
        b.active = false;
        b.mesh.visible = false;
      } else if (b.life <= 0) {
        b.active = false;
        b.mesh.visible = false;
      }
    }
  }

  getActiveBoss(): MobActor | null {
    return this.mobs.find((m) => m.isBoss && m.dyingTimer <= 0) ?? null;
  }

  private disposeMob(m: MobActor): void {
    m.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
    });
    this.scene.remove(m.group);
  }

  clearAll(): void {
    for (const m of this.mobs) this.disposeMob(m);
    this.mobs.length = 0;
    for (const b of this.bolts) {
      b.active = false;
      b.mesh.visible = false;
    }
  }

  dispose(): void {
    this.clearAll();
    for (const b of this.bolts) {
      b.mesh.geometry.dispose();
      (b.mesh.material as THREE.Material).dispose();
      this.scene.remove(b.mesh);
    }
  }
}
