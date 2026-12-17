//! Pure Rust ground-dependent block support cascade & lava burn damage state machine.
//! Ported 1:1 from `src/game/blockSupport.ts`.

use crate::block_id::{BlockId, is_block_solid};

#[inline]
#[must_use]
pub const fn needs_ground_support(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::TALL_GRASS
            | BlockId::FLOWER_RED
            | BlockId::FLOWER_YELLOW
            | BlockId::WHEAT_STAGE_0
            | BlockId::WHEAT_STAGE_1
            | BlockId::WHEAT_STAGE_2
            | BlockId::CACTUS
            | BlockId::RAIL
            | BlockId::POWERED_RAIL
            | BlockId::REDSTONE_DUST
            | BlockId::PRESSURE_PLATE
            | BlockId::PRESSURE_PLATE_PRESSED
            | BlockId::DOOR_CLOSED
            | BlockId::DOOR_OPEN
            | BlockId::TORCH
            | BlockId::REDSTONE_TORCH
            | BlockId::CORAL_RED
            | BlockId::CORAL_BLUE
            | BlockId::KELP
    )
}

#[inline]
#[must_use]
pub const fn can_block_support_dependent(dependent_id: BlockId, support_id: BlockId) -> bool {
    match dependent_id {
        BlockId::CACTUS => matches!(support_id, BlockId::SAND | BlockId::CACTUS),
        BlockId::WHEAT_STAGE_0 | BlockId::WHEAT_STAGE_1 | BlockId::WHEAT_STAGE_2 => {
            matches!(support_id, BlockId::FARMLAND | BlockId::GRASS | BlockId::DIRT)
        }
        BlockId::TALL_GRASS | BlockId::FLOWER_RED | BlockId::FLOWER_YELLOW => {
            matches!(support_id, BlockId::GRASS | BlockId::DIRT | BlockId::MOSS_BLOCK | BlockId::FARMLAND)
        }
        BlockId::KELP => matches!(support_id, BlockId::KELP | BlockId::SAND | BlockId::GRAVEL | BlockId::DIRT | BlockId::STONE),
        _ => is_block_solid(support_id),
    }
}

/// Scans upward from `(x, base_y + 1, z)` collecting every dependent block that lost ground support.
#[must_use]
pub fn collect_unsupported_column_blocks<F>(
    x: i32,
    base_y: i32,
    z: i32,
    max_height: i32,
    mut get_block: F,
) -> Vec<(i32, i32, i32, BlockId)>
where
    F: FnMut(i32, i32, i32) -> BlockId,
{
    let mut out = Vec::new();
    let mut cur_support = get_block(x, base_y, z);
    for y in (base_y + 1)..max_height {
        let id = get_block(x, y, z);
        if id == BlockId::AIR || !needs_ground_support(id) {
            break;
        }
        if can_block_support_dependent(id, cur_support) {
            break;
        }
        out.push((x, y, z, id));
        cur_support = BlockId::AIR;
    }
    out
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LavaBurnState {
    pub in_lava_tick: f64,
    pub burn_timer: f64,
    pub burn_tick: f64,
}

impl Default for LavaBurnState {
    fn default() -> Self {
        Self::new()
    }
}

impl LavaBurnState {
    #[must_use]
    pub const fn new() -> Self {
        Self {
            in_lava_tick: 0.0,
            burn_timer: 0.0,
            burn_tick: 0.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LavaBurnStepResult {
    pub damage: u32,
    pub on_fire: bool,
    pub extinguished_in_water: bool,
}

/// Steps authentic Minecraft lava contact (4 HP immediate + every 0.5s) and lingering fire (6s, 1 HP/s).
#[must_use]
pub fn step_lava_burn_damage(
    state: &mut LavaBurnState,
    in_lava: bool,
    in_water: bool,
    has_fire_resistance: bool,
    creative: bool,
    dt: f64,
) -> LavaBurnStepResult {
    let dt = dt.clamp(0.0, 0.2);
    if creative || has_fire_resistance {
        state.in_lava_tick = 0.0;
        state.burn_timer = 0.0;
        state.burn_tick = 0.0;
        return LavaBurnStepResult {
            damage: 0,
            on_fire: false,
            extinguished_in_water: false,
        };
    }

    if in_water && !in_lava {
        let was_burning = state.burn_timer > 0.0;
        state.burn_timer = 0.0;
        state.burn_tick = 0.0;
        state.in_lava_tick = 0.0;
        return LavaBurnStepResult {
            damage: 0,
            on_fire: false,
            extinguished_in_water: was_burning,
        };
    }

    let mut damage = 0u32;
    if in_lava {
        let entering = state.in_lava_tick <= 0.0;
        state.burn_timer = 6.0;
        if entering {
            damage += 4;
            state.in_lava_tick = 0.5;
        } else {
            state.in_lava_tick -= dt;
            if state.in_lava_tick <= 0.0 {
                damage += 4;
                state.in_lava_tick += 0.5;
            }
        }
        return LavaBurnStepResult {
            damage,
            on_fire: true,
            extinguished_in_water: false,
        };
    }

    state.in_lava_tick = 0.0;
    if state.burn_timer > 0.0 {
        state.burn_timer = (state.burn_timer - dt).max(0.0);
        state.burn_tick += dt;
        if state.burn_tick >= 1.0 {
            state.burn_tick -= 1.0;
            damage += 1;
        }
    } else {
        state.burn_tick = 0.0;
    }

    LavaBurnStepResult {
        damage,
        on_fire: state.burn_timer > 0.0,
        extinguished_in_water: false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cactus_column_collapses_when_sand_removed() {
        let broke = collect_unsupported_column_blocks(0, 10, 0, 64, |_, y, _| match y {
            10 => BlockId::AIR,
            11..=13 => BlockId::CACTUS,
            _ => BlockId::AIR,
        });
        assert_eq!(broke.len(), 3);
    }

    #[test]
    fn lava_deals_immediate_4_hp_and_water_extinguishes() {
        let mut st = LavaBurnState::new();
        let r1 = step_lava_burn_damage(&mut st, true, false, false, false, 0.016);
        assert_eq!(r1.damage, 4);
        assert!(r1.on_fire);
        let r2 = step_lava_burn_damage(&mut st, false, true, false, false, 0.016);
        assert!(r2.extinguished_in_water);
        assert!(!r2.on_fire);
    }
}
