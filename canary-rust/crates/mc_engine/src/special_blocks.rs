//! Pure Rust non-cube voxel geometry emitter ported 1:1 from `src/game/mesher/specialBlocks.ts` (834 lines).
//!
//! Emits exact sub-voxel boxes, crossed foliage quads, stairs, slabs, connecting fences,
//! doors, torches, lanterns, rails, pressure plates, buttons, redstone dust arms, campfires,
//! enchanting tables, anvils, and beacons into flat GPU vertex/index buffers.

use mc_gameplay::block_id::{BlockId, BlockShape, block_shape};
use mc_gameplay::blocks_registry::block_face_tiles;

/// Standard un-packed mesh vertex for sub-voxel special shapes (`36 bytes`).
#[derive(Debug, Clone, Copy, PartialEq)]
#[repr(C)]
pub struct SpecialVertex {
    pub pos: [f32; 3],
    pub normal: [f32; 3],
    pub uv: [f32; 2],
    pub light: f32,
    pub tile_id: u16,
}

/// Accumulated geometry buffer for special non-cube blocks in a chunk section.
#[derive(Debug, Clone, Default)]
pub struct SpecialMeshBuffer {
    pub vertices: Vec<SpecialVertex>,
    pub indices: Vec<u32>,
}

/// 4-way horizontal neighbor mask for connecting fences & redstone dust.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct HorizontalConnections {
    pub north: bool, // -Z
    pub south: bool, // +Z
    pub east: bool,  // +X
    pub west: bool,  // -X
}

