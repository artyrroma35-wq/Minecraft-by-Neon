import { BlockId, getItemDef, SoundMaterial } from './blocks';

export type ParticleKind = 'debris' | 'dust';

export interface ParticleSlot {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrX: number;
  vrY: number;
  vrZ: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  gravity: number;
  drag: number;
  bounce: number;
  onGround: boolean;
  colorHex: string;
  /** Atlas tile index (>= 0) for textured block shards, or -1 for solid tinted particles */
  tileIndex: number;
  /** Normalized [0..1] sub-patch inside the 16x16 tile so each chip shows a unique crisp pixel fragment */
  subU: number;
  subV: number;
  subSize: number;
  alpha: number;
}

export type SolidQuery = (x: number, y: number, z: number) => boolean;

function createEmptySlot(kind: ParticleKind): ParticleSlot {
  return {
    active: false,
    kind,
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    vrX: 0,
    vrY: 0,
    vrZ: 0,
    life: 0,
    maxLife: 0.5,
    startScale: 1,
    endScale: 0.1,
    gravity: 19.5,
    drag: 0.6,
    bounce: 0.28,
    onGround: false,
    colorHex: '#ffffff',
    tileIndex: -1,
    subU: 0,
    subV: 0,
    subSize: 0.3,
    alpha: 0,
  };
}

/** Lightens a hex color toward dusty warm white so mineral/soil dust clouds read clearly against blocks */
export function computeDustColorHex(baseHex: string, mix = 0.36): string {
  const clean = baseHex.startsWith('#') ? baseHex.slice(1) : baseHex;
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return '#d6d2c8';
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const dr = Math.min(255, Math.round(r + (232 - r) * mix));
  const dg = Math.min(255, Math.round(g + (228 - g) * mix));
  const db = Math.min(255, Math.round(b + (218 - b) * mix));
  return `#${dr.toString(16).padStart(2, '0')}${dg.toString(16).padStart(2, '0')}${db.toString(16).padStart(2, '0')}`;
}

function bounceForMaterial(sound: SoundMaterial): number {
  switch (sound) {
    case 'stone':
    case 'glass':
      return 0.4;
    case 'wood':
      return 0.3;
    case 'sand':
    case 'snow':
      return 0.14;
    default:
      return 0.22;
  }
}

export function pickFaceTile(blockId: BlockId, ny: number): number {
  const def = getItemDef(blockId);
  if (!def.faces) return -1;
  if (ny > 0) return def.faces.top;
  if (ny < 0) return def.faces.bottom;
  return def.faces.side;
}

/**
 * Pure, zero-allocation ring-buffered particle simulation for both:
 *  - Textured 3D voxel debris shards (gravity, 3D tumble, voxel floor bounce & sliding friction)
 *  - Soft rising dust puffs (face-directed billowing, gentle expansion & alpha fade)
 */
export class ParticlePool {
  readonly debris: ParticleSlot[];
  readonly dust: ParticleSlot[];
  private debrisCursor = 0;
  private dustCursor = 0;
  private readonly rand: () => number;

  constructor(maxDebris = 240, maxDust = 128, rng: () => number = Math.random) {
    this.rand = rng;
    this.debris = Array.from({ length: maxDebris }, () => createEmptySlot('debris'));
    this.dust = Array.from({ length: maxDust }, () => createEmptySlot('dust'));
  }

  private allocDebris(): ParticleSlot {
    const slot = this.debris[this.debrisCursor];
    this.debrisCursor = (this.debrisCursor + 1) % this.debris.length;
    return slot;
  }

  private allocDust(): ParticleSlot {
    const slot = this.dust[this.dustCursor];
    this.dustCursor = (this.dustCursor + 1) % this.dust.length;
    return slot;
  }

