//! Port of `src/game/noise.ts`.
//!
//! Deterministic FNV-1a string hashing, Mulberry32 PRNG, branchless 2D/3D gradient
//! noise, unrolled FBM octaves, and deterministic 3D integer coordinate hashing.

/// FNV-1a 32-bit string hash matching JS `hashString` bit-for-bit over UTF-16 code units.
#[must_use]
#[inline]
pub fn hash_string(seed: &str) -> u32 {
    let mut h: u32 = 2_166_136_261;
    for unit in seed.encode_utf16() {
        h ^= u32::from(unit);
        h = h.wrapping_mul(16_777_619);
    }
    h
}

/// Deterministic Mulberry32 PRNG matching JS `mulberry32` bit-for-bit.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Mulberry32 {
    state: u32,
}

impl Mulberry32 {
    #[must_use]
    #[inline(always)]
    pub const fn new(seed: u32) -> Self {
        Self { state: seed }
    }

    /// Generates the next uniform `f64` in `[0.0, 1.0)`.
    #[must_use]
    #[inline(always)]
    pub fn next_f64(&mut self) -> f64 {
        self.state = self.state.wrapping_add(0x6d2b_79f5);
        let a = self.state;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = (t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t))) ^ t;
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
}

const GRAD2_X: [f64; 8] = [1.0, -1.0, 1.0, -1.0, 2.0, 2.0, -2.0, -2.0];
const GRAD2_Y: [f64; 8] = [2.0, 2.0, -2.0, -2.0, 1.0, -1.0, 1.0, -1.0];

const GRAD3_X: [f64; 16] = [
    1.0, -1.0, 1.0, -1.0, 1.0, -1.0, 1.0, -1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, -1.0, 0.0,
];
const GRAD3_Y: [f64; 16] = [
    1.0, 1.0, -1.0, -1.0, 0.0, 0.0, 0.0, 0.0, 1.0, -1.0, 1.0, -1.0, 1.0, -1.0, 1.0, -1.0,
];
const GRAD3_Z: [f64; 16] = [
    0.0, 0.0, 0.0, 0.0, 1.0, 1.0, -1.0, -1.0, 1.0, 1.0, -1.0, -1.0, 0.0, 1.0, 0.0, -1.0,
];

/// Stack-allocated, cache-friendly seeded 2D/3D gradient noise generator.
#[derive(Debug, Clone)]
pub struct SeededNoise {
    perm: [u8; 512],
    perm_mod8: [u8; 512],
    perm_mod16: [u8; 512],
    seed_salt: i32,
}

impl SeededNoise {
    /// Constructs a `SeededNoise` from a numeric `u32` seed.
    #[must_use]
    pub fn from_seed(seed: u32) -> Self {
        let mut rng = Mulberry32::new(seed);
        let mut p = [0u8; 256];
        let mut i = 0usize;
        while i < 256 {
            p[i] = i as u8;
            i += 1;
        }
        for i in (1..256).rev() {
            let j = (rng.next_f64() * ((i + 1) as f64)).floor() as usize;
            p.swap(i, j);
        }

        let mut perm = [0u8; 512];
        let mut perm_mod8 = [0u8; 512];
        let mut perm_mod16 = [0u8; 512];
        for i in 0..512 {
            let v = p[i & 255];
            perm[i] = v;
            perm_mod8[i] = v & 7;
            perm_mod16[i] = v & 15;
        }
        let seed_salt = i32::from(perm[0]).wrapping_mul(131);
        Self {
            perm,
            perm_mod8,
            perm_mod16,
            seed_salt,
        }
    }

    /// Constructs a `SeededNoise` from an arbitrary string seed (hashed via FNV-1a).
    #[must_use]
    pub fn from_seed_str(seed: &str) -> Self {
        Self::from_seed(hash_string(seed))
    }