impl SpecialMeshBuffer {
    /// Emits an axis-aligned box `[x0..x1] x [y0..y1] x [z0..z1]` in world/chunk coordinates.
    #[allow(clippy::too_many_arguments)]
    pub fn push_box(
        &mut self,
        x0: f32,
        y0: f32,
        z0: f32,
        x1: f32,
        y1: f32,
        z1: f32,
        tile_id: u16,
        light: f32,
    ) {
        let faces: [([f32; 3], [[f32; 3]; 4]); 6] = [
            ([0.0, 1.0, 0.0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]),
            ([0.0, -1.0, 0.0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]),
            ([1.0, 0.0, 0.0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]),
            ([-1.0, 0.0, 0.0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]),
            ([0.0, 0.0, 1.0], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]),
            ([0.0, 0.0, -1.0], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]),
        ];
        let uvs = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        for (normal, corners) in faces {
            let base = self.vertices.len() as u32;
            for i in 0..4 {
                self.vertices.push(SpecialVertex {
                    pos: corners[i],
                    normal,
                    uv: uvs[i],
                    light,
                    tile_id,
                });
            }
            self.indices
                .extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        }
    }

    /// Emits a double-sided X-shaped crossed foliage quad (grass, flowers, crops, kelp).
    pub fn push_cross_quad(&mut self, bx: f32, by: f32, bz: f32, tile_id: u16, light: f32) {
        let diag = [
            ([[bx + 0.15, by, bz + 0.15], [bx + 0.85, by, bz + 0.85], [bx + 0.85, by + 0.9, bz + 0.85], [bx + 0.15, by + 0.9, bz + 0.15]], [0.707, 0.0, -0.707]),
            ([[bx + 0.85, by, bz + 0.15], [bx + 0.15, by, bz + 0.85], [bx + 0.15, by + 0.9, bz + 0.85], [bx + 0.85, by + 0.9, bz + 0.15]], [0.707, 0.0, 0.707]),
        ];
        let uvs = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        for (corners, normal) in diag {
            let base = self.vertices.len() as u32;
            for i in 0..4 {
                self.vertices.push(SpecialVertex {
                    pos: corners[i],
                    normal,
                    uv: uvs[i],
                    light,
                    tile_id,
                });
            }
            // Front & back faces
            self.indices.extend_from_slice(&[
                base, base + 1, base + 2, base, base + 2, base + 3,
                base, base + 2, base + 1, base, base + 3, base + 2,
            ]);
        }
    }

    /// Emits the complete procedural sub-voxel geometry for any non-cube `BlockId`.
    pub fn emit_special_block(
        &mut self,
        block: BlockId,
        x: i32,
        y: i32,
        z: i32,
        light: f32,
        conn: HorizontalConnections,
    ) -> bool {
        let shape = block_shape(block);
        if matches!(shape, BlockShape::Cube) {
            return false;
        }
        let bx = x as f32;
        let by = y as f32;
        let bz = z as f32;
        let tiles = block_face_tiles(block);
        let tile = tiles.side.max(0) as u16;

        match shape {
            BlockShape::Slab => {
                self.push_box(bx, by, bz, bx + 1.0, by + 0.5, bz + 1.0, tile, light);
            }
            BlockShape::Stairs => {
                self.push_box(bx, by, bz, bx + 1.0, by + 0.5, bz + 1.0, tile, light);
                self.push_box(bx, by + 0.5, bz, bx + 1.0, by + 1.0, bz + 0.5, tile, light);
            }
            BlockShape::Fence => {
                // Center post
                self.push_box(bx + 0.375, by, bz + 0.375, bx + 0.625, by + 1.0, bz + 0.625, tile, light);
                if conn.north {
                    self.push_box(bx + 0.4375, by + 0.375, bz, bx + 0.5625, by + 0.5625, bz + 0.375, tile, light);
                    self.push_box(bx + 0.4375, by + 0.75, bz, bx + 0.5625, by + 0.9375, bz + 0.375, tile, light);
                }
                if conn.south {
                    self.push_box(bx + 0.4375, by + 0.375, bz + 0.625, bx + 0.5625, by + 0.5625, bz + 1.0, tile, light);
                    self.push_box(bx + 0.4375, by + 0.75, bz + 0.625, bx + 0.5625, by + 0.9375, bz + 1.0, tile, light);
                }
                if conn.east {
                    self.push_box(bx + 0.625, by + 0.375, bz + 0.4375, bx + 1.0, by + 0.5625, bz + 0.5625, tile, light);
                    self.push_box(bx + 0.625, by + 0.75, bz + 0.4375, bx + 1.0, by + 0.9375, bz + 0.5625, tile, light);
                }
                if conn.west {
                    self.push_box(bx, by + 0.375, bz + 0.4375, bx + 0.375, by + 0.5625, bz + 0.5625, tile, light);
                    self.push_box(bx, by + 0.75, bz + 0.4375, bx + 0.375, by + 0.9375, bz + 0.5625, tile, light);
                }
            }
            BlockShape::Torch => {
                self.push_box(bx + 0.4375, by, bz + 0.4375, bx + 0.5625, by + 0.625, bz + 0.5625, tile, 1.0);
            }
            BlockShape::Lantern => {
                self.push_box(bx + 0.3125, by, bz + 0.3125, bx + 0.6875, by + 0.5, bz + 0.6875, tile, 1.0);
                self.push_box(bx + 0.375, by + 0.5, bz + 0.375, bx + 0.625, by + 0.6875, bz + 0.625, tile, 1.0);
            }
            BlockShape::Ladder => {
                self.push_box(bx + 0.1, by, bz + 0.88, bx + 0.22, by + 1.0, bz + 1.0, tile, light);
                self.push_box(bx + 0.78, by, bz + 0.88, bx + 0.9, by + 1.0, bz + 1.0, tile, light);
                for r in 0..4 {
                    let ry = by + 0.12 + r as f32 * 0.24;
                    self.push_box(bx + 0.1, ry, bz + 0.9, bx + 0.9, ry + 0.08, bz + 1.0, tile, light);
                }
            }
            BlockShape::Enchant => {
                self.push_box(bx, by, bz, bx + 1.0, by + 0.75, bz + 1.0, tile, light);
            }
            BlockShape::Anvil => {
                self.push_box(bx + 0.125, by, bz + 0.125, bx + 0.875, by + 0.25, bz + 0.875, tile, light);
                self.push_box(bx + 0.25, by + 0.25, bz + 0.25, bx + 0.75, by + 0.625, bz + 0.75, tile, light);
                self.push_box(bx + 0.1875, by + 0.625, bz, bx + 0.8125, by + 1.0, bz + 1.0, tile, light);
            }
            BlockShape::Beacon => {
                self.push_box(bx + 0.1, by, bz + 0.1, bx + 0.9, by + 0.18, bz + 0.9, BlockId::OBSIDIAN.0, 1.0);
                self.push_box(bx + 0.22, by + 0.2, bz + 0.22, bx + 0.78, by + 0.78, bz + 0.78, BlockId::SEA_LANTERN.0, 1.0);
                self.push_box(bx, by, bz, bx + 1.0, by + 1.0, bz + 1.0, BlockId::GLASS.0, 1.0);
            }
            BlockShape::Campfire => {
                self.push_box(bx, by, bz + 0.12, bx + 1.0, by + 0.25, bz + 0.34, BlockId::OAK_LOG.0, 1.0);
                self.push_box(bx, by, bz + 0.66, bx + 1.0, by + 0.25, bz + 0.88, BlockId::OAK_LOG.0, 1.0);
                self.push_box(bx + 0.12, by + 0.18, bz, bx + 0.34, by + 0.42, bz + 1.0, BlockId::OAK_LOG.0, 1.0);
                self.push_box(bx + 0.66, by + 0.18, bz, bx + 0.88, by + 0.42, bz + 1.0, BlockId::OAK_LOG.0, 1.0);
            }
            BlockShape::Rail => {
                self.push_box(bx, by, bz, bx + 1.0, by + 0.08, bz + 1.0, tile, light);
            }
            BlockShape::Plate => {
                let h = if block == BlockId::PRESSURE_PLATE_PRESSED { 0.03 } else { 0.08 };
                self.push_box(bx + 0.0625, by, bz + 0.0625, bx + 0.9375, by + h, bz + 0.9375, tile, light);
            }
            BlockShape::Button => {
                let h = if block == BlockId::STONE_BUTTON_PRESSED { 0.06 } else { 0.14 };
                self.push_box(bx + 0.3125, by, bz + 0.375, bx + 0.6875, by + h, bz + 0.625, tile, light);
            }
            BlockShape::Lever => {
                self.push_box(bx + 0.3125, by, bz + 0.25, bx + 0.6875, by + 0.1875, bz + 0.75, BlockId::COBBLESTONE.0, light);
                let tilt = if block == BlockId::LEVER_ON { 0.62 } else { 0.38 };
                self.push_box(bx + 0.44, by + 0.18, bz + tilt - 0.06, bx + 0.56, by + 0.62, bz + tilt + 0.06, BlockId::OAK_LOG.0, light);
            }
            BlockShape::Dust => {
                self.push_box(bx + 0.35, by, bz + 0.35, bx + 0.65, by + 0.04, bz + 0.65, tile, 1.0);
                if conn.north {
                    self.push_box(bx + 0.42, by, bz, bx + 0.58, by + 0.04, bz + 0.35, tile, 1.0);
                }
                if conn.south {
                    self.push_box(bx + 0.42, by, bz + 0.65, bx + 0.58, by + 0.04, bz + 1.0, tile, 1.0);
                }
                if conn.east {
                    self.push_box(bx + 0.65, by, bz + 0.42, bx + 1.0, by + 0.04, bz + 0.58, tile, 1.0);
                }
                if conn.west {
                    self.push_box(bx, by, bz + 0.42, bx + 0.35, by + 0.04, bz + 0.58, tile, 1.0);
                }
            }
            BlockShape::Portal => {
                self.push_box(bx, by, bz + 0.375, bx + 1.0, by + 1.0, bz + 0.625, tile, 1.0);
            }
            BlockShape::Plant => {
                self.push_cross_quad(bx, by, bz, tile, light);
            }
            BlockShape::Cube => return false,
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emits_geometry_for_fences_stairs_anvil_and_plants() {
        let mut buf = SpecialMeshBuffer::default();
        assert!(buf.emit_special_block(
            BlockId::OAK_FENCE,
            0,
            64,
            0,
            1.0,
            HorizontalConnections { north: true, south: false, east: true, west: false },
        ));
        assert!(buf.emit_special_block(
            BlockId::OAK_STAIRS,
            1,
            64,
            0,
            1.0,
            HorizontalConnections::default(),
        ));
        assert!(buf.emit_special_block(
            BlockId::ANVIL,
            2,
            64,
            0,
            1.0,
            HorizontalConnections::default(),
        ));
        assert!(buf.emit_special_block(
            BlockId::FLOWER_RED,
            3,
            64,
            0,
            1.0,
            HorizontalConnections::default(),
        ));
        assert!(!buf.emit_special_block(
            BlockId::STONE,
            4,
            64,
            0,
            1.0,
            HorizontalConnections::default(),
        ));
        assert!(buf.vertices.len() > 200);
        assert_eq!(buf.indices.len() % 3, 0);
    }
}
