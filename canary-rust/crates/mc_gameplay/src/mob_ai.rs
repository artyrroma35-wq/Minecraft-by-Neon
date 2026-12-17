//! Port of `src/game/mobAi.ts`.
//!
//! Ground mob cliff/lava step safety checks, passive panic-flee steering,
//! zero-allocation ranged tactical circle-strafing, crowd separation impulses,
//! and anatomical eye-contact head pitch.

use crate::block_id::BlockId;

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct MobVec2 {
    pub x: f64,
    pub z: f64,
}

/// Checks whether stepping to `(nx, mob_y, nz)` is safe for a ground mob
/// (rejects solid body collisions, water/lava hazards, and drops deeper than `max_drop`).
#[must_use]
pub fn is_step_safe_for_mob<G, S>(
    nx: f64,
    mob_y: f64,
    nz: f64,
    mut get_block: G,
    mut is_solid: S,
    max_drop: i32,
) -> bool
where
    G: FnMut(i32, i32, i32) -> BlockId,
    S: FnMut(BlockId) -> bool,
{
    let bx = nx.floor() as i32;
    let bz = nz.floor() as i32;
    let foot_y = (mob_y + 0.2).floor() as i32;

    let body_block = get_block(bx, foot_y, bz);
    if is_solid(body_block) || body_block == BlockId::LAVA || body_block == BlockId::WATER {
        return false;
    }

    let below_y = (mob_y - 0.1).floor() as i32;
    let below_feet = get_block(bx, below_y, bz);
    if below_feet == BlockId::LAVA || below_feet == BlockId::WATER {
        return false;
    }
    if is_solid(below_feet) {
        return true;
    }

    let start_scan_y = below_y - 1;
    for drop in 1..=max_drop {
        let check_y = start_scan_y - drop + 1;
        if check_y < 1 {
            return false;
        }
        let b = get_block(bx, check_y, bz);
        if b == BlockId::LAVA || b == BlockId::WATER {
            return false;
        }
        if is_solid(b) {
            return true;
        }
    }
    false
}

/// Computes passive mob panic-flee yaw heading away from attacker `(from_x, from_z)`.
#[must_use]
#[inline]
pub fn compute_panic_flee_yaw(
    mob_x: f64,
    mob_z: f64,
    from_x: f64,
    from_z: f64,
    jitter_rad: f64,
) -> f64 {
    let dx = mob_x - from_x;
    let dz = mob_z - from_z;
    if dx * dx + dz * dz < 1e-6 {
        return jitter_rad;
    }
    dx.atan2(dz) + jitter_rad
}

/// Computes tactical strafing velocity for ranged mobs directly into `out` (zero allocation).
#[inline]
#[allow(clippy::too_many_arguments)]
pub fn compute_ranged_strafe_velocity_into(
    out: &mut MobVec2,
    dx_to_player: f64,
    dz_to_player: f64,
    dist: f64,
    min_dist: f64,
    max_dist: f64,
    approach_speed: f64,
    retreat_speed: f64,
    strafe_speed: f64,
    strafe_sign: f64,
) {
    let inv_dist = if dist > 1e-4 { dist.recip() } else { 1.0 };
    let nx = dx_to_player * inv_dist;
    let nz = dz_to_player * inv_dist;
    let s = if strafe_sign >= 0.0 { 1.0 } else { -1.0 };

    if dist > max_dist {
        out.x = nx * approach_speed + (-nz * s) * (strafe_speed * 0.3);
        out.z = nz * approach_speed + (nx * s) * (strafe_speed * 0.3);
    } else if dist < min_dist {
        out.x = -nx * retreat_speed + (-nz * s) * (strafe_speed * 0.55);
        out.z = -nz * retreat_speed + (nx * s) * (strafe_speed * 0.55);
    } else {
        out.x = (-nz * s) * strafe_speed;
        out.z = (nx * s) * strafe_speed;
    }
}

/// Accumulates gentle horizontal separation impulse away from a neighboring mob within `radius`.
#[inline]
pub fn accumulate_mob_separation(
    out: &mut MobVec2,
    mob_x: f64,
    mob_z: f64,
    other_x: f64,
    other_z: f64,
    radius: f64,
    strength: f64,
) {
    let dx = mob_x - other_x;
    let dz = mob_z - other_z;
    let dist_sq = dx * dx + dz * dz;
    if dist_sq <= 1e-5 || dist_sq >= radius * radius {
        return;
    }
    let dist = dist_sq.sqrt();
    let push = ((radius - dist) / radius) * strength;
    out.x += (dx / dist) * push;
    out.z += (dz / dist) * push;
}

/// Computes anatomical vertical eye-contact head pitch in `[-0.48, 0.48]` radians.
#[must_use]
#[inline]
pub fn compute_eye_contact_pitch(
    mob_eye_y: f64,
    player_eye_y: f64,
    horiz_dist: f64,
    max_dist: f64,
) -> f64 {
    if horiz_dist <= 0.1 || horiz_dist > max_dist {
        return 0.0;
    }
    let dy = player_eye_y - mob_eye_y;
    let raw_pitch = -dy.atan2(horiz_dist);
    let fade = (1.0 - (horiz_dist - 4.0) / (max_dist - 4.0).max(0.5)).clamp(0.0, 1.0);
    raw_pitch.clamp(-0.48, 0.48) * fade
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_cliffs_and_lava_but_accepts_safe_ledges() {
        let is_solid = |b: BlockId| b == BlockId::GRASS || b == BlockId::DIRT;
        let safe = is_step_safe_for_mob(
            1.5,
            10.0,
            1.5,
            |_, y, _| if y == 8 { BlockId::GRASS } else { BlockId::AIR },
            is_solid,
            3,
        );
        assert!(safe);

        let lava = is_step_safe_for_mob(
            1.5,
            10.0,
            1.5,
            |_, y, _| if y == 9 { BlockId::LAVA } else { BlockId::AIR },
            is_solid,
            3,
        );
        assert!(!lava);
    }

    #[test]
    fn strafes_separates_and_tracks_eye_contact() {
        let mut vel = MobVec2::default();
        compute_ranged_strafe_velocity_into(&mut vel, 0.0, 10.0, 10.0, 6.0, 14.0, 3.0, 2.5, 2.0, 1.0);
        assert!((vel.x + 2.0).abs() < 1e-9);
        assert!(vel.z.abs() < 1e-9);

        let mut sep = MobVec2::default();
        accumulate_mob_separation(&mut sep, 0.5, 0.0, 0.0, 0.0, 1.05, 2.4);
        assert!(sep.x > 0.0);

        let pitch = compute_eye_contact_pitch(10.0, 12.0, 3.0, 8.5);
        assert!(pitch < 0.0 && pitch >= -0.48);
    }
}
