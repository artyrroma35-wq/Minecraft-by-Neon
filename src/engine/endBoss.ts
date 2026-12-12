import * as THREE from 'three/webgpu';
import { EndCrystalState, EnderDragonState } from '../game/endDimension';
import { createPixelSkinNormalTexture, createPixelSkinTexture } from './textures';

export interface DragonBreathOrb {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ttl: number;
  mesh: THREE.Mesh;
}

export interface DragonAcidCloud {
  x: number;
  y: number;
  z: number;
  radius: number;
  ttl: number;
  mesh: THREE.Mesh;
}

export interface FireworkRocketEntity {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  colors: string[];
  mesh: THREE.Group;
}

export interface ThrownEyeEntity {
  x: number;
  y: number;
  z: number;
  targetX: number;
  targetZ: number;
  ttl: number;
  mesh: THREE.Mesh;
}

interface CrystalRig {
  id: number;
  group: THREE.Group;
  outerFrame: THREE.Mesh;
  innerCore: THREE.Mesh;
}

/**
 * Complete 3D renderer for The End's iconic Final Boss encounter:
 * - Articulated Ender Dragon (11-block wingspan, multi-segment wing flaps, neck/jaw, 5-segment undulating tail)
 * - 6 Floating rotating End Crystals perched on the Obsidian spires
 * - Pulsing purple Energy Heal Beam connecting active End Crystal -> Dragon
 * - Dragon Fireball Breath Orbs & lingering Dragon's Breath acid clouds
 */
export class EndBossRenderer {
  readonly group = new THREE.Group();
  private readonly dragonGroup = new THREE.Group();
  private readonly leftInnerWing = new THREE.Group();
  private readonly leftOuterWing = new THREE.Group();
  private readonly rightInnerWing = new THREE.Group();
  private readonly rightOuterWing = new THREE.Group();
  private readonly neckGroup = new THREE.Group();
  private readonly jawPivot = new THREE.Group();
  private readonly tailSegments: THREE.Group[] = [];
  private readonly dragonMeshes: THREE.Mesh[] = [];
  private readonly deathBeamsGroup = new THREE.Group();

  private readonly crystals: CrystalRig[] = [];
  private readonly healBeamMesh: THREE.Mesh;
  private readonly healBeamMat: THREE.MeshBasicMaterial;

  readonly breathOrbs: DragonBreathOrb[] = [];
  readonly acidClouds: DragonAcidCloud[] = [];
  readonly fireworks: FireworkRocketEntity[] = [];
  readonly thrownEyes: ThrownEyeEntity[] = [];

  private readonly sharedOrbGeo = new THREE.OctahedronGeometry(0.42, 1);
  private readonly sharedOrbMat = new THREE.MeshStandardMaterial({
    color: 0xd946ef,
    emissive: 0xa21caf,
    emissiveIntensity: 1.8,
    roughness: 0.15,
  });
  private readonly sharedCloudGeo = new THREE.CylinderGeometry(2.6, 2.8, 0.25, 14);

  constructor(private readonly scene: THREE.Scene) {
    this.buildDragonMesh();
    this.group.add(this.dragonGroup);

    // Purple healing beam connecting nearest alive End Crystal to the Dragon
    const beamGeo = new THREE.CylinderGeometry(0.16, 0.24, 1, 8, 1, true);
    this.healBeamMat = new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.healBeamMesh = new THREE.Mesh(beamGeo, this.healBeamMat);
    this.healBeamMesh.visible = false;
    this.group.add(this.healBeamMesh);

    this.group.visible = false;
    this.scene.add(this.group);
  }

