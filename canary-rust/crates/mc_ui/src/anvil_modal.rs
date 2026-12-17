//! Pure Rust ViewModel port of `src/components/AnvilModal.tsx`.

use mc_gameplay::anvil::{
    compute_anvil_preview, get_display_item_name, get_repair_material, AnvilPreview,
};
use mc_gameplay::block_id::{item_max_durability, BlockId, InventorySlot};

#[derive(Debug, Clone)]
pub struct AnvilModalState {
    pub primary_idx: Option<usize>,
    pub secondary_idx: Option<usize>,
    pub custom_name: String,
    pub xp_level: u32,
    pub creative: bool,
}

#[must_use]
pub fn get_slot_display_name(slot: &InventorySlot) -> String {
    get_display_item_name(slot)
}

impl AnvilModalState {
    #[must_use]
    pub fn from_inventory(inventory: &[Option<InventorySlot>], xp_level: u32, creative: bool) -> Self {
        let mut primary_idx = None;
        for (i, slot) in inventory.iter().enumerate() {
            if let Some(s) = slot
                && s.count > 0
                && item_max_durability(s.id) > 0
            {
                primary_idx = Some(i);
                break;
            }
        }
        if primary_idx.is_none() {
            primary_idx = inventory
                .iter()
                .enumerate()
                .find_map(|(i, s)| s.as_ref().filter(|x| x.count > 0).map(|_| i));
        }
        let custom_name = primary_idx
            .and_then(|i| inventory.get(i).and_then(|s| s.as_ref()))
            .map(get_slot_display_name)
            .unwrap_or_default();

        Self {
            primary_idx,
            secondary_idx: None,
            custom_name,
            xp_level,
            creative,
        }
    }

    pub fn select_primary(&mut self, idx: usize, inventory: &[Option<InventorySlot>]) {
        self.primary_idx = Some(idx);
        if self.secondary_idx == Some(idx) {
            self.secondary_idx = None;
        }
        self.custom_name = inventory
            .get(idx)
            .and_then(|s| s.as_ref())
            .map(get_slot_display_name)
            .unwrap_or_default();
    }

    pub fn toggle_secondary(&mut self, idx: usize) {
        if self.primary_idx == Some(idx) {
            return;
        }
        self.secondary_idx = if self.secondary_idx == Some(idx) {
            None
        } else {
            Some(idx)
        };
    }

    pub fn set_custom_name(&mut self, name: &str) {
        self.custom_name = name.chars().take(28).collect();
    }

    #[must_use]
    pub fn preview(&self, inventory: &[Option<InventorySlot>]) -> Option<AnvilPreview> {
        let primary = self
            .primary_idx
            .and_then(|i| inventory.get(i))
            .and_then(|s| s.as_ref())?;
        let secondary = self
            .secondary_idx
            .filter(|&i| Some(i) != self.primary_idx)
            .and_then(|i| inventory.get(i))
            .and_then(|s| s.as_ref());
        compute_anvil_preview(primary, secondary, &self.custom_name)
    }

    #[must_use]
    pub fn repair_material(&self, inventory: &[Option<InventorySlot>]) -> Option<BlockId> {
        let primary = self
            .primary_idx
            .and_then(|i| inventory.get(i))
            .and_then(|s| s.as_ref())?;
        get_repair_material(primary.id)
    }

    #[must_use]
    pub fn can_forge(&self, inventory: &[Option<InventorySlot>]) -> bool {
        let Some(p) = self.preview(inventory) else {
            return false;
        };
        let can_afford = self.creative || self.xp_level >= p.xp_cost;
        can_afford && self.primary_idx.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn initializes_on_first_durable_item_and_previews_rename() {
        let inv = vec![
            Some(InventorySlot::new(BlockId::DIRT, 16)),
            Some(InventorySlot::new(BlockId::DIAMOND_SWORD, 1)),
        ];
        let mut modal = AnvilModalState::from_inventory(&inv, 5, false);
        assert_eq!(modal.primary_idx, Some(1));
        modal.set_custom_name("Экскалибур");
        assert!(modal.can_forge(&inv));
    }
}