    /// Evaluates smooth 2D gradient noise scaled by `0.45`.
    #[must_use]
    #[inline(always)]
    pub fn noise_2d(&self, x: f64, y: f64) -> f64 {
        let fx = x.floor();
        let fy = y.floor();
        let xi = ((fx as i64) & 255) as usize;
        let yi = ((fy as i64) & 255) as usize;
        let xf = x - fx;
        let yf = y - fy;
        let u = xf * xf * xf * (xf * (xf * 6.0 - 15.0) + 10.0);
        let v = yf * yf * yf * (yf * (yf * 6.0 - 15.0) + 10.0);

        let p_x = usize::from(self.perm[xi]);
        let p_x1 = usize::from(self.perm[xi + 1]);
        let aa = usize::from(self.perm_mod8[p_x + yi]);
        let ab = usize::from(self.perm_mod8[p_x + yi + 1]);
        let ba = usize::from(self.perm_mod8[p_x1 + yi]);
        let bb = usize::from(self.perm_mod8[p_x1 + yi + 1]);

        let xf1 = xf - 1.0;
        let yf1 = yf - 1.0;

        let g_aa = GRAD2_X[aa] * xf + GRAD2_Y[aa] * yf;
        let g_ba = GRAD2_X[ba] * xf1 + GRAD2_Y[ba] * yf;
        let g_ab = GRAD2_X[ab] * xf + GRAD2_Y[ab] * yf1;
        let g_bb = GRAD2_X[bb] * xf1 + GRAD2_Y[bb] * yf1;

        let x1 = g_aa + u * (g_ba - g_aa);
        let x2 = g_ab + u * (g_bb - g_ab);
        (x1 + v * (x2 - x1)) * 0.45
    }

    /// Evaluates smooth 3D gradient noise for caves, overhangs, and volumetric clouds.
    #[must_use]
    #[inline(always)]
    pub fn noise_3d(&self, x: f64, y: f64, z: f64) -> f64 {
        let fx = x.floor();
        let fy = y.floor();
        let fz = z.floor();
        let xi = ((fx as i64) & 255) as usize;
        let yi = ((fy as i64) & 255) as usize;
        let zi = ((fz as i64) & 255) as usize;
        let xf = x - fx;
        let yf = y - fy;
        let zf = z - fz;
        let u = xf * xf * xf * (xf * (xf * 6.0 - 15.0) + 10.0);
        let v = yf * yf * yf * (yf * (yf * 6.0 - 15.0) + 10.0);
        let w = zf * zf * zf * (zf * (zf * 6.0 - 15.0) + 10.0);

        let a = usize::from(self.perm[xi]) + yi;
        let aa = usize::from(self.perm[a]) + zi;
        let ab = usize::from(self.perm[a + 1]) + zi;
        let b = usize::from(self.perm[xi + 1]) + yi;
        let ba = usize::from(self.perm[b]) + zi;
        let bb = usize::from(self.perm[b + 1]) + zi;

        let xf1 = xf - 1.0;
        let yf1 = yf - 1.0;
        let zf1 = zf - 1.0;

        let h000 = usize::from(self.perm_mod16[aa]);
        let h100 = usize::from(self.perm_mod16[ba]);
        let h010 = usize::from(self.perm_mod16[ab]);
        let h110 = usize::from(self.perm_mod16[bb]);
        let h001 = usize::from(self.perm_mod16[aa + 1]);
        let h101 = usize::from(self.perm_mod16[ba + 1]);
        let h011 = usize::from(self.perm_mod16[ab + 1]);
        let h111 = usize::from(self.perm_mod16[bb + 1]);

        let g000 = GRAD3_X[h000] * xf + GRAD3_Y[h000] * yf + GRAD3_Z[h000] * zf;
        let g100 = GRAD3_X[h100] * xf1 + GRAD3_Y[h100] * yf + GRAD3_Z[h100] * zf;
        let g010 = GRAD3_X[h010] * xf + GRAD3_Y[h010] * yf1 + GRAD3_Z[h010] * zf;
        let g110 = GRAD3_X[h110] * xf1 + GRAD3_Y[h110] * yf1 + GRAD3_Z[h110] * zf;

        let x1 = g000 + u * (g100 - g000);
        let x2 = g010 + u * (g110 - g010);
        let y1 = x1 + v * (x2 - x1);

        let g001 = GRAD3_X[h001] * xf + GRAD3_Y[h001] * yf + GRAD3_Z[h001] * zf1;
        let g101 = GRAD3_X[h101] * xf1 + GRAD3_Y[h101] * yf + GRAD3_Z[h101] * zf1;
        let g011 = GRAD3_X[h011] * xf + GRAD3_Y[h011] * yf1 + GRAD3_Z[h011] * zf1;
        let g111 = GRAD3_X[h111] * xf1 + GRAD3_Y[h111] * yf1 + GRAD3_Z[h111] * zf1;

        let x3 = g001 + u * (g101 - g001);
        let x4 = g011 + u * (g111 - g011);
        let y2 = x3 + v * (x4 - x3);

        y1 + w * (y2 - y1)
    }

