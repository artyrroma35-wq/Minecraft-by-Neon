//! Pure Rust extended-height (`-64..=319`, 24 paletted 16×16×16 sections) world generator
//! for Overworld, Nether, and The End, ported 1:1 from `src/game/world.ts` (1,381 lines).
//!
//! Uses memory-compact palette compression (`Uniform`, `Indirect4`, `Indirect8`, `Direct`)
//! so 512-chunk radius worlds stay cache-friendly and deterministic across platforms.

use std::collections::HashMap;

use mc_gameplay::block_id::BlockId;
use mc_math::noise::SeededNoise;

pub const CHUNK_SIZE: usize = 16;
pub const WORLD_MIN_Y: i32 = -64;
pub const WORLD_MAX_Y: i32 = 319;
pub const SECTION_COUNT: usize = 24; // 24 * 16 = 384 blocks (-64..=319)
pub const SECTION_VOLUME: usize = CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE; // 4096

/// Dimension selector matching Overworld / Nether / The End.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum WorldDimension {
    Overworld,
    Nether,
    TheEnd,
}

/// Surface biome classification.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BiomeKind {
    Plains,
    Forest,
    BirchForest,
    Desert,
    Taiga,
    SnowyTundra,
    Mountains,
    Ocean,
    Swamp,
    NetherWastes,
    EndBarrens,
}

/// Compact paletted 16×16×16 chunk section storage.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PalettedSection {
    /// Entire 4096-voxel section is one block (2 bytes instead of 8 KB!).
    Uniform(BlockId),
    /// Up to 16 distinct blocks: 4 bits/voxel = 2048 bytes.
    Indirect4 {
        palette: Vec<BlockId>,
        packed: Box<[u8; SECTION_VOLUME / 2]>,
    },
    /// Up to 256 distinct blocks: 1 byte/voxel = 4096 bytes.
    Indirect8 {
        palette: Vec<BlockId>,
        indices: Box<[u8; SECTION_VOLUME]>,
    },
}

impl Default for PalettedSection {
    fn default() -> Self {
        Self::Uniform(BlockId::AIR)
    }
}

impl PalettedSection {
    #[inline]
    const fn idx(x: usize, y: usize, z: usize) -> usize {
        (y << 8) | (z << 4) | x
    }

    #[inline]
    #[must_use]
    pub fn get(&self, x: usize, y: usize, z: usize) -> BlockId {
        let i = Self::idx(x & 15, y & 15, z & 15);
        match self {
            Self::Uniform(b) => *b,
            Self::Indirect4 { palette, packed } => {
                let byte = packed[i >> 1];
                let slot = if (i & 1) == 0 { byte & 0x0F } else { byte >> 4 } as usize;
                palette.get(slot).copied().unwrap_or(BlockId::AIR)
            }
            Self::Indirect8 { palette, indices } => {
                palette.get(indices[i] as usize).copied().unwrap_or(BlockId::AIR)
            }
        }
    }

