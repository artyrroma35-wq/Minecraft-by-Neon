//! Pure Rust ViewModel port of `src/components/SmithingModal.tsx` — diamond to
//! netherite smithing table upgrade preview preserving enchantments & custom names.

use mc_gameplay::block_id::{item_max_durability, item_name_ru, BlockId, InventorySlot, ItemMeta};
use mc_gameplay::enchanting::format_enchantment;
use mc_services::cloud_saves_validation::GameMode;

use crate::furnace_modal::count_item_in_inventory;

/// Maps an upgradeable diamond item to its Netherite counterpart.
#[must_use]
pub const fn diamond_to_netherite(id: BlockId) -> Option<BlockId> {
    match id {
        BlockId::DIAMOND_SWORD => Some(BlockId::NETHERITE_SWORD),
        BlockId::DIAMOND_PICKAXE => Some(BlockId::NETHERITE_PICKAXE),
        BlockId::DIAMOND_AXE => Some(BlockId::NETHERITE_AXE),
        BlockId::DIAMOND_SHOVEL => Some(BlockId::NETHERITE_SHOVEL),
        BlockId::DIAMOND_HELMET => Some(BlockId::NETHERITE_HELMET),
        BlockId::DIAMOND_CHESTPLATE => Some(BlockId::NETHERITE_CHESTPLATE),
        BlockId::DIAMOND_LEGGINGS => Some(BlockId::NETHERITE_LEGGINGS),
        BlockId::DIAMOND_BOOTS => Some(BlockId::NETHERITE_BOOTS),
        _ => None,
    }
}

#[must_use]
pub const fn is_diamond_upgradeable(id: BlockId) -> bool {
    diamond_to_netherite(id).is_some()
}

/// Computes the Netherite smithing upgrade preview, preserving custom name & enchantments.
#[must_use]
pub fn get_smithing_upgrade_result(
    slot: Option<&InventorySlot>,
    has_ingot: bool,
) -> Option<InventorySlot> {
    if !has_ingot {
        return None;
    }
    let s = slot?;
    let next_id = diamond_to_netherite(s.id)?;
    let max_dur = item_max_durability(next_id);
    let prev_meta = s.meta.as_ref();
    let next_meta = ItemMeta {
        durability: if max_dur > 0 { Some(max_dur) } else { None },
        max_durability: if max_dur > 0 { Some(max_dur) } else { None },
        enchant: prev_meta.and_then(|m| m.enchant),
        custom_name: prev_meta.and_then(|m| m.custom_name.clone()),
    };
    Some(InventorySlot {
        id: next_id,
        count: 1,
        meta: Some(next_meta),
    })
}

#[derive(Debug, Clone)]
pub struct SmithingModalState {
    pub selected_idx: Option<usize>,
    pub mode: GameMode,
}

impl SmithingModalState {
    #[must_use]
    pub fn new(inventory: &[Option<InventorySlot>], mode: GameMode) -> Self {
        let first = inventory
            .iter()
            .enumerate()
            .find_map(|(i, s)| s.as_ref().filter(|x| is_diamond_upgradeable(x.id)).map(|_| i));
        Self {
            selected_idx: first,
            mode,
        }
    }

    #[must_use]
    pub fn effective_idx(&self, inventory: &[Option<InventorySlot>]) -> Option<usize> {
        if let Some(idx) = self.selected_idx
            && let Some(Some(slot)) = inventory.get(idx)
            && is_diamond_upgradeable(slot.id)
        {
            return Some(idx);
        }
        inventory
            .iter()
            .enumerate()
            .find_map(|(i, s)| s.as_ref().filter(|x| is_diamond_upgradeable(x.id)).map(|_| i))
    }

    #[must_use]
    pub fn preview(&self, inventory: &[Option<InventorySlot>]) -> Option<InventorySlot> {
        let ingot_count = count_item_in_inventory(inventory, BlockId::NETHERITE_INGOT);
        let has_ingot = self.mode == GameMode::Creative || ingot_count >= 1;
        let idx = self.effective_idx(inventory)?;
        let slot = inventory.get(idx)?.as_ref()?;
        get_smithing_upgrade_result(Some(slot), has_ingot)
    }

    #[must_use]
    pub fn preserved_enchants_label(preview: &InventorySlot) -> Option<String> {
        let (id, lvl) = preview.meta.as_ref().and_then(|m| m.enchant)?;
        if lvl == 0 {
            return None;
        }
        Some(format_enchantment(id, lvl))
    }

    #[must_use]
    pub fn action_button_label(&self, inventory: &[Option<InventorySlot>]) -> &'static str {
        if self.preview(inventory).is_some() {
            "⚒ Выковать незеритовое улучшение"
        } else if self.effective_idx(inventory).is_none() {
            "Выберите алмазный предмет"
        } else {
            "Нужен 1 Незеритовый слиток"
        }
    }

    #[must_use]
    pub fn preview_name(preview: &InventorySlot) -> String {
        preview
            .meta
            .as_ref()
            .and_then(|m| m.custom_name.clone())
            .unwrap_or_else(|| item_name_ru(preview.id).to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrades_diamond_sword_to_netherite_preserving_name() {
        let mut sword = InventorySlot::new(BlockId::DIAMOND_SWORD, 1);
        sword.meta = Some(ItemMeta {
            durability: Some(1561),
            max_durability: Some(1561),
            enchant: None,
            custom_name: Some("Клинок".to_string()),
        });
        let inv = vec![
            Some(sword),
            Some(InventorySlot::new(BlockId::NETHERITE_INGOT, 1)),
        ];
        let state = SmithingModalState::new(&inv, GameMode::Survival);
        let prev = state.preview(&inv).expect("preview");
        assert_eq!(prev.id, BlockId::NETHERITE_SWORD);
        assert_eq!(
            prev.meta.as_ref().and_then(|m| m.custom_name.as_deref()),
            Some("Клинок")
        );
    }
}