    /// Evaluates fractal Brownian motion in 2D with unrolled fast paths for 2, 3, and 4 octaves.
    #[must_use]
    #[inline(always)]
    pub fn fbm_2d(&self, x: f64, y: f64, octaves: u32, lacunarity: f64, gain: f64) -> f64 {
        if lacunarity == 2.0 && gain == 0.5 {
            match octaves {
                2 => {
                    return (self.noise_2d(x, y) + self.noise_2d(x * 2.0, y * 2.0) * 0.5)
                        * (2.0 / 3.0);
                }
                3 => {
                    return (self.noise_2d(x, y)
                        + self.noise_2d(x * 2.0, y * 2.0) * 0.5
                        + self.noise_2d(x * 4.0, y * 4.0) * 0.25)
                        * (4.0 / 7.0);
                }
                4 => {
                    return (self.noise_2d(x, y)
                        + self.noise_2d(x * 2.0, y * 2.0) * 0.5
                        + self.noise_2d(x * 4.0, y * 4.0) * 0.25
                        + self.noise_2d(x * 8.0, y * 8.0) * 0.125)
                        * (8.0 / 15.0);
                }
                _ => {}
            }
        }

        if octaves == 0 {
            return 0.0;
        }

        let mut total = 0.0;
        let mut amplitude = 1.0;
        let mut frequency = 1.0;
        let mut max_amplitude = 0.0;
        for _ in 0..octaves {
            total += self.noise_2d(x * frequency, y * frequency) * amplitude;
            max_amplitude += amplitude;
            amplitude *= gain;
            frequency *= lacunarity;
        }
        total / max_amplitude
    }

    /// Deterministic `[0.0, 1.0)` hash for integer 2D/3D coordinates matching JS `coordHash`.
    #[must_use]
    #[inline(always)]
    pub fn coord_hash(&self, x: i32, y: i32, z: i32) -> f64 {
        let mut n = (x
            .wrapping_mul(374_761_393)
            .wrapping_add(y.wrapping_mul(668_265_263))
            .wrapping_add(z.wrapping_mul(2_147_483_647))
            .wrapping_add(self.seed_salt)) as u32;
        n ^= n >> 13;
        n = n.wrapping_mul(1_274_126_177);
        f64::from(n ^ (n >> 16)) * 2.328_306_436_538_696_3e-10
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fnv1a_hash_is_deterministic_and_non_trivial() {
        assert_eq!(hash_string(""), 2_166_136_261);
        assert_eq!(hash_string("blockcraft"), hash_string("blockcraft"));
        assert_ne!(hash_string("world-a"), hash_string("world-b"));
    }

    #[test]
    fn mulberry32_produces_bounded_deterministic_sequence() {
        let mut a = Mulberry32::new(42);
        let mut b = Mulberry32::new(42);
        for _ in 0..64 {
            let va = a.next_f64();
            let vb = b.next_f64();
            assert_eq!(va, vb);
            assert!((0.0..1.0).contains(&va));
        }
    }

    #[test]
    fn seeded_noise_is_deterministic_and_smooth() {
        let n1 = SeededNoise::from_seed_str("canary-seed");
        let n2 = SeededNoise::from_seed_str("canary-seed");
        assert_eq!(n1.noise_2d(12.34, -56.78), n2.noise_2d(12.34, -56.78));
        assert_eq!(n1.noise_3d(1.5, 2.5, 3.5), n2.noise_3d(1.5, 2.5, 3.5));
        assert_eq!(n1.fbm_2d(3.1, 4.2, 4, 2.0, 0.5), n2.fbm_2d(3.1, 4.2, 4, 2.0, 0.5));

        let a = n1.noise_2d(10.0, 10.0);
        let b = n1.noise_2d(10.01, 10.01);
        assert!((a - b).abs() < 0.05);

        let h = n1.coord_hash(12, 34, -56);
        assert!((0.0..1.0).contains(&h));
        assert_eq!(h, n2.coord_hash(12, 34, -56));
    }
}