  /**
   * Emits face-directed textured debris chips + fine mineral/soil dust puffs
   * each mining strike while the player is chiseling a block.
   */
  emitMiningHit(
    bx: number,
    by: number,
    bz: number,
    nx: number,
    ny: number,
    nz: number,
    blockId: BlockId,
    progress = 0.25,
  ): void {
    const def = getItemDef(blockId);
    const tile = pickFaceTile(blockId, ny);
    const dustColor = computeDustColorHex(def.particleColor, 0.34);
    const bounce = bounceForMaterial(def.sound);
    const chipCount = progress > 0.6 ? 6 : 4;
    const dustCount = progress > 0.55 ? 3 : 2;

    // Face center slightly outside the hit surface so particles are never buried inside the block
    const faceX = bx + 0.5 + nx * 0.54;
    const faceY = by + 0.5 + ny * 0.54;
    const faceZ = bz + 0.5 + nz * 0.54;

    for (let i = 0; i < chipCount; i++) {
      const p = this.allocDebris();
      const jx = nx === 0 ? (this.rand() - 0.5) * 0.72 : (this.rand() - 0.5) * 0.08;
      const jy = ny === 0 ? (this.rand() - 0.5) * 0.72 : (this.rand() - 0.5) * 0.08;
      const jz = nz === 0 ? (this.rand() - 0.5) * 0.72 : (this.rand() - 0.5) * 0.08;

      p.active = true;
      p.x = faceX + jx;
      p.y = faceY + jy;
      p.z = faceZ + jz;

      const normalPush = 1.4 + this.rand() * 2.1;
      const spread = 2.2;
      p.vx = nx * normalPush + (this.rand() - 0.5) * spread;
      p.vy = Math.max(0.8, ny * normalPush + 1.4 + this.rand() * 2.2);
      p.vz = nz * normalPush + (this.rand() - 0.5) * spread;

      p.rx = this.rand() * Math.PI * 2;
      p.ry = this.rand() * Math.PI * 2;
      p.rz = this.rand() * Math.PI * 2;
      p.vrX = (this.rand() - 0.5) * 14;
      p.vrY = (this.rand() - 0.5) * 14;
      p.vrZ = (this.rand() - 0.5) * 12;

      p.maxLife = 0.45 + this.rand() * 0.35;
      p.life = p.maxLife;
      const sizeBoost = 0.72 + progress * 0.32 + this.rand() * 0.35;
      p.startScale = sizeBoost;
      p.endScale = 0.05;
      p.gravity = 19.5;
      p.drag = 0.45;
      p.bounce = bounce;
      p.onGround = false;
      p.tileIndex = tile;
      p.subSize = 0.22 + this.rand() * 0.16;
      p.subU = this.rand() * (1 - p.subSize);
      p.subV = this.rand() * (1 - p.subSize);
      p.colorHex = tile >= 0 ? '#ffffff' : def.particleColor;
      p.alpha = 1;
    }

    // Soft mineral/earth dust puffs billowing off the impact face
    for (let i = 0; i < dustCount; i++) {
      const d = this.allocDust();
      const jx = nx === 0 ? (this.rand() - 0.5) * 0.65 : 0;
      const jy = ny === 0 ? (this.rand() - 0.5) * 0.65 : 0;
      const jz = nz === 0 ? (this.rand() - 0.5) * 0.65 : 0;

      d.active = true;
      d.x = faceX + jx + nx * 0.05;
      d.y = faceY + jy + ny * 0.05;
      d.z = faceZ + jz + nz * 0.05;

      const puffSpeed = 0.65 + this.rand() * 0.95;
      d.vx = nx * puffSpeed + (this.rand() - 0.5) * 0.95;
      d.vy = ny * puffSpeed + 0.45 + this.rand() * 0.75;
      d.vz = nz * puffSpeed + (this.rand() - 0.5) * 0.95;
      d.rx = 0;
      d.ry = 0;
      d.rz = this.rand() * Math.PI * 2;
      d.vrX = 0;
      d.vrY = 0;
      d.vrZ = (this.rand() - 0.5) * 2.2;

      d.maxLife = 0.42 + this.rand() * 0.34;
      d.life = d.maxLife;
      d.startScale = 0.65 + this.rand() * 0.35;
      d.endScale = 1.65 + this.rand() * 0.65;
      d.gravity = -0.9; // gentle upward dust float
      d.drag = 2.8;
      d.bounce = 0;
      d.onGround = false;
      d.tileIndex = -1;
      d.colorHex = dustColor;
      d.alpha = 0.72;
    }
  }

