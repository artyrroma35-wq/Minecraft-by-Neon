//! Pure Rust tick-driven voxel world simulation coordinator:
//! random-tick crop growth, cellular-automata water/lava flow ticks,
//! and redstone evaluation cadence timers.
//! Ported 1:1 from `src/engine/systems/worldSimulationSystem.ts`.

use mc_gameplay::farming::{get_next_wheat_stage, is_farmland_hydrated};
use mc_simulation::fluids::{FluidSimulation, FluidTickResult, FluidWorldAdapter};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct WorldSimEntityPos {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, Default)]
pub struct WorldSimulationTickOutcome {
    pub crops_grown: usize,
    pub water_result: Option<FluidTickResult>,
    pub lava_result: Option<FluidTickResult>,
    pub plate_check_due: bool,
}

#[derive(Debug, Clone)]
pub struct WorldSimulationSystem {
    pub fluids: FluidSimulation,
    crop_growth_accum: f64,
    plate_check_accum: f64,
    water_tick_accum: f64,
    lava_tick_accum: f64,
    rng_state: u32,
}

impl Default for WorldSimulationSystem {
    fn default() -> Self {
        Self::new()
    }
}

impl WorldSimulationSystem {
    #[must_use]
    pub fn new() -> Self {
        Self {
            fluids: FluidSimulation::new(),
            crop_growth_accum: 0.0,
            plate_check_accum: 0.0,
            water_tick_accum: 0.0,
            lava_tick_accum: 0.0,
            rng_state: 0x51A0_7711,
        }
    }

    pub fn reset_timers(&mut self) {
        self.crop_growth_accum = 0.0;
        self.plate_check_accum = 0.0;
        self.water_tick_accum = 0.0;
        self.lava_tick_accum = 0.0;
    }

    fn next_rand(&mut self) -> f64 {
        let mut x = self.rng_state;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng_state = x;
        f64::from(x) / f64::from(u32::MAX)
    }

    pub fn tick_nearby_crops<W: FluidWorldAdapter>(
        &mut self,
        dt: f64,
        world: &mut W,
        player_pos: [f64; 3],
    ) -> usize {
        self.crop_growth_accum += dt;
        if self.crop_growth_accum < 1.5 {
            return 0;
        }
        self.crop_growth_accum = 0.0;

        let px = player_pos[0].floor() as i32;
        let py = player_pos[1].floor() as i32;
        let pz = player_pos[2].floor() as i32;
        let mut grown_count = 0usize;

        for _ in 0..28 {
            let wx = px + ((self.next_rand() - 0.5) * 24.0).floor() as i32;
            let wz = pz + ((self.next_rand() - 0.5) * 24.0).floor() as i32;
            for dy in -4..=5 {
                let wy = py + dy;
                if !(2..=60).contains(&wy) {
                    continue;
                }
                let id = world.get_block(wx, wy, wz);
                if let Some(next_stage) = get_next_wheat_stage(id) {
                    let hydrated = is_farmland_hydrated(|x, y, z| world.get_block(x, y, z), wx, wy - 1, wz);
                    let prob = if hydrated { 0.55 } else { 0.18 };
                    if self.next_rand() < prob {
                        world.set_block(wx, wy, wz, next_stage);
                        grown_count += 1;
                    }
                    break;
                }
            }
        }
        grown_count
    }

    pub fn step<W: FluidWorldAdapter>(
        &mut self,
        dt: f64,
        world: &mut W,
        player_pos: [f64; 3],
    ) -> WorldSimulationTickOutcome {
        let crops_grown = self.tick_nearby_crops(dt, world, player_pos);

        self.plate_check_accum += dt;
        let plate_check_due = if self.plate_check_accum >= 0.08 {
            self.plate_check_accum = 0.0;
            true
        } else {
            false
        };

        self.water_tick_accum += dt;
        let water_result = if self.water_tick_accum >= 0.16 {
            self.water_tick_accum = 0.0;
            Some(self.fluids.step_water(world, 48))
        } else {
            None
        };

        self.lava_tick_accum += dt;
        let lava_result = if self.lava_tick_accum >= 0.42 {
            self.lava_tick_accum = 0.0;
            Some(self.fluids.step_lava(world, 24))
        } else {
            None
        };

        WorldSimulationTickOutcome {
            crops_grown,
            water_result,
            lava_result,
            plate_check_due,
        }
    }

    pub fn on_block_changed<W: FluidWorldAdapter>(&mut self, world: &W, x: i32, y: i32, z: i32) {
        self.fluids.on_block_changed(world, x, y, z);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use mc_gameplay::block_id::BlockId;
    use mc_simulation::dimensions::DimensionId;

    struct MapWorld(HashMap<(i32, i32, i32), BlockId>);
    impl FluidWorldAdapter for MapWorld {
        fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId {
            self.0.get(&(x, y, z)).copied().unwrap_or(BlockId::AIR)
        }
        fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool {
            self.0.insert((x, y, z), id);
            true
        }
        fn dimension(&self) -> DimensionId {
            DimensionId::Overworld
        }
    }

    #[test]
    fn steps_fluid_and_plate_cadence_timers() {
        let mut sys = WorldSimulationSystem::new();
        let mut world = MapWorld(HashMap::new());
        let out = sys.step(0.5, &mut world, [0.0, 20.0, 0.0]);
        assert!(out.plate_check_due);
        assert!(out.water_result.is_some());
        assert!(out.lava_result.is_some());
    }
}
