//! Port of `src/game/raycast.ts`.
//!
//! Zero-allocation Amanatides & Woo 3D DDA voxel grid raycaster with configurable
//! vertical bounds (defaulting to `[0, 64)` for TS Stable parity, and supporting
//! extended `[-64, 320)` bounds for R Beta).

/// Block IDs needed by the raycaster (bit-exact with TS `BlockId` enum).
pub const BLOCK_AIR: u16 = 0;
pub const BLOCK_WATER: u16 = 9;
pub const BLOCK_LAVA: u16 = 45;

/// Default vertical height range matching TS Stable `[0, 64)`.
pub const DEFAULT_MIN_Y: i32 = 0;
pub const DEFAULT_MAX_Y: i32 = 64;

/// Extended R Beta vertical height range `[-64, 320)`.
pub const CANARY_MIN_Y: i32 = -64;
pub const CANARY_MAX_Y: i32 = 320;

/// Ray-voxel intersection payload.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VoxelHit {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub nx: i32,
    pub ny: i32,
    pub nz: i32,
    pub block_id: u16,
    pub distance: f64,
}

impl Default for VoxelHit {
    #[inline]
    fn default() -> Self {
        Self {
            x: 0,
            y: 0,
            z: 0,
            nx: 0,
            ny: 0,
            nz: 0,
            block_id: BLOCK_AIR,
            distance: 0.0,
        }
    }
}

/// Zero-allocation 3D DDA voxel raycaster with custom `[min_y, max_y)` bounds.
#[inline]
#[allow(clippy::too_many_arguments)]
pub fn raycast_voxel_bounded_into<F>(
    out: &mut VoxelHit,
    origin: [f64; 3],
    dir: [f64; 3],
    max_distance: f64,
    mut get_block: F,
    include_liquids: bool,
    min_y: i32,
    max_y: i32,
) -> bool
where
    F: FnMut(i32, i32, i32) -> u16,
{
    let len_sq = dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2];
    if len_sq < 1e-16 || !len_sq.is_finite() {
        return false;
    }
    let inv_len = len_sq.sqrt().recip();
    let dx = dir[0] * inv_len;
    let dy = dir[1] * inv_len;
    let dz = dir[2] * inv_len;

    let mut x = origin[0].floor() as i32;
    let mut y = origin[1].floor() as i32;
    let mut z = origin[2].floor() as i32;

    let step_x: i32 = if dx > 0.0 {
        1
    } else if dx < 0.0 {
        -1
    } else {
        0
    };
    let step_y: i32 = if dy > 0.0 {
        1
    } else if dy < 0.0 {
        -1
    } else {
        0
    };
    let step_z: i32 = if dz > 0.0 {
        1
    } else if dz < 0.0 {
        -1
    } else {
        0
    };

    let t_delta_x = if step_x != 0 {
        (1.0 / dx).abs()
    } else {
        f64::INFINITY
    };
    let t_delta_y = if step_y != 0 {
        (1.0 / dy).abs()
    } else {
        f64::INFINITY
    };
    let t_delta_z = if step_z != 0 {
        (1.0 / dz).abs()
    } else {
        f64::INFINITY
    };

    let mut t_max_x = if step_x > 0 {
        (f64::from(x + 1) - origin[0]) * t_delta_x
    } else if step_x < 0 {
        (origin[0] - f64::from(x)) * t_delta_x
    } else {
        f64::INFINITY
    };
    let mut t_max_y = if step_y > 0 {
        (f64::from(y + 1) - origin[1]) * t_delta_y
    } else if step_y < 0 {
        (origin[1] - f64::from(y)) * t_delta_y
    } else {
        f64::INFINITY
    };
    let mut t_max_z = if step_z > 0 {
        (f64::from(z + 1) - origin[2]) * t_delta_z
    } else if step_z < 0 {
        (origin[2] - f64::from(z)) * t_delta_z
    } else {
        f64::INFINITY
    };

    let mut nx = 0i32;
    let mut ny = 0i32;
    let mut nz = 0i32;
    let mut dist = 0.0f64;

    let max_steps = ((max_distance.max(0.0) * 3.0).ceil() as usize) + 4;
    for _ in 0..max_steps {
        if (y < min_y && step_y <= 0) || (y >= max_y && step_y >= 0) {
            break;
        }

        if y >= min_y && y < max_y {
            let block_id = get_block(x, y, z);
            if block_id != BLOCK_AIR {
                let is_liquid = block_id == BLOCK_WATER || block_id == BLOCK_LAVA;
                if include_liquids || !is_liquid {
                    *out = VoxelHit {
                        x,
                        y,
                        z,
                        nx,
                        ny,
                        nz,
                        block_id,
                        distance: dist,
                    };
                    return true;
                }
            }
        }

        if t_max_x < t_max_y && t_max_x < t_max_z {
            dist = t_max_x;
            if dist > max_distance {
                break;
            }
            x += step_x;
            t_max_x += t_delta_x;
            nx = -step_x;
            ny = 0;
            nz = 0;
        } else if t_max_y < t_max_z {
            dist = t_max_y;
            if dist > max_distance {
                break;
            }
            y += step_y;
            t_max_y += t_delta_y;
            nx = 0;
            ny = -step_y;
            nz = 0;
        } else {
            dist = t_max_z;
            if dist > max_distance {
                break;
            }
            z += step_z;
            t_max_z += t_delta_z;
            nx = 0;
            ny = 0;
            nz = -step_z;
        }
    }

    false
}

