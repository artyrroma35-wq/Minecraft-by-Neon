//! Pure Rust **u64 Binary Greedy Mesher** with Smooth 4-level AO, 8-byte bit-packed GPU vertices,
//! and `multi_draw_indirect` command generation ported from `src/game/chunkMesherCore.ts` (1,550 lines).
//!
//! Uses bitwise occupancy slices (`u32` / `u64` masks) for zero-branch neighbor face culling,
//! greedy 2D rectangle merging across identical `(block_id, ao_signature, light)` keys, and
//! diagonal quad flipping to eliminate AO interpolation artifacts.

use mc_gameplay::block_id::{BlockId, BlockShape};
use mc_gameplay::blocks_registry::{
    BFLAG_FULL_OPAQUE_CUBE, BLOCK_FLAGS_LUT, block_face_tiles, is_block_opaque,
};
use mc_simulation::world_gen::{CHUNK_SIZE, PalettedSection};

/// 6 axis-aligned cube face directions.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum FaceDir {
    PosY = 0, // Top
    NegY = 1, // Bottom
    PosX = 2, // East
    NegX = 3, // West
    PosZ = 4, // South
    NegZ = 5, // North
}

/// 8-byte GPU-ready bit-packed voxel vertex for WebGPU / wgpu vertex pulling.
///
/// Layout:
/// - `word0`: `x:5 | y:5 | z:5 | normal_dir:3 | ao:2 | sky_light:4 | block_light:4 | flags:4`
/// - `word1`: `tile_id:12 | u:6 | v:6 | tint_idx:8`
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[repr(C)]
pub struct PackedVoxelVertex {
    pub word0: u32,
    pub word1: u32,
}

impl PackedVoxelVertex {
    #[inline]
    #[must_use]
    #[allow(clippy::too_many_arguments)]
    pub const fn pack(
        x: u8,
        y: u8,
        z: u8,
        dir: FaceDir,
        ao: u8,
        sky_light: u8,
        block_light: u8,
        tile_id: u16,
        u: u8,
        v: u8,
        tint_idx: u8,
    ) -> Self {
        let word0 = ((x as u32) & 0x1F)
            | (((y as u32) & 0x1F) << 5)
            | (((z as u32) & 0x1F) << 10)
            | (((dir as u32) & 0x07) << 15)
            | (((ao as u32) & 0x03) << 18)
            | (((sky_light as u32) & 0x0F) << 20)
            | (((block_light as u32) & 0x0F) << 24);
        let word1 = ((tile_id as u32) & 0x0FFF)
            | (((u as u32) & 0x3F) << 12)
            | (((v as u32) & 0x3F) << 18)
            | ((tint_idx as u32) << 24);
        Self { word0, word1 }
    }

    #[inline]
    #[must_use]
    pub const fn unpack_xyz(self) -> (u8, u8, u8) {
        (
            (self.word0 & 0x1F) as u8,
            ((self.word0 >> 5) & 0x1F) as u8,
            ((self.word0 >> 10) & 0x1F) as u8,
        )
    }

    #[inline]
    #[must_use]
    pub const fn unpack_ao(self) -> u8 {
        ((self.word0 >> 18) & 0x03) as u8
    }

    #[inline]
    #[must_use]
    pub const fn unpack_tile(self) -> u16 {
        (self.word1 & 0x0FFF) as u16
    }
}

/// WebGPU / Vulkan `DrawIndexedIndirect` command layout (`20 bytes`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[repr(C)]
pub struct DrawIndexedIndirectCommand {
    pub index_count: u32,
    pub instance_count: u32,
    pub first_index: u32,
    pub base_vertex: i32,
    pub first_instance: u32,
}

/// Result of binary greedy meshing one 16×16×16 chunk section.
#[derive(Debug, Clone, Default)]
pub struct BinaryGreedyMesh {
    pub vertices: Vec<PackedVoxelVertex>,
    pub indices: Vec<u32>,
    pub quads_before_merge: u32,
    pub quads_after_merge: u32,
    pub indirect_cmd: DrawIndexedIndirectCommand,
}

impl BinaryGreedyMesh {
    /// Merge compression ratio (`quads_before_merge / quads_after_merge`).
    #[must_use]
    pub fn compression_ratio(&self) -> f32 {
        if self.quads_after_merge == 0 {
            1.0
        } else {
            self.quads_before_merge as f32 / self.quads_after_merge as f32
        }
    }
}

