import * as THREE from 'three';
import type { DimensionId, GraphicsPresetConfig } from '../game/dimensions';
import { computeNetherAtmosphere, computeSkyAtmosphere } from '../game/graphicsMath';
import { WeatherType } from '../game/weatherSim';
import { BiomeType } from '../game/world';

export type { WeatherType };

const UNDERWATER_FOG = new THREE.Color('#1a4a7a');
const UNDERWATER_FOG_SHADERPACK = new THREE.Color('#0f5d7a');
const _tmpWeatherCloud = new THREE.Color();
const _tmpSunColor = new THREE.Color();
const _sunDir = new THREE.Vector3(0, 1, 0);
const DAY_SUN = new THREE.Color('#fff5dc');
const SUNSET_SUN = new THREE.Color('#ff8e47');
const SUN_DISK_DAY = new THREE.Color('#fff6cc');
const SUN_DISK_TWILIGHT = new THREE.Color('#ff9d42');
const MOON_LIGHT = new THREE.Color('#7ca3e8');
const NETHER_LIGHT = new THREE.Color('#ff8547');
const CLOUD_CLEAR = new THREE.Color('#ffffff');
const CLOUD_RAIN = new THREE.Color('#7d8b9c');
const CLOUD_SNOW = new THREE.Color('#d2dfec');

// Reusable scratch transforms for zero-GC InstancedMesh cloud updates
const _cloudMatrix = new THREE.Matrix4();
const _cloudPos = new THREE.Vector3();
const _cloudQuat = new THREE.Quaternion();
const _cloudScale = new THREE.Vector3();

const CLOUD_MAX = 54;

interface CloudInstanceData {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
}

