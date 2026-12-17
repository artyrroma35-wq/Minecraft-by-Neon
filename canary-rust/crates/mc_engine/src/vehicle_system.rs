//! Pure Rust rideable vehicle manager: Boats (buoyancy, rowing, bobbing, water wakes)
//! and Minecarts (rail following via `mc_gameplay::rails`, powered-rail sparks, breaking, mounting).
//! Ported 1:1 from `src/engine/systems/vehicleSystem.ts`.

use mc_gameplay::block_id::{BlockId, is_block_solid};
use mc_gameplay::rails::{MinecartPhysicsState, step_minecart_on_rails};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BoatEntity {
    pub id: u32,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub vx: f64,
    pub vz: f64,
    pub bob_y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MinecartEntity {
    pub id: u32,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vz: f64,
    pub yaw: f64,
    pub click_accum: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VehiclePlayerRef {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub yaw: f64,
    pub on_ground: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MountedVehicleKind {
    Minecart,
    Boat,
}

#[inline]
fn damp(a: f64, b: f64, lambda: f64, dt: f64) -> f64 {
    let t = 1.0 - (-lambda * dt).exp();
    a + (b - a) * t
}

#[derive(Debug, Clone, Default)]
pub struct VehicleSystem {
    pub boats: Vec<BoatEntity>,
    pub minecarts: Vec<MinecartEntity>,
    pub riding_boat_id: Option<u32>,
    pub riding_minecart_id: Option<u32>,
    next_boat_id: u32,
    next_minecart_id: u32,
}

impl VehicleSystem {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            boats: Vec::new(),
            minecarts: Vec::new(),
            riding_boat_id: None,
            riding_minecart_id: None,
            next_boat_id: 1,
            next_minecart_id: 1,
        }
    }

    pub fn spawn_boat(&mut self, x: f64, y: f64, z: f64, yaw: f64) -> BoatEntity {
        let boat = BoatEntity {
            id: self.next_boat_id,
            x,
            y,
            z,
            yaw,
            vx: 0.0,
            vz: 0.0,
            bob_y: y,
        };
        self.next_boat_id += 1;
        self.boats.push(boat);
        boat
    }

    pub fn dismount_boat(&mut self, player: &mut VehiclePlayerRef) {
        if let Some(id) = self.riding_boat_id.take()
            && let Some(boat) = self.boats.iter().find(|b| b.id == id)
        {
            player.y = boat.y + 0.9;
            player.vy = 3.2;
        }
    }

    pub fn clear_boats(&mut self) {
        self.riding_boat_id = None;
        self.boats.clear();
    }

    /// Returns `true` if the player dismounted a boat during this tick.
    #[allow(clippy::too_many_arguments)]
    pub fn update_boats<F>(
        &mut self,
        dt: f64,
        forward: f64,
        strafe: f64,
        active_play: bool,
        wants_dismount: bool,
        water_time: f64,
        player: &mut VehiclePlayerRef,
        get_block: F,
    ) -> bool
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let mut dismounted = false;
        let riding_id = self.riding_boat_id;
        for b in &mut self.boats {
            let in_water = get_block(
                b.x.floor() as i32,
                (b.y - 0.1).floor() as i32,
                b.z.floor() as i32,
            ) == BlockId::WATER;
            let is_ridden = riding_id == Some(b.id);
            if is_ridden && active_play {
                if wants_dismount {
                    dismounted = true;
                    continue;
                }
                b.yaw -= strafe * 2.15 * dt;
                let speed = if in_water { 9.8 } else { 2.6 };
                let fwd_x = -b.yaw.sin();
                let fwd_z = -b.yaw.cos();
                b.vx = damp(b.vx, fwd_x * forward * speed, 5.5, dt);
                b.vz = damp(b.vz, fwd_z * forward * speed, 5.5, dt);
            } else {
                let drag = (-4.0 * dt).exp();
                b.vx *= drag;
                b.vz *= drag;
            }

            let nx = b.x + b.vx * dt;
            let nz = b.z + b.vz * dt;
            if !is_block_solid(get_block(
                nx.floor() as i32,
                (b.y + 0.35).floor() as i32,
                b.z.floor() as i32,
            )) {
                b.x = nx;
            } else {
                b.vx = 0.0;
            }
            if !is_block_solid(get_block(
                b.x.floor() as i32,
                (b.y + 0.35).floor() as i32,
                nz.floor() as i32,
            )) {
                b.z = nz;
            } else {
                b.vz = 0.0;
            }

            let bx = b.x.floor() as i32;
            let bz = b.z.floor() as i32;
            let cur_block = get_block(bx, b.y.floor() as i32, bz);
            let below_block = get_block(bx, (b.y - 0.2).floor() as i32, bz);
            if cur_block == BlockId::WATER {
                b.y = damp(b.y, b.y.floor() + 0.82, 8.0, dt);
            } else if below_block == BlockId::WATER {
                b.y = damp(b.y, (b.y - 0.2).floor() + 0.82, 8.0, dt);
            } else if !is_block_solid(below_block) {
                b.y = (b.y - 8.0 * dt).max(2.0);
            }

            let bob = if in_water {
                (water_time * 3.1 + f64::from(b.id)).sin() * 0.045
            } else {
                0.0
            };
            b.bob_y = b.y + bob;

            if is_ridden {
                player.x = b.x;
                player.y = b.y + 0.35 + bob;
                player.z = b.z;
                player.vx = b.vx;
                player.vy = 0.0;
                player.vz = b.vz;
                player.on_ground = true;
            }
        }
        if dismounted {
            self.dismount_boat(player);
        }
        dismounted
    }

    pub fn spawn_minecart(&mut self, x: f64, y: f64, z: f64, yaw: f64) -> MinecartEntity {
        let cart = MinecartEntity {
            id: self.next_minecart_id,
            x,
            y,
            z,
            vx: 0.0,
            vz: 0.0,
            yaw,
            click_accum: 0.0,
        };
        self.next_minecart_id += 1;
        self.minecarts.push(cart);
        cart
    }

    pub fn dismount_minecart(&mut self, player: &mut VehiclePlayerRef) {
        if let Some(id) = self.riding_minecart_id.take()
            && let Some(cart) = self.minecarts.iter().find(|c| c.id == id)
        {
            player.y = cart.y + 0.9;
            player.vy = 2.8;
        }
    }

    pub fn try_break_minecart(
        &mut self,
        player: &mut VehiclePlayerRef,
        eye_y: f64,
        cam_dir: [f64; 3],
    ) -> Option<[f64; 3]> {
        let mut i = self.minecarts.len();
        while i > 0 {
            i -= 1;
            let cart = self.minecarts[i];
            let dx = cart.x - player.x;
            let dy = cart.y + 0.35 - eye_y;
            let dz = cart.z - player.z;
            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
            if !(0.2..=4.2).contains(&dist) {
                continue;
            }
            let dot = (dx * cam_dir[0] + dy * cam_dir[1] + dz * cam_dir[2]) / dist;
            if dot > 0.92 {
                if self.riding_minecart_id == Some(cart.id) {
                    self.dismount_minecart(player);
                }
                self.minecarts.remove(i);
                return Some([cart.x, cart.y + 0.4, cart.z]);
            }
        }
        None
    }

    pub fn clear_minecarts(&mut self) {
        self.riding_minecart_id = None;
        self.minecarts.clear();
    }

    /// Returns `(dismounted, rail_click_played)`.
    #[allow(clippy::too_many_arguments)]
    pub fn update_minecarts<F>(
        &mut self,
        dt: f64,
        forward: f64,
        active_play: bool,
        wants_dismount: bool,
        player: &mut VehiclePlayerRef,
        get_block: F,
    ) -> (bool, bool)
    where
        F: Fn(i32, i32, i32) -> BlockId,
    {
        let mut dismounted = false;
        let mut click_played = false;
        let riding_id = self.riding_minecart_id;
        for cart in &mut self.minecarts {
            let is_ridden = riding_id == Some(cart.id);
            if is_ridden && active_play && wants_dismount {
                dismounted = true;
                continue;
            }

            let mut pose = MinecartPhysicsState {
                x: cart.x,
                y: cart.y,
                z: cart.z,
                vx: cart.vx,
                vz: cart.vz,
                yaw: cart.yaw,
            };
            let res = step_minecart_on_rails(
                &mut pose,
                &get_block,
                if is_ridden && active_play { forward } else { 0.0 },
                player.yaw,
                dt,
            );
            cart.x = pose.x;
            cart.y = pose.y;
            cart.z = pose.z;
            cart.vx = pose.vx;
            cart.vz = pose.vz;
            cart.yaw = pose.yaw;

            if res.on_rail && res.speed > 1.0 {
                cart.click_accum += res.speed * dt;
                if cart.click_accum >= 2.2 {
                    cart.click_accum = 0.0;
                    if is_ridden {
                        click_played = true;
                    }
                }
            }

            if is_ridden {
                player.x = cart.x;
                player.y = cart.y + 0.28;
                player.z = cart.z;
                player.vx = cart.vx;
                player.vy = 0.0;
                player.vz = cart.vz;
                player.on_ground = true;
            }
        }
        if dismounted {
            self.dismount_minecart(player);
        }
        (dismounted, click_played)
    }

    pub fn try_mount_nearby(&mut self, player: &mut VehiclePlayerRef) -> Option<MountedVehicleKind> {
        for cart in &self.minecarts {
            let dist = ((cart.x - player.x).powi(2)
                + (cart.y - player.y).powi(2)
                + (cart.z - player.z).powi(2))
            .sqrt();
            if dist < 2.8 {
                self.riding_minecart_id = Some(cart.id);
                player.x = cart.x;
                player.y = cart.y + 0.25;
                player.z = cart.z;
                return Some(MountedVehicleKind::Minecart);
            }
        }
        for boat in &self.boats {
            let dist = ((boat.x - player.x).powi(2)
                + (boat.y - player.y).powi(2)
                + (boat.z - player.z).powi(2))
            .sqrt();
            if dist < 2.8 {
                self.riding_boat_id = Some(boat.id);
                player.x = boat.x;
                player.y = boat.y + 0.35;
                player.z = boat.z;
                return Some(MountedVehicleKind::Boat);
            }
        }
        None
    }

    pub fn clear_all(&mut self) {
        self.clear_boats();
        self.clear_minecarts();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mounts_rows_and_dismounts_boat() {
        let mut sys = VehicleSystem::new();
        sys.spawn_boat(0.0, 20.0, 0.0, 0.0);
        let mut player = VehiclePlayerRef {
            x: 0.5,
            y: 20.0,
            z: 0.0,
            vx: 0.0,
            vy: 0.0,
            vz: 0.0,
            yaw: 0.0,
            on_ground: true,
        };
        assert_eq!(sys.try_mount_nearby(&mut player), Some(MountedVehicleKind::Boat));
        let dismounted = sys.update_boats(0.2, 1.0, 0.0, true, false, 1.0, &mut player, |_, y, _| {
            if y <= 20 { BlockId::WATER } else { BlockId::AIR }
        });
        assert!(!dismounted);
        assert!(sys.boats[0].z < 0.0);
    }
}