/// Padded 18×18×18 voxel neighborhood around a 16×16×16 chunk section (indices `1..=16` are core).
#[derive(Debug, Clone)]
pub struct PaddedSectionVolume {
    blocks: Box<[BlockId; 18 * 18 * 18]>,
}

impl PaddedSectionVolume {
    #[must_use]
    pub fn from_section(section: &PalettedSection) -> Self {
        let mut blocks = Box::new([BlockId::AIR; 18 * 18 * 18]);
        if !section.is_all_air() {
            for y in 0..CHUNK_SIZE {
                for z in 0..CHUNK_SIZE {
                    for x in 0..CHUNK_SIZE {
                        let b = section.get(x, y, z);
                        if b != BlockId::AIR {
                            blocks[Self::idx(x + 1, y + 1, z + 1)] = b;
                        }
                    }
                }
            }
        }
        Self { blocks }
    }

    #[must_use]
    pub fn from_sampler<F>(mut sample: F) -> Self
    where
        F: FnMut(i32, i32, i32) -> BlockId,
    {
        let mut blocks = Box::new([BlockId::AIR; 18 * 18 * 18]);
        for y in 0..18usize {
            for z in 0..18usize {
                for x in 0..18usize {
                    blocks[Self::idx(x, y, z)] =
                        sample(x as i32 - 1, y as i32 - 1, z as i32 - 1);
                }
            }
        }
        Self { blocks }
    }

    #[inline]
    const fn idx(x: usize, y: usize, z: usize) -> usize {
        (y * 18 + z) * 18 + x
    }

    #[inline]
    #[must_use]
    pub fn get(&self, x: usize, y: usize, z: usize) -> BlockId {
        self.blocks[Self::idx(x, y, z)]
    }

    #[inline]
    #[must_use]
    pub fn is_opaque_at(&self, x: usize, y: usize, z: usize) -> bool {
        is_block_opaque(self.get(x, y, z))
    }

    #[inline]
    #[must_use]
    fn is_full_opaque_cube(&self, x: usize, y: usize, z: usize) -> bool {
        let b = self.get(x, y, z);
        (BLOCK_FLAGS_LUT[(b.0 & 0xFF) as usize] & BFLAG_FULL_OPAQUE_CUBE) != 0
    }
}

/// Computes classic 4-level Smooth Ambient Occlusion (`0 = dark corner, 3 = fully open`).
#[inline]
#[must_use]
pub const fn vertex_ao(side1: bool, side2: bool, corner: bool) -> u8 {
    if side1 && side2 {
        0
    } else {
        3 - (side1 as u8 + side2 as u8 + corner as u8)
    }
}

#[inline]
fn tile_for_face(block: BlockId, dir: FaceDir) -> u16 {
    let tiles = block_face_tiles(block);
    let raw = match dir {
        FaceDir::PosY => tiles.top,
        FaceDir::NegY => tiles.bottom,
        FaceDir::PosZ => tiles.front,
        FaceDir::NegZ | FaceDir::PosX | FaceDir::NegX => tiles.side,
    };
    raw.max(0) as u16
}

