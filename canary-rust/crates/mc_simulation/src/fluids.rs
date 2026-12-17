//! Pure Rust sparse cellular-automata water/lava fluid simulation with waterfalls, slope seeking,
//! infinite water sources, lava+water cobblestone/obsidian reactions, and flow current vectors.
//! Ported 1:1 from `src/game/fluids.ts`.

use std::collections::{HashMap, HashSet};

use mc_gameplay::block_id::{BlockId, is_block_solid};
use mc_telemetry::perf_optimizer::{pack_block_key, unpack_block_key};

use crate::dimensions::DimensionId;

pub const WATER_SOURCE_LEVEL: u8 = 8;
pub const FLUID_FALLING_LEVEL: u8 = 9;
pub const WATER_MAX_SPREAD: u8 = 7;
pub const LAVA_MAX_SPREAD_OVERWORLD: u8 = 3;
pub const LAVA_MAX_SPREAD_NETHER: u8 = 6;

const HORIZONTAL_DIRS: [(i32, i32); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
const NEIGHBOR_6: [(i32, i32, i32); 6] = [
    (1, 0, 0),
    (-1, 0, 0),
    (0, 1, 0),
    (0, -1, 0),
    (0, 0, 1),
    (0, 0, -1),
];

pub trait FluidWorldAdapter {
    fn dimension(&self) -> DimensionId;
    fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId;
    fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FluidChangeEvent {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub id: BlockId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FluidReactionEvent {
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub result: BlockId,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct FluidTickResult {
    pub changed: Vec<FluidChangeEvent>,
    pub reactions: Vec<FluidReactionEvent>,
    pub washed_drops: Vec<FluidChangeEvent>,
}

#[inline]
#[must_use]
pub const fn is_liquid_block(id: BlockId) -> bool {
    matches!(id, BlockId::WATER | BlockId::LAVA)
}

#[inline]
#[must_use]
pub const fn is_fluid_replaceable(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::AIR
            | BlockId::TALL_GRASS
            | BlockId::FLOWER_RED
            | BlockId::FLOWER_YELLOW
            | BlockId::TORCH
            | BlockId::REDSTONE_DUST
            | BlockId::REDSTONE_TORCH
            | BlockId::WHEAT_STAGE_0
            | BlockId::WHEAT_STAGE_1
            | BlockId::WHEAT_STAGE_2
            | BlockId::COBWEB
            | BlockId::GLOW_VINES
    )
}

#[inline]
#[must_use]
pub const fn get_washed_drop_id(id: BlockId) -> Option<BlockId> {
    match id {
        BlockId::TORCH => Some(BlockId::TORCH),
        BlockId::REDSTONE_DUST => Some(BlockId::REDSTONE_DUST),
        BlockId::REDSTONE_TORCH => Some(BlockId::REDSTONE_TORCH),
        BlockId::FLOWER_RED => Some(BlockId::FLOWER_RED),
        BlockId::FLOWER_YELLOW => Some(BlockId::FLOWER_YELLOW),
        BlockId::WHEAT_STAGE_0 | BlockId::WHEAT_STAGE_1 => Some(BlockId::WHEAT_SEEDS),
        BlockId::WHEAT_STAGE_2 => Some(BlockId::WHEAT),
        _ => None,
    }
}

#[derive(Debug, Default, Clone)]
pub struct FluidSimulation {
    levels: HashMap<u64, u8>,
    water_queue: HashSet<u64>,
    lava_queue: HashSet<u64>,
    batch_scratch: Vec<u64>,
}

impl FluidSimulation {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn clear(&mut self) {
        self.levels.clear();
        self.water_queue.clear();
        self.lava_queue.clear();
    }

    #[must_use]
    pub fn has_pending_updates(&self) -> bool {
        !self.water_queue.is_empty() || !self.lava_queue.is_empty()
    }

    #[must_use]
    pub fn get_level<W: FluidWorldAdapter>(&self, world: &W, x: i32, y: i32, z: i32) -> u8 {
        if !is_liquid_block(world.get_block(x, y, z)) {
            return 0;
        }
        self.levels
            .get(&pack_block_key(x, y, z))
            .copied()
            .unwrap_or(WATER_SOURCE_LEVEL)
    }

    #[must_use]
    pub fn is_source<W: FluidWorldAdapter>(&self, world: &W, x: i32, y: i32, z: i32) -> bool {
        self.get_level(world, x, y, z) == WATER_SOURCE_LEVEL
    }

    #[must_use]
    pub fn get_visual_height<W: FluidWorldAdapter>(&self, world: &W, x: i32, y: i32, z: i32) -> f32 {
        let id = world.get_block(x, y, z);
        if !is_liquid_block(id) {
            return 0.0;
        }
        let lvl = self
            .levels
            .get(&pack_block_key(x, y, z))
            .copied()
            .unwrap_or(WATER_SOURCE_LEVEL);
        if lvl >= FLUID_FALLING_LEVEL {
            return 1.0;
        }
        if lvl == WATER_SOURCE_LEVEL {
            return 0.88;
        }
        let max_spread = if id == BlockId::WATER {
            WATER_MAX_SPREAD
        } else if world.dimension() == DimensionId::Nether {
            LAVA_MAX_SPREAD_NETHER
        } else {
            LAVA_MAX_SPREAD_OVERWORLD
        };
        let frac = (f32::from(lvl) / f32::from(max_spread.max(1))).clamp(0.12, 1.0);
        0.16 + frac * 0.66
    }

    pub fn place_source<W: FluidWorldAdapter>(
        &mut self,
        world: &mut W,
        x: i32,
        y: i32,
        z: i32,
        liquid_id: BlockId,
    ) {
        if y <= 1 || y >= 62 || !is_liquid_block(liquid_id) {
            return;
        }
        world.set_block(x, y, z, liquid_id);
        self.levels.remove(&pack_block_key(x, y, z));
        self.enqueue_neighborhood(world, x, y, z);
    }

    pub fn on_block_changed<W: FluidWorldAdapter>(&mut self, world: &W, x: i32, y: i32, z: i32) {
        if !is_liquid_block(world.get_block(x, y, z)) {
            self.levels.remove(&pack_block_key(x, y, z));
        }
        self.enqueue_neighborhood(world, x, y, z);
    }

    fn enqueue_neighborhood<W: FluidWorldAdapter>(&mut self, world: &W, x: i32, y: i32, z: i32) {
        let enqueue = |wq: &mut HashSet<u64>, lq: &mut HashSet<u64>, id: BlockId, bx, by, bz| {
            if id == BlockId::WATER {
                wq.insert(pack_block_key(bx, by, bz));
            } else if id == BlockId::LAVA {
                lq.insert(pack_block_key(bx, by, bz));
            }
        };
        enqueue(&mut self.water_queue, &mut self.lava_queue, world.get_block(x, y, z), x, y, z);
        for (dx, dy, dz) in NEIGHBOR_6 {
            let (nx, ny, nz) = (x + dx, y + dy, z + dz);
            enqueue(&mut self.water_queue, &mut self.lava_queue, world.get_block(nx, ny, nz), nx, ny, nz);
        }
    }

    pub fn step_water<W: FluidWorldAdapter>(&mut self, world: &mut W, max_updates: usize) -> FluidTickResult {
        self.step_liquid_type(world, BlockId::WATER, max_updates)
    }

    pub fn step_lava<W: FluidWorldAdapter>(&mut self, world: &mut W, max_updates: usize) -> FluidTickResult {
        self.step_liquid_type(world, BlockId::LAVA, max_updates)
    }

    fn step_liquid_type<W: FluidWorldAdapter>(
        &mut self,
        world: &mut W,
        liquid_id: BlockId,
        max_updates: usize,
    ) -> FluidTickResult {
        let mut result = FluidTickResult::default();
        self.batch_scratch.clear();
        {
            let queue = if liquid_id == BlockId::WATER {
                &mut self.water_queue
            } else {
                &mut self.lava_queue
            };
            if queue.is_empty() {
                return result;
            }
            for &key in queue.iter().take(max_updates) {
                self.batch_scratch.push(key);
            }
            for &key in &self.batch_scratch {
                queue.remove(&key);
            }
        }

        let max_spread = if liquid_id == BlockId::WATER {
            WATER_MAX_SPREAD
        } else if world.dimension() == DimensionId::Nether {
            LAVA_MAX_SPREAD_NETHER
        } else {
            LAVA_MAX_SPREAD_OVERWORLD
        };
        let other_liquid = if liquid_id == BlockId::WATER {
            BlockId::LAVA
        } else {
            BlockId::WATER
        };

        let batch = std::mem::take(&mut self.batch_scratch);
        for &key in &batch {
            let coord = unpack_block_key(key);
            let (x, y, z) = (coord.x, coord.y, coord.z);
            if y <= 1 || y >= 62 {
                continue;
            }
            if world.get_block(x, y, z) != liquid_id {
                self.levels.remove(&key);
                continue;
            }

            if liquid_id == BlockId::LAVA {
                let lava_lvl = self.levels.get(&key).copied().unwrap_or(WATER_SOURCE_LEVEL);
                let mut reacted = false;
                for (dx, dy, dz) in NEIGHBOR_6 {
                    if dy < 0 {
                        continue;
                    }
                    if world.get_block(x + dx, y + dy, z + dz) == other_liquid {
                        let hardened = if lava_lvl == WATER_SOURCE_LEVEL {
                            BlockId::OBSIDIAN
                        } else {
                            BlockId::COBBLESTONE
                        };
                        world.set_block(x, y, z, hardened);
                        self.levels.remove(&key);
                        result.changed.push(FluidChangeEvent { x, y, z, id: hardened });
                        result.reactions.push(FluidReactionEvent { x, y, z, result: hardened });
                        self.enqueue_neighborhood(world, x, y, z);
                        reacted = true;
                        break;
                    }
                }
                if reacted {
                    continue;
                }
            }

            let mut cur_level = self.levels.get(&key).copied().unwrap_or(WATER_SOURCE_LEVEL);
            if cur_level != WATER_SOURCE_LEVEL {
                let expected = if world.get_block(x, y + 1, z) == liquid_id {
                    FLUID_FALLING_LEVEL
                } else {
                    let mut max_neighbor = 0u8;
                    let mut adj_sources = 0u8;
                    for (dx, dz) in HORIZONTAL_DIRS {
                        if world.get_block(x + dx, y, z + dz) != liquid_id {
                            continue;
                        }
                        let nlvl = self
                            .levels
                            .get(&pack_block_key(x + dx, y, z + dz))
                            .copied()
                            .unwrap_or(WATER_SOURCE_LEVEL);
                        if nlvl == WATER_SOURCE_LEVEL {
                            adj_sources += 1;
                            max_neighbor = max_neighbor.max(max_spread + 1);
                        } else if nlvl == FLUID_FALLING_LEVEL {
                            max_neighbor = max_neighbor.max(max_spread + 1);
                        } else {
                            max_neighbor = max_neighbor.max(nlvl);
                        }
                    }
                    let below = world.get_block(x, y - 1, z);
                    if liquid_id == BlockId::WATER
                        && adj_sources >= 2
                        && (is_block_solid(below) || below == BlockId::WATER)
                    {
                        WATER_SOURCE_LEVEL
                    } else if max_neighbor > 1 {
                        (max_neighbor - 1).min(max_spread)
                    } else {
                        0
                    }
                };

                if expected != cur_level {
                    if expected == 0 {
                        world.set_block(x, y, z, BlockId::AIR);
                        self.levels.remove(&key);
                        result.changed.push(FluidChangeEvent { x, y, z, id: BlockId::AIR });
                        self.enqueue_neighborhood(world, x, y, z);
                        continue;
                    }
                    cur_level = expected;
                    if cur_level == WATER_SOURCE_LEVEL {
                        self.levels.remove(&key);
                    } else {
                        self.levels.insert(key, cur_level);
                    }
                    result.changed.push(FluidChangeEvent { x, y, z, id: liquid_id });
                    self.enqueue_neighborhood(world, x, y, z);
                }
            }

            let below_id = world.get_block(x, y - 1, z);
            if y > 2 && below_id == other_liquid {
                let bkey = pack_block_key(x, y - 1, z);
                let blvl = self.levels.get(&bkey).copied().unwrap_or(WATER_SOURCE_LEVEL);
                let hardened = if liquid_id == BlockId::WATER {
                    if blvl == WATER_SOURCE_LEVEL { BlockId::OBSIDIAN } else { BlockId::STONE }
                } else {
                    BlockId::COBBLESTONE
                };
                world.set_block(x, y - 1, z, hardened);
                self.levels.remove(&bkey);
                result.changed.push(FluidChangeEvent { x, y: y - 1, z, id: hardened });
                result.reactions.push(FluidReactionEvent { x, y: y - 1, z, result: hardened });
                self.enqueue_neighborhood(world, x, y - 1, z);
                continue;
            }

            if y > 2 && (is_fluid_replaceable(below_id) || below_id == liquid_id) {
                if below_id != liquid_id {
                    if let Some(drop) = get_washed_drop_id(below_id) {
                        result.washed_drops.push(FluidChangeEvent { x, y: y - 1, z, id: drop });
                    }
                    world.set_block(x, y - 1, z, liquid_id);
                    self.levels.insert(pack_block_key(x, y - 1, z), FLUID_FALLING_LEVEL);
                    result.changed.push(FluidChangeEvent { x, y: y - 1, z, id: liquid_id });
                    self.enqueue_neighborhood(world, x, y - 1, z);
                }
                if cur_level != WATER_SOURCE_LEVEL {
                    continue;
                }
            }

            let next_horiz = if cur_level == WATER_SOURCE_LEVEL || cur_level == FLUID_FALLING_LEVEL {
                max_spread
            } else {
                cur_level.saturating_sub(1)
            };
            if next_horiz < 1 {
                continue;
            }

            let dirs = self.find_best_slope_dirs(world, x, y, z, liquid_id);
            for (dx, dz) in dirs {
                let (nx, nz) = (x + dx, z + dz);
                let nid = world.get_block(nx, y, nz);
                let nkey = pack_block_key(nx, y, nz);
                if nid == other_liquid {
                    let nlvl = self.levels.get(&nkey).copied().unwrap_or(WATER_SOURCE_LEVEL);
                    let hardened = if liquid_id == BlockId::LAVA {
                        if cur_level == WATER_SOURCE_LEVEL { BlockId::OBSIDIAN } else { BlockId::COBBLESTONE }
                    } else if nlvl == WATER_SOURCE_LEVEL {
                        BlockId::OBSIDIAN
                    } else {
                        BlockId::COBBLESTONE
                    };
                    world.set_block(nx, y, nz, hardened);
                    self.levels.remove(&nkey);
                    result.changed.push(FluidChangeEvent { x: nx, y, z: nz, id: hardened });
                    result.reactions.push(FluidReactionEvent { x: nx, y, z: nz, result: hardened });
                    self.enqueue_neighborhood(world, nx, y, nz);
                } else if is_fluid_replaceable(nid) {
                    if let Some(drop) = get_washed_drop_id(nid) {
                        result.washed_drops.push(FluidChangeEvent { x: nx, y, z: nz, id: drop });
                    }
                    world.set_block(nx, y, nz, liquid_id);
                    self.levels.insert(nkey, next_horiz);
                    result.changed.push(FluidChangeEvent { x: nx, y, z: nz, id: liquid_id });
                    self.enqueue_neighborhood(world, nx, y, nz);
                } else if nid == liquid_id {
                    let existing = self.levels.get(&nkey).copied().unwrap_or(WATER_SOURCE_LEVEL);
                    if existing < next_horiz {
                        self.levels.insert(nkey, next_horiz);
                        result.changed.push(FluidChangeEvent { x: nx, y, z: nz, id: liquid_id });
                        if liquid_id == BlockId::WATER {
                            self.water_queue.insert(nkey);
                        } else {
                            self.lava_queue.insert(nkey);
                        }
                    }
                }
            }
        }
        self.batch_scratch = batch;
        result
    }

    fn find_best_slope_dirs<W: FluidWorldAdapter>(
        &self,
        world: &W,
        x: i32,
        y: i32,
        z: i32,
        liquid_id: BlockId,
    ) -> Vec<(i32, i32)> {
        let other = if liquid_id == BlockId::WATER { BlockId::LAVA } else { BlockId::WATER };
        let mut best_dist = 4;
        let mut scores = Vec::with_capacity(4);
        for (dx, dz) in HORIZONTAL_DIRS {
            let nid = world.get_block(x + dx, y, z + dz);
            if !is_fluid_replaceable(nid) && nid != liquid_id && nid != other {
                continue;
            }
            let mut dist = 4;
            for step in 1..=3 {
                let sx = x + dx * step;
                let sz = z + dz * step;
                let sid = world.get_block(sx, y, sz);
                if step > 1 && !is_fluid_replaceable(sid) && sid != liquid_id {
                    break;
                }
                let below = world.get_block(sx, y - 1, sz);
                if is_fluid_replaceable(below) || below == liquid_id {
                    dist = step;
                    break;
                }
            }
            if dist < best_dist {
                best_dist = dist;
            }
            scores.push(((dx, dz), dist));
        }
        if best_dist < 4 {
            scores.into_iter().filter(|&(_, d)| d == best_dist).map(|(dir, _)| dir).collect()
        } else {
            scores.into_iter().map(|(dir, _)| dir).collect()
        }
    }

    #[must_use]
    pub fn compute_flow_vector<W: FluidWorldAdapter>(
        &self,
        world: &W,
        px: f64,
        py: f64,
        pz: f64,
    ) -> [f64; 3] {
        let (bx, by, bz) = (px.floor() as i32, py.floor() as i32, pz.floor() as i32);
        let id = world.get_block(bx, by, bz);
        if !is_liquid_block(id) {
            return [0.0, 0.0, 0.0];
        }
        let cur_lvl = self.get_level(world, bx, by, bz);
        let cur_eff = i32::from(cur_lvl.min(8));
        let mut gx = 0.0;
        let mut gz = 0.0;
        for (dx, dz) in HORIZONTAL_DIRS {
            let nid = world.get_block(bx + dx, by, bz + dz);
            if nid == id {
                let nlvl = self.get_level(world, bx + dx, by, bz + dz);
                let diff = cur_eff - i32::from(nlvl.min(8));
                if diff != 0 {
                    gx += f64::from(dx * diff);
                    gz += f64::from(dz * diff);
                }
            } else if is_fluid_replaceable(nid) {
                let below = world.get_block(bx + dx, by - 1, bz + dz);
                if is_fluid_replaceable(below) || below == id {
                    gx += f64::from(dx) * 1.5;
                    gz += f64::from(dz) * 1.5;
                }
            }
        }
        let strength = if id == BlockId::WATER { 2.65 } else { 1.05 };
        let len = gx.hypot(gz);
        let vx = if len > 0.01 { (gx / len) * strength } else { 0.0 };
        let vz = if len > 0.01 { (gz / len) * strength } else { 0.0 };
        let vy = if cur_lvl == FLUID_FALLING_LEVEL {
            if id == BlockId::WATER { -1.4 } else { -0.75 }
        } else {
            0.0
        };
        [vx, vy, vz]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TestWorld(HashMap<(i32, i32, i32), BlockId>);
    impl FluidWorldAdapter for TestWorld {
        fn dimension(&self) -> DimensionId { DimensionId::Overworld }
        fn get_block(&self, x: i32, y: i32, z: i32) -> BlockId {
            if y <= 10 { return BlockId::STONE; }
            self.0.get(&(x, y, z)).copied().unwrap_or(BlockId::AIR)
        }
        fn set_block(&mut self, x: i32, y: i32, z: i32, id: BlockId) -> bool {
            self.0.insert((x, y, z), id);
            true
        }
    }

    #[test]
    fn water_meets_lava_source_forms_obsidian() {
        let mut w = TestWorld(HashMap::new());
        let mut sim = FluidSimulation::new();
        sim.place_source(&mut w, 1, 11, 0, BlockId::LAVA);
        sim.place_source(&mut w, 0, 11, 0, BlockId::WATER);
        let tick = sim.step_water(&mut w, 32);
        assert!(tick.reactions.iter().any(|r| r.result == BlockId::OBSIDIAN));
    }
}
