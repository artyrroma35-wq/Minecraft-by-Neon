//! Pure Rust enchanting offers, Roman numeral formatting, Efficiency/Sharpness/Fortune/Unbreaking,
//! and durability consumption logic. Ported 1:1 from `src/game/enchanting.ts`.

use crate::armor::is_armor_item;
use crate::block_id::{
    BlockId, EnchantmentId, InventorySlot, ItemMeta, ToolKind, item_max_durability, item_tool_kind,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct EnchantOffer {
    pub id: EnchantmentId,
    pub level: u8,
    pub xp_cost: u32,
    pub label: &'static str,
    pub description: &'static str,
}

#[must_use]
pub const fn to_roman(level: u8) -> &'static str {
    match level {
        1 => "I",
        2 => "II",
        3 => "III",
        4 => "IV",
        5 => "V",
        _ => "I",
    }
}

#[must_use]
pub const fn enchantment_name_ru(id: EnchantmentId) -> &'static str {
    match id {
        EnchantmentId::Efficiency => "Эффективность",
        EnchantmentId::Sharpness => "Острота",
        EnchantmentId::Unbreaking => "Прочность",
        EnchantmentId::Protection => "Защита",
        EnchantmentId::Fortune => "Удача",
    }
}

#[must_use]
pub fn format_enchantment(id: EnchantmentId, level: u8) -> String {
    format!("{} {}", enchantment_name_ru(id), to_roman(level))
}

#[inline]
#[must_use]
pub const fn compute_bookshelf_tier(nearby_bookshelves: u32) -> u8 {
    if nearby_bookshelves >= 6 {
        3
    } else if nearby_bookshelves >= 2 {
        2
    } else {
        1
    }
}

/// Computes up to 3 enchantment offers for `item_id` given nearby bookshelves.
#[must_use]
pub fn get_enchantment_offers(item_id: BlockId, nearby_bookshelves: u32) -> Vec<EnchantOffer> {
    let tier = compute_bookshelf_tier(nearby_bookshelves);
    if is_armor_item(item_id) {
        return vec![
            EnchantOffer {
                id: EnchantmentId::Protection,
                level: tier,
                xp_cost: u32::from(tier) * 2,
                label: "Защита",
                description: "Снижает входящий урон от мобов и взрывов",
            },
            EnchantOffer {
                id: EnchantmentId::Unbreaking,
                level: tier,
                xp_cost: u32::from(tier),
                label: "Прочность",
                description: "Замедляет износ брони",
            },
        ];
    }

    let tool = item_tool_kind(item_id);
    if tool == ToolKind::Sword || item_id == BlockId::BOW || item_id == BlockId::CROSSBOW || item_id == BlockId::TRIDENT {
        return vec![
            EnchantOffer {
                id: EnchantmentId::Sharpness,
                level: tier,
                xp_cost: u32::from(tier) * 2,
                label: "Острота",
                description: "Увеличивает урон оружия в бою",
            },
            EnchantOffer {
                id: EnchantmentId::Unbreaking,
                level: tier,
                xp_cost: u32::from(tier),
                label: "Прочность",
                description: "Продлевает срок службы оружия",
            },
        ];
    }

    if matches!(tool, ToolKind::Pickaxe | ToolKind::Axe | ToolKind::Shovel | ToolKind::Hoe) {
        let mut offers = vec![
            EnchantOffer {
                id: EnchantmentId::Efficiency,
                level: tier,
                xp_cost: u32::from(tier) * 2,
                label: "Эффективность",
                description: "Ускоряет добычу блоков",
            },
            EnchantOffer {
                id: EnchantmentId::Unbreaking,
                level: tier,
                xp_cost: u32::from(tier),
                label: "Прочность",
                description: "Уменьшает расход прочности инструмента",
            },
        ];
        if tool == ToolKind::Pickaxe {
            offers.push(EnchantOffer {
                id: EnchantmentId::Fortune,
                level: tier,
                xp_cost: u32::from(tier) * 3,
                label: "Удача",
                description: "Увеличивает добычу руд и алмазов",
            });
        }
        return offers;
    }

    if matches!(item_id, BlockId::SHIELD | BlockId::FISHING_ROD | BlockId::FLINT_AND_STEEL) {
        return vec![EnchantOffer {
            id: EnchantmentId::Unbreaking,
            level: tier,
            xp_cost: u32::from(tier),
            label: "Прочность",
            description: "Продлевает срок службы снаряжения",
        }];
    }

    Vec::new()
}

