import * as THREE from 'three/webgpu';
import { BlockId, isBlockSolid } from '../../game/blocks';

export interface PrimedTnt {
  x: number;
  y: number;
  z: number;
  vy: number;
  fuse: number;
  mesh: THREE.Mesh;
}

export interface TntUpdateContext {
  dt: number;
  getBlock: (x: number, y: number, z: number) => BlockId;
  onSpawnParticle: (x: number, y: number, z: number, hexColor: string, count: number) => void;
  onDetonate: (x: number, y: number, z: number, radius: number) => void;
}

/**
 * Manages primed TNT entities: vertical bounce physics, pulsing fuse flash,
 * spark particles, explosion triggering, and Three.js mesh disposal.
 */
export class TntSystem {
  readonly active: PrimedTnt[] = [];
  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  ignite(bx: number, by: number, bz: number, fuseSeconds = 2.2): PrimedTnt {
    const mat = new THREE.MeshStandardMaterial({
      color: 0xd93829,
      roughness: 0.7,
      emissive: 0x330800,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.96, 0.96), mat);
    mesh.position.set(bx + 0.5, by + 0.5, bz + 0.5);
    this.scene.add(mesh);

    const record: PrimedTnt = {
      x: bx + 0.5,
      y: by + 0.5,
      z: bz + 0.5,
      vy: 3.4,
      fuse: fuseSeconds,
      mesh,
    };
    this.active.push(record);
    return record;
  }

  update(ctx: TntUpdateContext): void {
    const { dt, getBlock, onSpawnParticle, onDetonate } = ctx;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const t = this.active[i];
      t.fuse -= dt;
      t.vy -= 22 * dt;
      const ny = t.y + t.vy * dt;
      if (t.vy < 0 && isBlockSolid(getBlock(Math.floor(t.x), Math.floor(ny - 0.48), Math.floor(t.z)))) {
        t.y = Math.floor(ny - 0.48) + 1.48;
        t.vy = 0;
      } else {
        t.y = Math.max(1.5, ny);
      }

      const pulse = 1 + Math.sin(t.fuse * 26) * 0.08 + Math.max(0, 0.45 - t.fuse) * 0.3;
      t.mesh.position.set(t.x, t.y, t.z);
      t.mesh.scale.set(pulse, pulse, pulse);
      const mat = t.mesh.material as THREE.MeshStandardMaterial;
      const flash = Math.sin(t.fuse * 22) > 0;
      mat.color.setHex(flash ? 0xffffff : 0xd93829);
      mat.emissive.setHex(flash ? 0xffbb66 : 0x330800);

      if (Math.random() < dt * 14) {
        onSpawnParticle(t.x, t.y + 0.55, t.z, flash ? '#ffe082' : '#666666', 1);
      }

      if (t.fuse <= 0) {
        this.scene.remove(t.mesh);
        t.mesh.geometry.dispose();
        (t.mesh.material as THREE.Material).dispose();
        this.active.splice(i, 1);
        onDetonate(t.x, t.y, t.z, 3.6);
      }
    }
  }

  clear(): void {
    for (const t of this.active) {
      this.scene.remove(t.mesh);
      t.mesh.geometry.dispose();
      (t.mesh.material as THREE.Material).dispose();
    }
    this.active.length = 0;
  }
}
