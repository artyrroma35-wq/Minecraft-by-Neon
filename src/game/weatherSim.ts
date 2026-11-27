import { BiomeType } from './world';

export type WeatherType = 'clear' | 'rain' | 'snow';
export type EffectivePrecipitation = 'none' | 'rain' | 'snow';

export interface WeatherParticle {
  /** Local offset relative to anchor (worldPos = anchor + offset when initialized, wraps in world space) */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  phase: number;
  size: number;
  spin: number;
  spinSpeed: number;
  alpha: number;
  visible: boolean;
}

export interface RainSplash {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
}

export type SurfaceHeightQuery = (bx: number, bz: number) => number;

/**
 * Resolves the active visual precipitation type from the engine weather state,
 * current biome, and whether the camera/player is underwater.
 */
export function resolveEffectivePrecipitation(
  weather: WeatherType,
  biome: BiomeType,
  underwater: boolean,
): EffectivePrecipitation {
  if (underwater || weather === 'clear') return 'none';
  if (weather === 'snow') return 'snow';
  // During 'rain': cold high-altitude Snowy Peaks turn precipitation to snow, arid Desert stays dry overcast
  if (biome === 'Snowy Peaks') return 'snow';
  if (biome === 'Desert') return 'none';
  return 'rain';
}

const VOLUME_HALF_XZ = 11.5;
const VOLUME_SPAN_XZ = VOLUME_HALF_XZ * 2;
const VOLUME_BOTTOM_OFFSET = -2.5;
const VOLUME_TOP_OFFSET = 14.5;
const VOLUME_HEIGHT = VOLUME_TOP_OFFSET - VOLUME_BOTTOM_OFFSET;

/**
 * Pure, zero-allocation weather particle simulation for dynamic rain streaks,
 * drifting snow flakes, roof/shelter occlusion, and ground-impact rain splashes.
 */
export class WeatherParticlePool {
  readonly particles: WeatherParticle[];
  readonly splashes: RainSplash[];
  private splashCursor = 0;
  private readonly rand: () => number;
  private initialized = false;
  private elapsed = 0;
  private lastMode: EffectivePrecipitation = 'none';

  constructor(maxParticles = 900, maxSplashes = 140, rng: () => number = Math.random) {
    this.rand = rng;
    this.particles = Array.from({ length: maxParticles }, () => ({
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: -10,
      vz: 0,
      phase: this.rand() * Math.PI * 2,
      size: 0.62 + this.rand() * 0.58,
      spin: this.rand() * Math.PI * 2,
      spinSpeed: (this.rand() - 0.5) * 2.4,
      alpha: 0,
      visible: false,
    }));

    this.splashes = Array.from({ length: maxSplashes }, () => ({
      active: false,
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.28,
      scale: 0.7,
    }));
  }

  private seedParticle(
    p: WeatherParticle,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    randomHeight: boolean,
    getSurfaceY?: SurfaceHeightQuery,
  ): void {
    p.x = anchorX + (this.rand() - 0.5) * VOLUME_SPAN_XZ;
    p.z = anchorZ + (this.rand() - 0.5) * VOLUME_SPAN_XZ;
    const minY = anchorY + VOLUME_BOTTOM_OFFSET;
    const maxY = anchorY + VOLUME_TOP_OFFSET;
    if (randomHeight) {
      const floorY = getSurfaceY ? Math.max(minY, getSurfaceY(Math.floor(p.x), Math.floor(p.z)) + 0.15) : minY;
      p.y = floorY < maxY ? floorY + this.rand() * (maxY - floorY) : maxY - this.rand() * 1.5;
    } else {
      p.y = maxY - this.rand() * 2.0;
    }
    p.phase = this.rand() * Math.PI * 2;
    p.size = 0.62 + this.rand() * 0.58;
    p.spin = this.rand() * Math.PI * 2;
    p.spinSpeed = (this.rand() - 0.5) * 2.6;
  }

  private spawnSplash(x: number, y: number, z: number): void {
    const count = 2;
    for (let i = 0; i < count; i++) {
      const s = this.splashes[this.splashCursor];
      this.splashCursor = (this.splashCursor + 1) % this.splashes.length;
      const angle = this.rand() * Math.PI * 2;
      const speed = 0.65 + this.rand() * 1.15;
      s.active = true;
      s.x = x + (this.rand() - 0.5) * 0.12;
      s.y = y + 0.06;
      s.z = z + (this.rand() - 0.5) * 0.12;
      s.vx = Math.cos(angle) * speed;
      s.vy = 1.45 + this.rand() * 1.35;
      s.vz = Math.sin(angle) * speed;
      s.maxLife = 0.22 + this.rand() * 0.14;
      s.life = s.maxLife;
      s.scale = 0.6 + this.rand() * 0.5;
    }
  }

