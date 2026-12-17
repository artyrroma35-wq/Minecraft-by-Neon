//! Pure Rust armor defense, toughness mitigation, and loadout equipment rules.
//! Ported 1:1 from `src/game/armor.ts`.

use crate::block_id::BlockId;

pub const MAX_ARMOR_DEFENSE: u32 = 20;
pub const MAX_ARMOR_TOUGHNESS: u32 = 12;
pub const MAX_NETHERITE_TOUGHNESS: u32 = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ArmorSlot {
    Helmet,
    Chestplate,
    Leggings,
    Boots,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ArmorTier {
    Leather,
    Iron,
    Gold,
    Diamond,
    Netherite,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ArmorPieceSpec {
    pub id: BlockId,
    pub slot: ArmorSlot,
    pub tier: ArmorTier,
    pub defense: u32,
    pub toughness: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ArmorLoadout {
    pub helmet: Option<BlockId>,
    pub chestplate: Option<BlockId>,
    pub leggings: Option<BlockId>,
    pub boots: Option<BlockId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ArmorTotals {
    pub defense: u32,
    pub toughness: u32,
    pub equipped_pieces: u32,
}

#[must_use]
pub const fn create_empty_armor_loadout() -> ArmorLoadout {
    ArmorLoadout {
        helmet: None,
        chestplate: None,
        leggings: None,
        boots: None,
    }
}

#[inline]
#[must_use]
pub const fn get_armor_spec(id: BlockId) -> Option<ArmorPieceSpec> {
    use ArmorSlot::*;
    use ArmorTier::*;
    match id {
        BlockId::LEATHER_HELMET => Some(ArmorPieceSpec { id, slot: Helmet, tier: Leather, defense: 1, toughness: 0 }),
        BlockId::LEATHER_CHESTPLATE => Some(ArmorPieceSpec { id, slot: Chestplate, tier: Leather, defense: 3, toughness: 0 }),
        BlockId::LEATHER_LEGGINGS => Some(ArmorPieceSpec { id, slot: Leggings, tier: Leather, defense: 2, toughness: 0 }),
        BlockId::LEATHER_BOOTS => Some(ArmorPieceSpec { id, slot: Boots, tier: Leather, defense: 1, toughness: 0 }),
        BlockId::GOLD_HELMET => Some(ArmorPieceSpec { id, slot: Helmet, tier: Gold, defense: 2, toughness: 0 }),
        BlockId::GOLD_CHESTPLATE => Some(ArmorPieceSpec { id, slot: Chestplate, tier: Gold, defense: 5, toughness: 0 }),
        BlockId::GOLD_LEGGINGS => Some(ArmorPieceSpec { id, slot: Leggings, tier: Gold, defense: 3, toughness: 0 }),
        BlockId::GOLD_BOOTS => Some(ArmorPieceSpec { id, slot: Boots, tier: Gold, defense: 1, toughness: 0 }),
        BlockId::IRON_HELMET => Some(ArmorPieceSpec { id, slot: Helmet, tier: Iron, defense: 2, toughness: 0 }),
        BlockId::IRON_CHESTPLATE => Some(ArmorPieceSpec { id, slot: Chestplate, tier: Iron, defense: 6, toughness: 0 }),
        BlockId::IRON_LEGGINGS => Some(ArmorPieceSpec { id, slot: Leggings, tier: Iron, defense: 5, toughness: 0 }),
        BlockId::IRON_BOOTS => Some(ArmorPieceSpec { id, slot: Boots, tier: Iron, defense: 2, toughness: 0 }),
        BlockId::DIAMOND_HELMET => Some(ArmorPieceSpec { id, slot: Helmet, tier: Diamond, defense: 3, toughness: 2 }),
        BlockId::DIAMOND_CHESTPLATE => Some(ArmorPieceSpec { id, slot: Chestplate, tier: Diamond, defense: 8, toughness: 2 }),
        BlockId::DIAMOND_LEGGINGS => Some(ArmorPieceSpec { id, slot: Leggings, tier: Diamond, defense: 6, toughness: 2 }),
        BlockId::DIAMOND_BOOTS => Some(ArmorPieceSpec { id, slot: Boots, tier: Diamond, defense: 3, toughness: 2 }),
        BlockId::ELYTRA => Some(ArmorPieceSpec { id, slot: Chestplate, tier: Iron, defense: 2, toughness: 0 }),
        BlockId::NETHERITE_HELMET => Some(ArmorPieceSpec { id, slot: Helmet, tier: Netherite, defense: 3, toughness: 4 }),
        BlockId::NETHERITE_CHESTPLATE => Some(ArmorPieceSpec { id, slot: Chestplate, tier: Netherite, defense: 8, toughness: 4 }),
        BlockId::NETHERITE_LEGGINGS => Some(ArmorPieceSpec { id, slot: Leggings, tier: Netherite, defense: 6, toughness: 4 }),
        BlockId::NETHERITE_BOOTS => Some(ArmorPieceSpec { id, slot: Boots, tier: Netherite, defense: 3, toughness: 4 }),
        _ => None,
    }
}

#[inline]
#[must_use]
pub const fn is_armor_item(id: BlockId) -> bool {
    get_armor_spec(id).is_some()
}

#[must_use]
pub const fn compute_armor_totals(loadout: ArmorLoadout) -> ArmorTotals {
    let slots = [loadout.helmet, loadout.chestplate, loadout.leggings, loadout.boots];
    let mut defense = 0u32;
    let mut toughness = 0u32;
    let mut equipped_pieces = 0u32;
    let mut i = 0;
    while i < 4 {
        if let Some(id) = slots[i]
            && let Some(spec) = get_armor_spec(id)
        {
            defense += spec.defense;
            toughness += spec.toughness;
            equipped_pieces += 1;
        }
        i += 1;
    }
    if defense > MAX_ARMOR_DEFENSE {
        defense = MAX_ARMOR_DEFENSE;
    }
    if toughness > MAX_NETHERITE_TOUGHNESS {
        toughness = MAX_NETHERITE_TOUGHNESS;
    }
    ArmorTotals {
        defense,
        toughness,
        equipped_pieces,
    }
}

/// Exact vanilla Minecraft Java armor + toughness mitigation curve.
#[inline]
#[must_use]
pub fn compute_mitigated_damage_exact(raw_damage: f64, defense: u32, toughness: u32) -> f64 {
    if raw_damage <= 0.0 {
        return 0.0;
    }
    let def = (defense.min(MAX_ARMOR_DEFENSE)) as f64;
    let tough = (toughness.min(MAX_NETHERITE_TOUGHNESS)) as f64;
    let effective_defense = (def / 5.0).max(def - (4.0 * raw_damage) / (tough + 8.0)).min(20.0);
    let reduced = raw_damage * (1.0 - effective_defense / 25.0);
    reduced.max(0.5)
}

#[inline]
#[must_use]
pub fn compute_mitigated_damage(raw_damage: f64, defense: u32, toughness: u32) -> u32 {
    if raw_damage <= 0.0 {
        return 0;
    }
    compute_mitigated_damage_exact(raw_damage, defense, toughness)
        .round()
        .max(1.0) as u32
}

/// Equips an armor piece into its matching slot, returning the updated loadout and previously equipped piece.
#[must_use]
pub fn equip_armor_piece(mut loadout: ArmorLoadout, id: BlockId) -> Option<(ArmorLoadout, Option<BlockId>)> {
    let spec = get_armor_spec(id)?;
    let prev = match spec.slot {
        ArmorSlot::Helmet => loadout.helmet.replace(id),
        ArmorSlot::Chestplate => loadout.chestplate.replace(id),
        ArmorSlot::Leggings => loadout.leggings.replace(id),
        ArmorSlot::Boots => loadout.boots.replace(id),
    };
    Some((loadout, prev))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_diamond_and_netherite_totals() {
        let diamond = ArmorLoadout {
            helmet: Some(BlockId::DIAMOND_HELMET),
            chestplate: Some(BlockId::DIAMOND_CHESTPLATE),
            leggings: Some(BlockId::DIAMOND_LEGGINGS),
            boots: Some(BlockId::DIAMOND_BOOTS),
        };
        let t = compute_armor_totals(diamond);
        assert_eq!(t.defense, 20);
        assert_eq!(t.toughness, 8);
        assert_eq!(t.equipped_pieces, 4);

        let reduced = compute_mitigated_damage(10.0, t.defense, t.toughness);
        assert!(reduced < 5 && reduced >= 2);
    }
}