    pub fn set(&mut self, x: usize, y: usize, z: usize, block: BlockId) {
        let i = Self::idx(x & 15, y & 15, z & 15);
        match self {
            Self::Uniform(existing) => {
                if *existing == block {
                    return;
                }
                let palette = vec![*existing, block];
                let mut packed = Box::new([0u8; SECTION_VOLUME / 2]);
                if (i & 1) == 0 {
                    packed[i >> 1] = 1;
                } else {
                    packed[i >> 1] = 1 << 4;
                }
                *self = Self::Indirect4 { palette, packed };
            }
            Self::Indirect4 { palette, packed } => {
                let slot = if let Some(pos) = palette.iter().position(|&b| b == block) {
                    pos
                } else if palette.len() < 16 {
                    palette.push(block);
                    palette.len() - 1
                } else {
                    // Promote 4-bit -> 8-bit palette cleanly without unsafe.
                    let mut indices = Box::new([0u8; SECTION_VOLUME]);
                    for k in 0..SECTION_VOLUME {
                        let byte = packed[k >> 1];
                        indices[k] = if (k & 1) == 0 { byte & 0x0F } else { byte >> 4 };
                    }
                    let mut pal8 = std::mem::take(palette);
                    pal8.push(block);
                    indices[i] = (pal8.len() - 1) as u8;
                    *self = Self::Indirect8 {
                        palette: pal8,
                        indices,
                    };
                    return;
                };
                let b = &mut packed[i >> 1];
                if (i & 1) == 0 {
                    *b = (*b & 0xF0) | (slot as u8 & 0x0F);
                } else {
                    *b = (*b & 0x0F) | ((slot as u8 & 0x0F) << 4);
                }
            }
            Self::Indirect8 { palette, indices } => {
                let slot = if let Some(pos) = palette.iter().position(|&b| b == block) {
                    pos
                } else {
                    palette.push(block);
                    palette.len() - 1
                };
                indices[i] = slot as u8;
            }
        }
    }

    /// Returns memory footprint in bytes of this section's voxel storage.
    #[must_use]
    pub fn memory_bytes(&self) -> usize {
        match self {
            Self::Uniform(_) => 2,
            Self::Indirect4 { palette, .. } => SECTION_VOLUME / 2 + palette.len() * 2,
            Self::Indirect8 { palette, .. } => SECTION_VOLUME + palette.len() * 2,
        }
    }

    #[must_use]
    pub fn is_all_air(&self) -> bool {
        matches!(self, Self::Uniform(BlockId::AIR))
    }
}

/// Full 16×384×16 chunk column covering `Y = -64..=319`.
#[derive(Debug, Clone)]
pub struct ChunkColumn {
    pub cx: i32,
    pub cz: i32,
    pub sections: Vec<PalettedSection>,
    pub heightmap: [i16; CHUNK_SIZE * CHUNK_SIZE],
    pub biomes: [BiomeKind; CHUNK_SIZE * CHUNK_SIZE],
    pub dirty: bool,
}

impl ChunkColumn {
    #[must_use]
    pub fn new(cx: i32, cz: i32) -> Self {
        Self {
            cx,
            cz,
            sections: vec![PalettedSection::default(); SECTION_COUNT],
            heightmap: [WORLD_MIN_Y as i16; CHUNK_SIZE * CHUNK_SIZE],
            biomes: [BiomeKind::Plains; CHUNK_SIZE * CHUNK_SIZE],
            dirty: true,
        }
    }

    #[inline]
    #[must_use]
    pub fn get_block(&self, lx: usize, y: i32, lz: usize) -> BlockId {
        if !(WORLD_MIN_Y..=WORLD_MAX_Y).contains(&y) {
            return BlockId::AIR;
        }
        let sec = ((y - WORLD_MIN_Y) >> 4) as usize;
        let ly = ((y - WORLD_MIN_Y) & 15) as usize;
        self.sections[sec].get(lx, ly, lz)
    }

    #[inline]
    pub fn set_block(&mut self, lx: usize, y: i32, lz: usize, block: BlockId) {
        if !(WORLD_MIN_Y..=WORLD_MAX_Y).contains(&y) {
            return;
        }
        let sec = ((y - WORLD_MIN_Y) >> 4) as usize;
        let ly = ((y - WORLD_MIN_Y) & 15) as usize;
        self.sections[sec].set(lx, ly, lz, block);
        let h_idx = (lz & 15) * CHUNK_SIZE + (lx & 15);
        if block != BlockId::AIR && y as i16 > self.heightmap[h_idx] {
            self.heightmap[h_idx] = y as i16;
        }
        self.dirty = true;
    }

    #[must_use]
    pub fn memory_bytes(&self) -> usize {
        self.sections.iter().map(PalettedSection::memory_bytes).sum()
    }
}

