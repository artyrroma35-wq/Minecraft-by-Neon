//! Pure Rust End Dimension portal activation, Obsidian pillars, Enderman gaze-aggro/blink,
//! Ender Dragon boss state machine, and Elytra aerodynamics + Firework boost.
//! Ported 1:1 from `src/game/endDimension.ts`.

use std::f64::consts::{PI, TAU};

use mc_gameplay::block_id::{BlockId, is_block_solid};

pub const STRONGHOLD_PORTAL_X: i32 = 38;
pub const STRONGHOLD_PORTAL_Z: i32 = 22;
pub const END_ISLAND_BASE_Y: i32 = 24;
pub const END_ISLAND_RADIUS: i32 = 33;
pub const END_ARRIVAL_Z: i32 = 24;
pub const END_DRAGON_MAX_HP: f64 = 200.0;

pub trait EndWorldAdapter {
    fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId;
    fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool;
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EndPortalActivationResult {
    pub slotted: bool,
    pub portal_activated: bool,
    pub portal_blocks: u32,
    pub center: Option<[f64; 3]>,
}

pub fn try_activate_end_portal_ring<W: EndWorldAdapter>(
    world: &mut W,
    cx: i32,
    cy: i32,
    cz: i32,
) -> bool {
    for d in -1..=1 {
        if world.get_block(cx + d, cy, cz - 2) != BlockId::END_PORTAL_FRAME_EYE {
            return false;
        }
        if world.get_block(cx + d, cy, cz + 2) != BlockId::END_PORTAL_FRAME_EYE {
            return false;
        }
        if world.get_block(cx - 2, cy, cz + d) != BlockId::END_PORTAL_FRAME_EYE {
            return false;
        }
        if world.get_block(cx + 2, cy, cz + d) != BlockId::END_PORTAL_FRAME_EYE {
            return false;
        }
    }
    for dx in -1..=1 {
        for dz in -1..=1 {
            world.set_block(cx + dx, cy, cz + dz, BlockId::END_PORTAL);
        }
    }
    true
}

pub fn place_eye_in_portal_frame<W: EndWorldAdapter>(
    world: &mut W,
    fx: i32,
    fy: i32,
    fz: i32,
) -> EndPortalActivationResult {
    if world.get_block(fx, fy, fz) != BlockId::END_PORTAL_FRAME {
        return EndPortalActivationResult {
            slotted: false,
            portal_activated: false,
            portal_blocks: 0,
            center: None,
        };
    }
    world.set_block(fx, fy, fz, BlockId::END_PORTAL_FRAME_EYE);

    for dx in -2..=2_i32 {
        for dz in -2..=2_i32 {
            if (dx.abs() != 2 && dz.abs() != 2) || (dx.abs() == 2 && dz.abs() == 2) {
                continue;
            }
            let cx = fx + dx;
            let cz = fz + dz;
            if try_activate_end_portal_ring(world, cx, fy, cz) {
                return EndPortalActivationResult {
                    slotted: true,
                    portal_activated: true,
                    portal_blocks: 9,
                    center: Some([f64::from(cx) + 0.5, f64::from(fy) + 0.85, f64::from(cz) + 0.5]),
                };
            }
        }
    }

    EndPortalActivationResult {
        slotted: true,
        portal_activated: false,
        portal_blocks: 0,
        center: None,
    }
}

pub fn activate_end_return_portal<W: EndWorldAdapter>(world: &mut W, base_y: i32) {
    for dx in -1..=1 {
        for dz in -1..=1 {
            if dx == 0 && dz == 0 {
                continue;
            }
            world.set_block(dx, base_y + 1, dz, BlockId::END_PORTAL);
        }
    }
    world.set_block(0, base_y + 4, 0, BlockId::DRAGON_EGG);
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EndPillarSpec {
    pub index: usize,
    pub x: i32,
    pub z: i32,
    pub radius: i32,
    pub top_y: i32,
    pub crystal_y: f64,
    pub caged: bool,
}

#[must_use]
pub fn compute_end_pillar_positions(base_y: i32) -> [EndPillarSpec; 6] {
    const HEIGHTS: [i32; 6] = [12, 16, 14, 18, 13, 16];
    const RING_RADIUS: f64 = 18.0;
    std::array::from_fn(|i| {
        let angle = (i as f64 / 6.0) * TAU;
        let x = (angle.cos() * RING_RADIUS).round() as i32;
        let z = (angle.sin() * RING_RADIUS).round() as i32;
        let top_y = base_y + HEIGHTS[i];
        EndPillarSpec {
            index: i,
            x,
            z,
            radius: if i % 2 == 0 { 1 } else { 2 },
            top_y,
            crystal_y: f64::from(top_y) + 2.6,
            caged: i == 1 || i == 4,
        }
    })
}

#[inline]
#[must_use]
pub fn is_player_looking_at_enderman(
    eye: [f64; 3],
    look: [f64; 3],
    ender: [f64; 3],
) -> bool {
    let head_y = ender[1] + 2.55;
    let dx = ender[0] - eye[0];
    let dy = head_y - eye[1];
    let dz = ender[2] - eye[2];
    let dist_sq = dx * dx + dy * dy + dz * dz;
    if !(1.2..=24.0 * 24.0).contains(&dist_sq) {
        return false;
    }
    let dist = dist_sq.sqrt();
    let look_len = (look[0] * look[0] + look[1] * look[1] + look[2] * look[2]).sqrt().max(1e-9);
    let dot = (dx * look[0] + dy * look[1] + dz * look[2]) / (dist * look_len);
    dot > 0.991
}

#[must_use]
pub fn find_enderman_teleport_target<W: EndWorldAdapter, R: FnMut() -> f64>(
    world: &W,
    anchor: [f64; 3],
    min_radius: f64,
    max_radius: f64,
    mut rng: R,
) -> Option<[f64; 3]> {
    for _ in 0..16 {
        let angle = rng() * TAU;
        let dist = min_radius + rng() * (max_radius - min_radius).max(0.5);
        let tx = (anchor[0] + angle.cos() * dist).floor() as i32;
        let tz = (anchor[2] + angle.sin() * dist).floor() as i32;
        let base_y = (anchor[1].floor() as i32).clamp(2, 58);

        for dy in (-6..=6).rev() {
            let y = base_y + dy;
            if !(2..=58).contains(&y) {
                continue;
            }
            if is_block_solid(world.get_block(tx, y - 1, tz))
                && world.get_block(tx, y, tz) == BlockId::AIR
                && world.get_block(tx, y + 1, tz) == BlockId::AIR
                && world.get_block(tx, y + 2, tz) == BlockId::AIR
            {
                return Some([f64::from(tx) + 0.5, f64::from(y) + 0.02, f64::from(tz) + 0.5]);
            }
        }
    }
    None
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EnderDragonPhase {
    Orbit,
    Strafe,
    Perch,
    Dying,
    Dead,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct EndCrystalState {
    pub id: usize,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub alive: bool,
    pub spin_phase: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct EnderDragonState {
    pub hp: f64,
    pub max_hp: f64,
    pub phase: EnderDragonPhase,
    pub phase_timer: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub pitch: f64,
    pub bank_roll: f64,
    pub orbit_angle: f64,
    pub wing_phase: f64,
    pub hit_flash: f64,
    pub breath_cooldown: f64,
    pub healing_crystal_id: Option<usize>,
    pub death_timer: f64,
    pub crystals: [EndCrystalState; 6],
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FireBreathOrb {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct EnderDragonStepResult {
    pub fire_breath_orb: Option<FireBreathOrb>,
    pub perch_breath_active: bool,
    pub roared: bool,
    pub defeated_just_now: bool,
}

#[must_use]
pub fn create_initial_end_dragon_state(base_y: i32) -> EnderDragonState {
    let pillars = compute_end_pillar_positions(base_y);
    let crystals = pillars.map(|p| EndCrystalState {
        id: p.index,
        x: f64::from(p.x) + 0.5,
        y: p.crystal_y,
        z: f64::from(p.z) + 0.5,
        alive: true,
        spin_phase: p.index as f64 * 1.1,
    });
    EnderDragonState {
        hp: END_DRAGON_MAX_HP,
        max_hp: END_DRAGON_MAX_HP,
        phase: EnderDragonPhase::Orbit,
        phase_timer: 7.5,
        x: -10.0,
        y: f64::from(base_y + 16),
        z: -14.0,
        yaw: -PI * 0.35,
        pitch: 0.0,
        bank_roll: 0.22,
        orbit_angle: -PI * 0.68,
        wing_phase: 0.0,
        hit_flash: 0.0,
        breath_cooldown: 3.2,
        healing_crystal_id: Some(4),
        death_timer: 0.0,
        crystals,
    }
}

pub fn destroy_end_crystal(
    dragon: &mut EnderDragonState,
    crystal_id: usize,
) -> (bool, f64, Option<[f64; 3]>) {
    let Some(c) = dragon.crystals.iter_mut().find(|c| c.id == crystal_id && c.alive) else {
        return (false, 0.0, None);
    };
    c.alive = false;
    let pos = [c.x, c.y, c.z];
    let mut feedback = 0.0;
    if dragon.healing_crystal_id == Some(crystal_id)
        && !matches!(dragon.phase, EnderDragonPhase::Dying | EnderDragonPhase::Dead)
    {
        dragon.healing_crystal_id = None;
        feedback = 10.0;
        dragon.hp = (dragon.hp - feedback).max(1.0);
        dragon.hit_flash = 0.35;
    }
    (true, feedback, Some(pos))
}

pub fn damage_ender_dragon(dragon: &mut EnderDragonState, amount: f64) -> bool {
    if matches!(dragon.phase, EnderDragonPhase::Dying | EnderDragonPhase::Dead) || amount <= 0.0 {
        return false;
    }
    dragon.hp = (dragon.hp - amount).max(0.0);
    dragon.hit_flash = 0.24;
    if dragon.hp <= 0.0 {
        dragon.phase = EnderDragonPhase::Dying;
        dragon.death_timer = 3.2;
        dragon.healing_crystal_id = None;
        return true;
    }
    false
}

pub fn step_ender_dragon_state(
    dragon: &mut EnderDragonState,
    dt: f64,
    player_x: f64,
    player_y: f64,
    player_z: f64,
    base_y: i32,
) -> EnderDragonStepResult {
    let mut result = EnderDragonStepResult::default();
    for c in &mut dragon.crystals {
        if c.alive {
            c.spin_phase += dt * 1.9;
        }
    }
    if dragon.hit_flash > 0.0 {
        dragon.hit_flash = (dragon.hit_flash - dt).max(0.0);
    }
    if dragon.phase == EnderDragonPhase::Dead {
        return result;
    }
    if dragon.phase == EnderDragonPhase::Dying {
        dragon.wing_phase += dt * 8.5;
        dragon.y += dt * 2.2;
        dragon.yaw += dt * 2.6;
        dragon.bank_roll = 0.25;
        dragon.death_timer -= dt;
        if dragon.death_timer <= 0.0 {
            dragon.phase = EnderDragonPhase::Dead;
            result.defeated_just_now = true;
        }
        return result;
    }

    let mut nearest_id = None;
    let mut nearest_dist_sq = 34.0 * 34.0;
    for c in &dragon.crystals {
        if !c.alive {
            continue;
        }
        let d_sq = (c.x - dragon.x).powi(2) + (c.y - dragon.y).powi(2) + (c.z - dragon.z).powi(2);
        if d_sq < nearest_dist_sq {
            nearest_dist_sq = d_sq;
            nearest_id = Some(c.id);
        }
    }
    dragon.healing_crystal_id = nearest_id;
    if nearest_id.is_some() && dragon.hp < dragon.max_hp {
        dragon.hp = (dragon.hp + dt * 3.5).min(dragon.max_hp);
    }

    dragon.wing_phase += dt * if dragon.phase == EnderDragonPhase::Perch { 4.2 } else { 5.6 };
    dragon.phase_timer -= dt;
    dragon.breath_cooldown -= dt;

    let base_yf = f64::from(base_y);
    let (target_x, target_y, target_z, move_speed, desired_roll) = match dragon.phase {
        EnderDragonPhase::Orbit => {
            dragon.orbit_angle += dt * 0.52;
            let tx = dragon.orbit_angle.cos() * 21.0;
            let tz = dragon.orbit_angle.sin() * 21.0;
            let ty = base_yf + 17.0 + (dragon.orbit_angle * 2.0).sin() * 3.2;
            if dragon.phase_timer <= 0.0 {
                dragon.phase = EnderDragonPhase::Strafe;
                dragon.phase_timer = 6.0;
                result.roared = true;
            }
            (tx, ty, tz, 12.5, 0.28)
        }
        EnderDragonPhase::Strafe => {
            let to_px = player_x - dragon.x;
            let to_pz = player_z - dragon.z;
            let horiz_dist = to_px.hypot(to_pz).max(1.0);
            let tx = player_x - (to_px / horiz_dist) * 10.0;
            let tz = player_z - (to_pz / horiz_dist) * 10.0;
            let ty = (base_yf + 9.0).max(player_y + 7.5);
            if dragon.breath_cooldown <= 0.0 && horiz_dist < 38.0 {
                dragon.breath_cooldown = 2.6;
                let aim_dx = player_x - dragon.x;
                let aim_dy = player_y + 1.0 - dragon.y;
                let aim_dz = player_z - dragon.z;
                let aim_len = (aim_dx * aim_dx + aim_dy * aim_dy + aim_dz * aim_dz).sqrt().max(1.0);
                let orb_speed = 17.5;
                result.fire_breath_orb = Some(FireBreathOrb {
                    x: dragon.x + (aim_dx / aim_len) * 3.2,
                    y: dragon.y - 0.3,
                    z: dragon.z + (aim_dz / aim_len) * 3.2,
                    vx: (aim_dx / aim_len) * orb_speed,
                    vy: (aim_dy / aim_len) * orb_speed,
                    vz: (aim_dz / aim_len) * orb_speed,
                });
            }
            if dragon.phase_timer <= 0.0 {
                dragon.phase = EnderDragonPhase::Perch;
                dragon.phase_timer = 5.5;
                result.roared = true;
            }
            (tx, ty, tz, 15.0, -0.18)
        }
        EnderDragonPhase::Perch => {
            let tx = 0.5;
            let ty = base_yf + 5.2;
            let tz = 0.5;
            let dist_to_perch =
                ((tx - dragon.x).powi(2) + (ty - dragon.y).powi(2) + (tz - dragon.z).powi(2)).sqrt();
            if dist_to_perch < 2.5 {
                result.perch_breath_active = true;
            }
            if dragon.phase_timer <= 0.0 {
                dragon.phase = EnderDragonPhase::Orbit;
                dragon.phase_timer = 8.0;
            }
            (tx, ty, tz, 11.5, 0.0)
        }
        EnderDragonPhase::Dying | EnderDragonPhase::Dead => (0.0, base_yf + 18.0, 0.0, 12.5, 0.0),
    };

    let dx = target_x - dragon.x;
    let dy = target_y - dragon.y;
    let dz = target_z - dragon.z;
    let dist = (dx * dx + dy * dy + dz * dz).sqrt();
    if dist > 0.15 {
        let step = dist.min(move_speed * dt);
        dragon.x += (dx / dist) * step;
        dragon.y += (dy / dist) * step;
        dragon.z += (dz / dist) * step;

        let desired_yaw = if dragon.phase == EnderDragonPhase::Perch && dist < 2.5 {
            (-(player_x - dragon.x)).atan2(-(player_z - dragon.z))
        } else {
            (-dx).atan2(-dz)
        };
        let mut diff = desired_yaw - dragon.yaw;
        while diff > PI {
            diff -= TAU;
        }
        while diff < -PI {
            diff += TAU;
        }
        dragon.yaw += diff * (dt * 4.5).min(1.0);
        let desired_pitch = dy.atan2(dx.hypot(dz).max(1.0)).clamp(-0.45, 0.45);
        dragon.pitch += (desired_pitch - dragon.pitch) * (dt * 4.0).min(1.0);
    }
    dragon.bank_roll += (desired_roll - dragon.bank_roll) * (dt * 3.5).min(1.0);

    result
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct ElytraVelocity {
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
}

#[inline]
#[must_use]
pub fn step_elytra_glide(vel: ElytraVelocity, yaw: f64, pitch: f64, dt: f64) -> ElytraVelocity {
    let clamped_dt = dt.clamp(0.001, 0.05);
    let cos_pitch = pitch.cos();
    let sin_pitch = pitch.sin();
    let look_x = -yaw.sin() * cos_pitch;
    let look_y = sin_pitch;
    let look_z = -yaw.cos() * cos_pitch;
    let look_horiz = look_x.hypot(look_z).max(0.05);

    let mut vx = vel.vx;
    let mut vy = vel.vy;
    let mut vz = vel.vz;
    let horiz_speed = vx.hypot(vz);

    let cos2 = cos_pitch * cos_pitch;
    vy += (-16.0 + cos2 * 14.2) * clamped_dt;

    if vy < 0.0 && look_horiz > 0.05 {
        let dive_transfer = -vy * 0.42 * cos2 * clamped_dt * 8.0;
        vx += (look_x / look_horiz) * dive_transfer;
        vz += (look_z / look_horiz) * dive_transfer;
        vy += dive_transfer * 0.65;
    }

    if look_y > 0.04 && horiz_speed > 2.5 {
        let lift = horiz_speed * look_y * 0.45 * clamped_dt * 6.0;
        vy += lift;
        let decel = (1.0 - lift * 0.14).max(0.55);
        vx *= decel;
        vz *= decel;
    }

    let new_horiz = vx.hypot(vz);
    let target_speed = new_horiz.clamp(5.4, 34.0);
    let steer_blend = (clamped_dt * 4.5).min(1.0);
    vx += ((look_x / look_horiz) * target_speed - vx) * steer_blend;
    vz += ((look_z / look_horiz) * target_speed - vz) * steer_blend;

    let drag = 0.96_f64.powf(clamped_dt * 20.0);
    vx *= drag;
    vz *= drag;
    vy = (vy * 0.985_f64.powf(clamped_dt * 20.0)).clamp(-22.0, 20.0);

    ElytraVelocity { vx, vy, vz }
}

#[inline]
#[must_use]
pub fn apply_firework_boost(vel: ElytraVelocity, yaw: f64, pitch: f64, thrust: f64) -> ElytraVelocity {
    let cos_pitch = pitch.cos();
    let look_x = -yaw.sin() * cos_pitch;
    let look_y = pitch.sin();
    let look_z = -yaw.cos() * cos_pitch;
    ElytraVelocity {
        vx: (vel.vx * 0.55 + look_x * thrust).clamp(-32.0, 32.0),
        vy: (vel.vy * 0.45 + look_y * thrust + 3.2).clamp(-12.0, 20.0),
        vz: (vel.vz * 0.55 + look_z * thrust).clamp(-32.0, 32.0),
    }
}

#[must_use]
pub const fn compute_firework_burst_colors(seed: i64) -> [&'static str; 3] {
    const PALETTES: [[&str; 3]; 5] = [
        ["#ff3b6b", "#ffd166", "#ffffff"],
        ["#38bdf8", "#a855f7", "#f472b6"],
        ["#34d399", "#facc15", "#fb923c"],
        ["#f43f5e", "#22d3ee", "#fde047"],
        ["#c084fc", "#f472b6", "#67e8f9"],
    ];
    PALETTES[(seed.unsigned_abs() as usize) % PALETTES.len()]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dragon_crystal_feedback_and_elytra_boost() {
        let mut d = create_initial_end_dragon_state(END_ISLAND_BASE_Y);
        let (destroyed, dmg, _) = destroy_end_crystal(&mut d, 4);
        assert!(destroyed);
        assert_eq!(dmg, 10.0);
        assert_eq!(d.hp, 190.0);

        let boosted = apply_firework_boost(ElytraVelocity { vx: 0.0, vy: 0.0, vz: 0.0 }, 0.0, 0.2, 18.5);
        assert!(boosted.vz < -15.0);
        assert!(boosted.vy > 3.0);
    }
}
