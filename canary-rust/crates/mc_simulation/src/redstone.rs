//! Pure Rust discrete tick-ordered Redstone circuit simulator ported 1:1 from
//! `src/game/redstone.ts` (1,008 lines).
//!
//! Supports dust power `0..=15`, inverted redstone torches, 1..4 tick repeaters with side-locking,
//! comparators (compare/subtract modes), pistons & sticky pistons (push limit 12), observers
//! (1-tick rising/falling edge pulse), sculk sensors (vibration radius 8), levers, buttons,
//! pressure plates, redstone lamps, doors, and TNT ignition.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};

use mc_gameplay::block_id::BlockId;

pub const MAX_REDSTONE_POWER: u8 = 15;
pub const MAX_PISTON_PUSH: usize = 12;

/// 4-way horizontal facing for repeaters, comparators, pistons, observers.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum RedstoneFacing {
    North, // -Z
    South, // +Z
    East,  // +X
    West,  // -X
}

impl RedstoneFacing {
    #[inline]
    #[must_use]
    pub const fn delta(self) -> (i32, i32, i32) {
        match self {
            Self::North => (0, 0, -1),
            Self::South => (0, 0, 1),
            Self::East => (1, 0, 0),
            Self::West => (-1, 0, 0),
        }
    }

    #[inline]
    #[must_use]
    pub const fn opposite(self) -> Self {
        match self {
            Self::North => Self::South,
            Self::South => Self::North,
            Self::East => Self::West,
            Self::West => Self::East,
        }
    }

    #[inline]
    #[must_use]
    pub const fn sides(self) -> [Self; 2] {
        match self {
            Self::North | Self::South => [Self::East, Self::West],
            Self::East | Self::West => [Self::North, Self::South],
        }
    }
}

/// Repeater configuration & delay pipeline.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RepeaterState {
    pub facing: RedstoneFacing,
    pub delay_ticks: u8, // 1..=4
    pub output_powered: bool,
    pub locked: bool,
    pub pending_ticks: u8,
    pub pending_target: bool,
}