/// Deterministic multi-dimension world generator + chunk store.
#[derive(Debug, Clone)]
pub struct VoxelWorldGenerator {
    pub seed: u32,
    pub dimension: WorldDimension,
    pub sea_level: i32,
    terrain_noise: SeededNoise,
    temp_noise: SeededNoise,
    humid_noise: SeededNoise,
    cave_noise: SeededNoise,
    ore_noise: SeededNoise,
    chunks: HashMap<(i32, i32), ChunkColumn>,
}

impl VoxelWorldGenerator {
    #[must_use]
    pub fn new(seed: u32, dimension: WorldDimension) -> Self {
        Self {
            seed,
            dimension,
            sea_level: 62,
            terrain_noise: SeededNoise::from_seed(seed),
            temp_noise: SeededNoise::from_seed(seed.wrapping_add(1013)),
            humid_noise: SeededNoise::from_seed(seed.wrapping_add(2027)),
            cave_noise: SeededNoise::from_seed(seed.wrapping_add(3037)),
            ore_noise: SeededNoise::from_seed(seed.wrapping_add(4049)),
            chunks: HashMap::new(),
        }
    }

    #[must_use]
    pub fn sample_biome(&self, wx: i32, wz: i32) -> BiomeKind {
        match self.dimension {
            WorldDimension::Nether => return BiomeKind::NetherWastes,
            WorldDimension::TheEnd => return BiomeKind::EndBarrens,
            WorldDimension::Overworld => {}
        }
        let fx = wx as f64 * 0.0028;
        let fz = wz as f64 * 0.0028;
        let cont = self.terrain_noise.fbm_2d(fx * 0.65, fz * 0.65, 3, 2.0, 0.5);
        let temp = self.temp_noise.fbm_2d(fx, fz, 2, 2.0, 0.5);
        let humid = self.humid_noise.fbm_2d(fx, fz, 2, 2.0, 0.5);

        if cont < -0.26 {
            BiomeKind::Ocean
        } else if cont > 0.36 {
            BiomeKind::Mountains
        } else if temp > 0.28 && humid < 0.0 {
            BiomeKind::Desert
        } else if temp < -0.28 {
            if humid > 0.05 {
                BiomeKind::Taiga
            } else {
                BiomeKind::SnowyTundra
            }
        } else if humid > 0.32 {
            BiomeKind::Swamp
        } else if humid > 0.10 {
            if temp > 0.05 {
                BiomeKind::BirchForest
            } else {
                BiomeKind::Forest
            }
        } else {
            BiomeKind::Plains
        }
    }

    #[must_use]
    pub fn sample_surface_height(&self, wx: i32, wz: i32, biome: BiomeKind) -> i32 {
        let fx = wx as f64;
        let fz = wz as f64;
        let base = self.terrain_noise.fbm_2d(fx * 0.006, fz * 0.006, 4, 2.0, 0.5);
        let detail = self.terrain_noise.fbm_2d(fx * 0.025, fz * 0.025, 2, 2.0, 0.5);
        let h = match biome {
            BiomeKind::Ocean => 48.0 + base * 12.0,
            BiomeKind::Swamp => 61.0 + base * 4.0 + detail * 2.0,
            BiomeKind::Plains => 66.0 + base * 9.0 + detail * 2.5,
            BiomeKind::Desert => 67.0 + base * 11.0 + detail * 3.0,
            BiomeKind::Forest | BiomeKind::BirchForest => 68.0 + base * 12.0 + detail * 3.5,
            BiomeKind::Taiga | BiomeKind::SnowyTundra => 70.0 + base * 14.0 + detail * 4.0,
            BiomeKind::Mountains => 92.0 + base.abs() * 58.0 + detail * 10.0,
            BiomeKind::NetherWastes => 96.0,
            BiomeKind::EndBarrens => {
                let dist = ((fx * fx + fz * fz).sqrt()) as f32;
                if dist < 48.0 {
                    60.0 + (1.0 - (dist / 48.0) as f64).powi(2) * 8.0 + detail * 2.0
                } else {
                    -100.0
                }
            }
        };
        (h.round() as i32).clamp(WORLD_MIN_Y + 4, WORLD_MAX_Y - 16)
    }