  clear(): void {
    this.initialized = false;
    this.lastMode = 'none';
    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].visible = false;
      this.particles[i].alpha = 0;
    }
    for (let i = 0; i < this.splashes.length; i++) {
      this.splashes[i].active = false;
    }
  }

  /**
   * Advances weather precipitation & ground splashes around the player anchor.
   * Returns active visible counts for rendering optimization and verification.
   */
  step(
    dt: number,
    mode: EffectivePrecipitation,
    intensity: number,
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    getSurfaceY?: SurfaceHeightQuery,
  ): { visibleParticles: number; activeSplashes: number } {
    this.elapsed += dt;
    const clampedIntensity = Math.max(0, Math.min(1, intensity));

    // Always step existing splashes so they finish cleanly even if rain just stopped
    let activeSplashes = 0;
    for (let i = 0; i < this.splashes.length; i++) {
      const s = this.splashes[i];
      if (!s.active) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.active = false;
        continue;
      }
      activeSplashes++;
      s.vy -= 12.5 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
    }

    if (mode === 'none' || clampedIntensity <= 0.02) {
      if (this.lastMode !== 'none') {
        for (let i = 0; i < this.particles.length; i++) {
          this.particles[i].visible = false;
          this.particles[i].alpha = 0;
        }
        this.lastMode = 'none';
      }
      return { visibleParticles: 0, activeSplashes };
    }

    if (!this.initialized || this.lastMode === 'none') {
      for (let i = 0; i < this.particles.length; i++) {
        this.seedParticle(this.particles[i], anchorX, anchorY, anchorZ, true, getSurfaceY);
      }
      this.initialized = true;
    }
    this.lastMode = mode;

    const isRain = mode === 'rain';
    // Scale active particle density smoothly with intensity (rain is denser, snow slightly airier)
    const maxActiveCount = Math.floor(
      this.particles.length * (isRain ? 1.0 : 0.88) * Math.min(1, 0.3 + clampedIntensity * 0.7),
    );

    const minX = anchorX - VOLUME_HALF_XZ;
    const maxX = anchorX + VOLUME_HALF_XZ;
    const minZ = anchorZ - VOLUME_HALF_XZ;
    const maxZ = anchorZ + VOLUME_HALF_XZ;
    const minY = anchorY + VOLUME_BOTTOM_OFFSET;
    const maxY = anchorY + VOLUME_TOP_OFFSET;

    let visibleParticles = 0;

    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (i >= maxActiveCount) {
        p.visible = false;
        p.alpha = 0;
        continue;
      }

      if (isRain) {
        // Brisk rain streaks with subtle diagonal wind slant
        p.vx = -2.1 + Math.sin(p.phase) * 0.35;
        p.vy = -(22.5 + (p.size - 0.6) * 8.5);
        p.vz = -0.8 + Math.cos(p.phase) * 0.25;
      } else {
        // Gentle swirling winter snowflakes
        const t = this.elapsed;
        p.vx = Math.sin(t * 1.65 + p.phase) * 1.15 - 0.45;
        p.vy = -(2.25 + (p.size - 0.6) * 1.6);
        p.vz = Math.cos(t * 1.35 + p.phase * 1.3) * 0.95 - 0.25;
        p.spin += p.spinSpeed * dt;
      }

      const prevY = p.y;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      // Wrap horizontally around the moving player volume seamlessly
      while (p.x < minX) p.x += VOLUME_SPAN_XZ;
      while (p.x > maxX) p.x -= VOLUME_SPAN_XZ;
      while (p.z < minZ) p.z += VOLUME_SPAN_XZ;
      while (p.z > maxZ) p.z -= VOLUME_SPAN_XZ;

      // Wrap vertically when falling below volume floor or if player climbed rapidly
      if (p.y < minY) {
        p.y += VOLUME_HEIGHT;
        p.x = anchorX + (this.rand() - 0.5) * VOLUME_SPAN_XZ;
        p.z = anchorZ + (this.rand() - 0.5) * VOLUME_SPAN_XZ;
      } else if (p.y > maxY) {
        p.y -= VOLUME_HEIGHT;
      }

      // Roof / terrain occlusion check: precipitation never penetrates roofs or underground caves
      let sheltered = false;
      if (getSurfaceY) {
        const surfaceY = getSurfaceY(Math.floor(p.x), Math.floor(p.z));
        if (p.y <= surfaceY + 0.06) {
          // If a raindrop just struck an exposed surface near the player, emit a ground splash!
          if (isRain && prevY > surfaceY + 0.04) {
            const dx = p.x - anchorX;
            const dz = p.z - anchorZ;
            if (dx * dx + dz * dz <= 120 && this.rand() < 0.36) {
              this.spawnSplash(p.x, surfaceY, p.z);
            }
          }
          // Recycle back into open sky above terrain; remain occluded if ceiling exceeds volume top
          if (surfaceY < maxY - 0.3) {
            p.y = maxY - this.rand() * 2.2;
            p.x = anchorX + (this.rand() - 0.5) * VOLUME_SPAN_XZ;
            p.z = anchorZ + (this.rand() - 0.5) * VOLUME_SPAN_XZ;
            const newSurfaceY = getSurfaceY(Math.floor(p.x), Math.floor(p.z));
            sheltered = p.y <= newSurfaceY + 0.06;
          } else {
            sheltered = true;
          }
        }
      }

      if (sheltered) {
        p.visible = false;
        p.alpha = 0;
        continue;
      }

      // Distance & vertical soft fade so particles never pop abruptly at volume boundaries
      const dx = p.x - anchorX;
      const dz = p.z - anchorZ;
      const horizDist = Math.hypot(dx, dz);
      // Avoid blinding particles directly inside the player's eyeball (< 0.85m)
      if (horizDist < 0.85) {
        p.visible = false;
        p.alpha = 0;
        continue;
      }
      const edgeFade = Math.max(0, Math.min(1, (VOLUME_HALF_XZ - horizDist) / 2.8));
      const topFade = Math.max(0, Math.min(1, (maxY - p.y) / 2.0));
      const baseAlpha = isRain ? 0.82 : 0.94;

      p.alpha = baseAlpha * clampedIntensity * edgeFade * topFade;
      p.visible = p.alpha > 0.03;
      if (p.visible) visibleParticles++;
    }

    return { visibleParticles, activeSplashes };
  }
}