  /**
   * Emits a full 3x3x3 voxel shatter explosion of textured chunks plus a billowing dust cloud
   * when a block is completely broken.
   */
  emitBlockBreak(bx: number, by: number, bz: number, blockId: BlockId): void {
    const def = getItemDef(blockId);
    const dustColor = computeDustColorHex(def.particleColor, 0.32);
    const bounce = bounceForMaterial(def.sound);
    const topTile = def.faces ? def.faces.top : -1;
    const sideTile = def.faces ? def.faces.side : -1;
    const bottomTile = def.faces ? def.faces.bottom : -1;

    // 3x3x3 stratified shatter chunks across the block's full 1x1x1 volume (27 chips)
    for (let gy = 0; gy < 3; gy++) {
      for (let gz = 0; gz < 3; gz++) {
        for (let gx = 0; gx < 3; gx++) {
          const p = this.allocDebris();
          const ox = (gx + 0.5) / 3 - 0.5;
          const oy = (gy + 0.5) / 3 - 0.5;
          const oz = (gz + 0.5) / 3 - 0.5;

          p.active = true;
          p.x = bx + 0.5 + ox * 0.76 + (this.rand() - 0.5) * 0.1;
          p.y = by + 0.5 + oy * 0.76 + (this.rand() - 0.5) * 0.1;
          p.z = bz + 0.5 + oz * 0.76 + (this.rand() - 0.5) * 0.1;

          const radialSpeed = 2.6 + this.rand() * 2.4;
          p.vx = ox * radialSpeed * 2.1 + (this.rand() - 0.5) * 1.4;
          p.vy = 1.6 + (oy + 0.5) * 2.9 + this.rand() * 1.8;
          p.vz = oz * radialSpeed * 2.1 + (this.rand() - 0.5) * 1.4;

          p.rx = this.rand() * Math.PI * 2;
          p.ry = this.rand() * Math.PI * 2;
          p.rz = this.rand() * Math.PI * 2;
          p.vrX = (this.rand() - 0.5) * 16;
          p.vrY = (this.rand() - 0.5) * 16;
          p.vrZ = (this.rand() - 0.5) * 14;

          p.maxLife = 0.65 + this.rand() * 0.55;
          p.life = p.maxLife;
          p.startScale = 0.85 + this.rand() * 0.65;
          p.endScale = 0.04;
          p.gravity = 19.5;
          p.drag = 0.4;
          p.bounce = bounce;
          p.onGround = false;

          // Match upper/middle/bottom layers (so Grass breaks into green top chips + dirt bottom chips!)
          const tile = gy === 2 ? topTile : gy === 0 ? bottomTile : sideTile;
          p.tileIndex = tile;
          p.subSize = 0.24 + this.rand() * 0.18;
          p.subU = this.rand() * (1 - p.subSize);
          p.subV = this.rand() * (1 - p.subSize);
          p.colorHex = tile >= 0 ? '#ffffff' : def.particleColor;
          p.alpha = 1;
        }
      }
    }

    // Lingering cloud of 9 expanding dust puffs filling the broken block cavity
    for (let i = 0; i < 9; i++) {
      const d = this.allocDust();
      const angle = (i / 9) * Math.PI * 2 + this.rand() * 0.5;
      const dist = 0.15 + this.rand() * 0.34;
      d.active = true;
      d.x = bx + 0.5 + Math.cos(angle) * dist;
      d.y = by + 0.35 + this.rand() * 0.45;
      d.z = bz + 0.5 + Math.sin(angle) * dist;

      const out = 0.8 + this.rand() * 1.2;
      d.vx = Math.cos(angle) * out;
      d.vy = 0.55 + this.rand() * 1.05;
      d.vz = Math.sin(angle) * out;
      d.rx = 0;
      d.ry = 0;
      d.rz = this.rand() * Math.PI * 2;
      d.vrX = 0;
      d.vrY = 0;
      d.vrZ = (this.rand() - 0.5) * 2.0;

      d.maxLife = 0.55 + this.rand() * 0.45;
      d.life = d.maxLife;
      d.startScale = 0.95 + this.rand() * 0.45;
      d.endScale = 2.3 + this.rand() * 0.75;
      d.gravity = -0.8;
      d.drag = 2.4;
      d.bounce = 0;
      d.onGround = false;
      d.tileIndex = -1;
      d.colorHex = dustColor;
      d.alpha = 0.76;
    }
  }