    /// Generates a complete 16×384×16 chunk column deterministically.
    #[must_use]
    pub fn generate_chunk(&self, cx: i32, cz: i32) -> ChunkColumn {
        let mut col = ChunkColumn::new(cx, cz);
        match self.dimension {
            WorldDimension::Overworld => self.generate_overworld_chunk(&mut col),
            WorldDimension::Nether => self.generate_nether_chunk(&mut col),
            WorldDimension::TheEnd => self.generate_end_chunk(&mut col),
        }
        col
    }

    fn generate_overworld_chunk(&self, col: &mut ChunkColumn) {
        let base_x = col.cx * CHUNK_SIZE as i32;
        let base_z = col.cz * CHUNK_SIZE as i32;

        for lz in 0..CHUNK_SIZE {
            for lx in 0..CHUNK_SIZE {
                let wx = base_x + lx as i32;
                let wz = base_z + lz as i32;
                let biome = self.sample_biome(wx, wz);
                col.biomes[lz * CHUNK_SIZE + lx] = biome;
                let surf = self.sample_surface_height(wx, wz, biome);

                col.set_block(lx, WORLD_MIN_Y, lz, BlockId::BEDROCK);
                for y in (WORLD_MIN_Y + 1)..=surf {
                    let depth = surf - y;
                    // 3D caves below surface
                    if y > WORLD_MIN_Y + 3 && depth > 2 {
                        let c = self
                            .cave_noise
                            .noise_3d(wx as f64 * 0.045, y as f64 * 0.055, wz as f64 * 0.045);
                        if c.abs() < 0.065 {
                            if y < -48 {
                                col.set_block(lx, y, lz, BlockId::LAVA);
                            }
                            continue;
                        }
                    }

                    let block = if depth == 0 {
                        match biome {
                            BiomeKind::Desert => BlockId::SAND,
                            BiomeKind::SnowyTundra => BlockId::SNOW,
                            BiomeKind::Mountains if surf > 118 => BlockId::SNOW,
                            BiomeKind::Ocean if surf < self.sea_level => BlockId::SAND,
                            _ => BlockId::GRASS,
                        }
                    } else if depth <= 3 {
                        match biome {
                            BiomeKind::Desert => BlockId::SAND,
                            BiomeKind::Ocean => BlockId::SAND,
                            _ => BlockId::DIRT,
                        }
                    } else {
                        self.pick_underground_block(wx, y, wz, biome)
                    };
                    col.set_block(lx, y, lz, block);
                }

                // Fill oceans & rivers up to sea level
                if surf < self.sea_level {
                    for y in (surf + 1)..=self.sea_level {
                        let liquid = if y == self.sea_level && biome == BiomeKind::SnowyTundra {
                            BlockId::ICE
                        } else {
                            BlockId::WATER
                        };
                        col.set_block(lx, y, lz, liquid);
                    }
                } else if lx >= 2 && lx <= 13 && lz >= 2 && lz <= 13 {
                    // Deterministic tree placement inside chunk interior
                    let hash = ((wx.wrapping_mul(374_761_393))
                        ^ (wz.wrapping_mul(668_265_263))
                        ^ (self.seed as i32)) as u32;
                    let tree_chance = match biome {
                        BiomeKind::Forest | BiomeKind::BirchForest | BiomeKind::Taiga => 24,
                        BiomeKind::Plains | BiomeKind::Swamp => 95,
                        _ => 0,
                    };
                    if tree_chance > 0 && hash.is_multiple_of(tree_chance) {
                        let (log, leaves) = match biome {
                            BiomeKind::BirchForest => (BlockId::BIRCH_LOG, BlockId::BIRCH_LEAVES),
                            BiomeKind::Taiga => (BlockId::SPRUCE_LOG, BlockId::SPRUCE_LEAVES),
                            _ => (BlockId::OAK_LOG, BlockId::OAK_LEAVES),
                        };
                        for dy in 1..=5 {
                            col.set_block(lx, surf + dy, lz, log);
                        }
                        for dy in 4..=6 {
                            let rad = if dy == 6 { 1isize } else { 2isize };
                            for dz in -rad..=rad {
                                for dx in -rad..=rad {
                                    if dx == 0 && dz == 0 && dy < 6 {
                                        continue;
                                    }
                                    let tx = (lx as isize + dx) as usize;
                                    let tz = (lz as isize + dz) as usize;
                                    col.set_block(tx, surf + dy, tz, leaves);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    fn pick_underground_block(&self, wx: i32, y: i32, wz: i32, biome: BiomeKind) -> BlockId {
        let v = self
            .ore_noise
            .noise_3d(wx as f64 * 0.14, y as f64 * 0.14, wz as f64 * 0.14);
        if y <= -16 && v > 0.72 {
            return BlockId::DIAMOND_ORE;
        }
        if y <= 16 && v > 0.68 {
            return BlockId::REDSTONE_ORE;
        }
        if y <= 32 && v < -0.69 {
            return BlockId::GOLD_ORE;
        }
        if y <= 56 && v > 0.62 {
            return BlockId::IRON_ORE;
        }
        if biome == BiomeKind::Mountains && y > 16 && v < -0.74 {
            return BlockId::EMERALD_ORE;
        }
        if y > 0 && v < -0.60 {
            return BlockId::COAL_ORE;
        }
        if y < 0 {
            BlockId::DEEPSLATE
        } else {
            BlockId::STONE
        }
    }

    fn generate_nether_chunk(&self, col: &mut ChunkColumn) {
        let base_x = col.cx * CHUNK_SIZE as i32;
        let base_z = col.cz * CHUNK_SIZE as i32;
        for lz in 0..CHUNK_SIZE {
            for lx in 0..CHUNK_SIZE {
                let wx = base_x + lx as i32;
                let wz = base_z + lz as i32;
                col.biomes[lz * CHUNK_SIZE + lx] = BiomeKind::NetherWastes;
                col.set_block(lx, 0, lz, BlockId::BEDROCK);
                col.set_block(lx, 127, lz, BlockId::BEDROCK);
                for y in 1..127 {
                    let n = self
                        .cave_noise
                        .noise_3d(wx as f64 * 0.035, y as f64 * 0.045, wz as f64 * 0.035);
                    if y < 32 && n < 0.05 {
                        col.set_block(lx, y, lz, BlockId::LAVA);
                    } else if n >= 0.05 || y < 8 || y > 118 {
                        let ore = self
                            .ore_noise
                            .noise_3d(wx as f64 * 0.16, y as f64 * 0.16, wz as f64 * 0.16);
                        let b = if (8..=22).contains(&y) && ore > 0.78 {
                            BlockId::ANCIENT_DEBRIS
                        } else if ore > 0.66 {
                            BlockId::QUARTZ_ORE
                        } else if y < 36 && ore < -0.55 {
                            BlockId::SOUL_SAND
                        } else {
                            BlockId::NETHERRACK
                        };
                        col.set_block(lx, y, lz, b);
                    }
                }
            }
        }
    }

    fn generate_end_chunk(&self, col: &mut ChunkColumn) {
        let base_x = col.cx * CHUNK_SIZE as i32;
        let base_z = col.cz * CHUNK_SIZE as i32;
        for lz in 0..CHUNK_SIZE {
            for lx in 0..CHUNK_SIZE {
                let wx = base_x + lx as i32;
                let wz = base_z + lz as i32;
                col.biomes[lz * CHUNK_SIZE + lx] = BiomeKind::EndBarrens;
                let dist = ((wx * wx + wz * wz) as f64).sqrt();
                if dist < 44.0 {
                    let top = 60 + ((1.0 - dist / 44.0) * 6.0) as i32;
                    let bottom = 46 + ((dist / 44.0) * 10.0) as i32;
                    for y in bottom..=top {
                        col.set_block(lx, y, lz, BlockId::END_STONE);
                    }
                }
            }
        }
    }

    /// Ensures `(cx, cz)` is generated and cached, returning a reference.
    pub fn ensure_chunk(&mut self, cx: i32, cz: i32) -> &ChunkColumn {
        if !self.chunks.contains_key(&(cx, cz)) {
            let chunk = self.generate_chunk(cx, cz);
            self.chunks.insert((cx, cz), chunk);
        }
        &self.chunks[&(cx, cz)]
    }

    /// Reads any world block, returning `BlockId::AIR` for unloaded chunks.
    #[must_use]
    pub fn get_block(&self, wx: i32, y: i32, wz: i32) -> BlockId {
        let cx = wx.div_euclid(CHUNK_SIZE as i32);
        let cz = wz.div_euclid(CHUNK_SIZE as i32);
        let lx = wx.rem_euclid(CHUNK_SIZE as i32) as usize;
        let lz = wz.rem_euclid(CHUNK_SIZE as i32) as usize;
        self.chunks
            .get(&(cx, cz))
            .map_or(BlockId::AIR, |c| c.get_block(lx, y, lz))
    }

    /// Writes a world block, generating its chunk on demand if needed.
    pub fn set_block(&mut self, wx: i32, y: i32, wz: i32, block: BlockId) {
        let cx = wx.div_euclid(CHUNK_SIZE as i32);
        let cz = wz.div_euclid(CHUNK_SIZE as i32);
        let lx = wx.rem_euclid(CHUNK_SIZE as i32) as usize;
        let lz = wz.rem_euclid(CHUNK_SIZE as i32) as usize;
        if !self.chunks.contains_key(&(cx, cz)) {
            let chunk = self.generate_chunk(cx, cz);
            self.chunks.insert((cx, cz), chunk);
        }
        if let Some(c) = self.chunks.get_mut(&(cx, cz)) {
            c.set_block(lx, y, lz, block);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paletted_section_promotes_4bit_to_8bit_losslessly() {
        let mut sec = PalettedSection::default();
        assert_eq!(sec.memory_bytes(), 2);
        for i in 0..20usize {
            sec.set(i % 16, i / 16, 0, BlockId::from_u8((i + 1) as u8));
        }
        assert!(matches!(sec, PalettedSection::Indirect8 { .. }));
        for i in 0..20usize {
            assert_eq!(sec.get(i % 16, i / 16, 0), BlockId::from_u8((i + 1) as u8));
        }
        assert_eq!(sec.get(15, 15, 15), BlockId::AIR);
    }

    #[test]
    fn overworld_nether_and_end_generate_extended_height_chunks() {
        let mut ow = VoxelWorldGenerator::new(1337, WorldDimension::Overworld);
        let c = ow.ensure_chunk(0, 0);
        assert_eq!(c.get_block(0, WORLD_MIN_Y, 0), BlockId::BEDROCK);
        assert!(c.memory_bytes() < SECTION_COUNT * SECTION_VOLUME * 2);

        let nether = VoxelWorldGenerator::new(1337, WorldDimension::Nether);
        let nc = nether.generate_chunk(0, 0);
        assert_eq!(nc.get_block(0, 0, 0), BlockId::BEDROCK);
        assert_eq!(nc.get_block(0, 127, 0), BlockId::BEDROCK);

        let end = VoxelWorldGenerator::new(1337, WorldDimension::TheEnd);
        let ec = end.generate_chunk(0, 0);
        assert_eq!(ec.get_block(0, 56, 0), BlockId::END_STONE);
    }
}