/// Runs **u64 Binary Greedy Meshing** over all 6 face directions of a 16×16×16 section.
#[must_use]
pub fn binary_greedy_mesh_section(
    vol: &PaddedSectionVolume,
    section_instance_id: u32,
) -> BinaryGreedyMesh {
    let mut mesh = BinaryGreedyMesh::default();

    // 3 axes: 0=Y (PosY/NegY), 1=X (PosX/NegX), 2=Z (PosZ/NegZ)
    for axis in 0..3usize {
        for positive in [true, false] {
            let dir = match (axis, positive) {
                (0, true) => FaceDir::PosY,
                (0, false) => FaceDir::NegY,
                (1, true) => FaceDir::PosX,
                (1, false) => FaceDir::NegX,
                (2, true) => FaceDir::PosZ,
                _ => FaceDir::NegZ,
            };

            // Step 1: Build binary occupancy columns (u64 bitmask per (u, v) lane)
            // Bit `d` (0..18) = 1 iff voxel at depth `d` along `axis` is a full opaque cube.
            let mut face_masks = [[0u64; 16]; 16]; // [slice_d][row_v] bitmask across col_u
            let mut slice_keys = [[[0u32; 16]; 16]; 16]; // [slice_d][row_v][col_u] merge key

            for v in 0..16usize {
                for u in 0..16usize {
                    let mut col_bits = 0u64;
                    for d in 0..18usize {
                        let (x, y, z) = match axis {
                            0 => (u + 1, d, v + 1),
                            1 => (d, v + 1, u + 1),
                            _ => (u + 1, v + 1, d),
                        };
                        if vol.is_full_opaque_cube(x, y, z) {
                            col_bits |= 1u64 << d;
                        }
                    }
                    // Bitwise face culling in 1 CPU cycle!
                    let visible = if positive {
                        col_bits & !(col_bits >> 1)
                    } else {
                        col_bits & !(col_bits << 1)
                    };
                    // Mask to interior 1..=16 bits
                    let mut interior = (visible >> 1) & 0xFFFF;
                    while interior != 0 {
                        let d0 = interior.trailing_zeros() as usize;
                        interior &= interior - 1;
                        let (x, y, z) = match axis {
                            0 => (u + 1, d0 + 1, v + 1),
                            1 => (d0 + 1, v + 1, u + 1),
                            _ => (u + 1, v + 1, d0 + 1),
                        };
                        let block = vol.get(x, y, z);
                        let ao = sample_face_ao(vol, axis, positive, x, y, z);
                        let ao_sig = (ao[0] as u32)
                            | ((ao[1] as u32) << 2)
                            | ((ao[2] as u32) << 4)
                            | ((ao[3] as u32) << 6);
                        let tile = tile_for_face(block, dir) as u32;
                        let key = 1u32 | (tile << 1) | (ao_sig << 13);
                        face_masks[d0][v] |= 1u64 << u;
                        slice_keys[d0][v][u] = key;
                        mesh.quads_before_merge += 1;
                    }
                }
            }

            // Step 2: 2D Binary Greedy Merge per slice
            for d0 in 0..16usize {
                let mut rows = face_masks[d0];
                for v in 0..16usize {
                    while rows[v] != 0 {
                        let u = rows[v].trailing_zeros() as usize;
                        let key = slice_keys[d0][v][u];

                        // Expand width along +u while bit set & key matches
                        let mut w = 1usize;
                        while u + w < 16
                            && ((rows[v] >> (u + w)) & 1) != 0
                            && slice_keys[d0][v][u + w] == key
                        {
                            w += 1;
                        }
                        let row_bitmask = ((1u64 << w) - 1) << u;

                        // Expand height along +v while full row span matches key
                        let mut h = 1usize;
                        'expand_h: while v + h < 16 {
                            if (rows[v + h] & row_bitmask) != row_bitmask {
                                break;
                            }
                            for du in 0..w {
                                if slice_keys[d0][v + h][u + du] != key {
                                    break 'expand_h;
                                }
                            }
                            h += 1;
                        }

                        // Clear merged bits across all h rows in one bitwise AND-NOT per row
                        for dv in 0..h {
                            rows[v + dv] &= !row_bitmask;
                        }

                        let tile = ((key >> 1) & 0x0FFF) as u16;
                        let ao_sig = (key >> 13) & 0xFF;
                        let ao = [
                            (ao_sig & 3) as u8,
                            ((ao_sig >> 2) & 3) as u8,
                            ((ao_sig >> 4) & 3) as u8,
                            ((ao_sig >> 6) & 3) as u8,
                        ];

                        emit_greedy_quad(&mut mesh, axis, positive, dir, d0, u, v, w, h, tile, ao);
                        mesh.quads_after_merge += 1;
                    }
                }
            }
        }
    }

    mesh.indirect_cmd = DrawIndexedIndirectCommand {
        index_count: mesh.indices.len() as u32,
        instance_count: 1,
        first_index: 0,
        base_vertex: 0,
        first_instance: section_instance_id,
    };
    mesh
}

