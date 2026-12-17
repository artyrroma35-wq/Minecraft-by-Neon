//! Pure Rust ViewModel port of `src/components/TradeModal.tsx` — villager trade
//! list projection with Hero of the Village (-35%) discount and affordability state.

use mc_gameplay::block_id::{item_name_ru, BlockId, InventorySlot};
use mc_gameplay::trading::{can_execute_trade, VillagerTradeOffer, VILLAGER_TRADES};

use crate::furnace_modal::count_item_in_inventory;

/// Applies the Hero of the Village 35% trade discount (always at least 1 item).
#[must_use]
pub fn apply_hero_discount(cost_count: u32, hero_of_village: bool) -> u32 {
    if !hero_of_village || cost_count <= 1 {
        return cost_count;
    }
    ((cost_count as f64) * 0.65).round().max(1.0) as u32
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TradeRowView {
    pub offer: VillagerTradeOffer,
    pub original_cost: u32,
    pub effective_cost: u32,
    pub have_cost: u32,
    pub affordable: bool,
    pub reward_label_ru: String,
    pub cost_label_ru: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TradeModalView {
    pub emerald_count: u32,
    pub creative: bool,
    pub hero_of_village: bool,
    pub rows: Vec<TradeRowView>,
}

#[must_use]
pub fn build_trade_modal_view(
    inventory: &[Option<InventorySlot>],
    creative: bool,
    hero_of_village: bool,
) -> TradeModalView {
    let emerald_count = count_item_in_inventory(inventory, BlockId::EMERALD);
    let rows = VILLAGER_TRADES
        .iter()
        .map(|&offer| {
            let effective_cost = apply_hero_discount(offer.cost_count, hero_of_village);
            let mut effective_offer = offer;
            effective_offer.cost_count = effective_cost;
            let affordable = creative || can_execute_trade(inventory, &effective_offer);
            let have_cost = count_item_in_inventory(inventory, offer.cost_id);
            TradeRowView {
                offer: effective_offer,
                original_cost: offer.cost_count,
                effective_cost,
                have_cost,
                affordable,
                reward_label_ru: format!("{}× {}", offer.reward_count, item_name_ru(offer.reward_id)),
                cost_label_ru: item_name_ru(offer.cost_id),
            }
        })
        .collect();

    TradeModalView {
        emerald_count,
        creative,
        hero_of_village,
        rows,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn applies_hero_discount_and_computes_affordability() {
        assert_eq!(apply_hero_discount(10, true), 7);
        assert_eq!(apply_hero_discount(1, true), 1);
        let inv = vec![Some(InventorySlot::new(BlockId::EMERALD, 32))];
        let view = build_trade_modal_view(&inv, false, true);
        assert_eq!(view.emerald_count, 32);
        assert!(view.rows.iter().any(|r| r.affordable));
    }
}
