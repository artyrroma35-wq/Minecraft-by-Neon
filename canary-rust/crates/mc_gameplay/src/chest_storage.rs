//! Pure Rust 27-slot chest container storage, quick-transfer & deterministic serialization.
//! Ported 1:1 from `src/game/chestStorage.ts`.

use std::collections::BTreeMap;

use crate::block_id::{BlockId, InventorySlot, item_max_stack};

pub const CHEST_STORAGE_SIZE: usize = 27;

#[must_use]
pub fn chest_pos_key(dimension: &str, x: i32, y: i32, z: i32) -> String {
    format!("{dimension}:{x},{y},{z}")
}

#[must_use]
pub fn create_empty_chest_slots() -> Vec<Option<InventorySlot>> {
    vec![None; CHEST_STORAGE_SIZE]
}

pub fn get_or_create_chest_slots<'a>(
    chests: &'a mut BTreeMap<String, Vec<Option<InventorySlot>>>,
    key: &str,
) -> &'a mut Vec<Option<InventorySlot>> {
    chests
        .entry(key.to_string())
        .or_insert_with(create_empty_chest_slots)
}

/// Shift-click quick-transfer from `source[slot_index]` into `target` (merging stacks first).
/// Returns `true` if at least one item moved.
pub fn quick_transfer_slot(
    source: &mut [Option<InventorySlot>],
    target: &mut [Option<InventorySlot>],
    slot_index: usize,
) -> bool {
    let Some(mut moving) = source.get_mut(slot_index).and_then(Option::take) else {
        return false;
    };
    let original_count = moving.count;
    let max_stack = item_max_stack(moving.id);

    if moving.meta.is_none() && max_stack > 1 {
        for slot in target.iter_mut() {
            if moving.count == 0 {
                break;
            }
            if let Some(existing) = slot
                && existing.id == moving.id
                && existing.meta.is_none()
                && existing.count < max_stack
            {
                let add = (max_stack - existing.count).min(moving.count);
                existing.count += add;
                moving.count -= add;
            }
        }
    }

    for slot in target.iter_mut() {
        if moving.count == 0 {
            break;
        }
        if slot.is_none() {
            let take = max_stack.min(moving.count);
            *slot = Some(InventorySlot {
                id: moving.id,
                count: take,
                meta: moving.meta.clone(),
            });
            moving.count -= take;
        }
    }

    if moving.count > 0 {
        source[slot_index] = Some(moving.clone());
    }
    moving.count < original_count
}

/// Lightweight deterministic wire format for chest map persistence (`key|idx:id:count;...\n`).
#[must_use]
pub fn serialize_chests(chests: &BTreeMap<String, Vec<Option<InventorySlot>>>) -> String {
    let mut lines = Vec::new();
    for (key, slots) in chests {
        let mut entries = Vec::new();
        for (idx, slot) in slots.iter().enumerate() {
            if let Some(item) = slot {
                entries.push(format!("{idx}:{}:{}", item.id.0, item.count));
            }
        }
        if !entries.is_empty() {
            lines.push(format!("{key}|{}", entries.join(";")));
        }
    }
    lines.join("\n")
}

#[must_use]
pub fn deserialize_chests(raw: &str) -> BTreeMap<String, Vec<Option<InventorySlot>>> {
    let mut map = BTreeMap::new();
    for line in raw.lines() {
        let Some((key, body)) = line.split_once('|') else {
            continue;
        };
        let mut slots = create_empty_chest_slots();
        for tok in body.split(';') {
            let mut parts = tok.split(':');
            let (Some(i), Some(id), Some(cnt)) = (parts.next(), parts.next(), parts.next()) else {
                continue;
            };
            if let (Ok(idx), Ok(raw_id), Ok(count)) =
                (i.parse::<usize>(), id.parse::<u16>(), cnt.parse::<u32>())
                && idx < CHEST_STORAGE_SIZE
                && count > 0
            {
                slots[idx] = Some(InventorySlot::new(BlockId(raw_id), count));
            }
        }
        map.insert(key.to_string(), slots);
    }
    map
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quick_transfer_merges_and_roundtrips() {
        let mut inv = vec![None; 9];
        inv[0] = Some(InventorySlot::new(BlockId::COBBLESTONE, 20));
        let mut chest = create_empty_chest_slots();
        chest[0] = Some(InventorySlot::new(BlockId::COBBLESTONE, 50));

        assert!(quick_transfer_slot(&mut inv, &mut chest, 0));
        assert_eq!(chest[0].as_ref().unwrap().count, 64);
        assert_eq!(chest[1].as_ref().unwrap().count, 6);
        assert!(inv[0].is_none());

        let mut map = BTreeMap::new();
        map.insert(chest_pos_key("overworld", 1, 20, 3), chest);
        let wire = serialize_chests(&map);
        let decoded = deserialize_chests(&wire);
        assert_eq!(decoded.len(), 1);
        assert_eq!(decoded["overworld:1,20,3"][0].as_ref().unwrap().count, 64);
    }
}
