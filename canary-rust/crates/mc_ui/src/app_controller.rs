//! Pure Rust root application state machine (React-free replacement for `src/App.tsx`, 1,671 lines).
//!
//! Coordinates all 20+ screens and modals, modal exclusivity, pointer-lock transitions,
//! global hotkey dispatch (`Esc`, `E`, `F3`, `M`, `T`, `/`, `K`, `P`, `1..9`), and toast queue.

use std::collections::VecDeque;

use crate::google_maps_modal::GoogleMapsModalState;
use crate::google_workspace_modal::GoogleWorkspaceModalState;
use crate::inventory_modal::InventoryModalState;
use crate::pause_modal::PauseModalState;

/// Top-level application phase.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AppPhase {
    TitleScreen,
    InWorld,
    GameOver,
}

/// All 20+ modal overlays coordinated by the root controller (mutually exclusive).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ActiveModal {
    None,
    Pause,
    Inventory,
    CraftingTable,
    Furnace,
    Chest,
    Enchanting,
    Anvil,
    Smithing,
    Beacon,
    Trading,
    Advancements,
    WorldMap,
    Worlds,
    Multiplayer,
    GoogleMaps,
    GoogleWorkspace,
    Controls,
    NeoJournal,
    CommandPalette,
    Chat,
    PhotoMode,
}

/// Global keyboard hotkey input normalized for the Rust root state machine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AppHotkey {
    Escape,
    KeyE,
    KeyM,
    KeyT,
    Slash,
    KeyK,
    KeyP,
    KeyJ,
    KeyL,
    F3,
    Digit(u8), // 1..=9
}

/// Side effect requested by the App state machine for the native window / engine runner.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AppEffect {
    SetPointerLocked(bool),
    SelectHotbarSlot(usize),
    StartWorld { seed: u32, creative: bool },
    SaveWorld,
    ReturnToTitle,
    ToggleDebugOverlay(bool),
}

/// Complete React-free Rust root application controller.
#[derive(Debug, Clone)]
pub struct AppController {
    pub phase: AppPhase,
    pub modal: ActiveModal,
    pub pointer_locked: bool,
    pub debug_f3_open: bool,
    pub selected_hotbar: usize,
    pub pause: PauseModalState,
    pub inventory: InventoryModalState,
    pub maps: GoogleMapsModalState,
    pub workspace: GoogleWorkspaceModalState,
    pub toasts: VecDeque<String>,
}

impl Default for AppController {
    fn default() -> Self {
        Self {
            phase: AppPhase::TitleScreen,
            modal: ActiveModal::None,
            pointer_locked: false,
            debug_f3_open: false,
            selected_hotbar: 0,
            pause: PauseModalState::default(),
            inventory: InventoryModalState::new(vec![], false),
            maps: GoogleMapsModalState::default(),
            workspace: GoogleWorkspaceModalState::default(),
            toasts: VecDeque::with_capacity(8),
        }
    }
}

impl AppController {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn push_toast(&mut self, msg: impl Into<String>) {
        if self.toasts.len() >= 8 {
            self.toasts.pop_front();
        }
        self.toasts.push_back(msg.into());
    }

    pub fn enter_world(&mut self, seed: u32, creative: bool) -> Vec<AppEffect> {
        self.phase = AppPhase::InWorld;
        self.modal = ActiveModal::None;
        self.pointer_locked = true;
        vec![
            AppEffect::StartWorld { seed, creative },
            AppEffect::SetPointerLocked(true),
        ]
    }

    pub fn open_modal(&mut self, modal: ActiveModal) -> Vec<AppEffect> {
        if self.phase != AppPhase::InWorld && modal != ActiveModal::Worlds && modal != ActiveModal::GoogleMaps {
            return vec![];
        }
        self.modal = modal;
        let lock = modal == ActiveModal::None;
        self.pointer_locked = lock;
        vec![AppEffect::SetPointerLocked(lock)]
    }

    pub fn close_modal(&mut self) -> Vec<AppEffect> {
        if self.modal == ActiveModal::Inventory || self.modal == ActiveModal::CraftingTable {
            self.inventory.return_temp_items();
        }
        self.modal = ActiveModal::None;
        let lock = self.phase == AppPhase::InWorld;
        self.pointer_locked = lock;
        vec![AppEffect::SetPointerLocked(lock)]
    }

