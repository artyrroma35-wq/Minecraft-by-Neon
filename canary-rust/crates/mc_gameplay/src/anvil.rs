//! Pure Rust Anvil repair, identical-item merge, enchantment upgrade, and custom rename solver.
//! Ported 1:1 from `src/game/anvil.ts`.

use crate::block_id::{BlockId, InventorySlot, ItemMeta, item_max_durability, item_name_ru};

pub const MAX_ANVIL_NAME_LEN: usize = 28;
pub const MAX_ANVIL_ENCHANT_LEVEL: u8 = 4;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AnvilPreview {
    pub result: InventorySlot,
    pub xp_cost: u32,
    pub action_label: &'static str,
}

#[inline]
#[must_use]
pub const fn get_repair_material(id: BlockId) -> Option<BlockId> {
    match id {
        BlockId::WOOD_PICKAXE
        | BlockId::WOOD_AXE
        | BlockId::WOOD_SHOVEL
        | BlockId::WOOD_SWORD
        | BlockId::WOOD_HOE
        | BlockId::SHIELD => Some(BlockId::OAK_PLANKS),
        BlockId::STONE_PICKAXE
        | BlockId::STONE_AXE
        | BlockId::STONE_SHOVEL
        | BlockId::STONE_SWORD
        | BlockId::STONE_HOE => Some(BlockId::COBBLESTONE),
        BlockId::IRON_PICKAXE
        | BlockId::IRON_AXE
        | BlockId::IRON_SHOVEL
        | BlockId::IRON_SWORD
        | BlockId::IRON_HOE
        | BlockId::IRON_HELMET
        | BlockId::IRON_CHESTPLATE
        | BlockId::IRON_LEGGINGS
        | BlockId::IRON_BOOTS => Some(BlockId::IRON_INGOT),
        BlockId::GOLD_HELMET
        | BlockId::GOLD_CHESTPLATE
        | BlockId::GOLD_LEGGINGS
        | BlockId::GOLD_BOOTS => Some(BlockId::GOLD_INGOT),
        BlockId::DIAMOND_PICKAXE
        | BlockId::DIAMOND_AXE
        | BlockId::DIAMOND_SHOVEL
        | BlockId::DIAMOND_SWORD
        | BlockId::DIAMOND_HELMET
        | BlockId::DIAMOND_CHESTPLATE
        | BlockId::DIAMOND_LEGGINGS
        | BlockId::DIAMOND_BOOTS => Some(BlockId::DIAMOND),
        BlockId::NETHERITE_PICKAXE
        | BlockId::NETHERITE_AXE
        | BlockId::NETHERITE_SHOVEL
        | BlockId::NETHERITE_SWORD
        | BlockId::NETHERITE_HELMET
        | BlockId::NETHERITE_CHESTPLATE
        | BlockId::NETHERITE_LEGGINGS
        | BlockId::NETHERITE_BOOTS => Some(BlockId::NETHERITE_INGOT),
        BlockId::LEATHER_HELMET
        | BlockId::LEATHER_CHESTPLATE
        | BlockId::LEATHER_LEGGINGS
        | BlockId::LEATHER_BOOTS
        | BlockId::ELYTRA => Some(BlockId::LEATHER),
        BlockId::BOW | BlockId::FISHING_ROD => Some(BlockId::SPIDER_STRING),
        _ => None,
    }
}

#[must_use]
pub fn get_display_item_name(slot: &InventorySlot) -> String {
    if let Some(custom) = slot
        .meta
        .as_ref()
        .and_then(|m| m.custom_name.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return custom.to_string();
    }
    item_name_ru(slot.id).to_string()
}

