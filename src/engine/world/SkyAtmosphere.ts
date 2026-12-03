import * as THREE from 'three';
import { getWorldEventConfig, type WorldEventId } from '../../core/worldEvents';

export type WeatherId = 'clear' | 'rain' | 'snow' | 'storm';

const SKY_VERT = `
varying vec3 vWorldDir;
void main() {
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uAurora;
uniform float uNight;
uniform vec3 uEventTint;
uniform float uEventStrength;
varying vec3 vWorldDir;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vec3 d = normalize(vWorldDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.62));

  // Solar halo & crisp sun disc
  float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
  col += vec3(1.0, 0.86, 0.58) * pow(sunDot, 22.0) * 0.42 * (1.0 - uNight * 0.85);
  col += vec3(1.0, 0.96, 0.86) * smoothstep(0.9965, 0.999, sunDot) * (1.0 - uNight * 0.9);

  // Twinkling stars at night
  if (uNight > 0.05 && d.y > 0.06) {
    vec2 sp = floor((d.xz / max(0.25, d.y + 0.25)) * 120.0);
    float s = hash(sp);
    if (s > 0.992) {
      float twinkle = 0.6 + 0.4 * sin(uTime * 3.0 + s * 60.0);
      col += vec3(0.85, 0.93, 1.0) * twinkle * uNight * smoothstep(0.06, 0.28, d.y);
    }
  }

  // Northern Lights Aurora ribbons (visible at night or during Aether Aurora event!)
  float auroraVis = max(uAurora, uNight * 0.45);
  if (auroraVis > 0.02 && d.y > 0.08) {
    vec2 ap = d.xz / (d.y + 0.35);
    float wave = sin(ap.x * 2.4 + uTime * 0.45) * 0.5 + noise(ap * 2.2 + vec2(uTime * 0.14, 0.0));
    float ribbon = smoothstep(0.45, 0.95, wave) * smoothstep(0.08, 0.35, d.y) * smoothstep(0.92, 0.35, d.y);
    vec3 aurCol = mix(vec3(0.08, 0.92, 0.72), vec3(0.55, 0.35, 0.98), clamp(d.y * 1.4, 0.0, 1.0));
    col += aurCol * ribbon * auroraVis * 0.58;
  }

  // World event atmospheric tint
  col = mix(col, mix(col, uEventTint, 0.48), uEventStrength * (0.3 + 0.5 * (1.0 - h)));

  gl_FragColor = vec4(col, 1.0);
}
`;

export class SkyAtmosphere {
  readonly group = new THREE.Group();
  readonly sunLight: THREE.DirectionalLight;
  readonly hemiLight: THREE.HemisphereLight;
  readonly fog: THREE.FogExp2;

  private readonly skyMat: THREE.ShaderMaterial;
  private readonly cloudGroup = new THREE.Group();
  private readonly weatherPoints: THREE.Points;
  private readonly weatherMat: THREE.PointsMaterial;
  private readonly weatherPositions: Float32Array;
  private readonly skyMesh: THREE.Mesh;

  private weather: WeatherId = 'clear';
  private worldEvent: WorldEventId = 'none';
  private lightningFlash = 0;

  private readonly _zenith = new THREE.Color();
  private readonly _horizon = new THREE.Color();
  private readonly _eventTint = new THREE.Color();