    pub fn trigger_game_over(&mut self) -> Vec<AppEffect> {
        self.phase = AppPhase::GameOver;
        self.modal = ActiveModal::None;
        self.pointer_locked = false;
        vec![AppEffect::SetPointerLocked(false)]
    }

    pub fn return_to_title(&mut self) -> Vec<AppEffect> {
        self.phase = AppPhase::TitleScreen;
        self.modal = ActiveModal::None;
        self.pointer_locked = false;
        vec![
            AppEffect::SetPointerLocked(false),
            AppEffect::ReturnToTitle,
        ]
    }

    /// Dispatches a global hotkey according to the active phase and modal state.
    pub fn handle_hotkey(&mut self, key: AppHotkey) -> Vec<AppEffect> {
        if self.phase != AppPhase::InWorld {
            if key == AppHotkey::Escape && self.modal != ActiveModal::None {
                return self.close_modal();
            }
            return vec![];
        }

        match key {
            AppHotkey::Escape => {
                if self.modal != ActiveModal::None {
                    self.close_modal()
                } else {
                    self.open_modal(ActiveModal::Pause)
                }
            }
            AppHotkey::F3 => {
                self.debug_f3_open = !self.debug_f3_open;
                vec![AppEffect::ToggleDebugOverlay(self.debug_f3_open)]
            }
            AppHotkey::KeyE => {
                if matches!(self.modal, ActiveModal::Inventory | ActiveModal::CraftingTable) {
                    self.close_modal()
                } else if self.modal == ActiveModal::None {
                    self.open_modal(ActiveModal::Inventory)
                } else {
                    vec![]
                }
            }
            AppHotkey::KeyM if self.modal == ActiveModal::None => self.open_modal(ActiveModal::WorldMap),
            AppHotkey::KeyM if self.modal == ActiveModal::WorldMap => self.close_modal(),
            AppHotkey::KeyT | AppHotkey::Slash if self.modal == ActiveModal::None => {
                self.open_modal(ActiveModal::Chat)
            }
            AppHotkey::KeyK if self.modal == ActiveModal::None => {
                self.open_modal(ActiveModal::CommandPalette)
            }
            AppHotkey::KeyP if self.modal == ActiveModal::None => {
                self.open_modal(ActiveModal::PhotoMode)
            }
            AppHotkey::KeyJ if self.modal == ActiveModal::None => {
                self.open_modal(ActiveModal::NeoJournal)
            }
            AppHotkey::KeyL if self.modal == ActiveModal::None => {
                self.open_modal(ActiveModal::Advancements)
            }
            AppHotkey::Digit(d) if (1..=9).contains(&d) && self.modal == ActiveModal::None => {
                self.selected_hotbar = (d - 1) as usize;
                vec![AppEffect::SelectHotbarSlot(self.selected_hotbar)]
            }
            _ => vec![],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_controller_routes_hotkeys_modals_and_pointer_lock() {
        let mut app = AppController::new();
        assert_eq!(app.phase, AppPhase::TitleScreen);

        let start = app.enter_world(1337, false);
        assert!(start.contains(&AppEffect::SetPointerLocked(true)));
        assert!(app.pointer_locked);

        let inv = app.handle_hotkey(AppHotkey::KeyE);
        assert_eq!(app.modal, ActiveModal::Inventory);
        assert_eq!(inv, vec![AppEffect::SetPointerLocked(false)]);

        let closed = app.handle_hotkey(AppHotkey::Escape);
        assert_eq!(app.modal, ActiveModal::None);
        assert_eq!(closed, vec![AppEffect::SetPointerLocked(true)]);

        let paused = app.handle_hotkey(AppHotkey::Escape);
        assert_eq!(app.modal, ActiveModal::Pause);
        assert_eq!(paused, vec![AppEffect::SetPointerLocked(false)]);

        let f3 = app.handle_hotkey(AppHotkey::F3);
        assert_eq!(f3, vec![AppEffect::ToggleDebugOverlay(true)]);
    }
}
