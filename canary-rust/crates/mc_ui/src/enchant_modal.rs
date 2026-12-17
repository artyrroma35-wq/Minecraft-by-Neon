//! Pure Rust ViewModel port of `src/components/EnchantModal.tsx`.

use mc_gameplay::block_id::{item_name_ru, BlockId, InventorySlot};
use mc_gameplay::enchanting::{
    compute_bookshelf_tier, format_enchantment, get_enchantment_offers, EnchantOffer,
};

const ROMAN: [&str; 5] = ["", "I", "II", "III", "IV"];

#[must_use]
pub fn is_enchantable_item(id: BlockId) -> bool {
    !get_enchantment_offers(id, 0).is_empty()
}

#[must_use]
pub fn format_roman_level(level: u8) -> String {
    ROMAN
        .get(level as usize)
        .filter(|s| !s.is_empty())
        .map(|s| (*s).to_string())
        .unwrap_or_else(|| level.to_string())
}

#[derive(Debug, Clone)]
pub struct EnchantOfferRowView {
    pub option: EnchantOffer,
    pub label_ru: String,
    pub can_afford: bool,
    pub already_has: bool,
    pub disabled: bool,
}

#[derive(Debug, Clone)]
pub struct EnchantModalState {
    pub selected_slot_idx: Option<usize>,
    pub xp_level: u32,
    pub creative: bool,
    pub nearby_bookshelves: u32,
}

impl EnchantModalState {
    #[must_use]
    pub fn new(
        inventory: &[Option<InventorySlot>],
        xp_level: u32,
        creative: bool,
        nearby_bookshelves: u32,
    ) -> Self {
        let first = inventory
            .iter()
            .enumerate()
            .find_map(|(i, s)| s.as_ref().filter(|x| is_enchantable_item(x.id)).map(|_| i));
        Self {
            selected_slot_idx: first,
            xp_level,
            creative,
            nearby_bookshelves,
        }
    }

    #[must_use]
    pub fn bookshelf_tier(&self) -> u8 {
        compute_bookshelf_tier(self.nearby_bookshelves)
    }

    #[must_use]
    pub fn active_slot<'a>(
        &self,
        inventory: &'a [Option<InventorySlot>],
    ) -> Option<(usize, &'a InventorySlot)> {
        if let Some(idx) = self.selected_slot_idx
            && let Some(Some(slot)) = inventory.get(idx)
            && is_enchantable_item(slot.id)
        {
            return Some((idx, slot));
        }
        inventory.iter().enumerate().find_map(|(i, s)| {
            s.as_ref()
                .filter(|x| is_enchantable_item(x.id))
                .map(|x| (i, x))
        })
    }

    #[must_use]
    pub fn active_item_label(&self, inventory: &[Option<InventorySlot>]) -> Option<String> {
        let (_, slot) = self.active_slot(inventory)?;
        Some(
            slot.meta
                .as_ref()
                .and_then(|m| m.custom_name.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| item_name_ru(slot.id).to_string()),
        )
    }

    #[must_use]
    pub fn offers(&self, inventory: &[Option<InventorySlot>]) -> Vec<EnchantOfferRowView> {
        let Some((_, slot)) = self.active_slot(inventory) else {
            return Vec::new();
        };
        get_enchantment_offers(slot.id, self.nearby_bookshelves)
            .into_iter()
            .map(|opt| {
                let can_afford = self.creative || self.xp_level >= opt.xp_cost;
                let existing = slot
                    .meta
                    .as_ref()
                    .and_then(|m| m.enchant)
                    .filter(|(eid, _)| *eid == opt.id)
                    .map_or(0, |(_, lvl)| lvl);
                let already_has = existing >= opt.level;
                let label_ru = format_enchantment(opt.id, opt.level);
                EnchantOfferRowView {
                    option: opt,
                    label_ru,
                    can_afford,
                    already_has,
                    disabled: !can_afford || already_has,
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_gameplay::block_id::BlockId;

    #[test]
    fn generates_enchant_offers_with_affordability_checks() {
        let inv = vec![Some(InventorySlot::new(BlockId::DIAMOND_PICKAXE, 1))];
        let modal = EnchantModalState::new(&inv, 10, false, 15);
        assert_eq!(modal.bookshelf_tier(), 3);
        let offers = modal.offers(&inv);
        assert!(!offers.is_empty());
        assert!(offers.iter().any(|o| !o.disabled));
    }
}