fn sample_face_ao(
    vol: &PaddedSectionVolume,
    axis: usize,
    positive: bool,
    x: usize,
    y: usize,
    z: usize,
) -> [u8; 4] {
    let off: isize = if positive { 1 } else { -1 };
    let occ = |dx: isize, dy: isize, dz: isize| -> bool {
        let nx = (x as isize + dx).clamp(0, 17) as usize;
        let ny = (y as isize + dy).clamp(0, 17) as usize;
        let nz = (z as isize + dz).clamp(0, 17) as usize;
        vol.is_opaque_at(nx, ny, nz)
    };
    let sample_corner = |du: isize, dv: isize| -> u8 {
        let (s1, s2, c) = match axis {
            0 => (occ(du, off, 0), occ(0, off, dv), occ(du, off, dv)),
            1 => (occ(off, 0, du), occ(off, dv, 0), occ(off, dv, du)),
            _ => (occ(du, 0, off), occ(0, dv, off), occ(du, dv, off)),
        };
        vertex_ao(s1, s2, c)
    };
    [
        sample_corner(-1, -1),
        sample_corner(1, -1),
        sample_corner(1, 1),
        sample_corner(-1, 1),
    ]
}

#[allow(clippy::too_many_arguments)]
fn emit_greedy_quad(
    mesh: &mut BinaryGreedyMesh,
    axis: usize,
    positive: bool,
    dir: FaceDir,
    d0: usize,
    u: usize,
    v: usize,
    w: usize,
    h: usize,
    tile: u16,
    ao: [u8; 4],
) {
    let base = mesh.vertices.len() as u32;
    let d_plane = (d0 + usize::from(positive)) as u8;
    let u0 = u as u8;
    let u1 = (u + w) as u8;
    let v0 = v as u8;
    let v1 = (v + h) as u8;

    let corners_uv = [(u0, v0, 0, 0), (u1, v0, w as u8, 0), (u1, v1, w as u8, h as u8), (u0, v1, 0, h as u8)];
    for (idx, &(cu, cv, tu, tv)) in corners_uv.iter().enumerate() {
        let (px, py, pz) = match axis {
            0 => (cu, d_plane, cv),
            1 => (d_plane, cv, cu),
            _ => (cu, cv, d_plane),
        };
        mesh.vertices.push(PackedVoxelVertex::pack(
            px, py, pz, dir, ao[idx], 15, 0, tile, tu, tv, 0,
        ));
    }

    // Flip quad diagonal to eliminate smooth AO interpolation artifacts
    let flip = ao[0] + ao[2] < ao[1] + ao[3];
    let tris = match (positive, flip) {
        (true, false) => [0, 2, 1, 0, 3, 2],
        (true, true) => [1, 3, 2, 1, 0, 3],
        (false, false) => [0, 1, 2, 0, 2, 3],
        (false, true) => [1, 2, 3, 1, 3, 0],
    };
    for t in tris {
        mesh.indices.push(base + t);
    }
}

/// Checks if a block needs the non-cube special geometry emitter instead of the greedy cube pass.
#[inline]
#[must_use]
pub const fn needs_special_mesher(block: BlockId) -> bool {
    !matches!(
        mc_gameplay::block_id::block_shape(block),
        BlockShape::Cube
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binary_greedy_mesher_merges_flat_16x16_slab_into_6_quads() {
        let mut sec = PalettedSection::default();
        for z in 0..16 {
            for x in 0..16 {
                sec.set(x, 0, z, BlockId::STONE);
            }
        }
        let vol = PaddedSectionVolume::from_section(&sec);
        let mesh = binary_greedy_mesh_section(&vol, 42);

        // 16x16x1 flat layer: 256 top + 256 bottom + 64 perimeter = 576 raw faces -> merged to 6 quads!
        assert_eq!(mesh.quads_before_merge, 576);
        assert_eq!(mesh.quads_after_merge, 6);
        assert_eq!(mesh.vertices.len(), 24);
        assert_eq!(mesh.indices.len(), 36);
        assert_eq!(mesh.indirect_cmd.index_count, 36);
        assert_eq!(mesh.indirect_cmd.first_instance, 42);
        assert!(mesh.compression_ratio() >= 90.0);
        assert_eq!(std::mem::size_of::<PackedVoxelVertex>(), 8);
    }

    #[test]
    fn vertex_packing_roundtrips_and_ao_corners_darken() {
        assert_eq!(vertex_ao(true, true, false), 0);
        assert_eq!(vertex_ao(false, false, false), 3);
        let v = PackedVoxelVertex::pack(12, 7, 15, FaceDir::PosY, 2, 14, 9, 137, 4, 8, 1);
        assert_eq!(v.unpack_xyz(), (12, 7, 15));
        assert_eq!(v.unpack_ao(), 2);
        assert_eq!(v.unpack_tile(), 137);
    }
}
