//! Pure Rust ViewModel port of `src/components/CommandPaletteModal.tsx`.

use mc_telemetry::command_palette::{
    filter_palette_actions, CommandPaletteAction, PaletteCategoryId,
};

#[derive(Debug, Clone)]
pub struct CommandPaletteModalState {
    pub query: String,
    pub category: PaletteCategoryId,
    pub active_idx: usize,
    pub undo_depth: usize,
}

impl CommandPaletteModalState {
    #[must_use]
    pub fn new(undo_depth: usize) -> Self {
        Self {
            query: String::new(),
            category: PaletteCategoryId::All,
            active_idx: 0,
            undo_depth,
        }
    }

    pub fn set_query(&mut self, query: String) {
        self.query = query;
        self.active_idx = 0;
    }

    pub fn set_category(&mut self, category: PaletteCategoryId) {
        self.category = category;
        self.active_idx = 0;
    }

    #[must_use]
    pub fn filtered_actions(&self) -> Vec<&'static CommandPaletteAction> {
        filter_palette_actions(&self.query, self.category)
    }

    #[must_use]
    pub fn safe_active_idx(&self, len: usize) -> usize {
        if len == 0 {
            0
        } else {
            self.active_idx.min(len - 1)
        }
    }

    pub fn move_down(&mut self) {
        let len = self.filtered_actions().len();
        if len > 0 {
            self.active_idx = (self.safe_active_idx(len) + 1) % len;
        }
    }

    pub fn move_up(&mut self) {
        let len = self.filtered_actions().len();
        if len > 0 {
            let cur = self.safe_active_idx(len);
            self.active_idx = (cur + len - 1) % len;
        }
    }

    #[must_use]
    pub fn selected_action(&self) -> Option<&'static CommandPaletteAction> {
        let actions = self.filtered_actions();
        actions.get(self.safe_active_idx(actions.len())).copied()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cycles_palette_selection_and_filters() {
        let mut pal = CommandPaletteModalState::new(3);
        let initial = pal.filtered_actions().len();
        assert!(initial > 0);
        pal.move_down();
        assert_eq!(pal.active_idx, 1.min(initial - 1));
        pal.move_up();
        assert_eq!(pal.active_idx, 0);
        assert!(pal.selected_action().is_some());
    }
}