/// Zero-allocation 3D DDA voxel raycaster with TS Stable `[0, 64)` vertical bounds.
#[inline]
#[allow(clippy::too_many_arguments)]
pub fn raycast_voxel_into<F>(
    out: &mut VoxelHit,
    origin: [f64; 3],
    dir: [f64; 3],
    max_distance: f64,
    get_block: F,
    include_liquids: bool,
) -> bool
where
    F: FnMut(i32, i32, i32) -> u16,
{
    raycast_voxel_bounded_into(
        out,
        origin,
        dir,
        max_distance,
        get_block,
        include_liquids,
        DEFAULT_MIN_Y,
        DEFAULT_MAX_Y,
    )
}

/// Convenience allocating-free `Option<VoxelHit>` wrapper around [`raycast_voxel_into`].
#[must_use]
#[inline]
pub fn raycast_voxel<F>(
    origin: [f64; 3],
    dir: [f64; 3],
    max_distance: f64,
    get_block: F,
    include_liquids: bool,
) -> Option<VoxelHit>
where
    F: FnMut(i32, i32, i32) -> u16,
{
    let mut hit = VoxelHit::default();
    raycast_voxel_into(&mut hit, origin, dir, max_distance, get_block, include_liquids)
        .then_some(hit)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hits_solid_block_with_exact_entry_normal() {
        let hit = raycast_voxel(
            [0.5, 10.5, 0.5],
            [1.0, 0.0, 0.0],
            8.0,
            |x, y, z| if x == 3 && y == 10 && z == 0 { 1 } else { BLOCK_AIR },
            false,
        )
        .expect("expected hit");

        assert_eq!((hit.x, hit.y, hit.z), (3, 10, 0));
        assert_eq!((hit.nx, hit.ny, hit.nz), (-1, 0, 0));
        assert_eq!(hit.block_id, 1);
        assert!((hit.distance - 2.5).abs() < 1e-9);
    }

    #[test]
    fn skips_liquids_by_default_and_hits_when_requested() {
        let world = |x, y, z| {
            if x == 2 && y == 10 && z == 0 {
                BLOCK_WATER
            } else if x == 4 && y == 10 && z == 0 {
                4
            } else {
                BLOCK_AIR
            }
        };

        let solid = raycast_voxel([0.5, 10.5, 0.5], [1.0, 0.0, 0.0], 8.0, world, false).unwrap();
        assert_eq!(solid.x, 4);
        assert_eq!(solid.block_id, 4);

        let liquid = raycast_voxel([0.5, 10.5, 0.5], [1.0, 0.0, 0.0], 8.0, world, true).unwrap();
        assert_eq!(liquid.x, 2);
        assert_eq!(liquid.block_id, BLOCK_WATER);
    }

    #[test]
    fn rejects_zero_direction_and_out_of_range() {
        assert!(raycast_voxel([0.5, 10.5, 0.5], [0.0, 0.0, 0.0], 5.0, |_, _, _| 1, false).is_none());
        assert!(raycast_voxel([0.5, 10.5, 0.5], [0.0, 0.0, -1.0], 3.0, |_, _, z| if z == -10 { 1 } else { 0 }, false).is_none());
    }
}