const SKY_DOME_VERT = /* glsl */ `
  varying vec3 vLocalDir;
  void main() {
    vLocalDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_DOME_FRAG = /* glsl */ `
  uniform vec3 uZenithColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunGlowColor;
  uniform vec3 uSunDir;
  uniform float uGlowStrength;
  varying vec3 vLocalDir;

  void main() {
    vec3 dir = normalize(vLocalDir);
    // Smooth Rayleigh vertical gradient from horizon haze up to deep zenith blue
    float up = clamp(dir.y, 0.0, 1.0);
    float horizonCurve = pow(1.0 - up, 2.35);
    vec3 sky = mix(uZenithColor, uHorizonColor, horizonCurve);

    // Subtle Mie atmospheric scatter halo around the sun disk
    float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
    float broadHalo = pow(sunAmt, 7.0) * 0.42;
    float tightHalo = pow(sunAmt, 36.0) * 0.55;
    sky += uSunGlowColor * (broadHalo + tightHalo) * uGlowStrength;

    // Gentle band smoothing below horizon so terrain fog blends invisibly
    if (dir.y < 0.0) {
      sky = mix(uHorizonColor, uHorizonColor * 0.86, clamp(-dir.y * 3.0, 0.0, 1.0));
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

export class SkySystem {
  readonly group = new THREE.Group();
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly cloudsGroup = new THREE.Group();
  private readonly skyDome: THREE.Mesh;
  private readonly skyDomeMat: THREE.ShaderMaterial;
  private readonly sunMesh: THREE.Mesh;
  private readonly moonMesh: THREE.Mesh;
  private readonly stars: THREE.Points;
  private readonly cloudsInstanced: THREE.InstancedMesh;
  private readonly cloudData: CloudInstanceData[] = [];
  private readonly cloudMat: THREE.MeshLambertMaterial;
  private readonly fog: THREE.Fog;
  private readonly bgColor = new THREE.Color('#7db5ff');
  private shadowsEnabled: boolean;
  private readonly shadowHalfExtent = 44;
  private readonly shadowMapSize = 2048;
  private baseFogFar = 58;
  private activeCloudCount = 34;

  // Dynamic weather atmosphere blend (exposed to WeatherSystem, ShaderPack & audio)
  weatherBlend = 0;
  snowMoodBlend = 0;
  daylight = 1;
  twilight = 0;
  private shaderPackEnabled = true;
  private sunDiskHdrScale = 2.6;
  private weatherTimer = 140;
  private lastSunTargetX = NaN;
  private lastSunTargetY = NaN;
  private lastSunTargetZ = NaN;
  private lastDimension: DimensionId | null = null;

  /** 0..1 where 0.25 = noon, 0.5 = sunset, 0.75 = midnight, 0.0 = sunrise */
  timeOfDay = 0.22;
  dayCount = 1;
  cycleSeconds = 420; // 7-minute full day/night cycle
  weather: WeatherType = 'clear';

  constructor(scene: THREE.Scene, enableShadows: boolean) {
    this.shadowsEnabled = enableShadows;
    scene.background = this.bgColor;
    this.fog = new THREE.Fog('#7db5ff', 38, 92);
    scene.fog = this.fog;

    // Warm directional key light (Sun/Moon) with texel-snapped 2048x2048 GPU shadows
    this.sunLight = new THREE.DirectionalLight(0xfff5dc, 1.85);
    this.sunLight.castShadow = enableShadows;
    if (enableShadows) {
      this.sunLight.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
      this.sunLight.shadow.camera.near = 5;
      this.sunLight.shadow.camera.far = 150;
      const d = this.shadowHalfExtent;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0004;
      this.sunLight.shadow.normalBias = 0.025;
    }
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Cool sky / warm ground hemisphere fill
    this.hemiLight = new THREE.HemisphereLight(0xbcdbff, 0x5c5346, 0.85);
    scene.add(this.hemiLight);

    // Procedural Atmospheric Gradient Sky Dome (Rayleigh gradient + Mie sun halo)
    const domeGeo = new THREE.SphereGeometry(175, 24, 16);
    this.skyDomeMat = new THREE.ShaderMaterial({
      vertexShader: SKY_DOME_VERT,
      fragmentShader: SKY_DOME_FRAG,
      uniforms: {
        uZenithColor: { value: new THREE.Color('#4087f5') },
        uHorizonColor: { value: new THREE.Color('#a6d6ff') },
        uSunGlowColor: { value: new THREE.Color('#fff2cc') },
        uSunDir: { value: new THREE.Vector3(0.2, 0.9, -0.2).normalize() },
        uGlowStrength: { value: 0.35 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyDome = new THREE.Mesh(domeGeo, this.skyDomeMat);
    this.skyDome.renderOrder = -2;
    this.group.add(this.skyDome);

    // Blocky Sun (toneMapped: false allows HDR color > 1.0 to drive selective Bloom & God Rays)
    const sunGeo = new THREE.PlaneGeometry(15, 15);
    const sunMat = new THREE.MeshBasicMaterial({
      color: 0xfff5bd,
      fog: false,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    this.sunMesh = new THREE.Mesh(sunGeo, sunMat);
    this.sunMesh.renderOrder = -1;
    this.group.add(this.sunMesh);

    // Blocky Moon
    const moonGeo = new THREE.PlaneGeometry(11, 11);
    const moonMat = new THREE.MeshBasicMaterial({
      color: 0xdbe6ff,
      fog: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.moonMesh = new THREE.Mesh(moonGeo, moonMat);
    this.moonMesh.renderOrder = -1;
    this.group.add(this.moonMesh);

    // Starfield
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 135;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = Math.abs(r * Math.cos(phi)) + 6;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 1.5,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.stars = new THREE.Points(starGeo, starMat);
    this.group.add(this.stars);

    // Single InstancedMesh for up to 54 multi-tier drifting blocky clouds (1 draw call!)
    this.cloudMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
    });
    const unitCloudGeo = new THREE.BoxGeometry(1, 1, 1);
    this.cloudsInstanced = new THREE.InstancedMesh(unitCloudGeo, this.cloudMat, CLOUD_MAX);
    this.cloudsInstanced.count = this.activeCloudCount;
    this.cloudsInstanced.frustumCulled = false;
    for (let i = 0; i < CLOUD_MAX; i++) {
      const highTier = i >= 28;
      const c: CloudInstanceData = {
        x: ((i * 37) % 210) - 105,
        y: (highTier ? 66 : 56) + (i % 4) * 1.4,
        z: ((i * 53 + (highTier ? 19 : 0)) % 210) - 105,
        w: (highTier ? 14 : 9) + ((i * 7) % 14),
        h: (highTier ? 1.2 : 1.8) + (i % 2) * 0.45,
        d: (highTier ? 8 : 6) + ((i * 5) % 10),
      };
      this.cloudData.push(c);
      _cloudPos.set(c.x, c.y, c.z);
      _cloudScale.set(c.w, c.h, c.d);
      _cloudMatrix.compose(_cloudPos, _cloudQuat, _cloudScale);
      this.cloudsInstanced.setMatrixAt(i, _cloudMatrix);
    }
    this.cloudsInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cloudsInstanced.instanceMatrix.needsUpdate = true;
    this.cloudsGroup.add(this.cloudsInstanced);

    scene.add(this.cloudsGroup);
    scene.add(this.group);
  }

  setGraphicsQuality(cfg: GraphicsPresetConfig, isSoftwareGl: boolean): void {
    this.activeCloudCount = Math.max(8, Math.min(CLOUD_MAX, cfg.cloudCount));
    this.cloudsInstanced.count = this.activeCloudCount;
    const allowShadows = !isSoftwareGl && cfg.shadows;
    this.shadowsEnabled = allowShadows;
    this.sunLight.castShadow = allowShadows;
  }

  setFogDistance(renderChunks: number): void {
    this.baseFogFar = Math.max(46, renderChunks * 16 + 10);
    this.fog.near = this.baseFogFar * 0.48;
    this.fog.far = this.baseFogFar;
  }

  setWeather(next: WeatherType, immediate = false): void {
    this.weather = next;
    this.weatherTimer = next === 'clear' ? 150 + Math.random() * 110 : 90 + Math.random() * 70;
    if (immediate) {
      this.weatherBlend = next === 'clear' ? 0 : 1;
      this.snowMoodBlend = next === 'snow' ? 1 : 0;
    }
  }

  getTimeLabel(): 'Dawn' | 'Day' | 'Sunset' | 'Night' {
    const t = this.timeOfDay;
    if (t < 0.08 || t > 0.94) return 'Dawn';
    if (t < 0.44) return 'Day';
    if (t < 0.56) return 'Sunset';
    return 'Night';
  }

  isNight(): boolean {
    return this.timeOfDay > 0.54 && this.timeOfDay < 0.96;
  }

  setShaderPackState(enabled: boolean, sunDiskHdrScale: number): void {
    this.shaderPackEnabled = enabled;
    this.sunDiskHdrScale = sunDiskHdrScale;
  }

  getSunDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(_sunDir);
  }

  update(
    dt: number,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    underwater: boolean,
    biome: BiomeType = 'Plains',
    dimension: DimensionId = 'overworld',
  ): void {
    this.timeOfDay += dt / this.cycleSeconds;
    if (this.timeOfDay >= 1) {
      this.timeOfDay -= 1;
      this.dayCount++;
    }

    if (dimension === 'nether') {
      this.group.position.set(anchorX, anchorY, anchorZ);
      if (this.lastDimension !== 'nether') {
        this.lastDimension = 'nether';
        const atmo = computeNetherAtmosphere();
        this.daylight = 0.65;
        this.twilight = 0;
        this.sunMesh.visible = false;
        this.moonMesh.visible = false;
        this.cloudsGroup.visible = false;
        this.stars.visible = false;
        (this.stars.material as THREE.PointsMaterial).opacity = 0;
        (this.skyDomeMat.uniforms.uZenithColor.value as THREE.Color).setRGB(atmo.zenith.r, atmo.zenith.g, atmo.zenith.b);
        (this.skyDomeMat.uniforms.uHorizonColor.value as THREE.Color).setRGB(atmo.horizon.r, atmo.horizon.g, atmo.horizon.b);
        (this.skyDomeMat.uniforms.uSunGlowColor.value as THREE.Color).setRGB(atmo.sunGlow.r, atmo.sunGlow.g, atmo.sunGlow.b);
        this.skyDomeMat.uniforms.uGlowStrength.value = atmo.glowStrength;
        this.skyDome.visible = true;

        this.bgColor.setRGB(atmo.fog.r, atmo.fog.g, atmo.fog.b);
        this.fog.color.setRGB(atmo.fog.r, atmo.fog.g, atmo.fog.b);
        this.fog.near = 10;
        this.fog.far = Math.min(48, this.baseFogFar * 0.72);

        this.sunLight.color.copy(NETHER_LIGHT);
        this.sunLight.intensity = 1.1;
        this.hemiLight.color.setHex(0xb84a2d);
        this.hemiLight.groundColor.setHex(0x4a1912);
        this.hemiLight.intensity = 0.92;
      }
      this.sunLight.position.set(anchorX + 24, anchorY + 34, anchorZ - 18);
      this.syncSunTarget(anchorX, anchorY, anchorZ);
      return;
    }

    if (dimension === 'end') {
      this.group.position.set(anchorX, anchorY, anchorZ);
      this.stars.rotation.y += dt * 0.008;
      if (this.lastDimension !== 'end') {
        this.lastDimension = 'end';
        this.daylight = 0.72;
        this.twilight = 0;
        this.sunMesh.visible = false;
        this.moonMesh.visible = false;
        this.cloudsGroup.visible = false;
        this.stars.visible = true;
        (this.stars.material as THREE.PointsMaterial).opacity = 0.94;

        (this.skyDomeMat.uniforms.uZenithColor.value as THREE.Color).setRGB(0.03, 0.02, 0.07);
        (this.skyDomeMat.uniforms.uHorizonColor.value as THREE.Color).setRGB(0.14, 0.07, 0.24);
        (this.skyDomeMat.uniforms.uSunGlowColor.value as THREE.Color).setRGB(0.45, 0.16, 0.65);
        this.skyDomeMat.uniforms.uGlowStrength.value = 0.42;
        this.skyDome.visible = true;

        this.bgColor.setRGB(0.06, 0.03, 0.12);
        this.fog.color.setRGB(0.09, 0.05, 0.17);
        this.fog.near = 26;
        this.fog.far = Math.max(76, this.baseFogFar * 1.15);

        this.sunLight.color.setHex(0xdcc6ff);
        this.sunLight.intensity = 1.28;
        this.hemiLight.color.setHex(0x9b7bd4);
        this.hemiLight.groundColor.setHex(0x2c1f42);
        this.hemiLight.intensity = 0.95;
      }
      this.sunLight.position.set(anchorX + 26, anchorY + 42, anchorZ - 22);
      this.syncSunTarget(anchorX, anchorY, anchorZ);
      return;
    }

    if (this.lastDimension !== 'overworld') {
      this.lastDimension = 'overworld';
      this.cloudsGroup.visible = true;
      this.hemiLight.color.setHex(0xbcdbff);
      this.hemiLight.groundColor.setHex(0x5c5346);
    }

    // Gentle natural weather cycle (Clear -> Rain/Snow -> Clear)
    this.weatherTimer -= dt;
    if (this.weatherTimer <= 0) {
      if (this.weather === 'clear') {
        this.setWeather(biome === 'Snowy Peaks' || biome === 'Taiga' ? 'snow' : 'rain');
      } else {
        this.setWeather('clear');
      }
    }

    const isSnowMood = this.weather === 'snow' || (this.weather === 'rain' && (biome === 'Snowy Peaks' || biome === 'Taiga'));
    const targetWeather = this.weather === 'clear' ? 0 : 1;
    const targetSnowMood = isSnowMood ? 1 : 0;
    this.weatherBlend += (targetWeather - this.weatherBlend) * Math.min(1, dt * 2.2);
    this.snowMoodBlend += (targetSnowMood - this.snowMoodBlend) * Math.min(1, dt * 2.4);

    // Angle: 0 = sunrise (+X), 0.25 = zenith (+Y), 0.5 = sunset (-X), 0.75 = nadir (-Y)
    const angle = this.timeOfDay * Math.PI * 2;
    const sunSin = Math.sin(angle);
    const sunCos = Math.cos(angle);

    this.group.position.set(anchorX, anchorY, anchorZ);

    const orbitR = 115;
    this.sunMesh.position.set(sunCos * orbitR, sunSin * orbitR, -28);
    this.sunMesh.lookAt(anchorX, anchorY, anchorZ);
    this.sunMesh.visible = this.weatherBlend < 0.7 && !underwater;

    this.moonMesh.position.set(-sunCos * orbitR, -sunSin * orbitR, 28);
    this.moonMesh.lookAt(anchorX, anchorY, anchorZ);
    this.moonMesh.visible = this.weatherBlend < 0.7 && !underwater;

    // Atmospheric Rayleigh/Mie gradient sky dome & seamlessly synchronized fog
    const daylight = THREE.MathUtils.clamp((sunSin + 0.18) / 0.58, 0, 1);
    this.daylight = daylight;
    const twilight = Math.exp(-Math.pow(sunSin * 4.8, 2));
    this.twilight = twilight;

    // Drive HDR Sun disk luminance so UnrealBloomPass + God Rays pick it up vividly
    const sunMat = this.sunMesh.material as THREE.MeshBasicMaterial;
    _tmpSunColor.copy(SUN_DISK_DAY).lerp(SUN_DISK_TWILIGHT, twilight * 0.85);
    const hdrScale = this.shaderPackEnabled ? this.sunDiskHdrScale : 1.0;
    sunMat.color.setRGB(_tmpSunColor.r * hdrScale, _tmpSunColor.g * hdrScale, _tmpSunColor.b * hdrScale);

    const atmo = computeSkyAtmosphere(sunSin, this.weatherBlend, this.snowMoodBlend);
    (this.skyDomeMat.uniforms.uZenithColor.value as THREE.Color).setRGB(atmo.zenith.r, atmo.zenith.g, atmo.zenith.b);
    (this.skyDomeMat.uniforms.uHorizonColor.value as THREE.Color).setRGB(atmo.horizon.r, atmo.horizon.g, atmo.horizon.b);
    (this.skyDomeMat.uniforms.uSunGlowColor.value as THREE.Color).setRGB(atmo.sunGlow.r, atmo.sunGlow.g, atmo.sunGlow.b);
    _sunDir.set(sunCos * orbitR, sunSin * orbitR, -28).normalize();
    (this.skyDomeMat.uniforms.uSunDir.value as THREE.Vector3).copy(_sunDir);
    this.skyDomeMat.uniforms.uGlowStrength.value =
      atmo.glowStrength * (this.shaderPackEnabled ? 1.38 + twilight * 0.45 : 1.0);
    this.skyDome.visible = !underwater;

    if (underwater) {
      const uwFog = this.shaderPackEnabled ? UNDERWATER_FOG_SHADERPACK : UNDERWATER_FOG;
      this.bgColor.copy(uwFog);
      this.fog.color.copy(uwFog);
      this.fog.near = this.shaderPackEnabled ? 3.5 : 2;
      this.fog.far = this.shaderPackEnabled ? 27 : 20;
    } else {
      this.bgColor.setRGB(atmo.fog.r, atmo.fog.g, atmo.fog.b);
      this.fog.color.setRGB(atmo.fog.r, atmo.fog.g, atmo.fog.b);
      const weatherFogScale = 1 - this.weatherBlend * (0.24 + this.snowMoodBlend * 0.06);
      this.fog.near = this.baseFogFar * 0.46 * weatherFogScale;
      this.fog.far = this.baseFogFar * weatherFogScale;
    }

    // Directional light follows sun by day, moon by night (texel-snapped on GPU to stop shadow edge shimmer)
    let targetX = anchorX;
    let targetY = anchorY;
    let targetZ = anchorZ;
    if (this.shadowsEnabled) {
      const texelSize = (this.shadowHalfExtent * 2) / this.shadowMapSize;
      const snapStep = texelSize * 2;
      targetX = Math.round(anchorX / snapStep) * snapStep;
      targetY = Math.round(anchorY / snapStep) * snapStep;
      targetZ = Math.round(anchorZ / snapStep) * snapStep;
    }

    const weatherDim = 1 - this.weatherBlend * (0.36 - this.snowMoodBlend * 0.12);
    if (sunSin >= -0.05) {
      this.sunLight.position.set(targetX + sunCos * 65, targetY + Math.max(12, sunSin * 65), targetZ - 22);
      _tmpSunColor.copy(DAY_SUN).lerp(SUNSET_SUN, twilight * 0.8);
      this.sunLight.color.copy(_tmpSunColor);
      this.sunLight.intensity = (0.45 + daylight * 1.48) * weatherDim;
    } else {
      this.sunLight.position.set(targetX - sunCos * 65, targetY + Math.max(12, -sunSin * 65), targetZ + 22);
      this.sunLight.color.copy(MOON_LIGHT);
      this.sunLight.intensity = 0.38 * weatherDim;
    }
    this.syncSunTarget(targetX, targetY, targetZ);

    this.hemiLight.intensity = (0.36 + daylight * 0.58) * (1 - this.weatherBlend * (0.16 - this.snowMoodBlend * 0.08));
    _tmpWeatherCloud.copy(CLOUD_RAIN).lerp(CLOUD_SNOW, this.snowMoodBlend);
    this.cloudMat.color.copy(CLOUD_CLEAR).lerp(_tmpWeatherCloud, this.weatherBlend * 0.85);

    // Stars visible at night when sky is clear (toggle visibility to skip Points draw call by day!)
    const starOpacity = underwater
      ? 0
      : THREE.MathUtils.clamp((0.25 - daylight) * 4, 0, 0.92) * (1 - this.weatherBlend);
    this.stars.visible = starOpacity > 0.01;
    if (this.stars.visible) {
      (this.stars.material as THREE.PointsMaterial).opacity = starOpacity;
    }

    // Drift instanced clouds via direct matrix[12] translation write (zero Matrix4.compose overhead!)
    this.cloudsGroup.visible = !underwater;
    if (this.cloudsGroup.visible && dt > 0) {
      this.cloudsGroup.position.z = anchorZ;
      const cloudStep = dt * (1.1 + this.weatherBlend * (1.6 - this.snowMoodBlend * 0.5));
      const matArr = this.cloudsInstanced.instanceMatrix.array as Float32Array;
      const count = this.activeCloudCount;
      for (let i = 0; i < count; i++) {
        const c = this.cloudData[i];
        c.x += cloudStep;
        const rel = c.x - anchorX;
        if (rel > 110) {
          c.x -= 220;
        } else if (rel < -110) {
          c.x += 220;
        }
        matArr[(i << 4) + 12] = c.x;
      }
      this.cloudsInstanced.instanceMatrix.clearUpdateRanges();
      this.cloudsInstanced.instanceMatrix.addUpdateRange(0, count * 16);
      this.cloudsInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  private syncSunTarget(tx: number, ty: number, tz: number): void {
    if (tx === this.lastSunTargetX && ty === this.lastSunTargetY && tz === this.lastSunTargetZ) return;
    this.lastSunTargetX = tx;
    this.lastSunTargetY = ty;
    this.lastSunTargetZ = tz;
    this.sunLight.target.position.set(tx, ty, tz);
    this.sunLight.target.updateMatrixWorld();
  }

  dispose(): void {
    this.skyDome.geometry.dispose();
    this.skyDomeMat.dispose();
    this.sunMesh.geometry.dispose();
    (this.sunMesh.material as THREE.Material).dispose();
    this.moonMesh.geometry.dispose();
    (this.moonMesh.material as THREE.Material).dispose();
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    this.cloudsInstanced.geometry.dispose();
    this.cloudsInstanced.dispose();
    this.cloudMat.dispose();
  }
}
