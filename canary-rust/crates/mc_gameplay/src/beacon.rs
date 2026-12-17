//! Port of `src/game/beacon.ts`.
//!
//! Beacon pyramid tier evaluation (`0..=4`), sky-beam occlusion checks, aura radius
//! table, and tier-gated effect unlocks.

use crate::block_id::BlockId;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum BeaconEffectId {
    Speed,
    Haste,
    JumpBoost,
    Regeneration,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BeaconEffectDef {
    pub id: BeaconEffectId,
    pub label: &'static str,
    pub description: &'static str,
    pub min_tier: u8,
    pub accent: &'static str,
}

pub const BEACON_EFFECTS: [BeaconEffectDef; 4] = [
    BeaconEffectDef {
        id: BeaconEffectId::Speed,
        label: "Swiftness",
        description: "+32% movement & sprint speed within beacon aura",
        min_tier: 1,
        accent: "#38bdf8",
    },
    BeaconEffectDef {
        id: BeaconEffectId::Haste,
        label: "Haste",
        description: "+45% faster block mining speed within beacon aura",
        min_tier: 1,
        accent: "#facc15",
    },
    BeaconEffectDef {
        id: BeaconEffectId::JumpBoost,
        label: "Jump Boost",
        description: "+35% jump height for effortless ledge climbing",
        min_tier: 2,
        accent: "#4ade80",
    },
    BeaconEffectDef {
        id: BeaconEffectId::Regeneration,
        label: "Regeneration",
        description: "Continuous passive health restoration near your base",
        min_tier: 3,
        accent: "#f472b6",
    },
];

#[must_use]
#[inline(always)]
pub const fn is_beacon_base_block(id: BlockId) -> bool {
    matches!(
        id,
        BlockId::IRON_BLOCK
            | BlockId::GOLD_BLOCK
            | BlockId::DIAMOND_BLOCK
            | BlockId::EMERALD_BLOCK
    )
}

/// Checks if the beacon has an unobstructed column to the sky above it
/// using caller-provided `is_opaque(block_id)` predicate.
#[must_use]
pub fn has_beacon_sky_access<G, O>(
    mut get_block: G,
    mut is_opaque: O,
    bx: i32,
    by: i32,
    bz: i32,
    max_height: i32,
) -> bool
where
    G: FnMut(i32, i32, i32) -> BlockId,
    O: FnMut(BlockId) -> bool,
{
    for y in (by + 1)..max_height {
        let id = get_block(bx, y, bz);
        if id != BlockId::AIR && is_opaque(id) {
            return false;
        }
    }
    true
}

/// Computes Beacon pyramid tier (`0..=4`).
#[must_use]
pub fn compute_beacon_pyramid_tier<G>(mut get_block: G, bx: i32, by: i32, bz: i32) -> u8
where
    G: FnMut(i32, i32, i32) -> BlockId,
{
    if by <= 1 || !is_beacon_base_block(get_block(bx, by - 1, bz)) {
        return 0;
    }

    let mut tier: u8 = 1;
    for layer in 1..=3i32 {
        let y = by - layer;
        if y < 1 {
            break;
        }
        let mut full_layer = true;
        'outer: for dz in -layer..=layer {
            for dx in -layer..=layer {
                if !is_beacon_base_block(get_block(bx + dx, y, bz + dz)) {
                    full_layer = false;
                    break 'outer;
                }
            }
        }
        if !full_layer {
            break;
        }
        tier = (layer + 1) as u8;
    }
    tier
}

#[must_use]
#[inline(always)]
pub const fn get_beacon_radius(tier: u8) -> u32 {
    match tier {
        0 => 0,
        1 => 26,
        2 => 38,
        3 => 52,
        _ => 68,
    }
}

#[must_use]
#[inline(always)]
pub const fn is_beacon_effect_unlocked(effect: BeaconEffectId, tier: u8) -> bool {
    let min_tier = match effect {
        BeaconEffectId::Speed => 1,
        BeaconEffectId::Haste => 1,
        BeaconEffectId::JumpBoost => 2,
        BeaconEffectId::Regeneration => 3,
    };
    tier >= min_tier
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_full_tier_4_pyramid_and_unlocks() {
        let tier4 = compute_beacon_pyramid_tier(
            |x, y, z| {
                let layer = 10 - y;
                if (1..=3).contains(&layer) && x.abs() <= layer && z.abs() <= layer {
                    BlockId::DIAMOND_BLOCK
                } else {
                    BlockId::AIR
                }
            },
            0,
            10,
            0,
        );
        assert_eq!(tier4, 4);
        assert_eq!(get_beacon_radius(tier4), 68);
        assert!(is_beacon_effect_unlocked(BeaconEffectId::Regeneration, tier4));
        assert!(!is_beacon_effect_unlocked(BeaconEffectId::Regeneration, 2));
    }

    #[test]
    fn checks_sky_access_through_transparent_blocks() {
        let clear = has_beacon_sky_access(
            |_, y, _| if y == 15 { BlockId::WATER } else { BlockId::AIR },
            |b| b != BlockId::WATER && b != BlockId::AIR,
            0,
            10,
            0,
            64,
        );
        assert!(clear);

        let blocked = has_beacon_sky_access(
            |_, y, _| if y == 15 { BlockId::COBBLESTONE } else { BlockId::AIR },
            |b| b != BlockId::AIR,
            0,
            10,
            0,
            64,
        );
        assert!(!blocked);
    }
}
