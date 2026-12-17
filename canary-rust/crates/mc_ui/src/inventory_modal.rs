//! Pure Rust interactive drag-and-drop Inventory & Crafting widget state machine
//! ported 1:1 from `src/components/InventoryModal.tsx` (902 lines).
//!
//! Supports left-click swap/merge, right-click half-split/place-one, shift-click quick transfer,
//! 2×2 & 3×3 live crafting grid matching via `mc_gameplay::crafting`, 4 armor + offhand slots,
//! and hover tooltips.

use mc_gameplay::block_id::{BlockId, InventorySlot, item_max_stack, item_name_ru};
use mc_gameplay::crafting::{
    CraftingRecipe, INVENTORY_SIZE, add_item_to_inventory, find_matching_recipe, make_item_slot,
};

/// Target slot inside the Inventory / Crafting modal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SlotTarget {
    Inventory(usize), // 0..9 hotbar, 9..36 main
    Armor(usize),     // 0=helmet, 1=chest, 2=legs, 3=boots
    Offhand,
    CraftGrid(usize), // 0..4 (2x2) or 0..9 (3x3)
    CraftOutput,
}

/// Hover tooltip model for wgpu UI rendering.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SlotTooltip {
    pub title: String,
    pub subtitle: String,
    pub durability_line: Option<String>,
}

/// Interactive drag-and-drop inventory widget state.
#[derive(Debug, Clone)]
pub struct InventoryModalState {
    pub slots: Vec<Option<InventorySlot>>,
    pub armor: [Option<InventorySlot>; 4],
    pub offhand: Option<InventorySlot>,
    pub craft_grid: Vec<Option<InventorySlot>>,
    pub grid_size: usize, // 2 or 3
    pub cursor: Option<InventorySlot>,
    pub hovered: Option<SlotTarget>,
    pub creative_tab: bool,
}

impl InventoryModalState {
    #[must_use]
    pub fn new(slots: Vec<Option<InventorySlot>>, crafting_table: bool) -> Self {
        let grid_size = if crafting_table { 3 } else { 2 };
        let mut norm_slots = slots;
        norm_slots.resize(INVENTORY_SIZE, None);
        Self {
            slots: norm_slots,
            armor: [None, None, None, None],
            offhand: None,
            craft_grid: vec![None; grid_size * grid_size],
            grid_size,
            cursor: None,
            hovered: None,
            creative_tab: false,
        }
    }