  /** Crisp subtle dust ring when placing a block */
  emitBlockPlace(bx: number, by: number, bz: number, blockId: BlockId): void {
    const def = getItemDef(blockId);
    const dustColor = computeDustColorHex(def.particleColor, 0.44);
    for (let i = 0; i < 6; i++) {
      const d = this.allocDust();
      const angle = (i / 6) * Math.PI * 2 + this.rand() * 0.4;
      d.active = true;
      d.x = bx + 0.5 + Math.cos(angle) * 0.52;
      d.y = by + 0.12 + this.rand() * 0.18;
      d.z = bz + 0.5 + Math.sin(angle) * 0.52;
      d.vx = Math.cos(angle) * (0.9 + this.rand() * 0.6);
      d.vy = 0.25 + this.rand() * 0.4;
      d.vz = Math.sin(angle) * (0.9 + this.rand() * 0.6);
      d.rx = 0;
      d.ry = 0;
      d.rz = this.rand() * Math.PI * 2;
      d.vrX = 0;
      d.vrY = 0;
      d.vrZ = (this.rand() - 0.5) * 1.8;
      d.maxLife = 0.34 + this.rand() * 0.2;
      d.life = d.maxLife;
      d.startScale = 0.55;
      d.endScale = 1.35;
      d.gravity = -0.5;
      d.drag = 3.2;
      d.bounce = 0;
      d.onGround = false;
      d.tileIndex = -1;
      d.colorHex = dustColor;
      d.alpha = 0.58;
    }
  }

  /** Kicks up tiny surface chips & dust when sprinting or landing from a jump */
  emitFootstepDust(x: number, y: number, z: number, blockId: BlockId, count = 3): void {
    const def = getItemDef(blockId);
    const tile = pickFaceTile(blockId, 1);
    const dustColor = computeDustColorHex(def.particleColor, 0.4);
    for (let i = 0; i < count; i++) {
      const p = this.allocDebris();
      const a = this.rand() * Math.PI * 2;
      p.active = true;
      p.x = x + Math.cos(a) * 0.22;
      p.y = y + 0.08;
      p.z = z + Math.sin(a) * 0.22;
      p.vx = Math.cos(a) * (0.8 + this.rand() * 1.1);
      p.vy = 1.3 + this.rand() * 1.4;
      p.vz = Math.sin(a) * (0.8 + this.rand() * 1.1);
      p.rx = this.rand() * Math.PI;
      p.ry = this.rand() * Math.PI;
      p.rz = this.rand() * Math.PI;
      p.vrX = (this.rand() - 0.5) * 10;
      p.vrY = (this.rand() - 0.5) * 10;
      p.vrZ = (this.rand() - 0.5) * 8;
      p.maxLife = 0.32 + this.rand() * 0.22;
      p.life = p.maxLife;
      p.startScale = 0.55 + this.rand() * 0.28;
      p.endScale = 0.05;
      p.gravity = 18;
      p.drag = 0.6;
      p.bounce = 0.15;
      p.onGround = false;
      p.tileIndex = tile;
      p.subSize = 0.25;
      p.subU = this.rand() * 0.75;
      p.subV = this.rand() * 0.75;
      p.colorHex = tile >= 0 ? '#ffffff' : def.particleColor;
      p.alpha = 1;
    }

    const d = this.allocDust();
    d.active = true;
    d.x = x + (this.rand() - 0.5) * 0.28;
    d.y = y + 0.1;
    d.z = z + (this.rand() - 0.5) * 0.28;
    d.vx = (this.rand() - 0.5) * 0.7;
    d.vy = 0.45 + this.rand() * 0.4;
    d.vz = (this.rand() - 0.5) * 0.7;
    d.rx = 0;
    d.ry = 0;
    d.rz = this.rand() * Math.PI * 2;
    d.vrX = 0;
    d.vrY = 0;
    d.vrZ = (this.rand() - 0.5) * 1.5;
    d.maxLife = 0.36;
    d.life = d.maxLife;
    d.startScale = 0.5;
    d.endScale = 1.25;
    d.gravity = -0.6;
    d.drag = 2.8;
    d.bounce = 0;
    d.onGround = false;
    d.tileIndex = -1;
    d.colorHex = dustColor;
    d.alpha = 0.52;
  }