/// Comparator operating mode.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComparatorMode {
    Compare,
    Subtract,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ComparatorState {
    pub facing: RedstoneFacing,
    pub mode: ComparatorMode,
    pub output_power: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PistonState {
    pub facing: RedstoneFacing,
    pub sticky: bool,
    pub extended: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ObserverState {
    pub facing: RedstoneFacing,
    pub last_observed: BlockId,
    pub pulse_ticks: u8,
}

/// Side effects emitted during a Redstone tick (doors, lamps, TNT, note blocks).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RedstoneEvent {
    IgniteTnt(i32, i32, i32),
    LampState { x: i32, y: i32, z: i32, lit: bool },
    DoorState { x: i32, y: i32, z: i32, open: bool },
    PistonMoved { x: i32, y: i32, z: i32, extended: bool, moved_blocks: u8 },
    SculkTriggered { x: i32, y: i32, z: i32, strength: u8 },
}

/// Discrete Redstone graph & tick scheduler.
#[derive(Debug, Clone, Default)]
pub struct RedstoneSimulator {
    pub tick_index: u64,
    pub power_map: HashMap<(i32, i32, i32), u8>,
    pub repeaters: BTreeMap<(i32, i32, i32), RepeaterState>,
    pub comparators: BTreeMap<(i32, i32, i32), ComparatorState>,
    pub pistons: BTreeMap<(i32, i32, i32), PistonState>,
    pub observers: BTreeMap<(i32, i32, i32), ObserverState>,
    pub sculk_pulses: HashMap<(i32, i32, i32), u8>,
    pub button_timers: HashMap<(i32, i32, i32), u8>,
}

const CARDINAL_6: [(i32, i32, i32); 6] = [
    (1, 0, 0),
    (-1, 0, 0),
    (0, 1, 0),
    (0, -1, 0),
    (0, 0, 1),
    (0, 0, -1),
];

impl RedstoneSimulator {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register_repeater(&mut self, pos: (i32, i32, i32), facing: RedstoneFacing, delay: u8) {
        self.repeaters.insert(
            pos,
            RepeaterState {
                facing,
                delay_ticks: delay.clamp(1, 4),
                output_powered: false,
                locked: false,
                pending_ticks: 0,
                pending_target: false,
            },
        );
    }

    pub fn register_comparator(
        &mut self,
        pos: (i32, i32, i32),
        facing: RedstoneFacing,
        mode: ComparatorMode,
    ) {
        self.comparators.insert(
            pos,
            ComparatorState {
                facing,
                mode,
                output_power: 0,
            },
        );
    }

    pub fn register_piston(&mut self, pos: (i32, i32, i32), facing: RedstoneFacing, sticky: bool) {
        self.pistons.insert(
            pos,
            PistonState {
                facing,
                sticky,
                extended: false,
            },
        );
    }

    pub fn register_observer(
        &mut self,
        pos: (i32, i32, i32),
        facing: RedstoneFacing,
        initial_observed: BlockId,
    ) {
        self.observers.insert(
            pos,
            ObserverState {
                facing,
                last_observed: initial_observed,
                pulse_ticks: 0,
            },
        );
    }

    /// Triggers a button press (10 redstone ticks = 1.0s).
    pub fn press_button(&mut self, pos: (i32, i32, i32)) {
        self.button_timers.insert(pos, 10);
    }

    /// Emits an acoustic vibration that activates nearby Sculk Sensors within radius 8.
    pub fn emit_vibration<G>(
        &mut self,
        origin: (i32, i32, i32),
        get_block: G,
    ) -> Vec<RedstoneEvent>
    where
        G: Fn(i32, i32, i32) -> BlockId,
    {
        let mut events = Vec::new();
        for dz in -8..=8 {
            for dy in -8..=8 {
                for dx in -8..=8 {
                    let dist2 = dx * dx + dy * dy + dz * dz;
                    if dist2 > 64 {
                        continue;
                    }
                    let pos = (origin.0 + dx, origin.1 + dy, origin.2 + dz);
                    if get_block(pos.0, pos.1, pos.2) == BlockId::SCULK_SENSOR {
                        let dist = (dist2 as f32).sqrt().round() as u8;
                        let strength = MAX_REDSTONE_POWER.saturating_sub(dist).max(1);
                        self.sculk_pulses.insert(pos, 4);
                        self.power_map.insert(pos, strength);
                        events.push(RedstoneEvent::SculkTriggered {
                            x: pos.0,
                            y: pos.1,
                            z: pos.2,
                            strength,
                        });
                    }
                }
            }
        }
        events
    }

    #[inline]
    #[must_use]
    pub fn power_at(&self, pos: (i32, i32, i32)) -> u8 {
        self.power_map.get(&pos).copied().unwrap_or(0)
    }

    /// Evaluates one discrete redstone tick over an active set of circuit positions.
    pub fn tick<G, S>(
        &mut self,
        active_positions: &[(i32, i32, i32)],
        get_block: G,
        mut set_block: S,
    ) -> Vec<RedstoneEvent>
    where
        G: Fn(i32, i32, i32) -> BlockId,
        S: FnMut(i32, i32, i32, BlockId),
    {
        self.tick_index += 1;
        let mut events = Vec::new();

        // 1. Decay timed buttons & sculk sensors
        self.button_timers.retain(|&pos, ticks| {
            if *ticks <= 1 {
                if get_block(pos.0, pos.1, pos.2) == BlockId::STONE_BUTTON_PRESSED {
                    set_block(pos.0, pos.1, pos.2, BlockId::STONE_BUTTON);
                }
                false
            } else {
                *ticks -= 1;
                true
            }
        });
        self.sculk_pulses.retain(|_, ticks| {
            if *ticks <= 1 {
                false
            } else {
                *ticks -= 1;
                true
            }
        });

        // 2. Observers detect block changes in front of their face
        for (&pos, obs) in &mut self.observers {
            let (dx, dy, dz) = obs.facing.delta();
            let watched = get_block(pos.0 + dx, pos.1 + dy, pos.2 + dz);
            if watched != obs.last_observed {
                obs.last_observed = watched;
                obs.pulse_ticks = 2;
            } else if obs.pulse_ticks > 0 {
                obs.pulse_ticks -= 1;
            }
        }

        // 3. Recompute wire power via Dijkstra/BFS flood from all active sources
        let prev_power = self.power_map.clone();
        self.power_map.clear();
        let mut queue: VecDeque<((i32, i32, i32), u8)> = VecDeque::new();
        let active_set: HashSet<(i32, i32, i32)> = active_positions.iter().copied().collect();

        for &pos in active_positions {
            let b = get_block(pos.0, pos.1, pos.2);
            let source_power = match b {
                BlockId::LEVER_ON
                | BlockId::STONE_BUTTON_PRESSED
                | BlockId::PRESSURE_PLATE_PRESSED => MAX_REDSTONE_POWER,
                BlockId::REDSTONE_TORCH => {
                    // Inverted if block underneath is powered
                    let below = prev_power.get(&(pos.0, pos.1 - 1, pos.2)).copied().unwrap_or(0);
                    if below > 0 { 0 } else { MAX_REDSTONE_POWER }
                }
                BlockId::SCULK_SENSOR if self.sculk_pulses.contains_key(&pos) => MAX_REDSTONE_POWER,
                _ => 0,
            };
            if source_power > 0 {
                self.power_map.insert(pos, source_power);
                queue.push_back((pos, source_power));
            }
        }

        // Repeaters, comparators, observers emit directional power into their front neighbor
        for (&pos, rep) in &self.repeaters {
            if rep.output_powered {
                let (dx, dy, dz) = rep.facing.delta();
                let front = (pos.0 + dx, pos.1 + dy, pos.2 + dz);
                self.power_map.insert(front, MAX_REDSTONE_POWER);
                queue.push_back((front, MAX_REDSTONE_POWER));
            }
        }
        for (&pos, cmp) in &self.comparators {
            if cmp.output_power > 0 {
                let (dx, dy, dz) = cmp.facing.delta();
                let front = (pos.0 + dx, pos.1 + dy, pos.2 + dz);
                if self.power_at(front) < cmp.output_power {
                    self.power_map.insert(front, cmp.output_power);
                    queue.push_back((front, cmp.output_power));
                }
            }
        }
        for (&pos, obs) in &self.observers {
            if obs.pulse_ticks > 0 {
                let (dx, dy, dz) = obs.facing.opposite().delta();
                let back = (pos.0 + dx, pos.1 + dy, pos.2 + dz);
                self.power_map.insert(back, MAX_REDSTONE_POWER);
                queue.push_back((back, MAX_REDSTONE_POWER));
            }
        }

        // BFS wire propagation through dust and powered rails
        while let Some((pos, pwr)) = queue.pop_front() {
            if pwr <= 1 {
                continue;
            }
            let next = pwr - 1;
            for (dx, dy, dz) in CARDINAL_6 {
                let nb = (pos.0 + dx, pos.1 + dy, pos.2 + dz);
                let b = get_block(nb.0, nb.1, nb.2);
                if matches!(b, BlockId::REDSTONE_DUST | BlockId::POWERED_RAIL)
                    && self.power_at(nb) < next
                {
                    self.power_map.insert(nb, next);
                    queue.push_back((nb, next));
                }
            }
        }

        // 4. Advance repeaters (with side-locking) & comparators
        let power_snapshot = self.power_map.clone();
        for (&pos, rep) in &mut self.repeaters {
            let (bdx, bdy, bdz) = rep.facing.opposite().delta();
            let rear_power = power_snapshot
                .get(&(pos.0 + bdx, pos.1 + bdy, pos.2 + bdz))
                .copied()
                .unwrap_or(0);
            let locked = rep.facing.sides().iter().any(|side| {
                let (sdx, sdy, sdz) = side.delta();
                power_snapshot
                    .get(&(pos.0 + sdx, pos.1 + sdy, pos.2 + sdz))
                    .copied()
                    .unwrap_or(0)
                    > 0
            });
            rep.locked = locked;
            if !locked {
                let want = rear_power > 0;
                if want != rep.output_powered && rep.pending_ticks == 0 {
                    rep.pending_ticks = rep.delay_ticks;
                    rep.pending_target = want;
                }
                if rep.pending_ticks > 0 {
                    rep.pending_ticks -= 1;
                    if rep.pending_ticks == 0 {
                        rep.output_powered = rep.pending_target;
                    }
                }
            }
        }

        for (&pos, cmp) in &mut self.comparators {
            let (bdx, bdy, bdz) = cmp.facing.opposite().delta();
            let rear = power_snapshot
                .get(&(pos.0 + bdx, pos.1 + bdy, pos.2 + bdz))
                .copied()
                .unwrap_or(0);
            let side_max = cmp
                .facing
                .sides()
                .iter()
                .map(|side| {
                    let (sdx, sdy, sdz) = side.delta();
                    power_snapshot
                        .get(&(pos.0 + sdx, pos.1 + sdy, pos.2 + sdz))
                        .copied()
                        .unwrap_or(0)
                })
                .max()
                .unwrap_or(0);
            cmp.output_power = match cmp.mode {
                ComparatorMode::Compare => {
                    if rear >= side_max {
                        rear
                    } else {
                        0
                    }
                }
                ComparatorMode::Subtract => rear.saturating_sub(side_max),
            };
        }

        // 5. Actuate lamps, doors, TNT, and pistons
        for &pos in &active_set {
            let powered = self.is_receiving_power(pos);
            let b = get_block(pos.0, pos.1, pos.2);
            match b {
                BlockId::REDSTONE_LAMP_OFF if powered => {
                    set_block(pos.0, pos.1, pos.2, BlockId::REDSTONE_LAMP_ON);
                    events.push(RedstoneEvent::LampState { x: pos.0, y: pos.1, z: pos.2, lit: true });
                }
                BlockId::REDSTONE_LAMP_ON if !powered => {
                    set_block(pos.0, pos.1, pos.2, BlockId::REDSTONE_LAMP_OFF);
                    events.push(RedstoneEvent::LampState { x: pos.0, y: pos.1, z: pos.2, lit: false });
                }
                BlockId::DOOR_CLOSED if powered => {
                    set_block(pos.0, pos.1, pos.2, BlockId::DOOR_OPEN);
                    events.push(RedstoneEvent::DoorState { x: pos.0, y: pos.1, z: pos.2, open: true });
                }
                BlockId::DOOR_OPEN if !powered => {
                    set_block(pos.0, pos.1, pos.2, BlockId::DOOR_CLOSED);
                    events.push(RedstoneEvent::DoorState { x: pos.0, y: pos.1, z: pos.2, open: false });
                }
                BlockId::TNT if powered => {
                    set_block(pos.0, pos.1, pos.2, BlockId::AIR);
                    events.push(RedstoneEvent::IgniteTnt(pos.0, pos.1, pos.2));
                }
                _ => {}
            }
        }

        // Pistons push/pull up to 12 movable blocks
        let piston_keys: Vec<(i32, i32, i32)> = self.pistons.keys().copied().collect();
        for pos in piston_keys {
            let powered = self.is_receiving_power(pos);
            let Some(p) = self.pistons.get(&pos).copied() else {
                continue;
            };
            let (dx, dy, dz) = p.facing.delta();
            if powered && !p.extended {
                // Collect push chain
                let mut chain = Vec::new();
                let mut ok = true;
                for step in 1..=(MAX_PISTON_PUSH as i32 + 1) {
                    let cp = (pos.0 + dx * step, pos.1 + dy * step, pos.2 + dz * step);
                    let cb = get_block(cp.0, cp.1, cp.2);
                    if cb == BlockId::AIR {
                        break;
                    }
                    if matches!(cb, BlockId::BEDROCK | BlockId::OBSIDIAN)
                        || chain.len() >= MAX_PISTON_PUSH
                    {
                        ok = false;
                        break;
                    }
                    chain.push((cp, cb));
                }
                if ok {
                    for &(cp, cb) in chain.iter().rev() {
                        set_block(cp.0 + dx, cp.1 + dy, cp.2 + dz, cb);
                    }
                    set_block(pos.0 + dx, pos.1 + dy, pos.2 + dz, BlockId::PISTON_HEAD);
                    if let Some(st) = self.pistons.get_mut(&pos) {
                        st.extended = true;
                    }
                    events.push(RedstoneEvent::PistonMoved {
                        x: pos.0,
                        y: pos.1,
                        z: pos.2,
                        extended: true,
                        moved_blocks: chain.len() as u8,
                    });
                }
            } else if !powered && p.extended {
                let head = (pos.0 + dx, pos.1 + dy, pos.2 + dz);
                if p.sticky {
                    let grab = (pos.0 + dx * 2, pos.1 + dy * 2, pos.2 + dz * 2);
                    let gb = get_block(grab.0, grab.1, grab.2);
                    if gb != BlockId::AIR && !matches!(gb, BlockId::BEDROCK | BlockId::OBSIDIAN) {
                        set_block(head.0, head.1, head.2, gb);
                        set_block(grab.0, grab.1, grab.2, BlockId::AIR);
                    } else {
                        set_block(head.0, head.1, head.2, BlockId::AIR);
                    }
                } else {
                    set_block(head.0, head.1, head.2, BlockId::AIR);
                }
                if let Some(st) = self.pistons.get_mut(&pos) {
                    st.extended = false;
                }
                events.push(RedstoneEvent::PistonMoved {
                    x: pos.0,
                    y: pos.1,
                    z: pos.2,
                    extended: false,
                    moved_blocks: u8::from(p.sticky),
                });
            }
        }

        events
    }

    #[must_use]
    pub fn is_receiving_power(&self, pos: (i32, i32, i32)) -> bool {
        if self.power_at(pos) > 0 {
            return true;
        }
        CARDINAL_6
            .iter()
            .any(|&(dx, dy, dz)| self.power_at((pos.0 + dx, pos.1 + dy, pos.2 + dz)) > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wire_repeater_lamp_and_sticky_piston_simulate_accurately() {
        let mut world = HashMap::<(i32, i32, i32), BlockId>::new();
        world.insert((0, 0, 0), BlockId::LEVER_ON);
        world.insert((1, 0, 0), BlockId::REDSTONE_DUST);
        world.insert((2, 0, 0), BlockId::REDSTONE_REPEATER);
        world.insert((3, 0, 0), BlockId::REDSTONE_DUST);
        world.insert((4, 0, 0), BlockId::REDSTONE_LAMP_OFF);
        world.insert((0, 0, 1), BlockId::STICKY_PISTON);
        world.insert((0, 0, 2), BlockId::STONE);

        let mut sim = RedstoneSimulator::new();
        sim.register_repeater((2, 0, 0), RedstoneFacing::East, 2);
        sim.register_piston((0, 0, 1), RedstoneFacing::South, true);

        let active: Vec<_> = world.keys().copied().collect();
        let mut lit_seen = false;
        let mut pushed = false;
        for _ in 0..4 {
            let snap = world.clone();
            let evs = sim.tick(
                &active,
                |x, y, z| snap.get(&(x, y, z)).copied().unwrap_or(BlockId::AIR),
                |x, y, z, b| {
                    world.insert((x, y, z), b);
                },
            );
            for e in evs {
                if matches!(e, RedstoneEvent::LampState { lit: true, .. }) {
                    lit_seen = true;
                }
                if matches!(e, RedstoneEvent::PistonMoved { extended: true, moved_blocks: 1, .. }) {
                    pushed = true;
                }
            }
        }
        assert!(lit_seen);
        assert!(pushed);
        assert_eq!(world.get(&(0, 0, 3)), Some(&BlockId::STONE));
    }
}
