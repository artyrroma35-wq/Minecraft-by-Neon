import * as THREE from 'three/webgpu';
import { attribute, texture, uniform, uv } from 'three/tsl';
import {
  EffectivePrecipitation,
  resolveEffectivePrecipitation,
  SurfaceHeightQuery,
  WeatherParticlePool,
  WeatherType,
} from '../game/weatherSim';
import { BiomeType } from '../game/world';

// Module-scope reusable scratch objects (zero GC in render loop)
const _dummy = new THREE.Object3D();
const _camQuat = new THREE.Quaternion();
const _spinQuat = new THREE.Quaternion();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _rainTiltQuat = new THREE.Quaternion().setFromAxisAngle(_zAxis, 0.09);
const _camPos = new THREE.Vector3();

const RAIN_DAY_COLOR = new THREE.Color('#b6dcff');
const RAIN_NIGHT_COLOR = new THREE.Color('#6b8ec2');
const SNOW_DAY_COLOR = new THREE.Color('#f7fbff');
const SNOW_NIGHT_COLOR = new THREE.Color('#b4cce8');
const SPLASH_DAY_COLOR = new THREE.Color('#cce8ff');
const SPLASH_NIGHT_COLOR = new THREE.Color('#7ca3d4');

function createRainStreakTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 16, 32);

  for (let y = 0; y < 32; y++) {
    const ny = y / 31;
    const verticalFade = Math.sin(ny * Math.PI);
    const tailBoost = ny > 0.55 ? 1.0 : 0.72 + ny * 0.5;
    for (let x = 5; x <= 10; x++) {
      const centerDist = Math.abs(x - 7.5) / 3.0;
      const core = Math.max(0, 1 - centerDist);
      const alpha = Math.min(1, verticalFade * tailBoost * (core * 0.95 + 0.1));
      if (alpha > 0.05) {
        const bright = core > 0.65 ? 255 : 215;
        ctx.fillStyle = `rgba(${bright},${Math.min(255, bright + 10)},255,${alpha.toFixed(3)})`;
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

function createSnowflakeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 16, 16);

  const pattern = [
    '.......2........',
    '......212.......',
    '..2....1....2...',
    '...22..1..22....',
    '....12.1.21.....',
    '.....11111......',
    '.2...11111...2..',
    '211111111111112.',
    '.2...11111...2..',
    '.....11111......',
    '....12.1.21.....',
    '...22..1..22....',
    '..2....1....2...',
    '......212.......',
    '.......2........',
    '................',
  ];

  for (let y = 0; y < 16; y++) {
    const row = pattern[y];
    for (let x = 0; x < 16; x++) {
      const ch = row[x];
      if (ch === '1') {
        ctx.fillStyle = 'rgba(255,255,255,0.96)';
        ctx.fillRect(x, y, 1, 1);
      } else if (ch === '2') {
        ctx.fillStyle = 'rgba(218,238,255,0.68)';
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

function createSplashTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 16, 16);

  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const dx = (x + 0.5 - 8) / 6.5;
      const dy = (y + 0.5 - 8) / 6.5;
      const d = Math.hypot(dx, dy);
      if (d < 0.92) {
        const a = Math.max(0, 1 - d) * 0.9;
        ctx.fillStyle = `rgba(225,244,255,${a.toFixed(3)})`;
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

function createWeatherNodeMaterial(
  tex: THREE.CanvasTexture,
  tintUniform: ReturnType<typeof uniform<'color'>>,
): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const texSample = texture(tex, uv());
  mat.colorNode = texSample.rgb.mul(tintUniform);
  mat.opacityNode = texSample.a.mul(attribute('aAlpha', 'float'));
  return mat;
}

/**
 * Dynamic WebGPU/WebGL2 TSL visual weather particle renderer (zero per-frame GC, max 2 active draw calls):
 *  - Rain layer: camera-facing vertical wind-tilted translucent rain streaks + ground splash droplets
 *  - Snow layer: full camera-billboarded spinning pixel-art snowflake crystals
 *  - Automatically hides all meshes when clear / underwater / desert
 */
export class WeatherSystem {
  readonly pool: WeatherParticlePool;
  private readonly scene: THREE.Scene;

  private readonly rainMesh: THREE.InstancedMesh;
  private readonly rainMat: THREE.MeshBasicNodeMaterial;
  private readonly rainTintUniform = uniform(RAIN_DAY_COLOR.clone());
  private readonly rainAlphaArray: Float32Array;
  private readonly rainAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly rainTexture: THREE.CanvasTexture;

  private readonly snowMesh: THREE.InstancedMesh;
  private readonly snowMat: THREE.MeshBasicNodeMaterial;
  private readonly snowTintUniform = uniform(SNOW_DAY_COLOR.clone());
  private readonly snowAlphaArray: Float32Array;
  private readonly snowAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly snowTexture: THREE.CanvasTexture;

  private readonly splashMesh: THREE.InstancedMesh;
  private readonly splashMat: THREE.MeshBasicNodeMaterial;
  private readonly splashTintUniform = uniform(SPLASH_DAY_COLOR.clone());
  private readonly splashAlphaArray: Float32Array;
  private readonly splashAlphaAttr: THREE.InstancedBufferAttribute;
  private readonly splashTexture: THREE.CanvasTexture;

  private activeMode: EffectivePrecipitation = 'none';
  private densityScale = 1;
  private lastDaylight = -1;

  constructor(scene: THREE.Scene, maxParticles = 900, maxSplashes = 140) {
    this.scene = scene;
    this.pool = new WeatherParticlePool(maxParticles, maxSplashes);

    // 1. Rain Streak InstancedMesh
    const rainGeo = new THREE.PlaneGeometry(0.125, 1.24);
    this.rainAlphaArray = new Float32Array(maxParticles);
    this.rainAlphaAttr = new THREE.InstancedBufferAttribute(this.rainAlphaArray, 1);
    this.rainAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    rainGeo.setAttribute('aAlpha', this.rainAlphaAttr);

    this.rainTexture = createRainStreakTexture();
    this.rainMat = createWeatherNodeMaterial(this.rainTexture, this.rainTintUniform);

    this.rainMesh = new THREE.InstancedMesh(rainGeo, this.rainMat, maxParticles);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.renderOrder = 4;
    this.rainMesh.visible = false;
    this.scene.add(this.rainMesh);

    // 2. Snowflake Crystal InstancedMesh
    const snowGeo = new THREE.PlaneGeometry(0.24, 0.24);
    this.snowAlphaArray = new Float32Array(maxParticles);
    this.snowAlphaAttr = new THREE.InstancedBufferAttribute(this.snowAlphaArray, 1);
    this.snowAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    snowGeo.setAttribute('aAlpha', this.snowAlphaAttr);

    this.snowTexture = createSnowflakeTexture();
    this.snowMat = createWeatherNodeMaterial(this.snowTexture, this.snowTintUniform);

    this.snowMesh = new THREE.InstancedMesh(snowGeo, this.snowMat, maxParticles);
    this.snowMesh.frustumCulled = false;
    this.snowMesh.renderOrder = 4;
    this.snowMesh.visible = false;
    this.scene.add(this.snowMesh);

    // 3. Rain Ground-Impact Splash Droplets InstancedMesh
    const splashGeo = new THREE.PlaneGeometry(0.18, 0.18);
    this.splashAlphaArray = new Float32Array(maxSplashes);
    this.splashAlphaAttr = new THREE.InstancedBufferAttribute(this.splashAlphaArray, 1);
    this.splashAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    splashGeo.setAttribute('aAlpha', this.splashAlphaAttr);

    this.splashTexture = createSplashTexture();
    this.splashMat = createWeatherNodeMaterial(this.splashTexture, this.splashTintUniform);

    this.splashMesh = new THREE.InstancedMesh(splashGeo, this.splashMat, maxSplashes);
    this.splashMesh.frustumCulled = false;
    this.splashMesh.renderOrder = 4;
    this.splashMesh.visible = false;
    this.scene.add(this.splashMesh);

    this.rainMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.snowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.splashMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rainMesh.count = 0;
    this.snowMesh.count = 0;
    this.splashMesh.count = 0;
  }

  setDensityScale(scale: number): void {
    this.densityScale = Math.max(0.35, Math.min(1, scale));
  }

  getActiveMode(): EffectivePrecipitation {
    return this.activeMode;
  }

  clear(): void {
    this.pool.clear();
    this.activeMode = 'none';
    this.rainMesh.count = 0;
    this.rainMesh.visible = false;
    this.snowMesh.count = 0;
    this.snowMesh.visible = false;
    this.splashMesh.count = 0;
    this.splashMesh.visible = false;
  }

  update(
    dt: number,
    weather: WeatherType,
    weatherBlend: number,
    biome: BiomeType,
    underwater: boolean,
    daylight: number,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    camera: THREE.Camera,
    getSurfaceY?: SurfaceHeightQuery,
  ): { mode: EffectivePrecipitation; visibleParticles: number; activeSplashes: number } {
    const mode = resolveEffectivePrecipitation(weather, biome, underwater);
    this.activeMode = mode;

    const counts = this.pool.step(dt, mode, weatherBlend, anchorX, anchorY, anchorZ, getSurfaceY);

    const daylightChanged = Math.abs(daylight - this.lastDaylight) > 0.005;
    if (daylightChanged) {
      this.lastDaylight = daylight;
    }

    if (mode === 'rain' && counts.visibleParticles > 0) {
      if (daylightChanged) {
        this.rainTintUniform.value.copy(RAIN_NIGHT_COLOR).lerp(RAIN_DAY_COLOR, daylight);
      }

      camera.getWorldPosition(_camPos);
      const list = this.pool.particles;
      const limit = Math.max(60, Math.floor(list.length * this.densityScale));
      let writeIdx = 0;

      for (let i = 0; i < limit; i++) {
        const p = list[i];
        if (!p.visible) continue;
        const yaw = Math.atan2(_camPos.x - p.x, _camPos.z - p.z);
        _dummy.position.set(p.x, p.y, p.z);
        _dummy.rotation.set(0, yaw, 0);
        _dummy.quaternion.multiply(_rainTiltQuat);
        _dummy.scale.set(0.85 + p.size * 0.25, 0.78 + p.size * 0.45, 1);
        _dummy.updateMatrix();
        this.rainMesh.setMatrixAt(writeIdx, _dummy.matrix);
        this.rainAlphaArray[writeIdx] = p.alpha;
        writeIdx++;
      }

      this.rainMesh.count = writeIdx;
      this.rainMesh.visible = writeIdx > 0;
      this.snowMesh.visible = false;
      if (writeIdx > 0) {
        this.rainMesh.instanceMatrix.clearUpdateRanges();
        this.rainMesh.instanceMatrix.addUpdateRange(0, writeIdx * 16);
        this.rainMesh.instanceMatrix.needsUpdate = true;
        this.rainAlphaAttr.clearUpdateRanges();
        this.rainAlphaAttr.addUpdateRange(0, writeIdx);
        this.rainAlphaAttr.needsUpdate = true;
      }
    } else if (mode === 'snow' && counts.visibleParticles > 0) {
      if (daylightChanged) {
        this.snowTintUniform.value.copy(SNOW_NIGHT_COLOR).lerp(SNOW_DAY_COLOR, daylight);
      }

      camera.getWorldQuaternion(_camQuat);
      const list = this.pool.particles;
      const limit = Math.max(60, Math.floor(list.length * this.densityScale));
      let writeIdx = 0;

      for (let i = 0; i < limit; i++) {
        const p = list[i];
        if (!p.visible) continue;
        _dummy.position.set(p.x, p.y, p.z);
        _spinQuat.setFromAxisAngle(_zAxis, p.spin);
        _dummy.quaternion.copy(_camQuat).multiply(_spinQuat);
        _dummy.scale.setScalar(p.size);
        _dummy.updateMatrix();
        this.snowMesh.setMatrixAt(writeIdx, _dummy.matrix);
        this.snowAlphaArray[writeIdx] = p.alpha;
        writeIdx++;
      }

      this.snowMesh.count = writeIdx;
      this.snowMesh.visible = writeIdx > 0;
      this.rainMesh.visible = false;
      if (writeIdx > 0) {
        this.snowMesh.instanceMatrix.clearUpdateRanges();
        this.snowMesh.instanceMatrix.addUpdateRange(0, writeIdx * 16);
        this.snowMesh.instanceMatrix.needsUpdate = true;
        this.snowAlphaAttr.clearUpdateRanges();
        this.snowAlphaAttr.addUpdateRange(0, writeIdx);
        this.snowAlphaAttr.needsUpdate = true;
      }
    } else {
      if (this.rainMesh.visible) {
        this.rainMesh.count = 0;
        this.rainMesh.visible = false;
      }
      if (this.snowMesh.visible) {
        this.snowMesh.count = 0;
        this.snowMesh.visible = false;
      }
    }

    if (counts.activeSplashes > 0) {
      if (daylightChanged) {
        this.splashTintUniform.value.copy(SPLASH_NIGHT_COLOR).lerp(SPLASH_DAY_COLOR, daylight);
      }
      camera.getWorldQuaternion(_camQuat);
      const splashes = this.pool.splashes;
      const splashAlphaScale = 0.78 * Math.max(0.25, weatherBlend);
      let writeIdx = 0;

      for (let i = 0; i < splashes.length; i++) {
        const s = splashes[i];
        if (!s.active) continue;
        const t = 1 - s.life / s.maxLife;
        _dummy.position.set(s.x, s.y, s.z);
        _dummy.quaternion.copy(_camQuat);
        _dummy.scale.setScalar(s.scale * (0.7 + t * 0.75));
        _dummy.updateMatrix();
        this.splashMesh.setMatrixAt(writeIdx, _dummy.matrix);
        this.splashAlphaArray[writeIdx] = (1 - t) * splashAlphaScale;
        writeIdx++;
      }

      this.splashMesh.count = writeIdx;
      this.splashMesh.visible = writeIdx > 0;
      if (writeIdx > 0) {
        this.splashMesh.instanceMatrix.clearUpdateRanges();
        this.splashMesh.instanceMatrix.addUpdateRange(0, writeIdx * 16);
        this.splashMesh.instanceMatrix.needsUpdate = true;
        this.splashAlphaAttr.clearUpdateRanges();
        this.splashAlphaAttr.addUpdateRange(0, writeIdx);
        this.splashAlphaAttr.needsUpdate = true;
      }
    } else if (this.splashMesh.visible) {
      this.splashMesh.count = 0;
      this.splashMesh.visible = false;
    }

    return {
      mode,
      visibleParticles: counts.visibleParticles,
      activeSplashes: counts.activeSplashes,
    };
  }

  dispose(): void {
    this.scene.remove(this.rainMesh);
    this.rainMesh.geometry.dispose();
    this.rainMat.dispose();
    this.rainTexture.dispose();

    this.scene.remove(this.snowMesh);
    this.snowMesh.geometry.dispose();
    this.snowMat.dispose();
    this.snowTexture.dispose();

    this.scene.remove(this.splashMesh);
    this.splashMesh.geometry.dispose();
    this.splashMat.dispose();
    this.splashTexture.dispose();
  }
}
