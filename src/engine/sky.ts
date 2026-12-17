import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  fract,
  length,
  max,
  min,
  mix,
  normalLocal,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  select,
  sin,
  smoothstep,
  sub,
  uniform,
  vec3,
} from 'three/tsl';
import { computeHonestFogRange } from '../game/chunkStreaming';
import type { DimensionId, GraphicsPresetConfig } from '../game/dimensions';
import { computeNetherAtmosphere, computeSkyAtmosphere } from '../game/graphicsMath';
import { WeatherType } from '../game/weatherSim';
import { BiomeType } from '../game/world';

export type { WeatherType };

const UNDERWATER_FOG = new THREE.Color('#134663');
const UNDERWATER_FOG_SHADERPACK = new THREE.Color('#104c68');
const _tmpWeatherCloud = new THREE.Color();
const _tmpSunColor = new THREE.Color();
const _tmpTargetFog = new THREE.Color();
const _tmpTargetZenith = new THREE.Color();
const _tmpTargetHorizon = new THREE.Color();
const _tmpTargetGlow = new THREE.Color();
const _sunDir = new THREE.Vector3(0, 1, 0);

// Authentic Vibrant Visuals / Modern Minecraft Sun, Moon & Cloud Palettes (#003, #014, #064, #094, #095, #100)
const DAY_SUN = new THREE.Color('#ffe9c4');
const SUNSET_SUN = new THREE.Color('#ff9a46');
const SUN_DISK_DAY = new THREE.Color('#fff7d0');
const SUN_DISK_TWILIGHT = new THREE.Color('#ffd046');
const MOON_LIGHT = new THREE.Color('#6b8ec4');
const NETHER_LIGHT = new THREE.Color('#ff8547');
const SOUL_VALLEY_LIGHT = new THREE.Color('#7ce3ec');
const CLOUD_CLEAR = new THREE.Color('#fdfdfe');
const CLOUD_RAIN = new THREE.Color('#636574');
const CLOUD_SNOW = new THREE.Color('#b8c3d4');
const CLOUD_DRY_RAIN_UNDER = new THREE.Color('#c4a888');
const CLOUD_SUNSET_RIM = new THREE.Color('#f4ae78');
const CLOUD_DAWN_UNDER = new THREE.Color('#575e8a');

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

/**
 * Generates an authentic 16x16 pixelated Minecraft cratered Full Moon texture.
 */
function createPixelMoonTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#dfe8f8';
  ctx.fillRect(0, 0, 16, 16);

  // Outer 1px cool soft rim
  ctx.fillStyle = '#c5d3eb';
  ctx.fillRect(0, 0, 16, 1);
  ctx.fillRect(0, 15, 16, 1);
  ctx.fillRect(0, 0, 1, 16);
  ctx.fillRect(15, 0, 1, 16);

  // Classic Minecraft lunar maria (subtle slate-blue crater patches)
  const craters: Array<[number, number, number, number, string]> = [
    [2, 2, 4, 3, '#b8c5dc'],
    [3, 3, 2, 2, '#9faec8'],
    [9, 2, 5, 4, '#c2cfe5'],
    [10, 3, 3, 2, '#a7b6d0'],
    [4, 7, 5, 4, '#b4c2da'],
    [5, 8, 3, 2, '#97a7c2'],
    [11, 8, 3, 4, '#bcc9df'],
    [2, 11, 3, 3, '#c5d2e7'],
    [8, 12, 4, 2, '#aebcd4'],
    // Bright lunar highland highlights
    [6, 2, 2, 2, '#f2f7ff'],
    [2, 6, 2, 2, '#eef4ff'],
    [12, 6, 2, 2, '#f4f8ff'],
    [7, 10, 2, 2, '#eff5ff'],
  ];
  for (const [x, y, w, h, col] of craters) {
    ctx.fillStyle = col;
    ctx.fillRect(x, y, w, h);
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
 * Generates an authentic Minecraft square Sun texture (bright white-cream core + soft golden 16x16 rim).
 */
function createPixelSunTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffe27a';
  ctx.fillRect(0, 0, 16, 16);
  ctx.fillStyle = '#fff2b0';
  ctx.fillRect(1, 1, 14, 14);
  ctx.fillStyle = '#fffbe0';
  ctx.fillRect(2, 2, 12, 12);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(4, 4, 8, 8);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export class SkySystem {
  readonly group = new THREE.Group();
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly cloudsGroup = new THREE.Group();
  private readonly skyDome: THREE.Mesh;
  private readonly skyDomeMat: THREE.MeshBasicNodeMaterial;
  private readonly uZenithColor = uniform(new THREE.Color('#4d7ad6'));
  private readonly uHorizonColor = uniform(new THREE.Color('#b6d6fc'));
  private readonly uSunGlowColor = uniform(new THREE.Color('#fff7d0'));
  private readonly uSunDir = uniform(new THREE.Vector3(0.2, 0.9, -0.2).normalize());
  private readonly uGlowStrength = uniform(0.35);
  private readonly uVibrantStrength = uniform(1.0);
  private readonly uNightFactor = uniform(0.0);
  private readonly uTwilightFactor = uniform(0.0);

  private readonly sunMesh: THREE.Mesh;
  private readonly sunHaloMesh: THREE.Mesh;
  private readonly sunTexture: THREE.CanvasTexture;
  private readonly moonMesh: THREE.Mesh;
  private readonly moonTexture: THREE.CanvasTexture;
  private readonly stars: THREE.Points;
  private readonly cloudsInstanced: THREE.InstancedMesh;
  private readonly cloudData: CloudInstanceData[] = [];
  private readonly cloudMat: THREE.MeshBasicNodeMaterial;
  private readonly cloudTopColorUniform = uniform(new THREE.Color('#ffffff'));
  private readonly cloudSideColorUniform = uniform(new THREE.Color('#e8effa'));
  private readonly cloudUnderColorUniform = uniform(new THREE.Color('#b8cae0'));
  private readonly cloudSunRimColorUniform = uniform(new THREE.Color('#fff4d8'));
  private readonly cloudFogColorUniform = uniform(new THREE.Color('#b6d6fc'));
  private readonly cloudSunDirUniform = uniform(new THREE.Vector3(0.2, 0.9, -0.2).normalize());
  private readonly cloudRimStrengthUniform = uniform(0.25);

  private readonly fog: THREE.Fog;
  private readonly bgColor = new THREE.Color('#7db5ff');
  private shadowsEnabled: boolean;
  private readonly shadowHalfExtent = 38;
  private readonly shadowMapSize = 1536;
  private baseFogNear = 36;
  private baseFogFar = 58;
  private fogHasLodRings = false;
  private activeCloudCount = 34;

  weatherBlend = 0;
  snowMoodBlend = 0;
  dryRainBlend = 0;
  daylight = 1;
  twilight = 0;
  private shaderPackEnabled = true;
  private vibrantStrength = 1.0;
  private sunDiskHdrScale = 2.6;
  private cloudUploadAccum = 0;
  private weatherTimer = 140;
  private lastSunTargetX = NaN;
  private lastSunTargetY = NaN;
  private lastSunTargetZ = NaN;
  private lastDimension: DimensionId | null = null;
  private netherSoulBlend = 0;

  /** 0..1 where 0.25 = noon, 0.5 = sunset, 0.75 = midnight, 0.0 = sunrise */
  timeOfDay = 0.22;
  dayCount = 1;
  cycleSeconds = 420;
  weather: WeatherType = 'clear';

  constructor(scene: THREE.Scene, enableShadows: boolean) {
    this.shadowsEnabled = enableShadows;
    scene.background = this.bgColor;
    this.fog = new THREE.Fog('#9ac5fa', 38, 92);
    scene.fog = this.fog;

    // Warm directional key light (Sun/Moon) with texel-snapped GPU shadows controlled via light.shadow.autoUpdate
    this.sunLight = new THREE.DirectionalLight(0xffe9c4, 1.9);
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
      this.sunLight.shadow.bias = -0.00035;
      this.sunLight.shadow.normalBias = 0.022;
    }
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // Cool blue sky hemisphere fill vs warm bounced earth ground fill (#014, #064)
    this.hemiLight = new THREE.HemisphereLight(0x7ca6dc, 0x5c5144, 0.85);
    scene.add(this.hemiLight);

    // Physically Grounded Rayleigh + Henyey-Greenstein Mie Sky Dome with 8-bit Anti-Banding Dithering
    const domeGeo = new THREE.SphereGeometry(620, 28, 20);
    this.skyDomeMat = new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });

    const dir = normalize(positionLocal);
    const up = clamp(dir.y, 0.0, 1.0);
    // Crisp Rayleigh dome curve during day/sunset (rich blue zenith) and steep horizon falloff at night (#097)
    const horizonExp = mix(float(3.35), float(4.8), this.uNightFactor);
    const horizonCurve = pow(float(1.0).sub(up), horizonExp);
    const baseSky = mix(this.uZenithColor.rgb, this.uHorizonColor.rgb, horizonCurve);

    // Warm sunset / dawn atmospheric horizon scattering band (#011, #014, #094)
    const sunN = normalize(this.uSunDir);
    const cosTheta = dot(dir, sunN);
    const sunAmt = max(cosTheta, 0.0);
    const horizonBand = exp(abs(dir.y).mul(-9.5));
    const twilightBand = mix(
      baseSky,
      mix(this.uHorizonColor.rgb, this.uSunGlowColor.rgb, 0.42),
      horizonBand.mul(this.uTwilightFactor.mul(0.55).add(0.14)),
    );

    // Henyey-Greenstein Mie forward scattering (g = 0.66) + crisp inner solar aureole
    const g = float(0.66);
    const g2 = float(0.4356);
    const hgDenom = pow(max(float(0.08), float(1.0).add(g2).sub(g.mul(2.0).mul(cosTheta))), 1.5);
    const miePhase = clamp(float(1.0).sub(g2).div(hgDenom).mul(0.14), 0.0, 1.6);
    const tightAureole = pow(sunAmt, 36.0).mul(0.55);
    const sunlitSky = twilightBand.add(
      this.uSunGlowColor.rgb.mul(miePhase.add(tightAureole)).mul(this.uGlowStrength),
    );

    // Below-horizon seamless blend
    const belowHorizon = mix(
      this.uHorizonColor.rgb,
      this.uHorizonColor.rgb.mul(0.78),
      clamp(dir.y.mul(-3.2), 0.0, 1.0),
    );
    const rawSky = select(dir.y.lessThan(0.0), belowHorizon, sunlitSky);

    // Mandatory 8-bit triangular dithering (±0.5/255) eliminates night sky banding (#097, #099)
    const ditherSeed1 = fract(sin(dot(dir.xy.mul(913.7).add(dir.z.mul(419.3)), vec3(12.9898, 78.233, 37.719).xy)).mul(43758.5453));
    const ditherSeed2 = fract(sin(dot(dir.yz.mul(731.1).add(dir.x.mul(521.7)), vec3(39.346, 11.135, 83.155).xy)).mul(28461.7321));
    const triDither = ditherSeed1.sub(ditherSeed2).mul(1.0 / 255.0);
    this.skyDomeMat.colorNode = max(rawSky.add(vec3(triDither)), vec3(0.0));

    this.skyDome = new THREE.Mesh(domeGeo, this.skyDomeMat);
    this.skyDome.renderOrder = -2;
    this.group.add(this.skyDome);

    // Authentic Minecraft Square Sun + Soft Concentric Atmospheric Corona
    this.sunTexture = createPixelSunTexture();
    const sunGeo = new THREE.PlaneGeometry(54, 54);
    const sunMat = new THREE.MeshBasicMaterial({
      map: this.sunTexture,
      color: 0xfff7d0,
      fog: false,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    this.sunMesh = new THREE.Mesh(sunGeo, sunMat);
    this.sunMesh.renderOrder = -1;
    this.group.add(this.sunMesh);

    const haloGeo = new THREE.PlaneGeometry(118, 118);
    const haloMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      fog: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const haloDist = length(positionLocal.xy.div(59.0));
    const haloFalloff = exp(haloDist.mul(haloDist).mul(-4.8)).mul(smoothstep(1.0, 0.15, haloDist));
    haloMat.colorNode = this.uSunGlowColor.rgb.mul(0.42);
    haloMat.opacityNode = haloFalloff.mul(this.uGlowStrength.mul(0.85));
    this.sunHaloMesh = new THREE.Mesh(haloGeo, haloMat);
    this.sunHaloMesh.renderOrder = -1;
    this.group.add(this.sunHaloMesh);

    // Authentic Cratered Pixel-Art Blocky Moon
    this.moonTexture = createPixelMoonTexture();
    const moonGeo = new THREE.PlaneGeometry(42, 42);
    const moonMat = new THREE.MeshBasicMaterial({
      map: this.moonTexture,
      color: 0xe6eeff,
      fog: false,
      depthWrite: false,
      depthTest: false,
      side: THREE.DoubleSide,
    });
    this.moonMesh = new THREE.Mesh(moonGeo, moonMat);
    this.moonMesh.renderOrder = -1;
    this.group.add(this.moonMesh);

    // Crisp Authentic Minecraft Night Starfield (420 square pixel stars at 520m radius)
    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random()); // upper hemisphere only
      const r = 520;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi) + 16;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const bright = 0.52 + Math.random() * 0.48;
      // Subtle realistic starlight tint (cool white / faint blue-white / warm pale gold)
      const tint = Math.random();
      starCol[i * 3] = bright * (tint > 0.8 ? 1.0 : 0.88);
      starCol[i * 3 + 1] = bright * 0.94;
      starCol[i * 3 + 2] = bright * (tint < 0.3 ? 1.0 : 0.95);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    const starMat = new THREE.PointsMaterial({
      vertexColors: true,
      size: 2.1,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
      depthTest: false,
    });
    this.stars = new THREE.Points(starGeo, starMat);
    this.stars.renderOrder = -1;
    this.group.add(this.stars);

    // Directional-Lit 3D Blocky Minecraft Clouds (4-block extruded slabs, sunset sunlit rims, smooth horizon fade)
    this.cloudMat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: true,
      fog: false,
    });
    const topW = smoothstep(0.25, 0.75, normalLocal.y);
    const bottomW = smoothstep(-0.25, -0.75, normalLocal.y);
    const baseFaceCol = mix(
      mix(this.cloudSideColorUniform.rgb, this.cloudTopColorUniform.rgb, topW),
      this.cloudUnderColorUniform.rgb,
      bottomW,
    );
    const sunRimAmt = max(dot(normalLocal, normalize(this.cloudSunDirUniform)), 0.0).mul(this.cloudRimStrengthUniform);
    const litCloud = mix(baseFaceCol, this.cloudSunRimColorUniform.rgb, clamp(sunRimAmt, 0.0, 0.72));
    const cloudCamDelta = sub(positionWorld.xz, cameraPosition.xz);
    const cloudHorizDist = length(cloudCamDelta);
    const cloudFogMix = smoothstep(68.0, 148.0, cloudHorizDist);
    const cloudAlphaFade = float(1.0).sub(smoothstep(96.0, 152.0, cloudHorizDist));
    this.cloudMat.colorNode = mix(litCloud, this.cloudFogColorUniform.rgb, cloudFogMix.mul(0.82));
    this.cloudMat.opacityNode = float(0.92).mul(cloudAlphaFade);

    const unitCloudGeo = new THREE.BoxGeometry(1, 1, 1);
    this.cloudsInstanced = new THREE.InstancedMesh(unitCloudGeo, this.cloudMat, CLOUD_MAX);
    this.cloudsInstanced.count = this.activeCloudCount;
    this.cloudsInstanced.frustumCulled = false;
    for (let i = 0; i < CLOUD_MAX; i++) {
      const highTier = i >= 30;
      const c: CloudInstanceData = {
        x: ((i * 41) % 240) - 120,
        y: (highTier ? 68 : 58) + (i % 3) * 1.2,
        z: ((i * 59 + (highTier ? 23 : 0)) % 240) - 120,
        w: (highTier ? 16 : 11) + ((i * 7) % 16),
        h: highTier ? 2.2 : 3.2,
        d: (highTier ? 10 : 7) + ((i * 5) % 12),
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

  setFogDistance(renderChunks: number, nearDetailRadius = renderChunks, hasLodRings = false): void {
    const range = computeHonestFogRange(renderChunks, nearDetailRadius, hasLodRings);
    this.baseFogNear = range.near;
    this.baseFogFar = range.far;
    this.fogHasLodRings = hasLodRings;
    this.fog.near = this.baseFogNear;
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

  setShaderPackState(enabled: boolean, sunDiskHdrScale: number, vibrantStrength = 0, _neoStrength = 0): void {
    this.shaderPackEnabled = enabled;
    this.sunDiskHdrScale = sunDiskHdrScale;
    this.vibrantStrength = enabled ? vibrantStrength : 0;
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
      const targetSoul = biome === 'Soul Valley' ? 1 : 0;
      const justEntered = this.lastDimension !== 'nether';
      if (justEntered) {
        this.lastDimension = 'nether';
        this.netherSoulBlend = targetSoul;
        this.daylight = 0.65;
        this.twilight = 0;
        this.sunMesh.visible = false;
        this.sunHaloMesh.visible = false;
        this.moonMesh.visible = false;
        this.cloudsGroup.visible = false;
        this.stars.visible = false;
        (this.stars.material as THREE.PointsMaterial).opacity = 0;
        this.skyDome.visible = true;
      } else {
        this.netherSoulBlend += (targetSoul - this.netherSoulBlend) * Math.min(1, dt * 2.2);
      }

      // Dynamically transition between Soul Sand Valley (#1E4B4B cyan fog) and Nether Wastes (#4A090F crimson)
      const wastes = computeNetherAtmosphere('Nether Wastes');
      const soul = computeNetherAtmosphere('Soul Valley');
      const sb = this.netherSoulBlend;
      _tmpTargetZenith.setRGB(wastes.zenith.r, wastes.zenith.g, wastes.zenith.b).lerp(
        _tmpTargetHorizon.setRGB(soul.zenith.r, soul.zenith.g, soul.zenith.b),
        sb,
      );
      this.uZenithColor.value.copy(_tmpTargetZenith);
      _tmpTargetHorizon.setRGB(wastes.horizon.r, wastes.horizon.g, wastes.horizon.b).lerp(
        _tmpTargetGlow.setRGB(soul.horizon.r, soul.horizon.g, soul.horizon.b),
        sb,
      );
      this.uHorizonColor.value.copy(_tmpTargetHorizon);
      _tmpTargetGlow.setRGB(wastes.sunGlow.r, wastes.sunGlow.g, wastes.sunGlow.b).lerp(
        _tmpTargetFog.setRGB(soul.sunGlow.r, soul.sunGlow.g, soul.sunGlow.b),
        sb,
      );
      this.uSunGlowColor.value.copy(_tmpTargetGlow);
      this.uGlowStrength.value = wastes.glowStrength + (soul.glowStrength - wastes.glowStrength) * sb;
      this.uNightFactor.value = 0;
      this.uTwilightFactor.value = 0;

      _tmpTargetFog.setRGB(
        wastes.fog.r + (soul.fog.r - wastes.fog.r) * sb,
        wastes.fog.g + (soul.fog.g - wastes.fog.g) * sb,
        wastes.fog.b + (soul.fog.b - wastes.fog.b) * sb,
      );
      this.bgColor.copy(_tmpTargetFog);
      this.fog.color.copy(_tmpTargetFog);
      this.fog.near = 10;
      this.fog.far = Math.min(48, this.baseFogFar * 0.72);

      this.sunLight.color.copy(NETHER_LIGHT).lerp(SOUL_VALLEY_LIGHT, sb);
      this.sunLight.intensity = 1.08;
      this.hemiLight.color.setHex(0xb84a2d).lerp(SOUL_VALLEY_LIGHT, sb * 0.85);
      this.hemiLight.groundColor.setHex(0x4a1912).lerp(new THREE.Color(0x16363a), sb);
      this.hemiLight.intensity = 0.92;
      this.sunLight.position.set(anchorX + 24, anchorY + 34, anchorZ - 18);
      this.syncSunTarget(anchorX, anchorY, anchorZ);
      return;
    }

    if (dimension === 'end') {
      this.group.position.set(anchorX, anchorY, anchorZ);
      this.stars.rotation.y += dt * 0.006;
      if (this.lastDimension !== 'end') {
        this.lastDimension = 'end';
        this.daylight = 0.72;
        this.twilight = 0;
        this.sunMesh.visible = false;
        this.sunHaloMesh.visible = false;
        this.moonMesh.visible = false;
        this.cloudsGroup.visible = false;
        this.stars.visible = true;
        (this.stars.material as THREE.PointsMaterial).opacity = 0.88;

        this.uZenithColor.value.setRGB(0.024, 0.018, 0.052);
        this.uHorizonColor.value.setRGB(0.11, 0.06, 0.19);
        this.uSunGlowColor.value.setRGB(0.38, 0.16, 0.56);
        this.uGlowStrength.value = 0.34;
        this.uNightFactor.value = 0.6;
        this.uTwilightFactor.value = 0;
        this.skyDome.visible = true;

        this.bgColor.setRGB(0.048, 0.028, 0.095);
        this.fog.color.setRGB(0.075, 0.045, 0.145);
        this.fog.near = 26;
        this.fog.far = Math.max(76, this.baseFogFar * 1.15);

        this.sunLight.color.setHex(0xd8c6f8);
        this.sunLight.intensity = 1.24;
        this.hemiLight.color.setHex(0x8e72c4);
        this.hemiLight.groundColor.setHex(0x281d3c);
        this.hemiLight.intensity = 0.92;
      }
      this.sunLight.position.set(anchorX + 26, anchorY + 42, anchorZ - 22);
      this.syncSunTarget(anchorX, anchorY, anchorZ);
      return;
    }

    if (this.lastDimension !== 'overworld') {
      this.lastDimension = 'overworld';
      this.cloudsGroup.visible = this.activeCloudCount > 0;
      this.hemiLight.color.setHex(0x7ca6dc);
      this.hemiLight.groundColor.setHex(0x5c5144);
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
    // Arid Dry Rain (#100): global rain in Desert shifts atmosphere to dusty teal/peach without local drops
    const isDryRain = this.weather === 'rain' && biome === 'Desert';
    const targetWeather = this.weather === 'clear' ? 0 : 1;
    const targetSnowMood = isSnowMood ? 1 : 0;
    const targetDryRain = isDryRain ? 1 : 0;
    this.weatherBlend += (targetWeather - this.weatherBlend) * Math.min(1, dt * 2.2);
    this.snowMoodBlend += (targetSnowMood - this.snowMoodBlend) * Math.min(1, dt * 2.4);
    this.dryRainBlend += (targetDryRain - this.dryRainBlend) * Math.min(1, dt * 2.4);

    const angle = this.timeOfDay * Math.PI * 2;
    const sunSin = Math.sin(angle);
    const sunCos = Math.cos(angle);

    this.group.position.set(anchorX, anchorY, anchorZ);

    const orbitR = 460;
    this.sunMesh.position.set(sunCos * orbitR, sunSin * orbitR, -112);
    this.sunMesh.lookAt(anchorX, anchorY, anchorZ);
    const sunVisible = this.weatherBlend < 0.72 && !underwater && sunSin > -0.14;
    this.sunMesh.visible = sunVisible;

    this.sunHaloMesh.position.set(sunCos * (orbitR + 6), sunSin * (orbitR + 6), -114);
    this.sunHaloMesh.lookAt(anchorX, anchorY, anchorZ);
    this.sunHaloMesh.visible = sunVisible && this.shaderPackEnabled;

    this.moonMesh.position.set(-sunCos * orbitR, -sunSin * orbitR, 112);
    this.moonMesh.lookAt(anchorX, anchorY, anchorZ);
    this.moonMesh.visible = this.weatherBlend < 0.72 && !underwater && sunSin < 0.14;

    const daylight = THREE.MathUtils.clamp((sunSin + 0.18) / 0.58, 0, 1);
    this.daylight = daylight;
    const twilight = Math.exp(-Math.pow((sunSin - 0.04) * 3.4, 2));
    this.twilight = twilight;

    const sunMat = this.sunMesh.material as THREE.MeshBasicMaterial;
    _tmpSunColor.copy(SUN_DISK_DAY).lerp(SUN_DISK_TWILIGHT, twilight * 0.85);
    const hdrScale = this.shaderPackEnabled ? this.sunDiskHdrScale : 1.0;
    sunMat.color.setRGB(_tmpSunColor.r * hdrScale, _tmpSunColor.g * hdrScale, _tmpSunColor.b * hdrScale);

    const atmo = computeSkyAtmosphere(sunSin, this.weatherBlend, this.snowMoodBlend, this.dryRainBlend);
    this.uZenithColor.value.setRGB(atmo.zenith.r, atmo.zenith.g, atmo.zenith.b);
    this.uHorizonColor.value.setRGB(atmo.horizon.r, atmo.horizon.g, atmo.horizon.b);
    this.uSunGlowColor.value.setRGB(atmo.sunGlow.r, atmo.sunGlow.g, atmo.sunGlow.b);
    _sunDir.set(sunCos * orbitR, sunSin * orbitR, -112).normalize();
    this.uSunDir.value.copy(_sunDir);
    this.uGlowStrength.value =
      atmo.glowStrength * (this.shaderPackEnabled ? 1.08 + twilight * 0.24 + this.vibrantStrength * 0.08 : 1.0);
    this.uVibrantStrength.value = this.vibrantStrength;
    const nightAmt = THREE.MathUtils.clamp(1 - daylight * 1.45, 0, 1);
    this.uNightFactor.value = nightAmt * (1 - this.weatherBlend * 0.5);
    this.uTwilightFactor.value = twilight * (1 - this.weatherBlend * 0.75);
    this.skyDome.visible = !underwater;

    if (underwater) {
      const uwFog = this.shaderPackEnabled ? UNDERWATER_FOG_SHADERPACK : UNDERWATER_FOG;
      this.bgColor.copy(uwFog);
      this.fog.color.copy(uwFog);
      this.fog.near = this.shaderPackEnabled ? 4.0 : 2.5;
      this.fog.far = this.shaderPackEnabled ? 30 : 22;
    } else {
      this.bgColor.setRGB(atmo.fog.r, atmo.fog.g, atmo.fog.b);
      this.fog.color.setRGB(atmo.fog.r, atmo.fog.g, atmo.fog.b);
      const weatherFogScale = 1 - this.weatherBlend * (0.28 + this.snowMoodBlend * 0.14 - this.dryRainBlend * 0.1);
      // When pure honest chunks are active (no far LOD), never push fog.far past the loaded chunk edge
      const vibrantFarScale = this.fogHasLodRings && this.vibrantStrength > 0.5 ? 1.06 : 1.0;
      const vibrantNearScale = this.vibrantStrength > 0.5 ? 1.04 : 0.96;
      this.fog.near = this.baseFogNear * vibrantNearScale * weatherFogScale;
      this.fog.far = this.baseFogFar * vibrantFarScale * weatherFogScale;
    }

    let targetX = anchorX;
    let targetY = anchorY;
    let targetZ = anchorZ;
    if (this.shadowsEnabled) {
      // Texel-snapped orthographic shadow frustum eliminates swimming voxel shadow edges
      const texelSize = (this.shadowHalfExtent * 2) / this.shadowMapSize;
      const snapStep = texelSize * 2;
      targetX = Math.round(anchorX / snapStep) * snapStep;
      targetY = Math.round(anchorY / snapStep) * snapStep;
      targetZ = Math.round(anchorZ / snapStep) * snapStep;
    }

    // Overcast snowfall dims directional sun strongly (#095); rain softens it moderately
    const weatherDim = 1 - this.weatherBlend * (0.48 + this.snowMoodBlend * 0.24 - this.dryRainBlend * 0.18);
    if (sunSin >= -0.05) {
      this.sunLight.position.set(targetX + sunCos * 65, targetY + Math.max(12, sunSin * 65), targetZ - 22);
      _tmpSunColor.copy(DAY_SUN).lerp(SUNSET_SUN, twilight * (0.86 + this.vibrantStrength * 0.10));
      this.sunLight.color.copy(_tmpSunColor);
      this.sunLight.intensity = (0.38 + daylight * (1.64 + this.vibrantStrength * 0.24)) * weatherDim;
    } else {
      this.sunLight.position.set(targetX - sunCos * 65, targetY + Math.max(12, -sunSin * 65), targetZ + 22);
      this.sunLight.color.copy(MOON_LIGHT);
      this.sunLight.intensity = (0.22 + this.vibrantStrength * 0.04) * weatherDim;
    }
    this.syncSunTarget(targetX, targetY, targetZ);

    // Calibrated Warm Key / Cool Sky-Hemisphere Shadow Fill (true Linear RGB so nights stay moody & torches POP!)
    const isSnowBiome = biome === 'Snowy Peaks' || this.snowMoodBlend > 0.5;
    if (this.vibrantStrength > 0.5) {
      const snowCoolBoost = isSnowBiome ? 0.08 : 0;
      this.hemiLight.color.setRGB(
        THREE.MathUtils.lerp(0.052, 0.36, daylight) + twilight * 0.24,
        THREE.MathUtils.lerp(0.088, 0.58 + snowCoolBoost * 0.5, daylight) + twilight * 0.02,
        THREE.MathUtils.lerp(0.22, 0.92 + snowCoolBoost, daylight) - twilight * 0.16,
      );
      this.hemiLight.groundColor.setRGB(
        THREE.MathUtils.lerp(0.024, 0.26, daylight) + twilight * 0.14,
        THREE.MathUtils.lerp(0.032, 0.23, daylight) + (isSnowBiome ? 0.05 : 0),
        THREE.MathUtils.lerp(0.058, 0.18, daylight) + (isSnowBiome ? 0.12 : 0),
      );
    } else {
      this.hemiLight.color.setHex(0x8bb6e8);
      this.hemiLight.groundColor.setHex(0x554b3e);
    }
    this.hemiLight.intensity =
      (0.18 + daylight * (0.68 + this.vibrantStrength * 0.14)) *
      (1 - this.weatherBlend * (0.14 - this.snowMoodBlend * 0.08));

    // Directional-Lit 3D Blocky Clouds color calibration (#003, #006, #010, #064, #094, #098, #100)
    const cloudDayScale = 0.16 + daylight * 0.84;
    _tmpWeatherCloud.copy(CLOUD_RAIN).lerp(CLOUD_SNOW, this.snowMoodBlend);
    this.cloudTopColorUniform.value
      .copy(CLOUD_CLEAR)
      .lerp(CLOUD_SUNSET_RIM, twilight * 0.42)
      .lerp(_tmpWeatherCloud, this.weatherBlend * (0.72 - this.dryRainBlend * 0.25))
      .multiplyScalar(cloudDayScale);

    this.cloudSideColorUniform.value
      .setRGB(0.86, 0.91, 0.98)
      .lerp(CLOUD_SUNSET_RIM, twilight * 0.58)
      .lerp(CLOUD_DAWN_UNDER, nightAmt * 0.65)
      .lerp(_tmpWeatherCloud, this.weatherBlend * 0.78)
      .multiplyScalar(cloudDayScale);

    this.cloudUnderColorUniform.value
      .setRGB(0.66, 0.76, 0.90)
      .lerp(CLOUD_DAWN_UNDER, Math.max(nightAmt * 0.75, twilight * 0.42))
      .lerp(CLOUD_RAIN, this.weatherBlend * (0.85 - this.dryRainBlend * 0.45))
      .lerp(CLOUD_DRY_RAIN_UNDER, this.dryRainBlend * this.weatherBlend * 0.78)
      .multiplyScalar(0.22 + daylight * 0.78);

    this.cloudSunRimColorUniform.value
      .copy(DAY_SUN)
      .lerp(CLOUD_SUNSET_RIM, twilight * 0.92)
      .lerp(CLOUD_DRY_RAIN_UNDER, this.dryRainBlend * this.weatherBlend * 0.6)
      .multiplyScalar(0.35 + daylight * 0.82);

    this.cloudFogColorUniform.value.setRGB(atmo.fog.r, atmo.fog.g, atmo.fog.b);
    this.cloudSunDirUniform.value.copy(_sunDir);
    this.cloudRimStrengthUniform.value = (0.24 + twilight * 0.68) * (1 - this.weatherBlend * 0.55);

    // Stars visibility (#097, #099)
    const starOpacity = underwater
      ? 0
      : THREE.MathUtils.clamp((0.26 - daylight) * 4.2, 0, 0.95) * (1 - this.weatherBlend * 0.9);
    this.stars.visible = starOpacity > 0.01;
    if (this.stars.visible) {
      (this.stars.material as THREE.PointsMaterial).opacity = starOpacity;
    }

    this.cloudsGroup.visible = !underwater && this.activeCloudCount > 0;
    if (this.cloudsGroup.visible && dt > 0) {
      this.cloudUploadAccum += dt;
      if (this.cloudUploadAccum >= 0.033) {
        const stepDt = this.cloudUploadAccum;
        this.cloudUploadAccum = 0;
        this.cloudsGroup.position.z = anchorZ;
        const cloudStep = stepDt * (1.05 + this.weatherBlend * (1.5 - this.snowMoodBlend * 0.45));
        const matArr = this.cloudsInstanced.instanceMatrix.array as Float32Array;
        const count = this.activeCloudCount;
        for (let i = 0; i < count; i++) {
          const c = this.cloudData[i];
          c.x += cloudStep;
          const rel = c.x - anchorX;
          if (rel > 120) {
            c.x -= 240;
          } else if (rel < -120) {
            c.x += 240;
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
    this.sunTexture.dispose();
    this.sunHaloMesh.geometry.dispose();
    (this.sunHaloMesh.material as THREE.Material).dispose();
    this.moonMesh.geometry.dispose();
    (this.moonMesh.material as THREE.Material).dispose();
    this.moonTexture.dispose();
    this.stars.geometry.dispose();
    (this.stars.material as THREE.Material).dispose();
    this.cloudsInstanced.geometry.dispose();
    this.cloudsInstanced.dispose();
    this.cloudMat.dispose();
  }
}
