//! Pure Rust ViewModel port of `src/components/ChatConsole.tsx`.

use mc_telemetry::debug_hud::{
    get_chat_autocomplete_suggestions, navigate_command_history, ChatCommandSuggestion,
    HistoryDirection,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct QuickCommandSpec {
    pub label: &'static str,
    pub cmd: &'static str,
}

pub const QUICK_COMMANDS: [QuickCommandSpec; 9] = [
    QuickCommandSpec { label: "/help", cmd: "/help" },
    QuickCommandSpec { label: "Пагода", cmd: "/build pagoda" },
    QuickCommandSpec { label: "Обсерватория", cmd: "/build observatory" },
    QuickCommandSpec { label: "Пирамида", cmd: "/pyramid sandstone 7" },
    QuickCommandSpec { label: "Замок", cmd: "/build castle" },
    QuickCommandSpec { label: "/undo", cmd: "/undo" },
    QuickCommandSpec { label: "Тёплый свет", cmd: "/grade golden" },
    QuickCommandSpec { label: "Шейдеры", cmd: "/shader vibrant" },
    QuickCommandSpec { label: "Сводка мира", cmd: "/worldinfo" },
];

#[derive(Debug, Clone, Default)]
pub struct ChatConsoleState {
    pub open: bool,
    pub text: String,
    pub history: Vec<String>,
    pub history_cursor: i32,
    pub draft: String,
}

impl ChatConsoleState {
    #[must_use]
    pub fn new() -> Self {
        Self {
            open: false,
            text: String::new(),
            history: Vec::new(),
            history_cursor: -1,
            draft: String::new(),
        }
    }

    pub fn set_open(&mut self, open: bool) {
        self.open = open;
        if open {
            self.history_cursor = -1;
        }
    }

    pub fn set_text(&mut self, value: String) {
        self.draft = value.clone();
        self.text = value;
        self.history_cursor = -1;
    }

    #[must_use]
    pub fn suggestions(&self) -> Vec<&'static ChatCommandSuggestion> {
        if self.open {
            get_chat_autocomplete_suggestions(&self.text, 5)
        } else {
            Vec::new()
        }
    }

    /// Submits the current chat input, records history (up to 40 entries), and closes console.
    pub fn submit(&mut self) -> Option<String> {
        let trimmed = self.text.trim().to_string();
        self.open = false;
        if trimmed.is_empty() {
            return None;
        }
        if self.history.last().map(String::as_str) != Some(trimmed.as_str()) {
            self.history.push(trimmed.clone());
            if self.history.len() > 40 {
                let drop_count = self.history.len() - 40;
                self.history.drain(0..drop_count);
            }
        }
        self.text.clear();
        self.draft.clear();
        self.history_cursor = -1;
        Some(trimmed)
    }

    pub fn apply_suggestion(&mut self, command: &str) {
        let needs_arg = matches!(
            command,
            "/tp"
                | "/give"
                | "/time"
                | "/weather"
                | "/gamemode"
                | "/difficulty"
                | "/gamerule"
                | "/effect"
                | "/build"
                | "/fill"
                | "/sphere"
                | "/pyramid"
                | "/shader"
                | "/grade"
                | "/kit"
                | "/xp"
                | "/summon"
                | "/dim"
                | "/waypoint"
        );
        self.text = if needs_arg {
            format!("{command} ")
        } else {
            command.to_string()
        };
        self.history_cursor = -1;
    }

    pub fn navigate_history(&mut self, direction: HistoryDirection) {
        if self.history_cursor == -1 && matches!(direction, HistoryDirection::Up) {
            self.draft = self.text.clone();
        }
        let next = navigate_command_history(&self.history, self.history_cursor, direction, &self.draft);
        self.history_cursor = next.cursor;
        self.text = next.value;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn submits_history_and_autocompletes() {
        let mut chat = ChatConsoleState::new();
        chat.set_open(true);
        chat.set_text("/bui".to_string());
        assert!(!chat.suggestions().is_empty());
        chat.apply_suggestion("/build");
        assert_eq!(chat.text, "/build ");
        chat.set_text("/build pagoda".to_string());
        assert_eq!(chat.submit().as_deref(), Some("/build pagoda"));
        chat.set_open(true);
        chat.navigate_history(HistoryDirection::Up);
        assert_eq!(chat.text, "/build pagoda");
    }
}
