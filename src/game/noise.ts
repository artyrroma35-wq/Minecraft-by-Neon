/**
 * Deterministic seeded PRNG & fast 2D/3D gradient noise for voxel terrain generation.
 */

export function hashString(seed: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Branchless 2D & 3D gradient LUTs matching exact original grad2/grad3 math
const GRAD2_X = new Float32Array([1, -1, 1, -1, 2, 2, -2, -2]);
const GRAD2_Y = new Float32Array([2, 2, -2, -2, 1, -1, 1, -1]);

const GRAD3_X = new Float32Array([1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0, 1, 0, -1, 0]);
const GRAD3_Y = new Float32Array([1, 1, -1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1]);
const GRAD3_Z = new Float32Array([0, 0, 0, 0, 1, 1, -1, -1, 1, 1, -1, -1, 0, 1, 0, -1]);

export class SeededNoise {
  private readonly perm: Uint8Array;
  private readonly permMod8: Uint8Array;
  private readonly permMod16: Uint8Array;
  private readonly seedSalt: number;

  constructor(seed: number | string) {
    const numericSeed = typeof seed === 'string' ? hashString(seed) : seed >>> 0;
    const rng = mulberry32(numericSeed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    this.perm = new Uint8Array(512);
    this.permMod8 = new Uint8Array(512);
    this.permMod16 = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
      const v = p[i & 255];
      this.perm[i] = v;
      this.permMod8[i] = v & 7;
      this.permMod16[i] = v & 15;
    }
    this.seedSalt = this.perm[0] * 131;
  }

  noise2D(x: number, y: number): number {
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const X = fx & 255;
    const Y = fy & 255;
    const xf = x - fx;
    const yf = y - fy;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);

    const p = this.perm;
    const pm8 = this.permMod8;
    const pX = p[X];
    const pX1 = p[X + 1];
    const aa = pm8[pX + Y];
    const ab = pm8[pX + Y + 1];
    const ba = pm8[pX1 + Y];
    const bb = pm8[pX1 + Y + 1];

    const xf1 = xf - 1;
    const yf1 = yf - 1;

    const gAA = GRAD2_X[aa] * xf + GRAD2_Y[aa] * yf;
    const gBA = GRAD2_X[ba] * xf1 + GRAD2_Y[ba] * yf;
    const gAB = GRAD2_X[ab] * xf + GRAD2_Y[ab] * yf1;
    const gBB = GRAD2_X[bb] * xf1 + GRAD2_Y[bb] * yf1;

    const x1 = gAA + u * (gBA - gAA);
    const x2 = gAB + u * (gBB - gAB);
    return (x1 + v * (x2 - x1)) * 0.45;
  }

  noise3D(x: number, y: number, z: number): number {
    const fx = Math.floor(x);
    const fy = Math.floor(y);
    const fz = Math.floor(z);
    const X = fx & 255;
    const Y = fy & 255;
    const Z = fz & 255;
    const xf = x - fx;
    const yf = y - fy;
    const zf = z - fz;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const w = zf * zf * zf * (zf * (zf * 6 - 15) + 10);

    const p = this.perm;
    const pm16 = this.permMod16;
    const A = p[X] + Y;
    const AA = p[A] + Z;
    const AB = p[A + 1] + Z;
    const B = p[X + 1] + Y;
    const BA = p[B] + Z;
    const BB = p[B + 1] + Z;

    const xf1 = xf - 1;
    const yf1 = yf - 1;
    const zf1 = zf - 1;

    const h000 = pm16[AA];
    const h100 = pm16[BA];
    const h010 = pm16[AB];
    const h110 = pm16[BB];
    const h001 = pm16[AA + 1];
    const h101 = pm16[BA + 1];
    const h011 = pm16[AB + 1];
    const h111 = pm16[BB + 1];

    const g000 = GRAD3_X[h000] * xf + GRAD3_Y[h000] * yf + GRAD3_Z[h000] * zf;
    const g100 = GRAD3_X[h100] * xf1 + GRAD3_Y[h100] * yf + GRAD3_Z[h100] * zf;
    const g010 = GRAD3_X[h010] * xf + GRAD3_Y[h010] * yf1 + GRAD3_Z[h010] * zf;
    const g110 = GRAD3_X[h110] * xf1 + GRAD3_Y[h110] * yf1 + GRAD3_Z[h110] * zf;

    const x1 = g000 + u * (g100 - g000);
    const x2 = g010 + u * (g110 - g010);
    const y1 = x1 + v * (x2 - x1);

    const g001 = GRAD3_X[h001] * xf + GRAD3_Y[h001] * yf + GRAD3_Z[h001] * zf1;
    const g101 = GRAD3_X[h101] * xf1 + GRAD3_Y[h101] * yf + GRAD3_Z[h101] * zf1;
    const g011 = GRAD3_X[h011] * xf + GRAD3_Y[h011] * yf1 + GRAD3_Z[h011] * zf1;
    const g111 = GRAD3_X[h111] * xf1 + GRAD3_Y[h111] * yf1 + GRAD3_Z[h111] * zf1;

    const x3 = g001 + u * (g101 - g001);
    const x4 = g011 + u * (g111 - g011);
    const y2 = x3 + v * (x4 - x3);

    return y1 + w * (y2 - y1);
  }

  fbm2D(x: number, y: number, octaves = 4, lacunarity = 2.0, gain = 0.5): number {
    // Fast unrolled paths for the 3 dominant terrain octave counts (2, 3, 4) with default lacunarity/gain
    if (lacunarity === 2.0 && gain === 0.5) {
      if (octaves === 2) {
        return (this.noise2D(x, y) + this.noise2D(x * 2, y * 2) * 0.5) * (2 / 3);
      }
      if (octaves === 3) {
        return (
          (this.noise2D(x, y) +
            this.noise2D(x * 2, y * 2) * 0.5 +
            this.noise2D(x * 4, y * 4) * 0.25) *
          (4 / 7)
        );
      }
      if (octaves === 4) {
        return (
          (this.noise2D(x, y) +
            this.noise2D(x * 2, y * 2) * 0.5 +
            this.noise2D(x * 4, y * 4) * 0.25 +
            this.noise2D(x * 8, y * 8) * 0.125) *
          (8 / 15)
        );
      }
    }

    let total = 0;
    let amplitude = 1;
    let frequency = 1;
    let maxAmplitude = 0;
    for (let i = 0; i < octaves; i++) {
      total += this.noise2D(x * frequency, y * frequency) * amplitude;
      maxAmplitude += amplitude;
      amplitude *= gain;
      frequency *= lacunarity;
    }
    return total / maxAmplitude;
  }

  /** Deterministic [0, 1) hash for integer 2D/3D coordinates */
  coordHash(x: number, y: number, z = 0): number {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647) + this.seedSalt;
    n = (n ^ (n >>> 13)) >>> 0;
    n = Math.imul(n, 1274126177) >>> 0;
    return ((n ^ (n >>> 16)) >>> 0) * 2.3283064365386963e-10;
  }
}
