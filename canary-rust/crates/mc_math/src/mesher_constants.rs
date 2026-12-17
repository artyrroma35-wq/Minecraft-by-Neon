//! Port of `src/game/mesher/mesherConstants.ts`.
//!
//! Compile-time cube face tables, AO curve LUT, precomputed 256-slot tile UV SoA
//! arrays (`const` evaluated at compile time — zero startup cost!), and foliage check.

use crate::texture_spec::{ATLAS_GRID, compute_tile_uv_rect};

pub const TILE_COUNT: usize = ATLAS_GRID * ATLAS_GRID;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FaceSideType {
    Top,
    Bottom,
    Side,
    Front,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FaceSpec {
    pub dir: [i8; 3],
    pub corners: [[f32; 3]; 4],
    pub uv_order: [[f32; 2]; 4],
    pub shade: f32,
    pub side_type: FaceSideType,
    pub u_axis: [i8; 3],
    pub v_axis: [i8; 3],
}

/// Counter-clockwise outward-facing cube faces (`+Y, -Y, +X, -X, +Z, -Z`).
pub const FACES: [FaceSpec; 6] = [
    FaceSpec {
        dir: [0, 1, 0],
        corners: [[0.0, 1.0, 1.0], [1.0, 1.0, 1.0], [1.0, 1.0, 0.0], [0.0, 1.0, 0.0]],
        uv_order: [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
        shade: 1.0,
        side_type: FaceSideType::Top,
        u_axis: [1, 0, 0],
        v_axis: [0, 0, -1],
    },
    FaceSpec {
        dir: [0, -1, 0],
        corners: [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [1.0, 0.0, 1.0], [0.0, 0.0, 1.0]],
        uv_order: [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
        shade: 0.56,
        side_type: FaceSideType::Bottom,
        u_axis: [1, 0, 0],
        v_axis: [0, 0, 1],
    },
    FaceSpec {
        dir: [1, 0, 0],
        corners: [[1.0, 0.0, 1.0], [1.0, 0.0, 0.0], [1.0, 1.0, 0.0], [1.0, 1.0, 1.0]],
        uv_order: [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
        shade: 0.84,
        side_type: FaceSideType::Side,
        u_axis: [0, 0, -1],
        v_axis: [0, 1, 0],
    },
    FaceSpec {
        dir: [-1, 0, 0],
        corners: [[0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0, 1.0], [0.0, 1.0, 0.0]],
        uv_order: [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
        shade: 0.78,
        side_type: FaceSideType::Side,
        u_axis: [0, 0, 1],
        v_axis: [0, 1, 0],
    },
    FaceSpec {
        dir: [0, 0, 1],
        corners: [[0.0, 0.0, 1.0], [1.0, 0.0, 1.0], [1.0, 1.0, 1.0], [0.0, 1.0, 1.0]],
        uv_order: [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
        shade: 0.90,
        side_type: FaceSideType::Front,
        u_axis: [1, 0, 0],
        v_axis: [0, 1, 0],
    },
    FaceSpec {
        dir: [0, 0, -1],
        corners: [[1.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 1.0, 0.0], [1.0, 1.0, 0.0]],
        uv_order: [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]],
        shade: 0.72,
        side_type: FaceSideType::Side,
        u_axis: [-1, 0, 0],
        v_axis: [0, 1, 0],
    },
];

pub const CORNER_UV_SIGNS: [[i8; 2]; 4] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

pub const AO_CURVE: [f32; 4] = [0.44, 0.65, 0.83, 1.0];

#[derive(Debug, Clone, Copy)]
pub struct TileUvSoa {
    pub u0: [f32; TILE_COUNT],
    pub v0: [f32; TILE_COUNT],
    pub u1: [f32; TILE_COUNT],
    pub v1: [f32; TILE_COUNT],
    pub u_span: [f32; TILE_COUNT],
    pub v_span: [f32; TILE_COUNT],
}

const fn build_tile_uv_soa() -> TileUvSoa {
    let mut out = TileUvSoa {
        u0: [0.0; TILE_COUNT],
        v0: [0.0; TILE_COUNT],
        u1: [0.0; TILE_COUNT],
        v1: [0.0; TILE_COUNT],
        u_span: [0.0; TILE_COUNT],
        v_span: [0.0; TILE_COUNT],
    };
    let mut i = 0usize;
    while i < TILE_COUNT {
        let r = compute_tile_uv_rect(i);
        out.u0[i] = r.u0;
        out.v0[i] = r.v0;
        out.u1[i] = r.u1;
        out.v1[i] = r.v1;
        out.u_span[i] = r.u1 - r.u0;
        out.v_span[i] = r.v1 - r.v0;
        i += 1;
    }
    out
}

/// Precomputed at compile time (zero runtime initialization!).
pub const TILE_UV_SOA: TileUvSoa = build_tile_uv_soa();

/// Branchless voxel vertex ambient-occlusion index (`0..=3`).
#[must_use]
#[inline(always)]
pub const fn vertex_ao_index(side1: u8, side2: u8, corner: u8) -> usize {
    if side1 != 0 && side2 != 0 {
        0
    } else {
        (3 - (side1 + side2 + corner)) as usize
    }
}

/// Checks whether a block face receives organic foliage tinting (`Grass` top or leaf blocks).
#[must_use]
#[inline(always)]
pub const fn is_foliage_tinted_block(block_id: u16, side_type: FaceSideType) -> bool {
    // OakLeaves = 6, BirchLeaves = 21, SpruceLeaves = 64, Grass = 1
    matches!(block_id, 6 | 21 | 64) || (block_id == 1 && matches!(side_type, FaceSideType::Top))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ao_and_const_uv_tables_work() {
        assert_eq!(vertex_ao_index(1, 1, 0), 0);
        assert_eq!(vertex_ao_index(0, 0, 0), 3);
        assert_eq!(vertex_ao_index(1, 0, 1), 1);
        assert!(TILE_UV_SOA.u_span[0] > 0.05);
        assert!(is_foliage_tinted_block(1, FaceSideType::Top));
        assert!(!is_foliage_tinted_block(1, FaceSideType::Side));
    }
}