/// Computes the Anvil operation result (material repair 35%, identical-item merge + 12% bonus,
/// enchantment upgrade up to level IV, and/or custom rename up to 28 chars).
#[must_use]
pub fn compute_anvil_preview(
    left: &InventorySlot,
    right: Option<&InventorySlot>,
    raw_custom_name: &str,
) -> Option<AnvilPreview> {
    let max_dur = left
        .meta
        .as_ref()
        .and_then(|m| m.max_durability)
        .unwrap_or_else(|| item_max_durability(left.id));
    let left_dur = left
        .meta
        .as_ref()
        .and_then(|m| m.durability)
        .unwrap_or(max_dur);

    let trimmed: String = raw_custom_name.trim().chars().take(MAX_ANVIL_NAME_LEN).collect();
    let existing_name = left
        .meta
        .as_ref()
        .and_then(|m| m.custom_name.as_deref())
        .unwrap_or("");
    let default_name = item_name_ru(left.id);
    let renamed = !trimmed.is_empty() && trimmed != existing_name && trimmed != default_name;

    let mut out_dur = left_dur;
    let mut out_enchant = left.meta.as_ref().and_then(|m| m.enchant);
    let mut xp_cost = 0u32;
    let mut action_label = "";

    if let Some(r) = right {
        if let Some(repair_mat) = get_repair_material(left.id)
            && r.id == repair_mat
            && max_dur > 0
            && left_dur < max_dur
        {
            let heal = ((f64::from(max_dur) * 0.35).ceil() as u32).max(1);
            out_dur = (left_dur + heal).min(max_dur);
            xp_cost += 2;
            action_label = "Починка материалом";
        } else if r.id == left.id && max_dur > 0 {
            let right_dur = r
                .meta
                .as_ref()
                .and_then(|m| m.durability)
                .unwrap_or(max_dur);
            let bonus = (f64::from(max_dur) * 0.12).ceil() as u32;
            out_dur = (left_dur + right_dur + bonus).min(max_dur);
            let right_ench = r.meta.as_ref().and_then(|m| m.enchant);
            match (out_enchant, right_ench) {
                (Some((id_a, lvl_a)), Some((id_b, lvl_b))) if id_a == id_b => {
                    let next_lvl = if lvl_a == lvl_b {
                        (lvl_a + 1).min(MAX_ANVIL_ENCHANT_LEVEL)
                    } else {
                        lvl_a.max(lvl_b)
                    };
                    out_enchant = Some((id_a, next_lvl));
                    xp_cost += 2 + u32::from(next_lvl);
                }
                (None, Some((id_b, lvl_b))) => {
                    out_enchant = Some((id_b, lvl_b));
                    xp_cost += 2 + u32::from(lvl_b);
                }
                _ => {
                    xp_cost += 2;
                }
            }
            action_label = "Объединение предметов";
        } else {
            return None;
        }
    }

    if renamed {
        xp_cost += 1;
        if action_label.is_empty() {
            action_label = "Переименование";
        }
    }

    if xp_cost == 0 {
        return None;
    }

    let mut next_meta = left.meta.clone().unwrap_or_default();
    if max_dur > 0 {
        next_meta.durability = Some(out_dur);
        next_meta.max_durability = Some(max_dur);
    }
    next_meta.enchant = out_enchant;
    if renamed {
        next_meta.custom_name = Some(trimmed);
    }

    Some(AnvilPreview {
        result: InventorySlot {
            id: left.id,
            count: left.count,
            meta: Some(ItemMeta { ..next_meta }),
        },
        xp_cost: xp_cost.clamp(1, 12),
        action_label,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::block_id::EnchantmentId;

    #[test]
    fn merges_identical_enchanted_swords_up_to_level_4() {
        let s1 = InventorySlot::with_meta(
            BlockId::DIAMOND_SWORD,
            1,
            ItemMeta {
                durability: Some(500),
                max_durability: Some(1561),
                enchant: Some((EnchantmentId::Sharpness, 3)),
                custom_name: None,
            },
        );
        let s2 = s1.clone();
        let preview = compute_anvil_preview(&s1, Some(&s2), "Клинок Края").expect("valid merge");
        let meta = preview.result.meta.as_ref().unwrap();
        assert_eq!(meta.enchant, Some((EnchantmentId::Sharpness, 4)));
        assert_eq!(meta.custom_name.as_deref(), Some("Клинок Края"));
        assert!(meta.durability.unwrap() > 1000);
    }
}
