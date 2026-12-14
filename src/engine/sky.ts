import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  cos,
  dot,
  exp,
  float,
  max,
  min,
  mix,
  normalLocal,
  normalize,
  positionLocal,
  pow,
  select,
  sin,
  smoothstep,
  uniform,
  vec3,
} from 'three/tsl';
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

export class SkySystem {
  readonly group = new THREE.Group();
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly cloudsGroup = new THREE.Group();
  private readonly skyDome: THREE.Mesh;
  private readonly skyDomeMat: THREE.MeshBasicNodeMaterial;
  private readonly uZenithColor = uniform(new THREE.Color('#4087f5'));
  private readonly uHorizonColor = uniform(new THREE.Color('#a6d6ff'));
  private readonly uSunGlowColor = uniform(new THREE.Color('#fff2cc'));
  private readonly uSunDir = uniform(new THREE.Vector3(0.2, 0.9, -0.2).normalize());
  private readonly uGlowStrength = uniform(0.35);
  private readonly uVibrantStrength = uniform(1.0);
  private readonly uNeoStrength = uniform(1.0);
  private readonly uNightFactor = uniform(0.0);
  private readonly uSkyTime = uniform(0.0);

  private readonly sunMesh: THREE.Mesh;
  private readonly moonMesh: THREE.Mesh;
  private readonly stars: THREE.Points;
  private readonly shootingStarPool: ShootingStar[] = createShootingStarPool(6);
  private readonly shootingStarPositions = new Float32Array(6 * 2 * 3);
  private readonly shootingStarLines: THREE.LineSegments;
  private readonly cloudsInstanced: THREE.InstancedMesh;
  private readonly cloudData: CloudInstanceData[] = [];
  private readonly cloudMat: THREE.MeshBasicNodeMaterial;
  private readonly cloudVibrantUniform = uniform(1.0);
  private readonly cloudSunColorUniform = uniform(new THREE.Color('#fff9ee'));
  private readonly cloudUnderColorUniform = uniform(new THREE.Color('#c8dcf5'));
  private readonly cloudBaseColorUniform = uniform(new THREE.Color('#ffffff'));

  private readonly fog: THREE.Fog;
  private readonly bgColor = new THREE.Color('#7db5ff');
  private shadowsEnabled: boolean;
  private readonly shadowHalfExtent = 38;
  private readonly shadowMapSize = 1536;
  private baseFogFar = 58;
  private activeCloudCount = 34;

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
  private weatherTimer = 140;
  private lastSunTargetX = NaN;
  private lastSunTargetY = NaN;
  private lastSunTargetZ = NaN;
  private lastDimension: DimensionId | null = null;

  /** 0..1 where 0.25 = noon, 0.5 = sunset, 0.75 = midnight, 0.0 = sunrise */
  timeOfDay = 0.22;
  dayCount = 1;
  cycleSeconds = 420;
  weather: WeatherType = 'clear';