    /// Evaluates the live crafting output from `craft_grid`.
    #[must_use]
    pub fn current_craft_recipe(&self) -> Option<&'static CraftingRecipe> {
        let ids: Vec<BlockId> = self
            .craft_grid
            .iter()
            .map(|s| s.as_ref().map_or(BlockId::AIR, |st| st.id))
            .collect();
        find_matching_recipe(&ids, self.grid_size, self.grid_size == 3)
    }

    /// Left-click interaction (pick up, place, merge stacks, swap, or take craft output).
    pub fn left_click(&mut self, target: SlotTarget) {
        if target == SlotTarget::CraftOutput {
            self.take_craft_output(false);
            return;
        }
        let cursor = self.cursor.take();
        let mut next_cursor = None;
        if let Some(slot_ref) = self.slot_mut(target) {
            match (cursor, slot_ref.take()) {
                (None, Some(existing)) => {
                    next_cursor = Some(existing);
                }
                (Some(held), None) => {
                    *slot_ref = Some(held);
                }
                (Some(mut held), Some(mut existing)) => {
                    let max = item_max_stack(existing.id);
                    if held.id == existing.id
                        && held.meta.is_none()
                        && existing.meta.is_none()
                        && existing.count < max
                    {
                        let transfer = held.count.min(max - existing.count);
                        existing.count += transfer;
                        held.count -= transfer;
                        *slot_ref = Some(existing);
                        if held.count > 0 {
                            next_cursor = Some(held);
                        }
                    } else {
                        *slot_ref = Some(held);
                        next_cursor = Some(existing);
                    }
                }
                (None, None) => {}
            }
        } else {
            next_cursor = cursor;
        }
        self.cursor = next_cursor;
    }

    /// Right-click interaction (split stack in half when cursor empty, or drop 1 item from cursor).
    pub fn right_click(&mut self, target: SlotTarget) {
        if target == SlotTarget::CraftOutput {
            self.take_craft_output(false);
            return;
        }
        let mut cursor = self.cursor.take();
        if let Some(slot_ref) = self.slot_mut(target) {
            match (&mut cursor, slot_ref) {
                (None, slot @ Some(_)) => {
                    if let Some(existing) = slot.as_mut() {
                        let take = existing.count.div_ceil(2);
                        let leave = existing.count - take;
                        let mut picked = existing.clone();
                        picked.count = take;
                        cursor = Some(picked);
                        if leave == 0 {
                            *slot = None;
                        } else {
                            existing.count = leave;
                        }
                    }
                }
                (Some(held), slot @ None) => {
                    let mut one = held.clone();
                    one.count = 1;
                    *slot = Some(one);
                    held.count -= 1;
                    if held.count == 0 {
                        cursor = None;
                    }
                }
                (Some(held), Some(existing)) => {
                    let max = item_max_stack(existing.id);
                    if held.id == existing.id
                        && held.meta.is_none()
                        && existing.meta.is_none()
                        && existing.count < max
                    {
                        existing.count += 1;
                        held.count -= 1;
                        if held.count == 0 {
                            cursor = None;
                        }
                    }
                }
                (None, None) => {}
            }
        }
        self.cursor = cursor;
    }

    /// Shift-click quick move between hotbar (0..9), main inventory (9..36), or craft output.
    pub fn shift_click(&mut self, target: SlotTarget) {
        match target {
            SlotTarget::CraftOutput => self.take_craft_output(true),
            SlotTarget::Inventory(idx) if idx < INVENTORY_SIZE => {
                let Some(stack) = self.slots[idx].take() else {
                    return;
                };
                let (start, end) = if idx < 9 { (9, INVENTORY_SIZE) } else { (0, 9) };
                let leftover = add_item_to_inventory(&mut self.slots[start..end], stack.id, stack.count);
                if leftover > 0 {
                    let mut rem = stack;
                    rem.count = leftover;
                    self.slots[idx] = Some(rem);
                }
            }
            _ => {}
        }
    }

    fn take_craft_output(&mut self, to_inventory: bool) {
        let Some(recipe) = self.current_craft_recipe() else {
            return;
        };
        let crafted = make_item_slot(recipe.output, recipe.output_count);
        if to_inventory {
            let leftover = add_item_to_inventory(&mut self.slots, crafted.id, crafted.count);
            if leftover > 0 {
                return;
            }
        } else {
            match &mut self.cursor {
                None => self.cursor = Some(crafted),
                Some(cur)
                    if cur.id == crafted.id
                        && cur.meta.is_none()
                        && cur.count + crafted.count <= item_max_stack(cur.id) =>
                {
                    cur.count += crafted.count;
                }
                Some(_) => return,
            }
        }
        // Consume 1 item from each occupied crafting grid cell
        for cell in &mut self.craft_grid {
            if let Some(st) = cell {
                st.count -= 1;
                if st.count == 0 {
                    *cell = None;
                }
            }
        }
    }

    /// Returns any items left in the crafting grid / cursor safely back to inventory on modal close.
    pub fn return_temp_items(&mut self) {
        if let Some(cur) = self.cursor.take() {
            let _ = add_item_to_inventory(&mut self.slots, cur.id, cur.count);
        }
        for cell in &mut self.craft_grid {
            if let Some(st) = cell.take() {
                let _ = add_item_to_inventory(&mut self.slots, st.id, st.count);
            }
        }
    }

    /// Builds tooltip metadata for the currently hovered slot.
    #[must_use]
    pub fn hovered_tooltip(&self) -> Option<SlotTooltip> {
        let target = self.hovered?;
        let slot = match target {
            SlotTarget::Inventory(i) => self.slots.get(i)?.as_ref()?,
            SlotTarget::Armor(i) => self.armor.get(i)?.as_ref()?,
            SlotTarget::Offhand => self.offhand.as_ref()?,
            SlotTarget::CraftGrid(i) => self.craft_grid.get(i)?.as_ref()?,
            SlotTarget::CraftOutput => {
                let r = self.current_craft_recipe()?;
                return Some(SlotTooltip {
                    title: item_name_ru(r.output).into(),
                    subtitle: format!("Результат крафта ×{}", r.output_count),
                    durability_line: None,
                });
            }
        };
        let dur_line = slot.meta.as_ref().and_then(|m| {
            Some(format!("Прочность: {}/{}", m.durability?, m.max_durability?))
        });
        Some(SlotTooltip {
            title: slot
                .meta
                .as_ref()
                .and_then(|m| m.custom_name.clone())
                .unwrap_or_else(|| item_name_ru(slot.id).into()),
            subtitle: format!("Кол-во: {}", slot.count),
            durability_line: dur_line,
        })
    }

    fn slot_mut(&mut self, target: SlotTarget) -> Option<&mut Option<InventorySlot>> {
        match target {
            SlotTarget::Inventory(i) => self.slots.get_mut(i),
            SlotTarget::Armor(i) => self.armor.get_mut(i),
            SlotTarget::Offhand => Some(&mut self.offhand),
            SlotTarget::CraftGrid(i) => self.craft_grid.get_mut(i),
            SlotTarget::CraftOutput => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drag_split_shift_move_and_live_crafting_work() {
        let mut slots = vec![None; INVENTORY_SIZE];
        slots[0] = Some(InventorySlot::new(BlockId::OAK_LOG, 8));
        let mut modal = InventoryModalState::new(slots, false);

        // Right-click splits 8 -> 4 on cursor, 4 in slot 0
        modal.right_click(SlotTarget::Inventory(0));
        assert_eq!(modal.cursor.as_ref().unwrap().count, 4);
        assert_eq!(modal.slots[0].as_ref().unwrap().count, 4);

        // Right-click drops 1 log into craft grid cell 0 -> yields 4 oak planks!
        modal.right_click(SlotTarget::CraftGrid(0));
        assert_eq!(modal.current_craft_recipe().unwrap().output, BlockId::OAK_PLANKS);

        // Shift-click output moves 4 planks directly into inventory
        modal.shift_click(SlotTarget::CraftOutput);
        assert_eq!(modal.slots[1].as_ref().unwrap().id, BlockId::OAK_PLANKS);
        assert_eq!(modal.slots[1].as_ref().unwrap().count, 4);
    }
}
