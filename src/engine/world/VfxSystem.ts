import * as THREE from 'three';

const MAX_PARTICLES = 240;

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  px: number;
  py: number;
  pz: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
  color: THREE.Color;
}

const RING_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RING_FRAG = `
uniform float uProgress;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float ring = smoothstep(0.62, 0.85, r) * (1.0 - smoothstep(0.88, 1.0, r));
  float inner = smoothstep(0.35, 0.65, r) * (1.0 - smoothstep(0.65, 0.82, r)) * 0.45;
  float alpha = (ring + inner) * (1.0 - uProgress);
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(uColor * 1.4, alpha);
}
`;

const HALO_FRAG = `
uniform float uTime;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float ring = smoothstep(0.68, 0.8, r) * (1.0 - smoothstep(0.84, 0.96, r));
  float runes = 0.55 + 0.45 * sin(a * 8.0 + uTime * 5.0);
  vec3 col = mix(vec3(0.06, 0.72, 0.5), vec3(0.13, 0.83, 0.93), 0.5 + 0.5 * sin(a * 3.0 - uTime * 3.0));
  float alpha = ring * runes * uOpacity;
  if (alpha < 0.02) discard;
  gl_FragColor = vec4(col * 1.5, alpha);
}
`;

/**
 * Zero-GC pooled 3D VFX & InstancedMesh particle ring buffer for vNeon 5.0 abilities & combat.
 */
export class VfxSystem {
  private readonly mesh: THREE.InstancedMesh;
  private readonly slots: ParticleSlot[] = [];
  private cursor = 0;

  private readonly shockMesh: THREE.Mesh;
  private readonly shockMat: THREE.ShaderMaterial;
  private shockLife = 0;
  private shockMaxRadius = 8;

  private readonly haloMesh: THREE.Mesh;
  private readonly haloMat: THREE.ShaderMaterial;

  private readonly _dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.slots.push({
        active: false,
        life: 0,
        maxLife: 0.6,
        px: 0,
        py: -999,
        pz: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0,
        color: new THREE.Color(0x22d3ee),
      });
      this._dummy.position.set(0, -999, 0);
      this._dummy.scale.set(0, 0, 0);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
      this.mesh.setColorAt(i, this.slots[i].color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);

    // Expanding GLSL Seismic Shockwave Ring
    this.shockMat = new THREE.ShaderMaterial({
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uProgress: { value: 1 },
        uColor: { value: new THREE.Color(0x38bdf8) },
      },
    });
    this.shockMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.shockMat);
    this.shockMesh.rotation.x = -Math.PI / 2;
    this.shockMesh.visible = false;
    scene.add(this.shockMesh);

    // Rotating GLSL vNeon Overdrive Ground Halo
    this.haloMat = new THREE.ShaderMaterial({
      vertexShader: RING_VERT,
      fragmentShader: HALO_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0 },
      },
    });
    this.haloMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), this.haloMat);
    this.haloMesh.rotation.x = -Math.PI / 2;
    this.haloMesh.visible = false;
    scene.add(this.haloMesh);
  }

  burst(
    x: number,
    y: number,
    z: number,
    hexColor: string,
    count = 14,
    speed = 4.2,
    scale = 1.0,
  ): void {
    for (let i = 0; i < count; i++) {
      const slot = this.slots[this.cursor];
      this.cursor = (this.cursor + 1) % MAX_PARTICLES;
      slot.active = true;
      slot.life = 0;
      slot.maxLife = 0.35 + Math.random() * 0.38;
      slot.px = x + (Math.random() - 0.5) * 0.45;
      slot.py = y + (Math.random() - 0.5) * 0.45;
      slot.pz = z + (Math.random() - 0.5) * 0.45;
      const a = Math.random() * Math.PI * 2;
      const sp = (0.35 + Math.random() * 0.85) * speed;
      slot.vx = Math.cos(a) * sp;
      slot.vy = 1.6 + Math.random() * speed * 0.85;
      slot.vz = Math.sin(a) * sp;
      slot.scale = scale * (0.7 + Math.random() * 0.6);
      slot.color.set(hexColor);
      this.mesh.setColorAt(this.slots.indexOf(slot), slot.color);
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  spawnBlinkTrail(from: THREE.Vector3, to: THREE.Vector3): void {
    for (let i = 0; i <= 7; i++) {
      const t = i / 7;
      const x = THREE.MathUtils.lerp(from.x, to.x, t);
      const y = THREE.MathUtils.lerp(from.y, to.y, t) + 0.9;
      const z = THREE.MathUtils.lerp(from.z, to.z, t);
      this.burst(x, y, z, i % 2 === 0 ? '#38bdf8' : '#c084fc', 3, 2.2, 1.1);
    }
  }

  spawnShockwave(x: number, y: number, z: number, radius: number, hexColor = '#38bdf8'): void {
    this.shockMesh.position.set(x, y + 0.08, z);
    this.shockMesh.scale.set(0.5, 0.5, 1);
    this.shockMesh.visible = true;
    this.shockLife = 0.001;
    this.shockMaxRadius = radius;
    (this.shockMat.uniforms.uColor.value as THREE.Color).set(hexColor);
    this.burst(x, y + 0.5, z, hexColor, 24, 6.2, 1.25);
  }

  update(dt: number, elapsed: number, playerPos: THREE.Vector3, overdriveActive: boolean): void {
    let anyChanged = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      anyChanged = true;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      s.vy -= 13.5 * dt;
      s.px += s.vx * dt;
      s.py += s.vy * dt;
      s.pz += s.vz * dt;
      const t = 1 - s.life / s.maxLife;
      const sc = s.scale * t;
      this._dummy.position.set(s.px, s.py, s.pz);
      this._dummy.rotation.set(s.life * 6, s.life * 4, 0);
      this._dummy.scale.set(sc, sc, sc);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
    }
    if (anyChanged) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }

    // Update expanding GLSL Shockwave ring
    if (this.shockLife > 0) {
      this.shockLife += dt * 1.65;
      if (this.shockLife >= 1) {
        this.shockLife = 0;
        this.shockMesh.visible = false;
      } else {
        const ease = 1 - Math.pow(1 - this.shockLife, 3);
        const sc = 0.5 + ease * this.shockMaxRadius;
        this.shockMesh.scale.set(sc, sc, 1);
        this.shockMat.uniforms.uProgress.value = this.shockLife;
      }
    }

    // Update Overdrive Ground Halo under player
    this.haloMesh.visible = overdriveActive;
    if (overdriveActive) {
      this.haloMesh.position.set(playerPos.x, playerPos.y + 0.06, playerPos.z);
      this.haloMat.uniforms.uTime.value = elapsed;
      this.haloMat.uniforms.uOpacity.value = 0.85;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.shockMesh.geometry.dispose();
    this.shockMat.dispose();
    this.haloMesh.geometry.dispose();
    this.haloMat.dispose();
    this.mesh.parent?.remove(this.mesh);
    this.shockMesh.parent?.remove(this.shockMesh);
    this.haloMesh.parent?.remove(this.haloMesh);
  }
}