  constructor(scene: THREE.Scene, enableShadows: boolean) {
    this.shadowsEnabled = enableShadows;
    scene.background = this.bgColor;
    this.fog = new THREE.Fog('#7db5ff', 38, 92);
    scene.fog = this.fog;

    // Warm directional key light (Sun/Moon) with texel-snapped GPU shadows controlled via light.shadow.autoUpdate
    this.sunLight = new THREE.DirectionalLight(0xfff5dc, 1.85);
    this.sunLight.castShadow = enableShadows;
    this.sunLight.shadow.autoUpdate = false;
    this.sunLight.shadow.needsUpdate = enableShadows;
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

    this.hemiLight = new THREE.HemisphereLight(0xbcdbff, 0x5c5346, 0.85);
    scene.add(this.hemiLight);

    // Procedural Atmospheric Gradient Sky Dome (TSL MeshBasicNodeMaterial — WebGPU + WebGL2)
    const domeGeo = new THREE.SphereGeometry(620, 24, 16);
    this.skyDomeMat = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    const dir = normalize(positionLocal);
    const up = clamp(dir.y, 0.0, 1.0);
    const horizonCurve = pow(float(1.0).sub(up), mix(2.35, 2.85, this.uVibrantStrength));
    const vibClamped = min(float(1.0), this.uVibrantStrength);
    const richZenith = mix(
      this.uZenithColor.rgb,
      this.uZenithColor.rgb.mul(vec3(0.72, 0.9, 1.18)),
      vibClamped,
    );
    const baseSky = mix(
      richZenith,
      this.uHorizonColor.mul(mix(1.0, 0.94, vibClamped)),
      horizonCurve,
    );

    const horizonBand = exp(abs(dir.y).mul(-10.5)).mul(min(float(1.15), this.uVibrantStrength));
    const warmHorizonSky = mix(
      baseSky,
      mix(this.uHorizonColor, this.uSunGlowColor, 0.24),
      horizonBand.mul(0.28),
    );

    const sunN = normalize(this.uSunDir);
    const sunAmt = max(dot(dir, sunN), 0.0);
    const broadHalo = pow(sunAmt, 6.5).mul(this.uVibrantStrength.mul(0.08).add(0.24));
    const tightHalo = pow(sunAmt, 44.0).mul(this.uVibrantStrength.mul(0.14).add(0.42));
    const sunlitSky = warmHorizonSky.add(
      this.uSunGlowColor.mul(broadHalo.add(tightHalo)).mul(this.uGlowStrength),
    );

    // Multi-layered Northern Lights Aurora Curtain at clear night/twilight
    const wave1 = sin(
      dir.x.mul(5.2).add(dir.z.mul(3.8)).add(this.uSkyTime.mul(0.16)).add(sin(dir.z.mul(7.0).sub(this.uSkyTime.mul(0.12)))),
    );
    const wave2 = sin(
      dir.x.mul(9.5).sub(dir.z.mul(6.2)).sub(this.uSkyTime.mul(0.22)).add(cos(dir.x.mul(4.5).add(this.uSkyTime.mul(0.1)))),
    );
    const ribbon = smoothstep(0.52, 0.98, wave1)
      .mul(smoothstep(0.1, 0.4, dir.y))
      .mul(smoothstep(0.86, 0.34, dir.y));
    const curtain = smoothstep(0.35, 0.96, wave1.mul(0.6).add(wave2.mul(0.4)))
      .mul(smoothstep(0.14, 0.45, dir.y))
      .mul(smoothstep(0.82, 0.38, dir.y));
    const emeraldCyan = mix(
      vec3(0.08, 0.68, 0.56),
      vec3(0.18, 0.48, 0.92),
      sin(dir.x.mul(3.0).add(this.uSkyTime.mul(0.09))).mul(0.5).add(0.5),
    );
    const violetVeil = vec3(0.46, 0.22, 0.88);
    const auroraCol = mix(
      emeraldCyan,
      violetVeil,
      smoothstep(0.35, 0.72, dir.y).mul(this.uNeoStrength.mul(0.45).add(0.4)),
    );
    const auroraActive = smoothstep(0.35, 0.55, this.uVibrantStrength).mul(
      smoothstep(0.14, 0.28, this.uNightFactor),
    );
    const auroraBoost = this.uNeoStrength.mul(0.16).add(0.14);
    const skyWithAurora = sunlitSky.add(
      auroraCol
        .mul(ribbon.add(curtain.mul(this.uNeoStrength).mul(0.7)))
        .mul(this.uNightFactor)
        .mul(min(float(1.15), this.uVibrantStrength))
        .mul(auroraBoost)
        .mul(auroraActive),
    );

    const belowHorizon = mix(
      this.uHorizonColor,
      this.uHorizonColor.mul(0.86),
      clamp(dir.y.mul(-3.0), 0.0, 1.0),
    );
    this.skyDomeMat.colorNode = select(dir.y.lessThan(0.0), belowHorizon, skyWithAurora);

    this.skyDome = new THREE.Mesh(domeGeo, this.skyDomeMat);
    this.skyDome.renderOrder = -2;
    this.group.add(this.skyDome);

    // Blocky Sun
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

    // Blocky Moon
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

    // Starfield at 520m radius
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

    // Pooled Neo Night-Sky Shooting Stars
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

    // Crisp authentic Minecraft voxel clouds (bright sunlit white tops, soft cool-blue undersides)
    this.cloudMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      opacity: 0.92,
      fog: true,
    });
    const topMask = smoothstep(-0.4, 0.5, normalLocal.y);
    const cloudGrad = mix(this.cloudUnderColorUniform, this.cloudSunColorUniform, topMask);
    this.cloudMat.colorNode = this.cloudBaseColorUniform.rgb.mul(cloudGrad);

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
    if (allowShadows) {
      this.sunLight.shadow.needsUpdate = true;
    }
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
    this.uNeoStrength.value = this.neoStrength;
    this.cloudVibrantUniform.value = Math.min(1.15, this.vibrantStrength);
  }

  getSunDirection(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(_sunDir);
  }

  getSkyColors(outZenith: THREE.Color, outHorizon: THREE.Color, outSunGlow: THREE.Color): void {
    outZenith.copy(this.uZenithColor.value);
    outHorizon.copy(this.uHorizonColor.value);
    outSunGlow.copy(this.uSunGlowColor.value);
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
        this.uZenithColor.value.setRGB(atmo.zenith.r, atmo.zenith.g, atmo.zenith.b);
        this.uHorizonColor.value.setRGB(atmo.horizon.r, atmo.horizon.g, atmo.horizon.b);
        this.uSunGlowColor.value.setRGB(atmo.sunGlow.r, atmo.sunGlow.g, atmo.sunGlow.b);
        this.uGlowStrength.value = atmo.glowStrength;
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

        this.uZenithColor.value.setRGB(0.03, 0.02, 0.07);
        this.uHorizonColor.value.setRGB(0.14, 0.07, 0.24);
        this.uSunGlowColor.value.setRGB(0.45, 0.16, 0.65);
        this.uGlowStrength.value = 0.42;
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

    const isSnowMood =
      this.weather === 'snow' || (this.weather === 'rain' && (biome === 'Snowy Peaks' || biome === 'Taiga'));
    const targetWeather = this.weather === 'clear' ? 0 : 1;
    const targetSnowMood = isSnowMood ? 1 : 0;
    this.weatherBlend += (targetWeather - this.weatherBlend) * Math.min(1, dt * 2.2);
    this.snowMoodBlend += (targetSnowMood - this.snowMoodBlend) * Math.min(1, dt * 2.4);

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

    const daylight = THREE.MathUtils.clamp((sunSin + 0.18) / 0.58, 0, 1);
    this.daylight = daylight;
    const twilight = Math.exp(-Math.pow(sunSin * 4.8, 2));
    this.twilight = twilight;

    const sunMat = this.sunMesh.material as THREE.MeshBasicMaterial;
    _tmpSunColor.copy(SUN_DISK_DAY).lerp(SUN_DISK_TWILIGHT, twilight * 0.85);
    const hdrScale = this.shaderPackEnabled ? this.sunDiskHdrScale : 1.0;
    sunMat.color.setRGB(_tmpSunColor.r * hdrScale, _tmpSunColor.g * hdrScale, _tmpSunColor.b * hdrScale);

    this.skyElapsedTime += dt;
    const atmo = computeSkyAtmosphere(sunSin, this.weatherBlend, this.snowMoodBlend);
    this.uZenithColor.value.setRGB(atmo.zenith.r, atmo.zenith.g, atmo.zenith.b);
    this.uHorizonColor.value.setRGB(atmo.horizon.r, atmo.horizon.g, atmo.horizon.b);
    this.uSunGlowColor.value.setRGB(atmo.sunGlow.r, atmo.sunGlow.g, atmo.sunGlow.b);
    _sunDir.set(sunCos * orbitR, sunSin * orbitR, -112).normalize();
    this.uSunDir.value.copy(_sunDir);
    this.uGlowStrength.value =
      atmo.glowStrength * (this.shaderPackEnabled ? 1.08 + twilight * 0.24 + this.vibrantStrength * 0.1 : 1.0);
    this.uVibrantStrength.value = this.vibrantStrength;
    this.uNightFactor.value = THREE.MathUtils.clamp(1 - daylight * 1.45, 0, 1) * (1 - this.weatherBlend);
    this.uSkyTime.value = this.skyElapsedTime;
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
      (0.36 + daylight * (0.58 + this.vibrantStrength * 0.1)) *
      (1 - this.weatherBlend * (0.16 - this.snowMoodBlend * 0.08));

    const cloudDayScale = 0.24 + daylight * 0.76;
    this.cloudSunColorUniform.value
      .copy(DAY_SUN)
      .lerp(SUNSET_SUN, twilight * 0.65)
      .multiplyScalar(cloudDayScale);
    this.cloudUnderColorUniform.value
      .setRGB(
        (0.76 + twilight * 0.16) * cloudDayScale,
        (0.84 - twilight * 0.1) * cloudDayScale,
        (0.95 - twilight * 0.16) * cloudDayScale,
      )
      .lerp(CLOUD_RAIN, this.weatherBlend * 0.6);
    _tmpWeatherCloud.copy(CLOUD_RAIN).lerp(CLOUD_SNOW, this.snowMoodBlend);
    this.cloudBaseColorUniform.value.copy(CLOUD_CLEAR).lerp(_tmpWeatherCloud, this.weatherBlend * 0.75);

    const starOpacity = underwater
      ? 0
      : THREE.MathUtils.clamp((0.25 - daylight) * 4, 0, 0.92) * (1 - this.weatherBlend);
    this.stars.visible = starOpacity > 0.01;
    if (this.stars.visible) {
      (this.stars.material as THREE.PointsMaterial).opacity = starOpacity;
    }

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
