//! Pure Rust ViewModel port of `src/components/ItemIcon.tsx` — durability bar
//! ratio/color computation, enchantment glint flags, and stack count display.

use mc_gameplay::block_id::{item_max_durability, item_name_ru, BlockId};

#[derive(Debug, Clone, PartialEq)]
pub struct ItemIconView {
    pub id: BlockId,
    pub alt_label: &'static str,
    pub size_px: u16,
    pub show_durability_bar: bool,
    pub durability_pct: u8,
    pub durability_color: &'static str,
    pub enchanted: bool,
    pub count_label: Option<String>,
}

#[must_use]
pub fn build_item_icon_view(
    id: BlockId,
    count: u32,
    size_px: u16,
    show_count: bool,
    durability: Option<u32>,
    enchanted: bool,
) -> ItemIconView {
    let max_dur = item_max_durability(id);
    let show_durability_bar = matches!(durability, Some(d) if max_dur > 0 && d < max_dur);
    let dur_ratio = if show_durability_bar {
        let d = durability.unwrap_or(max_dur);
        (d as f64 / max_dur as f64).clamp(0.0, 1.0)
    } else {
        1.0
    };
    let durability_color = if dur_ratio > 0.55 {
        "#4ade80"
    } else if dur_ratio > 0.25 {
        "#facc15"
    } else {
        "#ef4444"
    };
    let durability_pct = ((dur_ratio * 100.0).round() as u8).max(4);
    let count_label = if show_count && count > 1 {
        Some(count.to_string())
    } else {
        None
    };

    ItemIconView {
        id,
        alt_label: item_name_ru(id),
        size_px,
        show_durability_bar,
        durability_pct,
        durability_color,
        enchanted,
        count_label,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_durability_color_thresholds_and_count_badge() {
        let damaged = build_item_icon_view(BlockId::IRON_PICKAXE, 1, 32, true, Some(20), true);
        assert!(damaged.show_durability_bar);
        assert_eq!(damaged.durability_color, "#ef4444");
        assert!(damaged.enchanted);
        assert_eq!(damaged.count_label, None);

        let stack = build_item_icon_view(BlockId::COBBLESTONE, 32, 28, true, None, false);
        assert!(!stack.show_durability_bar);
        assert_eq!(stack.count_label.as_deref(), Some("32"));
    }
}
