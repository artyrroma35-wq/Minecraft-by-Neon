import * as THREE from 'three';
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

const ATMOSPHERE_VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uPixelRatio;
  uniform float uScaleMult;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    float dist = max(1.2, -mvPos.z);
    // Soft distance fade so particles neither pop harshly far away nor block the lens
    float nearFade = smoothstep(0.7, 2.2, dist);
    float farFade = 1.0 - smoothstep(13.0, 22.0, dist);
    vAlpha *= nearFade * farFade;
    gl_PointSize = clamp((aSize * uScaleMult * uPixelRatio * 96.0) / dist, 2.0, 36.0);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ATMOSPHERE_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 centered = gl_PointCoord - 0.5;
    float d = length(centered);
    if (d > 0.5) discard;
    // Bright luminous core + soft outer bokeh halo (HDR color triggers subtle Bloom!)
    float core = exp(-d * d * 24.0);
    float halo = smoothstep(0.5, 0.0, d) * 0.48;
    float mask = core + halo;
    gl_FragColor = vec4(vColor * (0.75 + core * 0.85), mask * vAlpha);
  }
`;

/**
 * Single draw-call living biome atmosphere system:
 * - Glowing pulsing Fireflies at night in Forests / Swamps / Plains / Taiga
 * - Rising glowing Hot Ash & Embers in The Nether
 * - Golden floating Sunbeam Dust Motes in sunlit Overworld air
 * - Ethereal Violet-Cyan Void Spores in The End
 * - Shimmering aquatic motes when swimming underwater
 */
export class BiomeAtmosphereSystem {
  private readonly points: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly pool: AtmosphereParticle[];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly sizes: Float32Array;
  private readonly alphas: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;
  private currentKind: BiomeAtmosphereKind = 'none';
  private activeCount = PARTICLE_COUNT;
  private fadedOut = false;

  constructor(scene: THREE.Scene) {
    this.pool = createAtmosphereParticlePool(PARTICLE_COUNT, 0, 26, 0);
    this.positions = new Float32Array(PARTICLE_COUNT * 3);
    this.colors = new Float32Array(PARTICLE_COUNT * 3);
    this.sizes = new Float32Array(PARTICLE_COUNT);
    this.alphas = new Float32Array(PARTICLE_COUNT);

    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.colors, 3);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.sizes, 1);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(this.alphas, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('aColor', this.colAttr);
    this.geometry.setAttribute('aSize', this.sizeAttr);
    this.geometry.setAttribute('aAlpha', this.alphaAttr);
    this.geometry.setDrawRange(0, PARTICLE_COUNT);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: 1 },
        uScaleMult: { value: 1 },
      },
      vertexShader: ATMOSPHERE_VERT,
      fragmentShader: ATMOSPHERE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
  }

  setDensityScale(scale: number): void {
    const next = Math.max(36, Math.min(PARTICLE_COUNT, Math.round(PARTICLE_COUNT * scale)));
    if (next !== this.activeCount) {
      this.activeCount = next;
      this.geometry.setDrawRange(0, next);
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
    pixelRatio: number,
  ): void {
    const kind = enabled
      ? selectBiomeAtmosphere(dimension, biome, daylight, weatherBlend, underwater)
      : 'none';
    this.currentKind = kind;

    if (!enabled) {
      if (this.points.visible) this.points.visible = false;
      return;
    }
    if (kind !== 'none') {
      this.fadedOut = false;
    } else if (this.fadedOut) {
      if (this.points.visible) this.points.visible = false;
      return;
    }
    if (dt <= 0) return;

    stepAtmosphereParticles(this.pool, dt, anchorX, anchorY, anchorZ, kind, twilight);

    this.material.uniforms.uPixelRatio.value = Math.min(2, Math.max(1, pixelRatio));
    this.material.uniforms.uScaleMult.value =
      kind === 'fireflies'
        ? 1.85
        : kind === 'nether_ash'
          ? 1.25
          : kind === 'end_spores'
            ? 1.3
            : kind === 'underwater_motes'
              ? 1.12
              : 0.96;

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
      this.points.visible = false;
      return;
    }
    this.points.visible = true;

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
    this.points.parent?.remove(this.points);
    this.geometry.dispose();
    this.material.dispose();
  }
}