  /** Generic colored burst for combat hits, explosions, chest sparkles, torch embers, and arrow impacts */
  emitBurst(x: number, y: number, z: number, hexColor: string, count: number, withSmoke = false): void {
    for (let i = 0; i < count; i++) {
      const p = this.allocDebris();
      p.active = true;
      p.x = x + (this.rand() - 0.5) * 0.55;
      p.y = y + (this.rand() - 0.5) * 0.55;
      p.z = z + (this.rand() - 0.5) * 0.55;
      p.vx = (this.rand() - 0.5) * 4.6;
      p.vy = 1.6 + this.rand() * 3.8;
      p.vz = (this.rand() - 0.5) * 4.6;
      p.rx = this.rand() * Math.PI * 2;
      p.ry = this.rand() * Math.PI * 2;
      p.rz = this.rand() * Math.PI * 2;
      p.vrX = (this.rand() - 0.5) * 12;
      p.vrY = (this.rand() - 0.5) * 12;
      p.vrZ = (this.rand() - 0.5) * 12;
      p.maxLife = 0.35 + this.rand() * 0.32;
      p.life = p.maxLife;
      p.startScale = 0.65 + this.rand() * 0.55;
      p.endScale = 0.05;
      p.gravity = 18;
      p.drag = 0.4;
      p.bounce = 0.25;
      p.onGround = false;
      p.tileIndex = -1;
      p.subU = 0;
      p.subV = 0;
      p.subSize = 0;
      p.colorHex = hexColor;
      p.alpha = 1;
    }

    if (withSmoke) {
      const smokeCount = Math.min(12, Math.max(3, Math.floor(count * 0.45)));
      for (let i = 0; i < smokeCount; i++) {
        const d = this.allocDust();
        d.active = true;
        d.x = x + (this.rand() - 0.5) * 0.9;
        d.y = y + (this.rand() - 0.5) * 0.6;
        d.z = z + (this.rand() - 0.5) * 0.9;
        d.vx = (this.rand() - 0.5) * 2.8;
        d.vy = 0.9 + this.rand() * 1.8;
        d.vz = (this.rand() - 0.5) * 2.8;
        d.rx = 0;
        d.ry = 0;
        d.rz = this.rand() * Math.PI * 2;
        d.vrX = 0;
        d.vrY = 0;
        d.vrZ = (this.rand() - 0.5) * 2.4;
        d.maxLife = 0.65 + this.rand() * 0.55;
        d.life = d.maxLife;
        d.startScale = 1.2 + this.rand() * 0.6;
        d.endScale = 3.2 + this.rand() * 1.1;
        d.gravity = -1.4;
        d.drag = 2.0;
        d.bounce = 0;
        d.onGround = false;
        d.tileIndex = -1;
        d.colorHex = hexColor;
        d.alpha = 0.8;
      }
    }
  }

  /** Steps all active debris and dust slots with gravity, solid voxel bounce, friction, and expiration */
  step(dt: number, isSolidAt?: SolidQuery): { activeDebris: number; activeDust: number } {
    let activeDebris = 0;
    for (let i = 0; i < this.debris.length; i++) {
      const p = this.debris[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      activeDebris++;

      if (!p.onGround) {
        p.vy -= p.gravity * dt;
        const dragFactor = Math.max(0, 1 - p.drag * dt);
        p.vx *= dragFactor;
        p.vz *= dragFactor;

        const nx = p.x + p.vx * dt;
        const ny = p.y + p.vy * dt;
        const nz = p.z + p.vz * dt;

        // Solid floor collision & realistic bounce damping
        if (isSolidAt && p.vy < 0 && isSolidAt(Math.floor(nx), Math.floor(ny - 0.06), Math.floor(nz))) {
          p.y = Math.floor(ny - 0.06) + 1.06;
          p.x = nx;
          p.z = nz;
          if (Math.abs(p.vy) > 1.35 && p.bounce > 0.05) {
            p.vy = -p.vy * p.bounce;
            p.vx *= 0.66;
            p.vz *= 0.66;
            p.vrX *= 0.55;
            p.vrY *= 0.55;
            p.vrZ *= 0.55;
          } else {
            p.vy = 0;
            p.vx *= 0.45;
            p.vz *= 0.45;
            p.onGround = true;
          }
        } else {
          p.x = nx;
          p.y = ny;
          p.z = nz;
        }

        p.rx += p.vrX * dt;
        p.ry += p.vrY * dt;
        p.rz += p.vrZ * dt;
      } else {
        // Settle sliding debris on the ground with friction
        const groundDrag = Math.max(0, 1 - 7.5 * dt);
        p.vx *= groundDrag;
        p.vz *= groundDrag;
        p.x += p.vx * dt;
        p.z += p.vz * dt;
      }
    }

    let activeDust = 0;
    for (let i = 0; i < this.dust.length; i++) {
      const d = this.dust[i];
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        d.alpha = 0;
        continue;
      }
      activeDust++;
      d.vy -= d.gravity * dt;
      const dragFactor = Math.max(0, 1 - d.drag * dt);
      d.vx *= dragFactor;
      d.vy *= dragFactor;
      d.vz *= dragFactor;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.rz += d.vrZ * dt;
    }

    return { activeDebris, activeDust };
  }

  clear(): void {
    for (const p of this.debris) p.active = false;
    for (const d of this.dust) {
      d.active = false;
      d.alpha = 0;
    }
  }
}
