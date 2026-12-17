//! Pure Rust backpack sorting/consolidation, max-craft batching, and stack description.
//! Ported 1:1 from `src/game/inventorySort.ts`.

use crate::block_id::{
    BlockId, InventorySlot, ItemCategory, item_category, item_max_stack, item_name_ru,
};

#[must_use]
pub const fn category_label_ru(cat: ItemCategory) -> &'static str {
    match cat {
        ItemCategory::Tools => "Инструменты",
        ItemCategory::Armor => "Броня",
        ItemCategory::Building => "Строительство",
        ItemCategory::Nature => "Природа",
        ItemCategory::Ores => "Руды",
        ItemCategory::Functional => "Механизмы",
        ItemCategory::Materials => "Материалы",
    }
}

#[inline]
const fn category_sort_rank(cat: ItemCategory) -> u8 {
    match cat {
        ItemCategory::Tools => 0,
        ItemCategory::Armor => 1,
        ItemCategory::Functional => 2,
        ItemCategory::Building => 3,
        ItemCategory::Ores => 4,
        ItemCategory::Nature => 5,
        ItemCategory::Materials => 6,
    }
}

/// Consolidates and sorts backpack slots `9..36` while keeping hotbar slots `0..9` untouched.
#[must_use]
pub fn sort_and_consolidate_backpack(slots: &[Option<InventorySlot>]) -> Vec<Option<InventorySlot>> {
    let mut result = slots.to_vec();
    if result.len() <= 9 {
        return result;
    }

    let mut plain_counts: Vec<(BlockId, u32)> = Vec::new();
    let mut meta_items: Vec<InventorySlot> = Vec::new();

    for slot in &result[9..] {
        if let Some(item) = slot {
            if item.meta.is_some() || item_max_stack(item.id) == 1 {
                meta_items.push(item.clone());
            } else if let Some(entry) = plain_counts.iter_mut().find(|(id, _)| *id == item.id) {
                entry.1 += item.count;
            } else {
                plain_counts.push((item.id, item.count));
            }
        }
    }

    let mut expanded: Vec<InventorySlot> = meta_items;
    for (id, mut total) in plain_counts {
        let max_s = item_max_stack(id).max(1);
        while total > 0 {
            let take = total.min(max_s);
            expanded.push(InventorySlot::new(id, take));
            total -= take;
        }
    }

    expanded.sort_by(|a, b| {
        let ra = category_sort_rank(item_category(a.id));
        let rb = category_sort_rank(item_category(b.id));
        ra.cmp(&rb)
            .then_with(|| a.id.0.cmp(&b.id.0))
            .then_with(|| b.count.cmp(&a.count))
    });

    for (i, slot) in result[9..].iter_mut().enumerate() {
        *slot = expanded.get(i).cloned();
    }
    result
}

/// Computes maximum batches craftable from `slots` given ingredient `(id, count)` requirements.
#[must_use]
pub fn compute_max_craftable_batches(
    slots: &[Option<InventorySlot>],
    ingredients: &[(BlockId, u32)],
) -> u32 {
    if ingredients.is_empty() {
        return 0;
    }
    let mut max_batches = u32::MAX;
    for &(ing_id, need) in ingredients {
        if need == 0 {
            continue;
        }
        let have: u32 = slots
            .iter()
            .flatten()
            .filter(|s| s.id == ing_id)
            .map(|s| s.count)
            .sum();
        max_batches = max_batches.min(have / need);
    }
    if max_batches == u32::MAX { 0 } else { max_batches }
}

/// Describes a stack in Russian (`"Алмаз ×12 (Материалы)"`).
#[must_use]
pub fn describe_inventory_stack(slot: &InventorySlot) -> String {
    let cat = category_label_ru(item_category(slot.id));
    let name = item_name_ru(slot.id);
    format!("{name} ×{} ({cat})", slot.count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_hotbar_and_merges_backpack_stacks() {
        let mut inv = vec![None; 36];
        inv[0] = Some(InventorySlot::new(BlockId::DIRT, 5));
        inv[9] = Some(InventorySlot::new(BlockId::COBBLESTONE, 30));
        inv[14] = Some(InventorySlot::new(BlockId::COBBLESTONE, 40));
        inv[20] = Some(InventorySlot::new(BlockId::DIAMOND_PICKAXE, 1));

        let sorted = sort_and_consolidate_backpack(&inv);
        assert_eq!(sorted[0].as_ref().unwrap().id, BlockId::DIRT);
        // Tools sort before Building
        assert_eq!(sorted[9].as_ref().unwrap().id, BlockId::DIAMOND_PICKAXE);
        assert_eq!(sorted[10].as_ref().unwrap().id, BlockId::COBBLESTONE);
        assert_eq!(sorted[10].as_ref().unwrap().count, 64);
        assert_eq!(sorted[11].as_ref().unwrap().count, 6);
    }
}