  private addDragonPart(
    w: number,
    h: number,
    d: number,
    color: number,
    parent: THREE.Object3D,
    emissive = 0x000000,
    emissiveIntensity = 0,
  ): THREE.Mesh {
    const isArmoredScale = emissiveIntensity <= 0.01;
    const matParams: THREE.MeshStandardMaterialParameters = {
      color: isArmoredScale ? 0xffffff : color,
      roughness: isArmoredScale ? 0.48 : 0.58,
      metalness: isArmoredScale ? 0.34 : 0.28,
      emissive,
      emissiveIntensity,
    };
    if (isArmoredScale) {
      const seed = 701 + (color & 15);
      matParams.map = createPixelSkinTexture(color, 'scales', seed);
      matParams.normalMap = createPixelSkinNormalTexture('scales', seed);
      matParams.normalScale = new THREE.Vector2(0.72, 0.72);
    }
    const mat = new THREE.MeshStandardMaterial(matParams);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.castShadow = true;
    parent.add(m);
    this.dragonMeshes.push(m);
    return m;
  }

  private buildDragonMesh(): void {
    const bodyBlack = 0x16141d;
    const scaleDark = 0x262230;
    const spineSilver = 0x6b7280;
    const wingMembrane = 0x1e1928;
    const eyePurple = 0xe879f9;

    // Armored Torso (local -Z is forward facing direction)
    this.addDragonPart(2.2, 1.5, 4.4, bodyBlack, this.dragonGroup);

    // Metallic dorsal spine ridge plates along back
    for (let i = 0; i < 4; i++) {
      const spine = this.addDragonPart(0.32, 0.55, 0.62, spineSilver, this.dragonGroup);
      spine.position.set(0, 0.96, -1.35 + i * 0.95);
    }

    // Neck & Iconic Horned Head facing -Z
    this.neckGroup.position.set(0, 0.25, -2.25);
    this.dragonGroup.add(this.neckGroup);

    const neck1 = this.addDragonPart(1.0, 0.95, 1.35, bodyBlack, this.neckGroup);
    neck1.position.set(0, 0.1, -0.55);
    const neckSpine = this.addDragonPart(0.24, 0.36, 0.45, spineSilver, this.neckGroup);
    neckSpine.position.set(0, 0.68, -0.55);

    const head = this.addDragonPart(1.38, 1.15, 1.45, bodyBlack, this.neckGroup);
    head.position.set(0, 0.18, -1.7);

    // Snout
    const snout = this.addDragonPart(0.95, 0.52, 1.15, scaleDark, this.neckGroup);
    snout.position.set(0, 0.2, -2.85);
    // Nostrils
    const nosL = this.addDragonPart(0.18, 0.16, 0.22, spineSilver, this.neckGroup);
    nosL.position.set(-0.28, 0.5, -3.15);
    const nosR = this.addDragonPart(0.18, 0.16, 0.22, spineSilver, this.neckGroup);
    nosR.position.set(0.28, 0.5, -3.15);

    // Articulated Lower Jaw
    this.jawPivot.position.set(0, -0.14, -2.2);
    const jaw = this.addDragonPart(0.88, 0.28, 1.12, bodyBlack, this.jawPivot);
    jaw.position.set(0, -0.08, -0.55);
    this.neckGroup.add(this.jawPivot);

    // Glowing Magenta Eyes
    const eyeL = this.addDragonPart(0.32, 0.18, 0.14, eyePurple, this.neckGroup, 0xd946ef, 2.2);
    eyeL.position.set(-0.46, 0.34, -2.42);
    const eyeR = this.addDragonPart(0.32, 0.18, 0.14, eyePurple, this.neckGroup, 0xd946ef, 2.2);
    eyeR.position.set(0.46, 0.34, -2.42);

    // Swept Back Horns
    const hornL = this.addDragonPart(0.24, 0.26, 0.95, spineSilver, this.neckGroup);
    hornL.position.set(-0.48, 0.85, -1.35);
    hornL.rotation.x = 0.24;
    const hornR = this.addDragonPart(0.24, 0.26, 0.95, spineSilver, this.neckGroup);
    hornR.position.set(0.48, 0.85, -1.35);
    hornR.rotation.x = 0.24;

    // Articulated Wings (Left & Right, inner + outer segments!)
    const buildWingSide = (
      sign: -1 | 1,
      innerPivot: THREE.Group,
      outerPivot: THREE.Group,
    ) => {
      innerPivot.position.set(sign * 1.08, 0.48, -0.75);
      this.dragonGroup.add(innerPivot);

      const bone1 = this.addDragonPart(2.8, 0.28, 0.34, scaleDark, innerPivot);
      bone1.position.set(sign * 1.4, 0, 0);
      const mem1 = this.addDragonPart(2.8, 0.08, 2.6, wingMembrane, innerPivot);
      mem1.position.set(sign * 1.4, -0.05, 1.35);

      outerPivot.position.set(sign * 2.8, 0, 0);
      innerPivot.add(outerPivot);

      const bone2 = this.addDragonPart(3.1, 0.22, 0.28, scaleDark, outerPivot);
      bone2.position.set(sign * 1.55, 0, 0);
      const mem2 = this.addDragonPart(3.1, 0.06, 2.25, wingMembrane, outerPivot);
      mem2.position.set(sign * 1.55, -0.04, 1.15);
    };
    buildWingSide(-1, this.leftInnerWing, this.leftOuterWing);
    buildWingSide(1, this.rightInnerWing, this.rightOuterWing);

    // 5-Segment Undulating Tail behind +Z
    let prevParent: THREE.Object3D = this.dragonGroup;
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.Group();
      seg.position.set(0, i === 0 ? 0.1 : 0, i === 0 ? 2.25 : 1.02);
      const scale = 1 - i * 0.12;
      const block = this.addDragonPart(0.88 * scale, 0.82 * scale, 1.02, bodyBlack, seg);
      block.position.set(0, 0, 0.5);
      const fin = this.addDragonPart(0.2 * scale, 0.35 * scale, 0.48, spineSilver, seg);
      fin.position.set(0, 0.52 * scale, 0.5);
      prevParent.add(seg);
      this.tailSegments.push(seg);
      prevParent = seg;
    }