  constructor(scene: THREE.Scene, isSoftwareGl: boolean) {
    this.fog = new THREE.FogExp2(0x8bc9ec, 0.0082);
    scene.fog = this.fog;

    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color(0x1f6fb8) },
        uHorizon: { value: new THREE.Color(0x9bd7f2) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() },
        uTime: { value: 0 },
        uAurora: { value: 0.15 },
        uNight: { value: 0 },
        uEventTint: { value: new THREE.Color(0x0d9488) },
        uEventStrength: { value: 0 },
      },
    });
    this.skyMesh = new THREE.Mesh(new THREE.SphereGeometry(260, 24, 16), this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.group.add(this.skyMesh);

    // Warm sunlit key + cool sky/ground hemisphere fill (Three-point atmospheric balance)
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.95);
    this.sunLight.castShadow = !isSoftwareGl;
    if (!isSoftwareGl) {
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.camera.near = 1;
      this.sunLight.shadow.camera.far = 140;
      const d = 44;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.02;
    }
    this.group.add(this.sunLight);
    this.group.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x9bd8ff, 0x3a4d3f, 0.85);
    this.group.add(this.hemiLight);

    // Volumetric-style 3D voxel cloud slabs
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xf4f9ff,
      roughness: 0.92,
      metalness: 0.0,
      transparent: true,
      opacity: 0.82,
    });
    const cloudGeo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(cloudGeo, cloudMat);
      const angle = (i / 24) * Math.PI * 2 + (i % 3) * 0.25;
      const rad = 28 + (i % 5) * 26;
      m.position.set(Math.cos(angle) * rad, 56 + (i % 3) * 4, Math.sin(angle) * rad);
      m.scale.set(12 + (i % 4) * 5, 2.2, 8 + (i % 3) * 4);
      this.cloudGroup.add(m);
    }
    this.group.add(this.cloudGroup);

    // Pooled weather particles (rain / snow)
    const count = 420;
    this.weatherPositions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      this.weatherPositions[i * 3] = (Math.random() - 0.5) * 48;
      this.weatherPositions[i * 3 + 1] = Math.random() * 28;
      this.weatherPositions[i * 3 + 2] = (Math.random() - 0.5) * 48;
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.BufferAttribute(this.weatherPositions, 3));
    this.weatherMat = new THREE.PointsMaterial({
      color: 0xbae6fd,
      size: 0.22,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.weatherPoints = new THREE.Points(wGeo, this.weatherMat);
    this.weatherPoints.visible = false;
    this.weatherPoints.frustumCulled = false;
    this.group.add(this.weatherPoints);

    scene.add(this.group);
  }

  setWeather(weather: WeatherId): void {
    this.weather = weather;
    this.weatherPoints.visible = weather !== 'clear';
    if (weather === 'snow') {
      this.weatherMat.color.setHex(0xf1f5f9);
      this.weatherMat.size = 0.28;
    } else {
      this.weatherMat.color.setHex(0x93c5fd);
      this.weatherMat.size = 0.2;
    }
    if (weather === 'storm') {
      this.lightningFlash = 1.0;
    }
  }

  setWorldEvent(event: WorldEventId): void {
    this.worldEvent = event;
  }

  triggerLightning(): void {
    this.lightningFlash = 1.0;
  }

  update(dt: number, elapsed: number, timeOfDay: number, playerPos: THREE.Vector3): void {
    // Keep sky dome centered on camera/player
    this.skyMesh.position.copy(playerPos);
    this.cloudGroup.position.set(playerPos.x, 0, playerPos.z);
    for (let i = 0; i < this.cloudGroup.children.length; i++) {
      const c = this.cloudGroup.children[i];
      c.position.x += dt * 0.75;
      if (c.position.x > 130) c.position.x = -130;
    }

    // Sun angle from timeOfDay (0..1, 0.25 = noon, 0.75 = midnight)
    const theta = timeOfDay * Math.PI * 2;
    const sunY = Math.sin(theta);
    const sunX = Math.cos(theta);
    const sunDir = this.skyMat.uniforms.uSunDir.value as THREE.Vector3;
    sunDir.set(sunX * 0.75, sunY, 0.42).normalize();

    const dayFactor = THREE.MathUtils.clamp((sunY + 0.15) / 0.55, 0, 1);
    const nightFactor = 1 - dayFactor;
    const sunsetFactor = THREE.MathUtils.clamp(1 - Math.abs(sunY) * 4.5, 0, 1);

    // Sky palette blend (Dawn/Day/Sunset/Midnight)
    this._zenith.setRGB(
      THREE.MathUtils.lerp(0.03, 0.11, dayFactor) + sunsetFactor * 0.14,
      THREE.MathUtils.lerp(0.06, 0.42, dayFactor) + sunsetFactor * 0.05,
      THREE.MathUtils.lerp(0.14, 0.76, dayFactor) - sunsetFactor * 0.12,
    );
    this._horizon.setRGB(
      THREE.MathUtils.lerp(0.06, 0.56, dayFactor) + sunsetFactor * 0.36,
      THREE.MathUtils.lerp(0.11, 0.82, dayFactor) + sunsetFactor * 0.06,
      THREE.MathUtils.lerp(0.22, 0.95, dayFactor) - sunsetFactor * 0.28,
    );

    const evt = getWorldEventConfig(this.worldEvent);
    const hasEvent = this.worldEvent !== 'none';
    if (hasEvent) {
      this._eventTint.set(evt.skyTintHex);
      this._horizon.lerp(this._eventTint, 0.22);
    }

    if (this.weather === 'rain' || this.weather === 'storm') {
      this._zenith.multiplyScalar(0.65);
      this._horizon.multiplyScalar(0.72);
    }

    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.2);
    const flashBoost = this.lightningFlash * 0.75;

    (this.skyMat.uniforms.uZenith.value as THREE.Color).copy(this._zenith);
    (this.skyMat.uniforms.uHorizon.value as THREE.Color).copy(this._horizon);
    this.skyMat.uniforms.uTime.value = elapsed;
    this.skyMat.uniforms.uNight.value = nightFactor;
    this.skyMat.uniforms.uAurora.value = Math.max(0.12, evt.auroraBoost);
    (this.skyMat.uniforms.uEventTint.value as THREE.Color).copy(this._eventTint);
    this.skyMat.uniforms.uEventStrength.value = hasEvent ? 0.78 : 0.0;

    // Match exponential fog seamlessly to horizon
    this.fog.color.copy(this._horizon);
    this.fog.density = this.weather === 'storm' ? 0.014 : this.weather === 'rain' ? 0.011 : 0.0072;

    // Position shadow key light around player
    this.sunLight.position.set(
      playerPos.x + sunDir.x * 55,
      playerPos.y + Math.max(18, Math.abs(sunDir.y) * 55),
      playerPos.z + sunDir.z * 55,
    );
    this.sunLight.target.position.copy(playerPos);
    this.sunLight.intensity = Math.max(0.45, dayFactor * 2.0 + 0.35 + flashBoost * 2.0);
    this.sunLight.color.setRGB(
      1.0,
      THREE.MathUtils.lerp(0.84, 0.96, dayFactor),
      THREE.MathUtils.lerp(0.72, 0.88, dayFactor),
    );
    this.hemiLight.intensity = 0.42 + dayFactor * 0.55 + flashBoost;

    // Update weather particle drop loop
    if (this.weatherPoints.visible) {
      const speed = this.weather === 'snow' ? 3.2 : 16.5;
      const arr = this.weatherPositions;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] -= speed * dt;
        if (arr[i + 1] < -2) {
          arr[i] = (Math.random() - 0.5) * 44;
          arr[i + 1] = 24 + Math.random() * 6;
          arr[i + 2] = (Math.random() - 0.5) * 44;
        }
      }
      this.weatherPoints.position.set(playerPos.x, Math.max(0, playerPos.y - 4), playerPos.z);
      (this.weatherPoints.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;

      if (this.weather === 'storm' && Math.random() < dt * 0.12) {
        this.lightningFlash = 1.0;
      }
    }
  }

  dispose(): void {
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.weatherPoints.geometry.dispose();
    this.weatherMat.dispose();
    this.group.parent?.remove(this.group);
  }
}