#[inline]
#[must_use]
pub fn get_efficiency_speed_multiplier(meta: Option<&ItemMeta>) -> f64 {
    match meta.and_then(|m| m.enchant) {
        Some((EnchantmentId::Efficiency, lvl)) => 1.0 + f64::from(lvl) * 0.28,
        _ => 1.0,
    }
}

#[inline]
#[must_use]
pub const fn get_sharpness_bonus_damage(meta: Option<&ItemMeta>) -> u32 {
    match meta {
        Some(m) => match m.enchant {
            Some((EnchantmentId::Sharpness, lvl)) => (lvl as u32) * 2,
            _ => 0,
        },
        None => 0,
    }
}

#[inline]
#[must_use]
pub fn roll_fortune_bonus_count(meta: Option<&ItemMeta>, rng_unit: f64) -> u32 {
    match meta.and_then(|m| m.enchant) {
        Some((EnchantmentId::Fortune, lvl)) if lvl > 0 => {
            if rng_unit < 0.35 + f64::from(lvl) * 0.12 {
                1 + ((rng_unit * f64::from(lvl)) as u32)
            } else {
                0
            }
        }
        _ => 0,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DurabilityStep {
    pub slot: Option<InventorySlot>,
    pub broke: bool,
    pub durability_consumed: bool,
}

/// Applies 1 point of wear respecting Unbreaking (`1 / (lvl + 1)` probability).
#[must_use]
pub fn consume_item_durability(slot: InventorySlot, rng_unit: f64) -> DurabilityStep {
    let max_dur = slot
        .meta
        .as_ref()
        .and_then(|m| m.max_durability)
        .unwrap_or_else(|| item_max_durability(slot.id));
    if max_dur == 0 {
        return DurabilityStep {
            slot: Some(slot),
            broke: false,
            durability_consumed: false,
        };
    }

    let unbreaking_lvl = match slot.meta.as_ref().and_then(|m| m.enchant) {
        Some((EnchantmentId::Unbreaking, lvl)) => lvl,
        _ => 0,
    };
    let consume_chance = 1.0 / f64::from(unbreaking_lvl + 1);
    if rng_unit >= consume_chance {
        return DurabilityStep {
            slot: Some(slot),
            broke: false,
            durability_consumed: false,
        };
    }

    let cur = slot
        .meta
        .as_ref()
        .and_then(|m| m.durability)
        .unwrap_or(max_dur);
    if cur <= 1 {
        return DurabilityStep {
            slot: None,
            broke: true,
            durability_consumed: true,
        };
    }

    let mut next = slot;
    let meta = next.meta.get_or_insert_with(ItemMeta::default);
    meta.durability = Some(cur - 1);
    meta.max_durability = Some(max_dur);
    DurabilityStep {
        slot: Some(next),
        broke: false,
        durability_consumed: true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pickaxe_offers_include_fortune_at_tier_3() {
        let offers = get_enchantment_offers(BlockId::DIAMOND_PICKAXE, 6);
        assert_eq!(offers.len(), 3);
        assert_eq!(offers[2].id, EnchantmentId::Fortune);
        assert_eq!(offers[2].level, 3);
        assert_eq!(format_enchantment(EnchantmentId::Fortune, 3), "Удача III");
    }

    #[test]
    fn unbreaking_saves_durability_when_roll_high() {
        let slot = InventorySlot::with_meta(
            BlockId::IRON_PICKAXE,
            1,
            ItemMeta {
                durability: Some(10),
                max_durability: Some(250),
                enchant: Some((EnchantmentId::Unbreaking, 3)),
                custom_name: None,
            },
        );
        let step = consume_item_durability(slot, 0.9);
        assert!(!step.durability_consumed);
        assert!(!step.broke);
    }
}
