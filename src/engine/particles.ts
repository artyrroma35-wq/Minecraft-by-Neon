import * as THREE from 'three/webgpu';
import { attribute, float, max, mix, select, texture, uv, vec2, vec3 } from 'three/tsl';
import { BlockId } from '../game/blocks';
import { ParticlePool, SolidQuery } from '../game/particleSim';
import { getTileUVRect } from './textures';

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _quat = new THREE.Quaternion();
const _spinQuat = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);

const TILE_UV_CACHE = new Float32Array(256 * 4);
const TILE_UV_READY = new Uint8Array(256);

function getCachedTileUv(tileIndex: number): number {
  const idx = tileIndex & 255;
  const base = idx << 2;
  if (TILE_UV_READY[idx] === 0) {
    const rect = getTileUVRect(idx);
    TILE_UV_CACHE[base] = rect.u0;
    TILE_UV_CACHE[base + 1] = rect.v0;
    TILE_UV_CACHE[base + 2] = rect.u1 - rect.u0;
    TILE_UV_CACHE[base + 3] = rect.v1 - rect.v0;
    TILE_UV_READY[idx] = 1;
  }
  return base;
}

function createDustPuffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 16, 16);

  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const dx = (x + 0.5 - 8) / 7.5;
      const dy = (y + 0.5 - 8) / 7.5;
      const dist = Math.hypot(dx, dy) * 0.78 + Math.max(Math.abs(dx), Math.abs(dy)) * 0.22;
      if (dist < 0.96) {
        const a = Math.max(0, Math.min(1, (1 - dist) * 1.45));
        const shade = 232 + Math.round(((x * 7 + y * 13) % 5) * 4);
        ctx.fillStyle = `rgba(${shade},${shade},${shade},${(a * a * 0.92).toFixed(3)})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Dual-layer WebGPU/WebGL2 TSL Voxel Particle System (2 total draw calls, zero per-frame GC):
 *  1. Atlas-textured 3D voxel debris shards via InstancedMesh + TSL per-instance UV sub-rect
 *  2. Soft billboarded dust puffs via InstancedMesh + TSL per-instance alpha fade
 */
export class VoxelParticleSystem {
  readonly pool: ParticlePool;
  private readonly scene: THREE.Scene;

  private readonly debrisMesh: THREE.InstancedMesh;
  private readonly debrisUvAttr: THREE.InstancedBufferAttribute;
  private readonly debrisUvArray: Float32Array;

  private readonly dustMesh: THREE.InstancedMesh;
  private readonly dustAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly dustAlphaArray: Float32Array;
  private readonly dustTexture: THREE.CanvasTexture;

  private densityScale = 1;

  constructor(scene: THREE.Scene, atlasColorTexture: THREE.CanvasTexture, maxDebris = 240, maxDust = 128) {
    this.scene = scene;
    this.pool = new ParticlePool(maxDebris, maxDust);

    // 1. Textured 3D debris shards
    const debrisGeo = new THREE.BoxGeometry(0.115, 0.115, 0.115);
    this.debrisUvArray = new Float32Array(maxDebris * 4);
    this.debrisUvAttr = new THREE.InstancedBufferAttribute(this.debrisUvArray, 4);
    this.debrisUvAttr.setUsage(THREE.DynamicDrawUsage);
    debrisGeo.setAttribute('aUvRect', this.debrisUvAttr);

    const debrisMat = new THREE.MeshStandardNodeMaterial({
      color: 0xffffff,
      roughness: 0.9,
      metalness: 0.04,
      alphaTest: 0.2,
    });
    const aUvRect = attribute('aUvRect', 'vec4');
    const debrisUv = aUvRect.xy.add(uv().mul(max(aUvRect.zw, vec2(0.0001))));
    const debrisSample = texture(atlasColorTexture, debrisUv);
    const useDebrisTex = select(aUvRect.z.greaterThan(0.0), float(1.0), float(0.0));
    debrisMat.colorNode = mix(vec3(1.0), debrisSample.rgb, useDebrisTex);
    debrisMat.opacityNode = mix(float(1.0), debrisSample.a, useDebrisTex);

    this.debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, maxDebris);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.count = 0;
    this.debrisMesh.visible = false;
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debrisMesh.setColorAt(0, _color.setHex(0xffffff));
    if (this.debrisMesh.instanceColor) {
      this.debrisMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    this.scene.add(this.debrisMesh);

    // 2. Soft billboarded dust & smoke puffs
    const dustGeo = new THREE.PlaneGeometry(0.28, 0.28);
    this.dustAlphaArray = new Float32Array(maxDust);
    this.dustAlphaAttr = new THREE.InstancedBufferAttribute(this.dustAlphaArray, 1);
    this.dustAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    dustGeo.setAttribute('aAlpha', this.dustAlphaAttr);

    this.dustTexture = createDustPuffTexture();
    const dustMat = new THREE.MeshBasicNodeMaterial({
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const dustSample = texture(this.dustTexture, uv());
    dustMat.colorNode = dustSample.rgb;
    dustMat.opacityNode = dustSample.a.mul(attribute('aAlpha', 'float'));

    this.dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, maxDust);
    this.dustMesh.frustumCulled = false;
    this.dustMesh.renderOrder = 3;
    this.dustMesh.count = 0;
    this.dustMesh.visible = false;
    this.dustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dustMesh.setColorAt(0, _color.setHex(0xffffff));
    if (this.dustMesh.instanceColor) {
      this.dustMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    }
    this.scene.add(this.dustMesh);
  }

  setDensityScale(scale: number): void {
    this.densityScale = Math.max(0.3, Math.min(1, scale));
  }

  emitMiningHit(
    bx: number,
    by: number,
    bz: number,
    nx: number,
    ny: number,
    nz: number,
    blockId: BlockId,
    progress = 0.25,
  ): void {
    this.pool.emitMiningHit(bx, by, bz, nx, ny, nz, blockId, progress);
  }

  emitBlockBreak(bx: number, by: number, bz: number, blockId: BlockId): void {
    this.pool.emitBlockBreak(bx, by, bz, blockId);
  }

  emitBlockPlace(bx: number, by: number, bz: number, blockId: BlockId): void {
    this.pool.emitBlockPlace(bx, by, bz, blockId);
  }

  emitFootstepDust(x: number, y: number, z: number, blockId: BlockId, count = 3): void {
    const scaled = Math.max(1, Math.round(count * this.densityScale));
    this.pool.emitFootstepDust(x, y, z, blockId, scaled);
  }

  emitBurst(x: number, y: number, z: number, hexColor: string, count: number, withSmoke = false): void {
    const scaled = Math.max(2, Math.round(count * this.densityScale));
    this.pool.emitBurst(x, y, z, hexColor, scaled, withSmoke);
  }

  clear(): void {
    this.pool.clear();
    this.debrisMesh.count = 0;
    this.debrisMesh.visible = false;
    this.dustMesh.count = 0;
    this.dustMesh.visible = false;
  }

  update(dt: number, camera: THREE.Camera, isSolidAt: SolidQuery): { activeDebris: number; activeDust: number } {
    const counts = this.pool.step(dt, isSolidAt);

    if (counts.activeDebris > 0) {
      const debris = this.pool.debris;
      let writeIdx = 0;
      for (let i = 0; i < debris.length; i++) {
        const p = debris[i];
        if (!p.active) continue;

        const t = 1 - p.life / p.maxLife;
        const shrinkT = t > 0.7 ? (t - 0.7) / 0.3 : 0;
        const s = Math.max(0.01, p.startScale * (1 - shrinkT) + p.endScale * shrinkT);

        _dummy.position.set(p.x, p.y, p.z);
        _dummy.rotation.set(p.rx, p.ry, p.rz);
        _dummy.scale.setScalar(s);
        _dummy.updateMatrix();
        this.debrisMesh.setMatrixAt(writeIdx, _dummy.matrix);

        const uvBase = writeIdx << 2;
        if (p.tileIndex >= 0) {
          const cBase = getCachedTileUv(p.tileIndex);
          const spanU = TILE_UV_CACHE[cBase + 2];
          const spanV = TILE_UV_CACHE[cBase + 3];
          this.debrisUvArray[uvBase] = TILE_UV_CACHE[cBase] + p.subU * spanU;
          this.debrisUvArray[uvBase + 1] = TILE_UV_CACHE[cBase + 1] + p.subV * spanV;
          this.debrisUvArray[uvBase + 2] = p.subSize * spanU;
          this.debrisUvArray[uvBase + 3] = p.subSize * spanV;
        } else {
          this.debrisUvArray[uvBase] = 0;
          this.debrisUvArray[uvBase + 1] = 0;
          this.debrisUvArray[uvBase + 2] = 0;
          this.debrisUvArray[uvBase + 3] = 0;
        }

        _color.set(p.colorHex);
        this.debrisMesh.setColorAt(writeIdx, _color);
        writeIdx++;
      }

      this.debrisMesh.count = writeIdx;
      this.debrisMesh.visible = writeIdx > 0;
      if (writeIdx > 0) {
        this.debrisMesh.instanceMatrix.clearUpdateRanges();
        this.debrisMesh.instanceMatrix.addUpdateRange(0, writeIdx * 16);
        this.debrisMesh.instanceMatrix.needsUpdate = true;

        this.debrisUvAttr.clearUpdateRanges();
        this.debrisUvAttr.addUpdateRange(0, writeIdx * 4);
        this.debrisUvAttr.needsUpdate = true;

        if (this.debrisMesh.instanceColor) {
          this.debrisMesh.instanceColor.clearUpdateRanges();
          this.debrisMesh.instanceColor.addUpdateRange(0, writeIdx * 3);
          this.debrisMesh.instanceColor.needsUpdate = true;
        }
      }
    } else if (this.debrisMesh.visible) {
      this.debrisMesh.count = 0;
      this.debrisMesh.visible = false;
    }

    if (counts.activeDust > 0) {
      camera.getWorldQuaternion(_quat);
      const dust = this.pool.dust;
      let writeIdx = 0;
      for (let i = 0; i < dust.length; i++) {
        const d = dust[i];
        if (!d.active) continue;

        const t = 1 - d.life / d.maxLife;
        const s = d.startScale + (d.endScale - d.startScale) * (1 - (1 - t) * (1 - t));
        const fade = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
        this.dustAlphaArray[writeIdx] = Math.max(0, d.alpha * fade);

        _dummy.position.set(d.x, d.y, d.z);
        _spinQuat.setFromAxisAngle(_zAxis, d.rz);
        _dummy.quaternion.copy(_quat).multiply(_spinQuat);
        _dummy.scale.setScalar(Math.max(0.01, s));
        _dummy.updateMatrix();
        this.dustMesh.setMatrixAt(writeIdx, _dummy.matrix);

        _color.set(d.colorHex);
        this.dustMesh.setColorAt(writeIdx, _color);
        writeIdx++;
      }

      this.dustMesh.count = writeIdx;
      this.dustMesh.visible = writeIdx > 0;
      if (writeIdx > 0) {
        this.dustMesh.instanceMatrix.clearUpdateRanges();
        this.dustMesh.instanceMatrix.addUpdateRange(0, writeIdx * 16);
        this.dustMesh.instanceMatrix.needsUpdate = true;

        this.dustAlphaAttr.clearUpdateRanges();
        this.dustAlphaAttr.addUpdateRange(0, writeIdx);
        this.dustAlphaAttr.needsUpdate = true;

        if (this.dustMesh.instanceColor) {
          this.dustMesh.instanceColor.clearUpdateRanges();
          this.dustMesh.instanceColor.addUpdateRange(0, writeIdx * 3);
          this.dustMesh.instanceColor.needsUpdate = true;
        }
      }
    } else if (this.dustMesh.visible) {
      this.dustMesh.count = 0;
      this.dustMesh.visible = false;
    }

    return counts;
  }

  dispose(): void {
    this.scene.remove(this.debrisMesh);
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();

    this.scene.remove(this.dustMesh);
    this.dustMesh.geometry.dispose();
    (this.dustMesh.material as THREE.Material).dispose();
    this.dustTexture.dispose();
  }
}
