import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  exp,
  float,
  length,
  max,
  smoothstep,
  sub,
  uniform,
  uv,
  vec2,
} from 'three/tsl';
import type { DimensionId } from '../game/dimensions';
import {
  AtmosphereParticle,
  BiomeAtmosphereKind,
  createAtmosphereParticlePool,
  selectBiomeAtmosphere,
  stepAtmosphereParticles,
} from '../game/shaderPack';
import type { BiomeType } from '../game/world';

const PARTICLE_COUNT = 135;

/**
 * Single draw-call WebGPU/WebGL2 living biome atmosphere system using billboarded SpriteNodeMaterial quads
 * (renders smooth luminous bokeh fireflies, Nether embers, sunbeam motes & End spores natively in WebGPU,
 * avoiding WebGPU's 1px hardware gl_PointSize limit):
 */
export class BiomeAtmosphereSystem {
  private readonly mesh: THREE.InstancedMesh;
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.SpriteNodeMaterial;
  private readonly pool: AtmosphereParticle[];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private readonly posAttr: THREE.InstancedBufferAttribute;
  private readonly colAttr: THREE.InstancedBufferAttribute;
  private readonly sizeAttr: THREE.InstancedBufferAttribute;
  private readonly alphaAttr: THREE.InstancedBufferAttribute;
  private readonly uScaleMult = uniform(1.0);
  private currentKind: BiomeAtmosphereKind = 'none';
  private activeCount = PARTICLE_COUNT;
  private fadedOut = false;

  constructor(scene: THREE.Scene) {
    this.pool = createAtmosphereParticlePool(PARTICLE_COUNT, 0, 26, 0);
    this.positions = new Float32Array(PARTICLE_COUNT * 3);
    this.colors = new Float32Array(PARTICLE_COUNT * 3);
    this.sizes = new Float32Array(PARTICLE_COUNT);
    this.alphas = new Float32Array(PARTICLE_COUNT);

    this.posAttr = new THREE.InstancedBufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.InstancedBufferAttribute(this.colors, 3);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.InstancedBufferAttribute(this.sizes, 1);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.InstancedBufferAttribute(this.alphas, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.geometry.setAttribute('aCenter', this.posAttr);
    this.geometry.setAttribute('aColor', this.colAttr);
    this.geometry.setAttribute('aSize', this.sizeAttr);
    this.geometry.setAttribute('aAlpha', this.alphaAttr);

    const aCenter = attribute('aCenter', 'vec3');
    const aColor = attribute('aColor', 'vec3');
    const aSize = attribute('aSize', 'float');
    const aAlpha = attribute('aAlpha', 'float');

    const dist = max(float(1.2), length(sub(aCenter, cameraPosition)));
    const nearFade = smoothstep(0.7, 2.2, dist);
    const farFade = float(1.0).sub(smoothstep(13.0, 22.0, dist));

    const centered = uv().sub(vec2(0.5, 0.5));
    const d = length(centered);
    const core = exp(d.mul(d).mul(-68.0));
    const halo = smoothstep(0.34, 0.0, d).mul(0.16);
    const mask = core.add(halo);

    this.material = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.material.positionNode = aCenter;
    this.material.scaleNode = aSize.mul(this.uScaleMult).mul(0.18);
    this.material.colorNode = aColor.mul(core.mul(0.95).add(0.45));
    this.material.opacityNode = mask.mul(aAlpha).mul(nearFade).mul(farFade);

    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, PARTICLE_COUNT);
    this.mesh.count = PARTICLE_COUNT;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    scene.add(this.mesh);
  }

  setDensityScale(scale: number): void {
    const next = Math.max(36, Math.min(PARTICLE_COUNT, Math.round(PARTICLE_COUNT * scale)));
    if (next !== this.activeCount) {
      this.activeCount = next;
      this.mesh.count = next;
    }
  }

  getActiveKind(): BiomeAtmosphereKind {
    return this.currentKind;
  }

  update(
    dt: number,
    enabled: boolean,
    dimension: DimensionId,
    biome: BiomeType,
    daylight: number,
    twilight: number,
    weatherBlend: number,
    underwater: boolean,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    _pixelRatio: number,
  ): void {
    const kind = enabled
      ? selectBiomeAtmosphere(dimension, biome, daylight, weatherBlend, underwater)
      : 'none';
    this.currentKind = kind;

    if (!enabled) {
      if (this.mesh.visible) this.mesh.visible = false;
      return;
    }
    if (kind !== 'none') {
      this.fadedOut = false;
    } else if (this.fadedOut) {
      if (this.mesh.visible) this.mesh.visible = false;
      return;
    }
    if (dt <= 0) return;

    stepAtmosphereParticles(this.pool, dt, anchorX, anchorY, anchorZ, kind, twilight);

    this.uScaleMult.value =
      kind === 'fireflies'
        ? 0.42
        : kind === 'nether_ash' || kind === 'soul_ash'
          ? 0.72
          : kind === 'end_spores'
            ? 0.78
            : kind === 'underwater_motes'
              ? 0.65
              : 0.58;

    const count = this.activeCount;
    let maxAlpha = 0;
    for (let i = 0; i < count; i++) {
      const p = this.pool[i];
      const i3 = i * 3;
      this.positions[i3] = p.x;
      this.positions[i3 + 1] = p.y;
      this.positions[i3 + 2] = p.z;
      this.colors[i3] = p.r;
      this.colors[i3 + 1] = p.g;
      this.colors[i3 + 2] = p.b;
      this.sizes[i] = p.size;
      this.alphas[i] = p.alpha;
      if (p.alpha > maxAlpha) maxAlpha = p.alpha;
    }

    if (kind === 'none' && maxAlpha < 0.005) {
      this.fadedOut = true;
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;

    this.posAttr.clearUpdateRanges();
    this.posAttr.addUpdateRange(0, count * 3);
    this.posAttr.needsUpdate = true;

    this.colAttr.clearUpdateRanges();
    this.colAttr.addUpdateRange(0, count * 3);
    this.colAttr.needsUpdate = true;

    this.sizeAttr.clearUpdateRanges();
    this.sizeAttr.addUpdateRange(0, count);
    this.sizeAttr.needsUpdate = true;

    this.alphaAttr.clearUpdateRanges();
    this.alphaAttr.addUpdateRange(0, count);
    this.alphaAttr.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.parent?.remove(this.mesh);
    this.geometry.dispose();
    this.material.dispose();
  }
}
