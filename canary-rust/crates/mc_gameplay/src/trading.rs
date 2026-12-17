//! Pure Rust villager trading catalog and transaction executor.
//! Ported 1:1 from `src/game/trading.ts`.

use crate::block_id::{BlockId, InventorySlot, item_max_stack};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum TradeCategory {
    Sell,
    Gear,
    Rare,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VillagerTradeOffer {
    pub id: &'static str,
    pub category: TradeCategory,
    pub cost_id: BlockId,
    pub cost_count: u32,
    pub reward_id: BlockId,
    pub reward_count: u32,
    pub title: &'static str,
}

pub const VILLAGER_TRADES: &[VillagerTradeOffer] = &[
    VillagerTradeOffer { id: "sell_wheat", category: TradeCategory::Sell, cost_id: BlockId::WHEAT, cost_count: 8, reward_id: BlockId::EMERALD, reward_count: 1, title: "Фермер: Пшеница -> Изумруд" },
    VillagerTradeOffer { id: "sell_coal", category: TradeCategory::Sell, cost_id: BlockId::COAL, cost_count: 12, reward_id: BlockId::EMERALD, reward_count: 1, title: "Шахтёр: Уголь -> Изумруд" },
    VillagerTradeOffer { id: "sell_iron", category: TradeCategory::Sell, cost_id: BlockId::IRON_INGOT, cost_count: 4, reward_id: BlockId::EMERALD, reward_count: 1, title: "Кузнец: Железо -> Изумруд" },
    VillagerTradeOffer { id: "sell_fish", category: TradeCategory::Sell, cost_id: BlockId::RAW_FISH, cost_count: 6, reward_id: BlockId::EMERALD, reward_count: 1, title: "Рыбак: Рыба -> Изумруд" },
    VillagerTradeOffer { id: "sell_leather", category: TradeCategory::Sell, cost_id: BlockId::LEATHER, cost_count: 6, reward_id: BlockId::EMERALD, reward_count: 1, title: "Кожевник: Кожа -> Изумруд" },
    VillagerTradeOffer { id: "buy_bread", category: TradeCategory::Gear, cost_id: BlockId::EMERALD, cost_count: 1, reward_id: BlockId::BREAD, reward_count: 6, title: "Пекарь: Хлеб ×6" },
    VillagerTradeOffer { id: "buy_arrows", category: TradeCategory::Gear, cost_id: BlockId::EMERALD, cost_count: 1, reward_id: BlockId::ARROW, reward_count: 12, title: "Лучник: Стрелы ×12" },
    VillagerTradeOffer { id: "buy_iron_pick", category: TradeCategory::Gear, cost_id: BlockId::EMERALD, cost_count: 3, reward_id: BlockId::IRON_PICKAXE, reward_count: 1, title: "Кузнец: Железная кирка" },
    VillagerTradeOffer { id: "buy_diamond_sword", category: TradeCategory::Gear, cost_id: BlockId::EMERALD, cost_count: 8, reward_id: BlockId::DIAMOND_SWORD, reward_count: 1, title: "Оружейник: Алмазный меч" },
    VillagerTradeOffer { id: "buy_diamond_chest", category: TradeCategory::Gear, cost_id: BlockId::EMERALD, cost_count: 10, reward_id: BlockId::DIAMOND_CHESTPLATE, reward_count: 1, title: "Бронник: Алмазный нагрудник" },
    VillagerTradeOffer { id: "buy_shield", category: TradeCategory::Gear, cost_id: BlockId::EMERALD, cost_count: 2, reward_id: BlockId::SHIELD, reward_count: 1, title: "Бронник: Щит" },
    VillagerTradeOffer { id: "buy_golden_apple", category: TradeCategory::Rare, cost_id: BlockId::EMERALD, cost_count: 4, reward_id: BlockId::GOLDEN_APPLE, reward_count: 1, title: "Клирик: Золотое яблоко" },
    VillagerTradeOffer { id: "buy_ender_pearl", category: TradeCategory::Rare, cost_id: BlockId::EMERALD, cost_count: 5, reward_id: BlockId::ENDER_PEARL, reward_count: 2, title: "Клирик: Жемчуг Края ×2" },
    VillagerTradeOffer { id: "buy_saddle", category: TradeCategory::Rare, cost_id: BlockId::EMERALD, cost_count: 6, reward_id: BlockId::SADDLE, reward_count: 1, title: "Конюх: Седло" },
    VillagerTradeOffer { id: "buy_lantern", category: TradeCategory::Rare, cost_id: BlockId::EMERALD, cost_count: 1, reward_id: BlockId::LANTERN, reward_count: 4, title: "Ремесленник: Фонарь ×4" },
    VillagerTradeOffer { id: "buy_firework", category: TradeCategory::Rare, cost_id: BlockId::EMERALD, cost_count: 2, reward_id: BlockId::FIREWORK_ROCKET, reward_count: 8, title: "Пиротехник: Фейерверки ×8" },
    VillagerTradeOffer { id: "buy_eye_of_ender", category: TradeCategory::Rare, cost_id: BlockId::EMERALD, cost_count: 7, reward_id: BlockId::EYE_OF_ENDER, reward_count: 1, title: "Картограф: Око Края" },
];

#[must_use]
pub fn count_item_in_slots(slots: &[Option<InventorySlot>], id: BlockId) -> u32 {
    slots
        .iter()
        .flatten()
        .filter(|s| s.id == id)
        .map(|s| s.count)
        .sum()
}

#[must_use]
pub fn can_execute_trade(slots: &[Option<InventorySlot>], offer: &VillagerTradeOffer) -> bool {
    count_item_in_slots(slots, offer.cost_id) >= offer.cost_count
}

/// Executes a trade atomically on a cloned inventory, returning `None` if funds or space are insufficient.
#[must_use]
pub fn execute_trade(
    slots: &[Option<InventorySlot>],
    offer: &VillagerTradeOffer,
) -> Option<Vec<Option<InventorySlot>>> {
    if !can_execute_trade(slots, offer) {
        return None;
    }
    let mut next: Vec<Option<InventorySlot>> = slots.to_vec();
    let mut to_remove = offer.cost_count;
    for slot in &mut next {
        if to_remove == 0 {
            break;
        }
        if let Some(item) = slot
            && item.id == offer.cost_id
        {
            let take = item.count.min(to_remove);
            item.count -= take;
            to_remove -= take;
            if item.count == 0 {
                *slot = None;
            }
        }
    }

    let max_stack = item_max_stack(offer.reward_id);
    let mut to_add = offer.reward_count;
    for slot in &mut next {
        if to_add == 0 {
            break;
        }
        if let Some(item) = slot
            && item.id == offer.reward_id
            && item.meta.is_none()
            && item.count < max_stack
        {
            let put = (max_stack - item.count).min(to_add);
            item.count += put;
            to_add -= put;
        }
    }
    for slot in &mut next {
        if to_add == 0 {
            break;
        }
        if slot.is_none() {
            let put = max_stack.min(to_add);
            *slot = Some(InventorySlot::new(offer.reward_id, put));
            to_add -= put;
        }
    }

    if to_add > 0 {
        return None;
    }
    Some(next)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn executes_valid_emerald_trade() {
        let mut inv = vec![None; 9];
        inv[0] = Some(InventorySlot::new(BlockId::WHEAT, 10));
        let offer = &VILLAGER_TRADES[0];
        let after = execute_trade(&inv, offer).expect("trade succeeds");
        assert_eq!(count_item_in_slots(&after, BlockId::WHEAT), 2);
        assert_eq!(count_item_in_slots(&after, BlockId::EMERALD), 1);
    }
}
