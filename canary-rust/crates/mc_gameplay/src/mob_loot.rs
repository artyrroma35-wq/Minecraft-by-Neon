//! Pure Rust 21-species mob loot tables, pickup fly-in animation, and coalescing pickup feed.
//! Ported 1:1 from `src/game/mobLoot.ts`.

use crate::block_id::BlockId;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LootTableEntry {
    pub id: BlockId,
    pub min: u32,
    pub max: u32,
    pub chance: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RolledDrop {
    pub id: BlockId,
    pub count: u32,
}

#[must_use]
pub fn get_mob_loot_table(kind: &str) -> &'static [LootTableEntry] {
    match kind {
        "pig" => &[LootTableEntry { id: BlockId::RAW_PORKCHOP, min: 1, max: 3, chance: 1.0 }],
        "sheep" => &[LootTableEntry { id: BlockId::WOOL_WHITE, min: 1, max: 2, chance: 1.0 }],
        "cow" => &[
            LootTableEntry { id: BlockId::RAW_BEEF, min: 1, max: 3, chance: 1.0 },
            LootTableEntry { id: BlockId::LEATHER, min: 1, max: 2, chance: 0.85 },
        ],
        "chicken" => &[
            LootTableEntry { id: BlockId::RAW_CHICKEN, min: 1, max: 1, chance: 1.0 },
            LootTableEntry { id: BlockId::FEATHER, min: 1, max: 2, chance: 0.9 },
        ],
        "wolf" => &[LootTableEntry { id: BlockId::BONE, min: 1, max: 2, chance: 0.75 }],
        "horse" => &[LootTableEntry { id: BlockId::LEATHER, min: 1, max: 3, chance: 1.0 }],
        "villager" => &[LootTableEntry { id: BlockId::EMERALD, min: 1, max: 2, chance: 0.8 }],
        "zombie" => &[
            LootTableEntry { id: BlockId::ROTTEN_FLESH, min: 1, max: 2, chance: 1.0 },
            LootTableEntry { id: BlockId::IRON_INGOT, min: 1, max: 1, chance: 0.12 },
        ],
        "skeleton" => &[
            LootTableEntry { id: BlockId::BONE, min: 1, max: 2, chance: 1.0 },
            LootTableEntry { id: BlockId::ARROW, min: 1, max: 3, chance: 0.9 },
        ],
        "creeper" => &[LootTableEntry { id: BlockId::GUNPOWDER, min: 1, max: 3, chance: 1.0 }],
        "spider" => &[LootTableEntry { id: BlockId::SPIDER_STRING, min: 1, max: 2, chance: 1.0 }],
        "enderman" => &[LootTableEntry { id: BlockId::ENDER_PEARL, min: 1, max: 1, chance: 0.85 }],
        "blaze" => &[LootTableEntry { id: BlockId::BLAZE_ROD, min: 1, max: 2, chance: 0.9 }],
        "wither_boss" => &[
            LootTableEntry { id: BlockId::NETHER_STAR, min: 1, max: 1, chance: 1.0 },
            LootTableEntry { id: BlockId::DIAMOND, min: 2, max: 4, chance: 1.0 },
        ],
        "warden" => &[
            LootTableEntry { id: BlockId::SCULK_ECHO_SHARD, min: 2, max: 4, chance: 1.0 },
            LootTableEntry { id: BlockId::DIAMOND, min: 2, max: 3, chance: 1.0 },
        ],
        "piglin" => &[
            LootTableEntry { id: BlockId::GOLD_INGOT, min: 1, max: 2, chance: 0.8 },
            LootTableEntry { id: BlockId::COOKED_PORKCHOP, min: 1, max: 1, chance: 0.45 },
        ],
        "pillager" => &[
            LootTableEntry { id: BlockId::ARROW, min: 2, max: 4, chance: 1.0 },
            LootTableEntry { id: BlockId::EMERALD, min: 1, max: 2, chance: 0.65 },
        ],
        "evoker" => &[
            LootTableEntry { id: BlockId::TOTEM_OF_UNDYING, min: 1, max: 1, chance: 1.0 },
            LootTableEntry { id: BlockId::EMERALD, min: 2, max: 4, chance: 1.0 },
        ],
        "ravager" => &[
            LootTableEntry { id: BlockId::SADDLE, min: 1, max: 1, chance: 1.0 },
            LootTableEntry { id: BlockId::EMERALD, min: 3, max: 5, chance: 1.0 },
        ],
        "dolphin" => &[LootTableEntry { id: BlockId::RAW_FISH, min: 1, max: 2, chance: 1.0 }],
        "guardian" => &[
            LootTableEntry { id: BlockId::PRISMARINE, min: 2, max: 4, chance: 1.0 },
            LootTableEntry { id: BlockId::HEART_OF_THE_SEA, min: 1, max: 1, chance: 0.35 },
        ],
        _ => &[],
    }
}

