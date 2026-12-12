import * as THREE from 'three/webgpu';
import {
  type BeaconEffectId,
  computeBeaconPyramidTier,
  getBeaconRadius,
  hasBeaconSkyAccess,
} from '../../game/beacon';
import { BlockId } from '../../game/blocks';

export interface BeaconBeamRecord {
  x: number;
  y: number;
  z: number;
  effect: BeaconEffectId | null;
  group: THREE.Group;
  innerBeam: THREE.Mesh;
  outerBeam: THREE.Mesh;
}

export interface SerializedBeacon {
  x: number;
  y: number;
  z: number;
  effect: BeaconEffectId | null;
}

export type BlockReader = (x: number, y: number, z: number) => BlockId;

/**
 * Manages active 3D Beacon sky-beams, pyramid tier validation, effect color updates,
 * periodic aura detection, and GPU mesh lifecycle.
 */
export class BeaconSystem {
  private readonly scene: THREE.Scene;
  private readonly beams = new Map<string, BeaconBeamRecord>();
  private scanAccum = 0;
  private regenAccum = 0;
  activeAura: BeaconEffectId | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  static key(x: number, y: number, z: number): string {
    return `${x},${y},${z}`;
  }

  static colorHexForEffect(effect: BeaconEffectId | null): number {
    switch (effect) {
      case 'speed':
        return 0x38bdf8;
      case 'haste':
        return 0xfacc15;
      case 'jump_boost':
        return 0x4ade80;
      case 'regeneration':
        return 0xf472b6;
      default:
        return 0x99f6e4;
    }
  }

  getEffectAt(x: number, y: number, z: number): BeaconEffectId | null {
    return this.beams.get(BeaconSystem.key(x, y, z))?.effect ?? null;
  }

  exportAll(): SerializedBeacon[] {
    return Array.from(this.beams.values()).map((b) => ({
      x: b.x,
      y: b.y,
      z: b.z,
      effect: b.effect,
    }));
  }

  syncAt(getBlock: BlockReader, x: number, y: number, z: number, overrideEffect?: BeaconEffectId | null): void {
    const key = BeaconSystem.key(x, y, z);
    const existing = this.beams.get(key);
    if (getBlock(x, y, z) !== BlockId.Beacon) {
      if (existing) {
        this.remove(key);
      }
      return;
    }

    const effect = overrideEffect !== undefined ? overrideEffect : existing?.effect ?? null;
    const tier = computeBeaconPyramidTier(getBlock, x, y, z);
    const skyClear = hasBeaconSkyAccess(getBlock, x, y, z);
    const beamColor = BeaconSystem.colorHexForEffect(effect);

    if (!existing) {
      const group = new THREE.Group();
      const beamHeight = 72;
      const innerGeo = new THREE.CylinderGeometry(0.15, 0.15, beamHeight, 8, 1, true);
      const innerMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const innerBeam = new THREE.Mesh(innerGeo, innerMat);
      innerBeam.position.y = beamHeight * 0.5 + 0.5;

      const outerGeo = new THREE.CylinderGeometry(0.32, 0.32, beamHeight, 8, 1, true);
      const outerMat = new THREE.MeshBasicMaterial({
        color: beamColor,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const outerBeam = new THREE.Mesh(outerGeo, outerMat);
      outerBeam.position.y = beamHeight * 0.5 + 0.5;

      group.add(innerBeam, outerBeam);
      group.position.set(x + 0.5, y, z + 0.5);
      group.visible = skyClear && tier >= 1;
      this.scene.add(group);
      this.beams.set(key, { x, y, z, effect, group, innerBeam, outerBeam });
    } else {
      existing.effect = effect;
      existing.group.visible = skyClear && tier >= 1;
      (existing.outerBeam.material as THREE.MeshBasicMaterial).color.setHex(beamColor);
    }
  }

  refreshNear(getBlock: BlockReader, px: number, py: number, pz: number): void {
    for (const b of this.beams.values()) {
      const inColumn = b.x === px && b.z === pz && py > b.y;
      const inPyramid = Math.abs(b.x - px) <= 4 && Math.abs(b.z - pz) <= 4 && py <= b.y && py >= b.y - 4;
      if (inColumn || inPyramid) {
        this.syncAt(getBlock, b.x, b.y, b.z);
      }
    }
  }

  remove(key: string): void {
    const rec = this.beams.get(key);
    if (!rec) return;
    this.scene.remove(rec.group);
    rec.innerBeam.geometry.dispose();
    (rec.innerBeam.material as THREE.Material).dispose();
    rec.outerBeam.geometry.dispose();
    (rec.outerBeam.material as THREE.Material).dispose();
    this.beams.delete(key);
  }

  clear(): void {
    for (const key of Array.from(this.beams.keys())) {
      this.remove(key);
    }
    this.activeAura = null;
    this.scanAccum = 0;
    this.regenAccum = 0;
  }

  /**
   * Rotates visible beacon beams, updates active player aura, and returns HP to heal (0 or 1) if Regeneration ticked.
   */
  update(
    dt: number,
    activePlay: boolean,
    playerX: number,
    playerZ: number,
    needsHeal: boolean,
    getBlock: BlockReader,
  ): number {
    for (const b of this.beams.values()) {
      if (!b.group.visible) continue;
      b.innerBeam.rotation.y += dt * 1.4;
      b.outerBeam.rotation.y -= dt * 0.9;
    }

    this.scanAccum += dt;
    if (this.scanAccum >= 0.65) {
      this.scanAccum = 0;
      let foundAura: BeaconEffectId | null = null;
      for (const b of this.beams.values()) {
        if (!b.group.visible || !b.effect) continue;
        const tier = computeBeaconPyramidTier(getBlock, b.x, b.y, b.z);
        const radius = getBeaconRadius(tier);
        if (radius <= 0) continue;
        const dist = Math.hypot(playerX - (b.x + 0.5), playerZ - (b.z + 0.5));
        if (dist <= radius) {
          foundAura = b.effect;
          break;
        }
      }
      this.activeAura = foundAura;
    }

    if (activePlay && this.activeAura === 'regeneration' && needsHeal) {
      this.regenAccum += dt;
      if (this.regenAccum >= 2.2) {
        this.regenAccum = 0;
        return 1;
      }
    } else {
      this.regenAccum = 0;
    }
    return 0;
  }
}
