//! Pure Rust 3D dropped item entity manager: spatial-hash stack merging,
//! fluid current drift, lava-proof Netherite buoyancy, contact shadow height,
//! magnetic pickup arcs, and entity cap bounding.
//! Ported 1:1 from `src/engine/systems/dropSystem.ts`.

use mc_gameplay::block_id::{BlockId, is_block_solid, item_max_stack};
use mc_gameplay::mob_loot::step_drop_pickup_animation;
use mc_telemetry::perf_optimizer::SpatialHashGrid2D;

pub const MAX_ACTIVE_DROPS: usize = 48;
pub const PICKUP_MAGNET_RADIUS: f64 = 2.65;
const PICKUP_MAGNET_RADIUS_SQ: f64 = PICKUP_MAGNET_RADIUS * PICKUP_MAGNET_RADIUS;
const DROP_MERGE_RADIUS: f64 = 1.85;
const DROP_MERGE_RADIUS_SQ: f64 = DROP_MERGE_RADIUS * DROP_MERGE_RADIUS;

#[must_use]
pub const fn is_lava_proof_item(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::ANCIENT_DEBRIS
            | BlockId::NETHERITE_SCRAP
            | BlockId::NETHERITE_INGOT
            | BlockId::NETHERITE_BLOCK
            | BlockId::NETHERITE_PICKAXE
            | BlockId::NETHERITE_AXE
            | BlockId::NETHERITE_SWORD
            | BlockId::NETHERITE_SHOVEL
            | BlockId::NETHERITE_HELMET
            | BlockId::NETHERITE_CHESTPLATE
            | BlockId::NETHERITE_LEGGINGS
            | BlockId::NETHERITE_BOOTS
    )
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DroppedItem {
    pub id: BlockId,
    pub count: u16,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub vx: f64,
    pub vy: f64,
    pub vz: f64,
    pub age: f64,
    pub pickup_delay: f64,
    pub picking_up: bool,
    pub pickup_progress: f64,
    pub pickup_start_x: f64,
    pub pickup_start_y: f64,
    pub pickup_start_z: f64,
    pub spin_angle: f64,
    pub scale: f64,
    pub shadow_scale: f64,
    pub shadow_offset_y: f64,
    pub shadow_visible: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum DropEvent {
    PickedUp { id: BlockId, count: u16 },
    BurnedInLava { x: f64, y: f64, z: f64 },
}

#[derive(Debug, Clone)]
pub struct DropSystem {
    pub items: Vec<DroppedItem>,
    spatial_grid: SpatialHashGrid2D<usize>,
    nearby_scratch: Vec<usize>,
}

impl Default for DropSystem {
    fn default() -> Self {
        Self::new()
    }
}

impl DropSystem {
    #[must_use]
    pub fn new() -> Self {
        Self {
            items: Vec::with_capacity(MAX_ACTIVE_DROPS),
            spatial_grid: SpatialHashGrid2D::new(4.0),
            nearby_scratch: Vec::with_capacity(16),
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn spawn(
        &mut self,
        id: BlockId,
        count: u16,
        x: f64,
        y: f64,
        z: f64,
        vx: f64,
        vy: f64,
        vz: f64,
        pickup_delay: f64,
    ) {
        let max_stack = item_max_stack(id) as u16;

        if max_stack > 1 && !self.items.is_empty() {
            self.spatial_grid.clear();
            for (idx, d) in self.items.iter().enumerate() {
                if !d.picking_up && d.id == id && d.count < max_stack {
                    self.spatial_grid.insert(d.x, d.z, idx);
                }
            }
            self.spatial_grid
                .query_into(x, z, DROP_MERGE_RADIUS, &mut self.nearby_scratch);
            for &idx in &self.nearby_scratch {
                let other = &mut self.items[idx];
                let dx = other.x - x;
                let dy = other.y - y;
                let dz = other.z - z;
                if dx * dx + dy * dy + dz * dz <= DROP_MERGE_RADIUS_SQ
                    && other.count.saturating_add(count) <= max_stack
                {
                    other.count += count;
                    other.age = other.age.min(10.0);
                    return;
                }
            }
        }

        if self.items.len() >= MAX_ACTIVE_DROPS
            && let Some(pos) = self.items.iter().position(|d| !d.picking_up)
        {
            self.items.remove(pos);
        }

        self.items.push(DroppedItem {
            id,
            count,
            x,
            y,
            z,
            vx,
            vy,
            vz,
            age: 0.0,
            pickup_delay,
            picking_up: false,
            pickup_progress: 0.0,
            pickup_start_x: x,
            pickup_start_y: y,
            pickup_start_z: z,
            spin_angle: 0.0,
            scale: 1.0,
            shadow_scale: 1.0,
            shadow_offset_y: 0.015,
            shadow_visible: false,
        });
    }

    pub fn update<F, C>(
        &mut self,
        dt: f64,
        player_pos: [f64; 3],
        get_block: F,
        can_accept: C,
    ) -> Vec<DropEvent>
    where
        F: Fn(i32, i32, i32) -> BlockId,
        C: Fn(BlockId) -> bool,
    {
        let mut events = Vec::new();
        let mut i = self.items.len();
        while i > 0 {
            i -= 1;
            let d = &mut self.items[i];
            d.age += dt;

            if d.picking_up {
                d.pickup_progress = (d.pickup_progress + dt * 4.2).min(1.0);
                let arc = step_drop_pickup_animation(
                    [d.pickup_start_x, d.pickup_start_y, d.pickup_start_z],
                    player_pos,
                    d.pickup_progress,
                );
                d.x = arc.x;
                d.y = arc.y;
                d.z = arc.z;
                d.spin_angle += (2.4 + d.pickup_progress * 9.0) * dt;
                d.scale = arc.scale;
                let shadow_s = (1.0 - d.pickup_progress).max(0.0);
                d.shadow_scale = shadow_s;
                d.shadow_visible = shadow_s > 0.04;

                if arc.completed {
                    let removed = self.items.remove(i);
                    events.push(DropEvent::PickedUp {
                        id: removed.id,
                        count: removed.count,
                    });
                }
                continue;
            }

            let drop_block = get_block(
                d.x.floor() as i32,
                (d.y + 0.14).floor() as i32,
                d.z.floor() as i32,
            );
            if drop_block == BlockId::LAVA {
                if is_lava_proof_item(d.id) {
                    d.vy = d.vy.max(1.8);
                } else {
                    let bx = d.x;
                    let by = d.y + 0.25;
                    let bz = d.z;
                    self.items.remove(i);
                    events.push(DropEvent::BurnedInLava {
                        x: bx,
                        y: by,
                        z: bz,
                    });
                    continue;
                }
            }
            if drop_block == BlockId::WATER {
                d.vy += (1.4 - d.vy) * (dt * 5.0).min(1.0);
            } else if drop_block != BlockId::LAVA {
                d.vy -= 18.0 * dt;
            }

            let nx = d.x + d.vx * dt;
            if !is_block_solid(get_block(
                nx.floor() as i32,
                (d.y + 0.18).floor() as i32,
                d.z.floor() as i32,
            )) {
                d.x = nx;
            } else {
                d.vx *= -0.35;
            }
            let nz = d.z + d.vz * dt;
            if !is_block_solid(get_block(
                d.x.floor() as i32,
                (d.y + 0.18).floor() as i32,
                nz.floor() as i32,
            )) {
                d.z = nz;
            } else {
                d.vz *= -0.35;
            }

            let ny = d.y + d.vy * dt;
            if d.vy <= 0.0
                && is_block_solid(get_block(
                    d.x.floor() as i32,
                    ny.floor() as i32,
                    d.z.floor() as i32,
                ))
            {
                d.y = ny.floor() + 1.0;
                d.vy = 0.0;
                let drag = (-8.0 * dt).exp();
                d.vx *= drag;
                d.vz *= drag;
            } else {
                d.y = ny.max(1.0);
            }

            let dx = player_pos[0] - d.x;
            let dy = player_pos[1] + 0.9 - d.y;
            let dz = player_pos[2] - d.z;
            let dist_sq = dx * dx + dy * dy + dz * dz;
            if dist_sq < PICKUP_MAGNET_RADIUS_SQ && d.age > d.pickup_delay && can_accept(d.id) {
                d.picking_up = true;
                d.pickup_progress = 0.0;
                d.pickup_start_x = d.x;
                d.pickup_start_y = d.y;
                d.pickup_start_z = d.z;
                continue;
            }

            if d.age > 90.0 {
                self.items.remove(i);
                continue;
            }

            d.spin_angle += 2.4 * dt;
            let gx = d.x.floor() as i32;
            let gz = d.z.floor() as i32;
            let start_gy = (d.y - 0.01).floor() as i32;
            let mut ground_y = None;
            let min_sy = (start_gy - 4).max(0);
            for sy in (min_sy..=start_gy).rev() {
                if is_block_solid(get_block(gx, sy, gz)) {
                    ground_y = Some(f64::from(sy + 1));
                    break;
                }
            }
            if let Some(gy) = ground_y {
                let height_above = (d.y - gy).max(0.0);
                let s_scale = (1.0 - height_above * 0.35).max(0.0);
                d.shadow_offset_y = gy - d.y + 0.015;
                d.shadow_scale = s_scale;
                d.shadow_visible = s_scale > 0.08;
            } else {
                d.shadow_visible = false;
            }
        }
        events
    }

    pub fn clear(&mut self) {
        self.items.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merges_nearby_stacks_and_protects_netherite_in_lava() {
        let mut sys = DropSystem::new();
        sys.spawn(BlockId::COBBLESTONE, 4, 0.0, 21.0, 0.0, 0.0, 0.0, 0.0, 0.2);
        sys.spawn(BlockId::COBBLESTONE, 6, 0.5, 21.0, 0.2, 0.0, 0.0, 0.0, 0.2);
        assert_eq!(sys.items.len(), 1);
        assert_eq!(sys.items[0].count, 10);

        sys.spawn(BlockId::NETHERITE_INGOT, 1, 5.0, 10.0, 5.0, 0.0, 0.0, 0.0, 0.2);
        let events = sys.update(0.05, [50.0, 20.0, 50.0], |x, _, _| {
            if x == 5 { BlockId::LAVA } else { BlockId::AIR }
        }, |_| true);
        assert!(events.is_empty());
        assert_eq!(sys.items.len(), 2);
        assert!(sys.items[1].vy >= 1.8);
    }
}
