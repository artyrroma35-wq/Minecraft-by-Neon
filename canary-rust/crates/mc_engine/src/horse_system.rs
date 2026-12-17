//! Pure Rust mounted horse riding state: saddle mounting, charged jumping,
//! gallop kinematics, automatic 1-block step-up, heading alignment, and dismounting.
//! Ported 1:1 from `src/engine/systems/horseSystem.ts`.

use std::f64::consts::{PI, TAU};

use mc_audio_core::jukebox::compute_horse_jump_velocity;
use mc_gameplay::block_id::{BlockId, is_block_solid};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RideableHorseEntity {
    pub id: u32,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub yaw: f64,
    pub dead: bool,
    pub rider_controlled: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HorseRiderState {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub yaw: f64,
    pub on_ground: bool,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct HorseRidingSystem {
    pub riding_horse_id: Option<u32>,
    pub jump_charging: bool,
    pub jump_charge: f64,
}

#[inline]
fn damp(a: f64, b: f64, lambda: f64, dt: f64) -> f64 {
    let t = 1.0 - (-lambda * dt).exp();
    a + (b - a) * t
}

impl HorseRidingSystem {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            riding_horse_id: None,
            jump_charging: false,
            jump_charge: 0.0,
        }
    }

    #[must_use]
    pub const fn is_riding(&self) -> bool {
        self.riding_horse_id.is_some()
    }

    #[must_use]
    pub const fn active_jump_charge(&self) -> f64 {
        if self.jump_charging {
            self.jump_charge
        } else {
            0.0
        }
    }

    pub fn mount(&mut self, horse: &mut RideableHorseEntity, player: &mut HorseRiderState) {
        horse.rider_controlled = true;
        self.riding_horse_id = Some(horse.id);
        self.jump_charging = false;
        self.jump_charge = 0.0;
        player.x = horse.x;
        player.y = horse.y + 1.02;
        player.z = horse.z;
    }

    pub fn begin_jump_charge(&mut self) {
        if self.riding_horse_id.is_none() {
            return;
        }
        self.jump_charging = true;
        self.jump_charge = 0.08;
    }

    pub fn reset_jump_charge(&mut self) {
        self.jump_charging = false;
        self.jump_charge = 0.0;
    }

    pub fn dismount(
        &mut self,
        mobs: &mut [RideableHorseEntity],
        player: &mut HorseRiderState,
    ) -> bool {
        let Some(hid) = self.riding_horse_id.take() else {
            return false;
        };
        if let Some(horse) = mobs.iter_mut().find(|m| m.id == hid) {
            horse.rider_controlled = false;
            player.x = horse.x + 0.9;
            player.y = horse.y + 0.4;
            player.z = horse.z;
        }
        self.jump_charging = false;
        self.jump_charge = 0.0;
        true
    }

    pub fn release_jump<F>(&mut self, mobs: &mut [RideableHorseEntity], get_block: F) -> Option<[f64; 3]>
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        self.jump_charging = false;
        let charge = self.jump_charge;
        self.jump_charge = 0.0;
        let hid = self.riding_horse_id?;
        let horse = mobs.iter_mut().find(|m| m.id == hid)?;
        if horse.dead {
            return None;
        }
        let on_ground = is_block_solid(get_block(
            horse.x.floor() as i32,
            (horse.y - 0.12).floor() as i32,
            horse.z.floor() as i32,
        ));
        if on_ground {
            horse.vy = compute_horse_jump_velocity(charge);
            return Some([horse.x, horse.y + 0.15, horse.z]);
        }
        None
    }

    /// Returns `true` if player dismounted during this tick.
    #[allow(clippy::too_many_arguments)]
    pub fn update<F>(
        &mut self,
        dt: f64,
        forward: f64,
        strafe: f64,
        active_play: bool,
        wants_dismount: bool,
        mobs: &mut [RideableHorseEntity],
        player: &mut HorseRiderState,
        get_block: F,
    ) -> bool
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let Some(hid) = self.riding_horse_id else {
            return false;
        };
        if active_play && wants_dismount {
            self.dismount(mobs, player);
            return true;
        }
        let Some(horse) = mobs.iter_mut().find(|m| m.id == hid) else {
            self.riding_horse_id = None;
            self.reset_jump_charge();
            return false;
        };
        if horse.dead {
            self.riding_horse_id = None;
            self.reset_jump_charge();
            return false;
        }

        if self.jump_charging {
            self.jump_charge = (self.jump_charge + dt / 0.72).min(1.0);
        }

        const GALLOP_SPEED: f64 = 9.4;
        let (sin_y, cos_y) = player.yaw.sin_cos();
        let dir_x = -sin_y * forward + cos_y * strafe;
        let dir_z = -cos_y * forward - sin_y * strafe;
        let len = dir_x.hypot(dir_z);
        let (target_vx, target_vz) = if len > 0.01 {
            ((dir_x / len) * GALLOP_SPEED, (dir_z / len) * GALLOP_SPEED)
        } else {
            (0.0, 0.0)
        };

        horse.vx = damp(horse.vx, target_vx, 9.0, dt);
        horse.vz = damp(horse.vz, target_vz, 9.0, dt);

        let nx = horse.x + horse.vx * dt;
        let nz = horse.z + horse.vz * dt;
        let cur_foot_y = (horse.y + 0.15).floor() as i32;

        let blocked_x = is_block_solid(get_block(nx.floor() as i32, cur_foot_y, horse.z.floor() as i32));
        let head_clear_x = !is_block_solid(get_block(nx.floor() as i32, cur_foot_y + 1, horse.z.floor() as i32));
        if !blocked_x {
            horse.x = nx;
        } else if head_clear_x
            && !is_block_solid(get_block(nx.floor() as i32, cur_foot_y + 2, horse.z.floor() as i32))
        {
            horse.x = nx;
            horse.y = f64::from(cur_foot_y) + 1.02;
            horse.vy = horse.vy.max(0.0);
        } else {
            horse.vx = 0.0;
        }

        let blocked_z = is_block_solid(get_block(horse.x.floor() as i32, cur_foot_y, nz.floor() as i32));
        let head_clear_z = !is_block_solid(get_block(horse.x.floor() as i32, cur_foot_y + 1, nz.floor() as i32));
        if !blocked_z {
            horse.z = nz;
        } else if head_clear_z
            && !is_block_solid(get_block(horse.x.floor() as i32, cur_foot_y + 2, nz.floor() as i32))
        {
            horse.z = nz;
            horse.y = f64::from(cur_foot_y) + 1.02;
            horse.vy = horse.vy.max(0.0);
        } else {
            horse.vz = 0.0;
        }

        horse.vy -= 26.0 * dt;
        let ny = horse.y + horse.vy * dt;
        let ground_below = get_block(
            horse.x.floor() as i32,
            (ny - 0.05).floor() as i32,
            horse.z.floor() as i32,
        );
        if horse.vy <= 0.0 && is_block_solid(ground_below) {
            horse.y = (ny - 0.05).floor() + 1.0;
            horse.vy = 0.0;
        } else {
            horse.y = ny.max(2.0);
        }

        let desired_yaw = if horse.vx.hypot(horse.vz) > 0.4 {
            (-horse.vx).atan2(-horse.vz)
        } else {
            player.yaw
        };
        let mut diff = desired_yaw - horse.yaw;
        while diff > PI {
            diff -= TAU;
        }
        while diff < -PI {
            diff += TAU;
        }
        horse.yaw += diff * (dt * 10.0).min(1.0);

        player.x = horse.x;
        player.y = horse.y + 1.02;
        player.z = horse.z;
        player.vx = horse.vx;
        player.vy = horse.vy;
        player.vz = horse.vz;
        player.on_ground = horse.vy == 0.0;
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mounts_gallops_and_launches_charged_jump() {
        let mut sys = HorseRidingSystem::new();
        let mut horses = vec![RideableHorseEntity {
            id: 1,
            x: 0.0,
            y: 21.0,
            z: 0.0,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            yaw: 0.0,
            dead: false,
            rider_controlled: false,
        }];
        let mut player = HorseRiderState {
            x: 0.0,
            y: 21.0,
            z: 0.0,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            yaw: 0.0,
            on_ground: true,
        };
        sys.mount(&mut horses[0], &mut player);
        sys.begin_jump_charge();
        let dismounted = sys.update(0.36, 1.0, 0.0, true, false, &mut horses, &mut player, |_, y, _| {
            if y < 21 { BlockId::GRASS } else { BlockId::AIR }
        });
        assert!(!dismounted);
        assert!(horses[0].z < 0.0);
        assert!(sys.release_jump(&mut horses, |_, y, _| if y < 21 { BlockId::GRASS } else { BlockId::AIR }).is_some());
        assert!(horses[0].vy > 8.0);
    }
}