    // Tucked Clawed Legs
    const legOffsets: Array<[number, number, number]> = [
      [-0.95, -0.75, -1.2],
      [0.95, -0.75, -1.2],
      [-1.05, -0.82, 1.3],
      [1.05, -0.82, 1.3],
    ];
    for (const [lx, ly, lz] of legOffsets) {
      const leg = this.addDragonPart(0.45, 1.05, 0.55, scaleDark, this.dragonGroup);
      leg.position.set(lx, ly, lz);
      leg.rotation.x = 0.45;
    }

    // Dramatic Violet Radiance Beams shown during Dragon death finale
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xe879f9,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 8; i++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 16, 4, 1, true), beamMat);
      cone.rotation.set(i * 0.78, i * 1.15, i * 0.63);
      this.deathBeamsGroup.add(cone);
    }
    this.deathBeamsGroup.visible = false;
    this.dragonGroup.add(this.deathBeamsGroup);
  }

  /**
   * Builds or syncs the 6 floating End Crystal meshes perched atop the Obsidian spires.
   */
  syncCrystals(crystalStates: EndCrystalState[]): void {
    if (this.crystals.length === 0) {
      const frameMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.48,
        roughness: 0.12,
        metalness: 0.5,
      });
      const coreMat = new THREE.MeshStandardMaterial({
        color: 0xf0abfc,
        emissive: 0xc026d3,
        emissiveIntensity: 1.85,
        roughness: 0.1,
        metalness: 0.25,
      });
      const baseMat = new THREE.MeshStandardMaterial({
        color: 0x1e1b2e,
        roughness: 0.6,
        metalness: 0.4,
      });

      for (const c of crystalStates) {
        const g = new THREE.Group();
        g.position.set(c.x, c.y, c.z);

        const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.24, 0.95), baseMat);
        pedestal.position.set(0, -1.15, 0);
        g.add(pedestal);

        const outerFrame = new THREE.Mesh(new THREE.BoxGeometry(1.22, 1.22, 1.22), frameMat);
        g.add(outerFrame);

        const innerCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.58, 0), coreMat);
        g.add(innerCore);

        const aura = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.92, 0),
          new THREE.MeshBasicMaterial({
            color: 0xe879f9,
            transparent: true,
            opacity: 0.24,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          }),
        );
        g.add(aura);

        this.group.add(g);
        this.crystals.push({ id: c.id, group: g, outerFrame, innerCore });
      }
    }

    for (let i = 0; i < this.crystals.length; i++) {
      const rig = this.crystals[i];
      const st = crystalStates[i];
      if (!st) continue;
      rig.group.visible = st.alive;
      if (!st.alive) continue;
      const bob = Math.sin(st.spinPhase * 1.4) * 0.22;
      rig.group.position.set(st.x, st.y + bob, st.z);
      rig.outerFrame.rotation.set(st.spinPhase * 0.85, st.spinPhase * 1.1, st.spinPhase * 0.45);
      rig.innerCore.rotation.set(-st.spinPhase * 1.3, st.spinPhase * 1.7, 0);
    }
  }

  /**
   * Synchronizes the 3D Ender Dragon pose, wing flaps, undulating tail, jaw roar,
   * hit-flash tint, End Crystals, and active purple healing beam.
   */
  syncDragon(state: EnderDragonState, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;

    this.syncCrystals(state.crystals);

    if (state.phase === 'dead') {
      this.dragonGroup.visible = false;
      this.healBeamMesh.visible = false;
      return;
    }

    this.dragonGroup.visible = true;
    this.dragonGroup.position.set(state.x, state.y, state.z);
    this.dragonGroup.rotation.set(state.pitch, state.yaw, state.bankRoll, 'YXZ');

    // Wing flapping kinematics (inner lifts, outer lags behind for authentic organic wingbeat!)
    const flap = Math.sin(state.wingPhase);
    const outerFlap = Math.sin(state.wingPhase - 0.65);
    this.leftInnerWing.rotation.z = -flap * 0.48;
    this.leftOuterWing.rotation.z = -outerFlap * 0.42;
    this.rightInnerWing.rotation.z = flap * 0.48;
    this.rightOuterWing.rotation.z = outerFlap * 0.42;

    // Jaw opens dramatically during strafe & perch breath attacks
    const jawOpen =
      state.phase === 'perch'
        ? 0.35 + Math.sin(state.wingPhase * 2.5) * 0.1
        : state.phase === 'strafe'
          ? 0.24
          : 0.08;
    this.jawPivot.rotation.x = -jawOpen;

    // Neck subtle bob + undulating 5-segment tail wave
    this.neckGroup.rotation.x = Math.sin(state.wingPhase * 0.8) * 0.08;
    for (let i = 0; i < this.tailSegments.length; i++) {
      this.tailSegments[i].rotation.x = Math.sin(state.wingPhase - i * 0.55) * 0.12;
      this.tailSegments[i].rotation.y = Math.cos(state.wingPhase * 0.5 - i * 0.45) * 0.1;
    }

    // Hit-flash red-magenta highlight
    const flashing = state.hitFlash > 0;
    for (const m of this.dragonMeshes) {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat.emissiveIntensity > 1.5) continue; // preserve glowing purple eyes
      mat.emissive.setHex(flashing ? 0xef4444 : 0x000000);
      mat.emissiveIntensity = flashing ? 0.85 : 0;
    }

    // Death radiant purple beams
    this.deathBeamsGroup.visible = state.phase === 'dying';
    if (state.phase === 'dying') {
      this.deathBeamsGroup.rotation.y += 0.04;
      this.deathBeamsGroup.rotation.x += 0.02;
    }

    // Active Purple Healing Beam connecting End Crystal -> Ender Dragon!
    const healCrystal =
      state.healingCrystalId !== null
        ? state.crystals.find((c) => c.id === state.healingCrystalId && c.alive)
        : undefined;
    if (healCrystal && state.phase !== 'dying') {
      const start = new THREE.Vector3(healCrystal.x, healCrystal.y + 0.2, healCrystal.z);
      const end = new THREE.Vector3(state.x, state.y, state.z);
      const mid = start.clone().add(end).multiplyScalar(0.5);
      const dir = end.clone().sub(start);
      const len = dir.length();
      this.healBeamMesh.visible = len > 0.5;
      this.healBeamMesh.position.copy(mid);
      this.healBeamMesh.scale.set(1 + Math.sin(state.wingPhase * 3) * 0.18, len, 1 + Math.sin(state.wingPhase * 3) * 0.18);
      this.healBeamMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      this.healBeamMat.opacity = 0.62 + Math.sin(state.wingPhase * 4) * 0.22;
    } else {
      this.healBeamMesh.visible = false;
    }
  }

  /**
   * Ray-sphere hit test against the 6 End Crystals (for Bow arrows & melee strikes).
   */
  raycastCrystal(
    state: EnderDragonState,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
  ): number | null {
    let bestId: number | null = null;
    let bestDist = maxDist;
    const hitRadius = 1.45;
    for (const c of state.crystals) {
      if (!c.alive) continue;
      const ocX = c.x - origin.x;
      const ocY = c.y - origin.y;
      const ocZ = c.z - origin.z;
      const proj = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
      if (proj < 0 || proj > bestDist) continue;
      const perpSq = ocX * ocX + ocY * ocY + ocZ * ocZ - proj * proj;
      if (perpSq <= hitRadius * hitRadius) {
        bestDist = proj;
        bestId = c.id;
      }
    }
    return bestId;
  }

  /**
   * Ray-sphere hit test against the Ender Dragon body/head.
   */
  raycastDragon(
    state: EnderDragonState,
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
  ): boolean {
    if (state.phase === 'dying' || state.phase === 'dead') return false;
    const hitRadius = 3.4;
    const ocX = state.x - origin.x;
    const ocY = state.y - origin.y;
    const ocZ = state.z - origin.z;
    const proj = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
    if (proj < 0 || proj > maxDist) return false;
    const perpSq = ocX * ocX + ocY * ocY + ocZ * ocZ - proj * proj;
    return perpSq <= hitRadius * hitRadius;
  }

  spawnBreathOrb(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    const mesh = new THREE.Mesh(this.sharedOrbGeo, this.sharedOrbMat);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.breathOrbs.push({ x, y, z, vx, vy, vz, ttl: 5.5, mesh });
  }

  spawnAcidCloud(x: number, y: number, z: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xc026d3,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.sharedCloudGeo, mat);
    mesh.position.set(x, y + 0.14, z);
    this.scene.add(mesh);
    this.acidClouds.push({ x, y, z, radius: 2.7, ttl: 6.5, mesh });
  }

  spawnFireworkRocket(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    fuse: number,
    colors: string[],
  ): void {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.46, 6),
      new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.45 }),
    );
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.11, 0.22, 6),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 0.9 }),
    );
    tip.position.y = 0.34;
    g.add(body, tip);
    g.position.set(x, y, z);
    this.scene.add(g);
    this.fireworks.push({ x, y, z, vx, vy, vz, fuse, colors, mesh: g });
  }

  spawnThrownEye(x: number, y: number, z: number, targetX: number, targetZ: number): void {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.6,
      roughness: 0.18,
    });
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 1), mat);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.thrownEyes.push({ x, y, z, targetX, targetZ, ttl: 3.4, mesh });
  }

  clearDimensionProjectiles(): void {
    for (const o of this.breathOrbs) this.scene.remove(o.mesh);
    this.breathOrbs.length = 0;
    for (const c of this.acidClouds) {
      this.scene.remove(c.mesh);
      (c.mesh.material as THREE.Material).dispose();
    }
    this.acidClouds.length = 0;
  }

  dispose(): void {
    this.clearDimensionProjectiles();
    for (const f of this.fireworks) this.scene.remove(f.mesh);
    this.fireworks.length = 0;
    for (const e of this.thrownEyes) this.scene.remove(e.mesh);
    this.thrownEyes.length = 0;
    this.scene.remove(this.group);
    this.sharedOrbGeo.dispose();
    this.sharedOrbMat.dispose();
    this.sharedCloudGeo.dispose();
    this.healBeamMat.dispose();
  }
}
