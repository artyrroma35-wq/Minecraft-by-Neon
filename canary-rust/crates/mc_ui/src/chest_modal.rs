//! Pure Rust ViewModel port of `src/components/ChestModal.tsx`.

use mc_gameplay::block_id::{item_max_durability, item_max_stack, item_name_ru, InventorySlot};
use mc_gameplay::chest_storage::{quick_transfer_slot, CHEST_STORAGE_SIZE};
use mc_gameplay::enchanting::format_enchantment;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChestArea {
    Chest,
    Inventory,
}

/// Formats a human-readable Russian tooltip for a chest or player slot.
#[must_use]
pub fn format_slot_tooltip(slot: Option<&InventorySlot>) -> String {
    let Some(s) = slot else {
        return "Пустой слот".to_string();
    };
    let mut parts = vec![
        s.meta
            .as_ref()
            .and_then(|m| m.custom_name.as_deref())
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| item_name_ru(s.id).to_string()),
    ];
    if let Some((ench_id, lvl)) = s.meta.as_ref().and_then(|m| m.enchant)
        && lvl > 0
    {
        parts.push(format!("({})", format_enchantment(ench_id, lvl)));
    }
    let max_dur = item_max_durability(s.id);
    if max_dur > 0
        && let Some(dur) = s.meta.as_ref().and_then(|m| m.durability)
    {
        parts.push(format!("[{dur}/{max_dur}]"));
    }
    parts.join(" ")
}

#[derive(Debug, Clone, Default)]
pub struct ChestModalState {
    pub cursor_stack: Option<InventorySlot>,
}

impl ChestModalState {
    /// Returns any held cursor item safely into inventory or chest before closing.
    pub fn close_safe(
        &mut self,
        chest: &mut [Option<InventorySlot>],
        inventory: &mut [Option<InventorySlot>],
    ) -> bool {
        let Some(held) = self.cursor_stack.take() else {
            return false;
        };
        if let Some(slot) = inventory.iter_mut().find(|s| s.is_none()) {
            *slot = Some(held);
            return true;
        }
        if let Some(slot) = chest.iter_mut().find(|s| s.is_none()) {
            *slot = Some(held);
            return true;
        }
        false
    }

    /// Handles left-click, right-click (half split / place 1), and shift-click quick transfer.
    pub fn click_slot(
        &mut self,
        area: ChestArea,
        idx: usize,
        right_click: bool,
        shift_key: bool,
        chest: &mut [Option<InventorySlot>],
        inventory: &mut [Option<InventorySlot>],
    ) -> bool {
        let (source, target) = match area {
            ChestArea::Chest => (chest, inventory),
            ChestArea::Inventory => (inventory, chest),
        };
        if idx >= source.len() {
            return false;
        }

        if shift_key && self.cursor_stack.is_none() && source[idx].is_some() {
            return quick_transfer_slot(source, target, idx);
        }

        if self.cursor_stack.is_none() {
            let Some(slot) = source[idx].as_mut() else {
                return false;
            };
            if right_click && slot.count > 1 {
                let half = slot.count.div_ceil(2);
                let mut split = slot.clone();
                split.count = half;
                slot.count -= half;
                self.cursor_stack = Some(split);
            } else {
                self.cursor_stack = source[idx].take();
            }
            return true;
        }

        let held = self.cursor_stack.as_mut().expect("checked");
        if source[idx].is_none() {
            if right_click {
                let mut one = held.clone();
                one.count = 1;
                source[idx] = Some(one);
                if held.count > 1 {
                    held.count -= 1;
                } else {
                    self.cursor_stack = None;
                }
            } else {
                source[idx] = self.cursor_stack.take();
            }
            return true;
        }

        let slot = source[idx].as_mut().expect("some");
        let can_stack = slot.id == held.id && slot.meta.is_none() && held.meta.is_none();

        if can_stack {
            let max_stack = item_max_stack(slot.id);
            let space = max_stack.saturating_sub(slot.count);
            let move_cnt = if right_click {
                1.min(space)
            } else {
                held.count.min(space)
            };
            if move_cnt > 0 {
                slot.count += move_cnt;
                if held.count > move_cnt {
                    held.count -= move_cnt;
                } else {
                    self.cursor_stack = None;
                }
                return true;
            }
            return false;
        }

        // Swap cursor and slot
        let prev_slot = source[idx].take();
        source[idx] = self.cursor_stack.take();
        self.cursor_stack = prev_slot;
        true
    }

    /// Moves as many items as possible from the 27-slot chest into the player's inventory.
    pub fn take_all(
        chest: &mut [Option<InventorySlot>],
        inventory: &mut [Option<InventorySlot>],
    ) -> bool {
        let mut moved_any = false;
        for i in 0..chest.len().min(CHEST_STORAGE_SIZE) {
            if chest[i].is_some() && quick_transfer_slot(chest, inventory, i) {
                moved_any = true;
            }
        }
        moved_any
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mc_gameplay::block_id::BlockId;

    #[test]
    fn splits_stacks_and_transfers_between_chest_and_inventory() {
        let mut chest: Vec<Option<InventorySlot>> = vec![None; CHEST_STORAGE_SIZE];
        let mut inv: Vec<Option<InventorySlot>> = vec![None; 36];
        chest[0] = Some(InventorySlot::new(BlockId::COBBLESTONE, 10));

        let mut modal = ChestModalState::default();
        assert!(modal.click_slot(ChestArea::Chest, 0, true, false, &mut chest, &mut inv));
        assert_eq!(modal.cursor_stack.as_ref().map(|s| s.count), Some(5));
        assert_eq!(chest[0].as_ref().map(|s| s.count), Some(5));
        assert!(modal.close_safe(&mut chest, &mut inv));
        assert_eq!(inv[0].as_ref().map(|s| s.count), Some(5));
    }
}
