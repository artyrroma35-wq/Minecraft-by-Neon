import * as THREE from 'three';
import type { DimensionId, GraphicsPresetConfig } from '../game/dimensions';
import { computeNetherAtmosphere, computeSkyAtmosphere } from '../game/graphicsMath';
import { createShootingStarPool, type ShootingStar, stepShootingStars } from '../game/neoRemaster';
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
  uniform float uVibrantStrength;
  uniform float uNeoStrength;
  uniform float uNightFactor;
  uniform float uTime;
  varying vec3 vLocalDir;

  void main() {
    vec3 dir = normalize(vLocalDir);
    // Smooth Rayleigh vertical gradient from warm/luminous horizon up to rich deep zenith azure
    float up = clamp(dir.y, 0.0, 1.0);
    float horizonCurve = pow(1.0 - up, mix(2.35, 2.85, uVibrantStrength));
    vec3 richZenith = mix(uZenithColor, uZenithColor * vec3(0.72, 0.90, 1.18), min(1.0, uVibrantStrength));
    vec3 sky = mix(richZenith, uHorizonColor * mix(1.0, 0.94, min(1.0, uVibrantStrength)), horizonCurve);

    // Subtle atmospheric horizon warmth without pushing luminance into bloom blowout
    float horizonBand = exp(-abs(dir.y) * 10.5) * min(1.15, uVibrantStrength);
    sky = mix(sky, mix(uHorizonColor, uSunGlowColor, 0.24), horizonBand * 0.28);

    // Calibrated double-lobe Mie atmospheric forward-scatter halo around the sun disk
    vec3 sunN = normalize(uSunDir);
    float sunAmt = max(dot(dir, sunN), 0.0);
    float broadHalo = pow(sunAmt, 6.5) * (0.24 + uVibrantStrength * 0.08);
    float tightHalo = pow(sunAmt, 44.0) * (0.42 + uVibrantStrength * 0.14);
    sky += uSunGlowColor * (broadHalo + tightHalo) * uGlowStrength;

    // Multi-layered Northern Lights Aurora Curtain at clear night/twilight in Шейдеры+ & Neo 2.0
    if (uVibrantStrength > 0.4 && uNightFactor > 0.16 && dir.y > 0.10) {
      float wave1 = sin(dir.x * 5.2 + dir.z * 3.8 + uTime * 0.16 + sin(dir.z * 7.0 - uTime * 0.12));
      float wave2 = sin(dir.x * 9.5 - dir.z * 6.2 - uTime * 0.22 + cos(dir.x * 4.5 + uTime * 0.1));
      float ribbon = smoothstep(0.52, 0.98, wave1) * smoothstep(0.10, 0.40, dir.y) * smoothstep(0.86, 0.34, dir.y);
      float curtain = smoothstep(0.35, 0.96, wave1 * 0.6 + wave2 * 0.4) * smoothstep(0.14, 0.45, dir.y) * smoothstep(0.82, 0.38, dir.y);
      vec3 emeraldCyan = mix(vec3(0.08, 0.68, 0.56), vec3(0.18, 0.48, 0.92), 0.5 + 0.5 * sin(dir.x * 3.0 + uTime * 0.09));
      vec3 violetVeil = vec3(0.46, 0.22, 0.88);
      vec3 auroraCol = mix(emeraldCyan, violetVeil, smoothstep(0.35, 0.72, dir.y) * (0.4 + uNeoStrength * 0.45));
      float boost = 0.14 + uNeoStrength * 0.16;
      sky += auroraCol * (ribbon + curtain * uNeoStrength * 0.7) * uNightFactor * min(1.15, uVibrantStrength) * boost;
    }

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
  private readonly shootingStarPool: ShootingStar[] = createShootingStarPool(6);
  private readonly shootingStarPositions = new Float32Array(6 * 2 * 3);
  private readonly shootingStarLines: THREE.LineSegments;
  private readonly cloudsInstanced: THREE.InstancedMesh;
  private readonly cloudData: CloudInstanceData[] = [];
  private readonly cloudMat: THREE.MeshLambertMaterial;
  private readonly fog: THREE.Fog;
  private readonly bgColor = new THREE.Color('#7db5ff');
  private shadowsEnabled: boolean;
  private readonly shadowHalfExtent = 38;
  private readonly shadowMapSize = 1536;
  private baseFogFar = 58;
  private activeCloudCount = 34;

  // Dynamic weather atmosphere blend (exposed to WeatherSystem, ShaderPack & audio)
  weatherBlend = 0;
  snowMoodBlend = 0;
  daylight = 1;
  twilight = 0;
  private shaderPackEnabled = true;
  private vibrantStrength = 1.0;
  private neoStrength = 1.0;
  private sunDiskHdrScale = 2.6;
  private skyElapsedTime = 0;
  private cloudUploadAccum = 0;
  private readonly cloudVibrantUniform = { value: 1.0 };
  private readonly cloudSunColorUniform = { value: new THREE.Color('#fff5dc') };
  private readonly cloudUnderColorUniform = { value: new THREE.Color('#9ec4f5') };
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

    // Procedural Atmospheric Gradient Sky Dome (620m radius so 32-chunk / 512m mountains never clip!)
    const domeGeo = new THREE.SphereGeometry(620, 24, 16);
    this.skyDomeMat = new THREE.ShaderMaterial({
      vertexShader: SKY_DOME_VERT,
      fragmentShader: SKY_DOME_FRAG,
      uniforms: {
        uZenithColor: { value: new THREE.Color('#4087f5') },
        uHorizonColor: { value: new THREE.Color('#a6d6ff') },
        uSunGlowColor: { value: new THREE.Color('#fff2cc') },
        uSunDir: { value: new THREE.Vector3(0.2, 0.9, -0.2).normalize() },
        uGlowStrength: { value: 0.35 },
        uVibrantStrength: { value: 1.0 },
        uNeoStrength: { value: 1.0 },
        uNightFactor: { value: 0.0 },
        uTime: { value: 0.0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyDome = new THREE.Mesh(domeGeo, this.skyDomeMat);
    this.skyDome.renderOrder = -2;
    this.group.add(this.skyDome);

    // Blocky Sun scaled proportionally to 460m orbit (exact iconic angular size, behind 32-chunk horizon)
    const sunGeo = new THREE.PlaneGeometry(60, 60);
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

    // Blocky Moon scaled proportionally to 460m orbit
    const moonGeo = new THREE.PlaneGeometry(44, 44);
    const moonMat = new THREE.MeshBasicMaterial({
      color: 0xdbe6ff,
      fog: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.moonMesh = new THREE.Mesh(moonGeo, moonMat);
    this.moonMesh.renderOrder = -1;
    this.group.add(this.moonMesh);

    // Starfield at 520m radius (sizeAttenuation: false keeps crisp 2px stars at any render distance)
    const starCount = 260;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = 520;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = Math.abs(r * Math.cos(phi)) + 20;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 2.6,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.stars = new THREE.Points(starGeo, starMat);
    this.group.add(this.stars);

    // Pooled Neo Night-Sky Shooting Stars (1 draw call, zero GC)
    const meteorGeo = new THREE.BufferGeometry();
    meteorGeo.setAttribute('position', new THREE.BufferAttribute(this.shootingStarPositions, 3));
    const meteorMat = new THREE.LineBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.85,
      fog: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.shootingStarLines = new THREE.LineSegments(meteorGeo, meteorMat);
    this.shootingStarLines.frustumCulled = false;
    this.shootingStarLines.visible = false;
    this.group.add(this.shootingStarLines);

    // Single InstancedMesh for up to 54 multi-tier drifting blocky clouds (1 draw call!)
    // Extended with Vibrant Visuals sunlit tops & cool/golden-hour backlit undersides
    this.cloudMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
    });
    this.cloudMat.customProgramCacheKey = () => 'vibrant-volumetric-clouds-v1';
    this.cloudMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCloudVibrant = this.cloudVibrantUniform;
      shader.uniforms.uCloudSunColor = this.cloudSunColorUniform;
      shader.uniforms.uCloudUnderColor = this.cloudUnderColorUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying float vCloudNormalY;`,
        )
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
          vCloudNormalY = normal.y;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uCloudVibrant;
          uniform vec3 uCloudSunColor;
          uniform vec3 uCloudUnderColor;
          varying float vCloudNormalY;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          if (uCloudVibrant > 0.01) {
            float topMask = smoothstep(-0.35, 0.65, vCloudNormalY);
            vec3 cloudGrad = mix(uCloudUnderColor, uCloudSunColor, topMask);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * cloudGrad, uCloudVibrant * 0.85);
          }`,
        );
    };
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
    this.activeCloudCount = Math.max(0, Math.min(CLOUD_MAX, cfg.cloudCount));
    this.cloudsInstanced.count = this.activeCloudCount;
    this.cloudsGroup.visible = this.activeCloudCount > 0;
    const allowShadows = !isSoftwareGl && cfg.shadows;
    this.shadowsEnabled = allowShadows;
    this.sunLight.castShadow = allowShadows;
  }

  setFogDistance(renderChunks: number): void {
    this.baseFogFar = Math.max(48, renderChunks * 16 + 18);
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

  setShaderPackState(enabled: boolean, sunDiskHdrScale: number, vibrantStrength = 0, neoStrength = 0): void {
    this.shaderPackEnabled = enabled;
    this.sunDiskHdrScale = sunDiskHdrScale;
    this.vibrantStrength = enabled ? vibrantStrength : 0;
    this.neoStrength = enabled ? neoStrength : 0;
    this.skyDomeMat.uniforms.uNeoStrength.value = this.neoStrength;
    this.cloudVibrantUniform.value = Math.min(1.15, this.vibrantStrength);
  }

  getSunDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(_sunDir);
  }

  getSkyColors(outZenith: THREE.Color, outHorizon: THREE.Color, outSunGlow: THREE.Color): void {
    outZenith.copy(this.skyDomeMat.uniforms.uZenithColor.value as THREE.Color);
    outHorizon.copy(this.skyDomeMat.uniforms.uHorizonColor.value as THREE.Color);
    outSunGlow.copy(this.skyDomeMat.uniforms.uSunGlowColor.value as THREE.Color);
  }

  update(
    dt: number,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    underwater: boolean,
    biome: BiomeType = 'Plains',
    dimension: DimensionId = 'overworld',
    daylightCycle = true,
    weatherCycle = true,
  ): void {
    if (daylightCycle) {
      this.timeOfDay += dt / this.cycleSeconds;
      if (this.timeOfDay >= 1) {
        this.timeOfDay -= 1;
        this.dayCount++;
      }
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
        this.shootingStarLines.visible = false;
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
        this.shootingStarLines.visible = false;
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

    // Gentle natural weather cycle (Clear -> Rain/Snow -> Clear) when doWeatherCycle is enabled
    if (weatherCycle) {
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        if (this.weather === 'clear') {
          this.setWeather(biome === 'Snowy Peaks' || biome === 'Taiga' ? 'snow' : 'rain');
        } else {
          this.setWeather('clear');
        }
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

    const orbitR = 460;
    this.sunMesh.position.set(sunCos * orbitR, sunSin * orbitR, -112);
    this.sunMesh.lookAt(anchorX, anchorY, anchorZ);
    this.sunMesh.visible = this.weatherBlend < 0.7 && !underwater;

    this.moonMesh.position.set(-sunCos * orbitR, -sunSin * orbitR, 112);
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

    this.skyElapsedTime += dt;
    const atmo = computeSkyAtmosphere(sunSin, this.weatherBlend, this.snowMoodBlend);
    (this.skyDomeMat.uniforms.uZenithColor.value as THREE.Color).setRGB(atmo.zenith.r, atmo.zenith.g, atmo.zenith.b);
    (this.skyDomeMat.uniforms.uHorizonColor.value as THREE.Color).setRGB(atmo.horizon.r, atmo.horizon.g, atmo.horizon.b);
    (this.skyDomeMat.uniforms.uSunGlowColor.value as THREE.Color).setRGB(atmo.sunGlow.r, atmo.sunGlow.g, atmo.sunGlow.b);
    _sunDir.set(sunCos * orbitR, sunSin * orbitR, -112).normalize();
    (this.skyDomeMat.uniforms.uSunDir.value as THREE.Vector3).copy(_sunDir);
    this.skyDomeMat.uniforms.uGlowStrength.value =
      atmo.glowStrength * (this.shaderPackEnabled ? 1.08 + twilight * 0.24 + this.vibrantStrength * 0.10 : 1.0);
    this.skyDomeMat.uniforms.uVibrantStrength.value = this.vibrantStrength;
    this.skyDomeMat.uniforms.uNightFactor.value = THREE.MathUtils.clamp(1 - daylight * 1.45, 0, 1) * (1 - this.weatherBlend);
    this.skyDomeMat.uniforms.uTime.value = this.skyElapsedTime;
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
      this.fog.near = this.baseFogFar * (this.vibrantStrength > 0.5 ? 0.52 : 0.46) * weatherFogScale;
      this.fog.far = this.baseFogFar * (this.vibrantStrength > 0.5 ? 1.08 : 1.0) * weatherFogScale;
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
      _tmpSunColor.copy(DAY_SUN).lerp(SUNSET_SUN, twilight * (0.8 + this.vibrantStrength * 0.14));
      this.sunLight.color.copy(_tmpSunColor);
      this.sunLight.intensity = (0.48 + daylight * (1.48 + this.vibrantStrength * 0.24)) * weatherDim;
    } else {
      this.sunLight.position.set(targetX - sunCos * 65, targetY + Math.max(12, -sunSin * 65), targetZ + 22);
      this.sunLight.color.copy(MOON_LIGHT);
      this.sunLight.intensity = (0.38 + this.vibrantStrength * 0.1) * weatherDim;
    }
    this.syncSunTarget(targetX, targetY, targetZ);

    // Vibrant Visuals cool azure sky / warm meadow ground hemisphere fill
    if (this.vibrantStrength > 0.5) {
      this.hemiLight.color.setRGB(
        THREE.MathUtils.lerp(0.55, 0.72, daylight) + twilight * 0.18,
        THREE.MathUtils.lerp(0.68, 0.85, daylight) - twilight * 0.04,
        THREE.MathUtils.lerp(0.95, 1.0, daylight) - twilight * 0.12,
      );
      this.hemiLight.groundColor.setRGB(
        0.38 + twilight * 0.12,
        0.34 + daylight * 0.06,
        0.26 + (1 - daylight) * 0.08,
      );
    } else {
      this.hemiLight.color.setHex(0xbcdbff);
      this.hemiLight.groundColor.setHex(0x5c5346);
    }
    this.hemiLight.intensity =
      (0.36 + daylight * (0.58 + this.vibrantStrength * 0.1)) * (1 - this.weatherBlend * (0.16 - this.snowMoodBlend * 0.08));

    // Sunlit volumetric cloud top & underlit colors
    this.cloudSunColorUniform.value.copy(DAY_SUN).lerp(SUNSET_SUN, twilight * 0.72);
    this.cloudUnderColorUniform.value
      .setRGB(0.68 + twilight * 0.28, 0.79 - twilight * 0.12, 0.96 - twilight * 0.22)
      .lerp(CLOUD_RAIN, this.weatherBlend * 0.7);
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

    // Neo Night-Sky Shooting Stars (zero-GC pooled LineSegments)
    const nightClear = underwater ? 0 : Math.max(0, 1 - daylight * 1.45) * (1 - this.weatherBlend);
    stepShootingStars(this.shootingStarPool, dt, nightClear);
    let anyMeteor = false;
    for (let i = 0; i < this.shootingStarPool.length; i++) {
      const m = this.shootingStarPool[i];
      const off = i * 6;
      if (m.active && nightClear > 0.15) {
        anyMeteor = true;
        const speed = Math.hypot(m.vx, m.vy, m.vz) || 1;
        const tailScale = m.tailLength / speed;
        this.shootingStarPositions[off] = m.x;
        this.shootingStarPositions[off + 1] = m.y;
        this.shootingStarPositions[off + 2] = m.z;
        this.shootingStarPositions[off + 3] = m.x - m.vx * tailScale;
        this.shootingStarPositions[off + 4] = m.y - m.vy * tailScale;
        this.shootingStarPositions[off + 5] = m.z - m.vz * tailScale;
      } else {
        this.shootingStarPositions[off] = 0;
        this.shootingStarPositions[off + 1] = -9999;
        this.shootingStarPositions[off + 2] = 0;
        this.shootingStarPositions[off + 3] = 0;
        this.shootingStarPositions[off + 4] = -9999;
        this.shootingStarPositions[off + 5] = 0;
      }
    }
    this.shootingStarLines.visible = anyMeteor;
    if (anyMeteor) {
      (this.shootingStarLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.shootingStarLines.material as THREE.LineBasicMaterial).opacity = Math.min(0.9, nightClear * 0.95);
    }

    // Drift instanced clouds via 30Hz-throttled direct matrix[12] write (halves GPU uploads with zero stutter!)
    this.cloudsGroup.visible = !underwater && this.activeCloudCount > 0;
    if (this.cloudsGroup.visible && dt > 0) {
      this.cloudUploadAccum += dt;
      if (this.cloudUploadAccum >= 0.033) {
        const stepDt = this.cloudUploadAccum;
        this.cloudUploadAccum = 0;
        this.cloudsGroup.position.z = anchorZ;
        const cloudStep = stepDt * (1.1 + this.weatherBlend * (1.6 - this.snowMoodBlend * 0.5));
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
    this.shootingStarLines.geometry.dispose();
    (this.shootingStarLines.material as THREE.Material).dispose();
    this.cloudsInstanced.geometry.dispose();
    this.cloudsInstanced.dispose();
    this.cloudMat.dispose();
  }
}
