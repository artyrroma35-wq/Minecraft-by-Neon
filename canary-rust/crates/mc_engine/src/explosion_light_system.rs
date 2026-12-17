//! Pure Rust TNT/Creeper explosion cratering, chain-reaction TNT ignition, blast damage,
//! and dynamic held/nearby RGB point-light tracking.
//! Ported 1:1 from `src/engine/systems/explosionLightSystem.ts`.

use std::collections::BTreeSet;

use mc_gameplay::block_id::BlockId;
use mc_simulation::neo_remaster::compute_handheld_light_spec;

#[must_use]
pub const fn block_emission(id: BlockId) -> u8 {
    match id {
        BlockId::GLOWSTONE
        | BlockId::SEA_LANTERN
        | BlockId::LANTERN
        | BlockId::BEACON
        | BlockId::LAVA
        | BlockId::REDSTONE_LAMP_ON
        | BlockId::CAMPFIRE => 15,
        BlockId::TORCH | BlockId::END_PORTAL => 14,
        BlockId::NETHER_PORTAL => 11,
        BlockId::AMETHYST_CLUSTER => 9,
        BlockId::REDSTONE_TORCH | BlockId::FURNACE => 10,
        _ => 0,
    }
}

#[must_use]
pub const fn block_light_color_hex(id: BlockId) -> u32 {
    match id {
        BlockId::SEA_LANTERN | BlockId::BEACON => 0x7dd3fc,
        BlockId::NETHER_PORTAL | BlockId::AMETHYST_CLUSTER => 0xc084fc,
        BlockId::END_PORTAL => 0x34d399,
        BlockId::REDSTONE_TORCH => 0xf87171,
        BlockId::LAVA => 0xff6b24,
        _ => 0xffb85c,
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DynamicPointLightState {
    pub position: [f64; 3],
    pub color_hex: u32,
    pub distance: f64,
    pub intensity: f64,
}

impl Default for DynamicPointLightState {
    fn default() -> Self {
        Self {
            position: [0.0; 3],
            color_hex: 0xffb85c,
            distance: 12.0,
            intensity: 0.0,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct ExplosionOutcome {
    pub blocks_destroyed: usize,
    pub chain_tnt: Vec<(i32, i32, i32)>,
    pub gravity_columns: Vec<(i32, i32, i32)>,
    pub mob_damages: Vec<(usize, u32)>,
    pub player_damage: Option<u32>,
}

#[derive(Debug, Clone)]
pub struct ExplosionLightSystem {
    torch_scan_timer: f64,
    has_nearby_light: bool,
    nearby_light_block_id: BlockId,
    nearby_light_pos: [f64; 3],
}

impl Default for ExplosionLightSystem {
    fn default() -> Self {
        Self::new()
    }
}

impl ExplosionLightSystem {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            torch_scan_timer: 0.0,
            has_nearby_light: false,
            nearby_light_block_id: BlockId::TORCH,
            nearby_light_pos: [0.0; 3],
        }
    }

    pub fn reset_light_cache(&mut self) {
        self.torch_scan_timer = 0.0;
        self.has_nearby_light = false;
        self.nearby_light_block_id = BlockId::TORCH;
    }

    #[allow(clippy::too_many_arguments)]
    pub fn detonate<G, S>(
        &self,
        center: [f64; 3],
        radius: f64,
        mob_positions: &[[f64; 3]],
        player_pos: [f64; 3],
        get_block: G,
        mut set_block: S,
    ) -> ExplosionOutcome
    where
        G: Fn(i32, i32, i32) -> BlockId,
        S: FnMut(i32, i32, i32, BlockId),
    {
        let r = radius.ceil() as i32;
        let cx0 = center[0].floor() as i32;
        let cy0 = center[1].floor() as i32;
        let cz0 = center[2].floor() as i32;

        let mut affected_columns = BTreeSet::new();
        let mut chain_tnt = Vec::new();
        let mut blocks_destroyed = 0usize;

        for dy in -r..=r {
            for dz in -r..=r {
                for dx in -r..=r {
                    let dist = (f64::from(dx * dx + dy * dy + dz * dz)).sqrt();
                    if dist <= radius {
                        let bx = cx0 + dx;
                        let by = cy0 + dy;
                        let bz = cz0 + dz;
                        let id = get_block(bx, by, bz);
                        if id == BlockId::TNT {
                            chain_tnt.push((bx, by, bz));
                        } else if id != BlockId::AIR
                            && id != BlockId::BEDROCK
                            && id != BlockId::OBSIDIAN
                            && id != BlockId::WATER
                        {
                            set_block(bx, by, bz, BlockId::AIR);
                            affected_columns.insert((bx, bz));
                            blocks_destroyed += 1;
                        }
                    }
                }
            }
        }

        let start_y = (cy0 - r).max(2);
        let gravity_columns = affected_columns
            .into_iter()
            .map(|(bx, bz)| (bx, start_y, bz))
            .collect();

        let mut mob_damages = Vec::new();
        for (idx, m) in mob_positions.iter().enumerate() {
            let d = ((m[0] - center[0]).powi(2)
                + (m[1] - center[1]).powi(2)
                + (m[2] - center[2]).powi(2))
            .sqrt();
            if d < radius + 1.8 {
                let dmg = (((1.0 - d / (radius + 2.2)) * 18.0).round() as i32).max(4) as u32;
                mob_damages.push((idx, dmg));
            }
        }

        let p_dist = ((player_pos[0] - center[0]).powi(2)
            + (player_pos[1] - center[1]).powi(2)
            + (player_pos[2] - center[2]).powi(2))
        .sqrt();
        let player_damage = if p_dist < radius + 1.4 {
            Some((((1.0 - p_dist / (radius + 1.8)) * 10.0).round() as i32).max(2) as u32)
        } else {
            None
        };

        ExplosionOutcome {
            blocks_destroyed,
            chain_tnt,
            gravity_columns,
            mob_damages,
            player_damage,
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn update_dynamic_light<G>(
        &mut self,
        dt: f64,
        now_ms: f64,
        active_play: bool,
        held_main_id: Option<BlockId>,
        held_offhand_id: Option<BlockId>,
        player_pos: [f64; 3],
        torch_light: &mut DynamicPointLightState,
        get_block: G,
    ) -> &'static str
    where
        G: Fn(i32, i32, i32) -> BlockId,
    {
        let held_spec = compute_handheld_light_spec(held_main_id, held_offhand_id, now_ms * 0.001);

        self.torch_scan_timer -= dt;
        if self.torch_scan_timer <= 0.0 {
            self.torch_scan_timer = 0.32;
            let px = player_pos[0].floor() as i32;
            let py = (player_pos[1] + 1.0).floor() as i32;
            let pz = player_pos[2].floor() as i32;
            let mut best_dist_sq = 64i32;
            let mut found = false;
            let mut best_pos = [0.0; 3];
            let mut best_id = BlockId::TORCH;

            for dy in -3..=3 {
                for dz in -6..=6 {
                    for dx in -6..=6 {
                        let id = get_block(px + dx, py + dy, pz + dz);
                        if block_emission(id) >= 7 {
                            let d2 = dx * dx + dy * dy + dz * dz;
                            if d2 < best_dist_sq {
                                best_dist_sq = d2;
                                best_pos = [
                                    f64::from(px + dx) + 0.5,
                                    f64::from(py + dy) + 0.72,
                                    f64::from(pz + dz) + 0.5,
                                ];
                                best_id = id;
                                found = true;
                            }
                        }
                    }
                }
            }
            self.has_nearby_light = found;
            if found {
                self.nearby_light_pos = best_pos;
                self.nearby_light_block_id = best_id;
            }
        }

        let is_flame = matches!(
            self.nearby_light_block_id,
            BlockId::TORCH | BlockId::CAMPFIRE | BlockId::LAVA
        );
        let flicker = if is_flame {
            1.0 + (now_ms * 0.014).sin() * 0.08
        } else {
            1.0 + (now_ms * 0.005).sin() * 0.03
        };

        if held_spec.active && active_play {
            torch_light.position = [player_pos[0], player_pos[1] + 1.55, player_pos[2]];
            torch_light.color_hex = held_spec.color_hex;
            torch_light.distance = f64::from(held_spec.distance);
            torch_light.intensity = held_spec.intensity;
            held_spec.label_ru
        } else if self.has_nearby_light {
            let em = f64::from(block_emission(self.nearby_light_block_id));
            torch_light.position = self.nearby_light_pos;
            torch_light.color_hex = block_light_color_hex(self.nearby_light_block_id);
            torch_light.distance = (em * 1.12).max(9.0);
            torch_light.intensity = (1.6 + (em / 15.0) * 1.45) * flicker;
            ""
        } else {
            let factor = 1.0 - (-8.0 * dt).exp();
            torch_light.intensity += (0.0 - torch_light.intensity) * factor;
            ""
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn carves_crater_chains_tnt_and_protects_obsidian() {
        let sys = ExplosionLightSystem::new();
        let mut destroyed = Vec::new();
        let out = sys.detonate(
            [0.0, 20.0, 0.0],
            2.0,
            &[[1.0, 20.0, 0.0]],
            [0.5, 20.0, 0.0],
            |x, y, z| {
                if (x, y, z) == (1, 20, 0) {
                    BlockId::TNT
                } else if (x, y, z) == (0, 19, 0) {
                    BlockId::OBSIDIAN
                } else {
                    BlockId::STONE
                }
            },
            |x, y, z, id| destroyed.push((x, y, z, id)),
        );
        assert_eq!(out.chain_tnt, vec![(1, 20, 0)]);
        assert!(!destroyed.iter().any(|&(x, y, z, _)| (x, y, z) == (0, 19, 0)));
        assert_eq!(out.mob_damages.len(), 1);
        assert!(out.player_damage.is_some());
    }
}
