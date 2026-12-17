//! Pure Rust ViewModel port of `src/components/NeoJournalModal.tsx`.

use mc_simulation::neo_quests::{evaluate_neo_journal, NeoJournalInput, NeoRankSummary};

pub const NEO_RANK_COLORS: [&str; 5] = ["#c6c6c6", "#84bd68", "#e6c24a", "#9fc5d6", "#d6b478"];

#[derive(Debug, Clone)]
pub struct NeoJournalModalView {
    pub summary: NeoRankSummary,
    pub rank_color: &'static str,
    pub distance_meters_floor: u64,
    pub combo_best_streak: u32,
    pub biomes_visited_count: u32,
    pub structures_built: u32,
}

#[must_use]
pub fn build_neo_journal_modal_view(input: &NeoJournalInput) -> NeoJournalModalView {
    let summary = evaluate_neo_journal(input);
    let rank_color = NEO_RANK_COLORS
        .get(summary.tier_index as usize)
        .copied()
        .unwrap_or("#e6c24a");
    NeoJournalModalView {
        summary,
        rank_color,
        distance_meters_floor: input.distance_meters.max(0.0).floor() as u64,
        combo_best_streak: input.best_combo_streak,
        biomes_visited_count: input.biomes_visited_count,
        structures_built: input.structures_built,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evaluates_journal_rank_color_and_challenges() {
        let view = build_neo_journal_modal_view(&NeoJournalInput {
            blocks_mined: 200,
            blocks_placed: 150,
            mobs_defeated: 12,
            distance_meters: 520.9,
            biomes_visited_count: 4,
            structures_built: 2,
            best_combo_streak: 5,
            advancements_unlocked: 6,
        });
        assert!(!view.summary.challenges.is_empty());
        assert_eq!(view.distance_meters_floor, 520);
        assert!(NEO_RANK_COLORS.contains(&view.rank_color));
    }
}