/// Rolls drops deterministically using caller-supplied `rng` in `[0, 1)`.
#[must_use]
pub fn roll_mob_loot<R: FnMut() -> f64>(kind: &str, mut rng: R) -> Vec<RolledDrop> {
    let table = get_mob_loot_table(kind);
    let mut drops = Vec::with_capacity(table.len());
    for entry in table {
        if rng() <= entry.chance {
            let span = entry.max.saturating_sub(entry.min) + 1;
            let count = entry.min + ((rng() * f64::from(span)).floor() as u32).min(span - 1);
            if count > 0 {
                drops.push(RolledDrop { id: entry.id, count });
            }
        }
    }
    drops
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DropPickupAnimResult {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub scale: f64,
    pub completed: bool,
}

/// Steps smooth magnetic fly-in arc toward player chest during item pickup.
#[must_use]
pub fn step_drop_pickup_animation(
    start: [f64; 3],
    target: [f64; 3],
    progress: f64,
) -> DropPickupAnimResult {
    let t = progress.clamp(0.0, 1.0);
    let ease = 1.0 - (1.0 - t).powi(3);
    let arc_y = (t * std::f64::consts::PI).sin() * 0.32;
    DropPickupAnimResult {
        x: start[0] + (target[0] - start[0]) * ease,
        y: start[1] + (target[1] - start[1]) * ease + arc_y,
        z: start[2] + (target[2] - start[2]) * ease,
        scale: (1.0 - t * 0.65).max(0.25),
        completed: t >= 1.0,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PickupFeedItem {
    pub id: BlockId,
    pub count: u32,
    pub expires_at_ms: u64,
}

/// Coalesces repeated pickups of the same item within a live toast window.
pub fn record_pickup_feed_item(
    feed: &mut Vec<PickupFeedItem>,
    id: BlockId,
    count: u32,
    now_ms: u64,
    ttl_ms: u64,
    max_entries: usize,
) {
    feed.retain(|f| f.expires_at_ms > now_ms);
    if let Some(existing) = feed.iter_mut().find(|f| f.id == id) {
        existing.count += count;
        existing.expires_at_ms = now_ms + ttl_ms;
        return;
    }
    feed.push(PickupFeedItem {
        id,
        count,
        expires_at_ms: now_ms + ttl_ms,
    });
    while feed.len() > max_entries {
        feed.remove(0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wither_boss_always_drops_nether_star() {
        let drops = roll_mob_loot("wither_boss", || 0.25);
        assert!(drops.iter().any(|d| d.id == BlockId::NETHER_STAR && d.count == 1));
    }

    #[test]
    fn pickup_feed_coalesces_matching_items() {
        let mut feed = Vec::new();
        record_pickup_feed_item(&mut feed, BlockId::DIAMOND, 1, 1000, 3000, 5);
        record_pickup_feed_item(&mut feed, BlockId::DIAMOND, 2, 1500, 3000, 5);
        assert_eq!(feed.len(), 1);
        assert_eq!(feed[0].count, 3);
    }
}
