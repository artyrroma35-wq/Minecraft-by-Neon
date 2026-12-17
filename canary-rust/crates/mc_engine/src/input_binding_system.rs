//! Pure Rust keyboard, mouse, wheel, touch, and pointer-lock input state machine
//! emitting high-level gameplay actions (decoupled from browser DOM events).
//! Ported 1:1 from `src/engine/systems/inputBindingSystem.ts`.

use std::collections::HashSet;
use std::f64::consts::FRAC_PI_2;

use mc_gameplay::block_id::BlockId;
use mc_simulation::gameplay_polish::{
    DoubleTapState, register_forward_tap, release_forward_key,
};
use mc_telemetry::player_settings::{PlayerSettings, ZoomMode, compute_mouse_look_step};

pub const HOTBAR_SIZE: usize = 9;

#[must_use]
pub fn is_escape_closable_state(state: &str) -> bool {
    matches!(
        state,
        "inventory"
            | "furnace"
            | "chest"
            | "enchant"
            | "trade"
            | "anvil"
            | "beacon"
            | "smithing"
            | "worldmap"
            | "advancements"
            | "multiplayer"
            | "gdrive"
            | "gsheets"
            | "gmail"
            | "gmaps"
            | "workspace"
    )
}

#[must_use]
pub fn is_key_e_toggle_state(state: &str) -> bool {
    matches!(
        state,
        "playing"
            | "inventory"
            | "furnace"
            | "chest"
            | "enchant"
            | "trade"
            | "anvil"
            | "beacon"
            | "smithing"
            | "worldmap"
            | "advancements"
            | "multiplayer"
    )
}

#[derive(Debug, Clone, PartialEq)]
pub enum InputAction {
    StartGame,
    PauseGame,
    ResumeGame,
    SetChatOpen(bool),
    OpenInventory,
    OpenWorldMap,
    OpenAdvancements,
    ToggleCameraView,
    CycleWeather,
    ToggleMute,
    SelectHotbarSlot(usize),
    SwapOffhand,
    TriggerRightUse,
    DropActiveItem,
    ToggleShaderPack,
    PickTargetBlock,
    UndoLastBuild,
    BeginHorseJumpCharge,
    ReleaseHorseJump,
    ToggleCreativeFlight,
    JumpPressed,
    StartBowCharge,
    ReleaseBowShot(f64),
    AttackOrBreakMinecart,
    ResetMining,
    LookDelta { yaw_delta: f64, pitch_delta: f64 },
}

#[derive(Debug, Clone, Default)]
pub struct InputBindingSystem {
    pub keys: HashSet<String>,
    pub pointer_locked: bool,
    pub drag_looking: bool,
    pub pointer_lock_grace_moves: u8,
    pub last_pointer: [f64; 2],
    pub look_touch_id: Option<i64>,
    pub last_touch: [f64; 2],
    pub double_tap_sprint: DoubleTapState,
    pub last_space_tap_ms: f64,
    pub bow_charging: bool,
    pub bow_charge: f64,
}

impl InputBindingSystem {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    pub fn clear_pointer_and_touch(&mut self) {
        self.drag_looking = false;
        self.look_touch_id = None;
    }

    pub fn on_window_blur(&mut self) {
        self.keys.clear();
        self.double_tap_sprint = DoubleTapState::default();
        self.drag_looking = false;
        self.bow_charging = false;
        self.bow_charge = 0.0;
    }

    pub fn on_pointer_lock_change(&mut self, locked: bool) {
        if locked && !self.pointer_locked {
            self.pointer_lock_grace_moves = 2;
        }
        self.pointer_locked = locked;
    }

    #[allow(clippy::too_many_arguments)]
    pub fn handle_key_down(
        &mut self,
        code: &str,
        repeat: bool,
        ctrl_or_meta: bool,
        now_ms: f64,
        app_state: &str,
        chat_open: bool,
        is_creative: bool,
        riding_horse: bool,
    ) -> Vec<InputAction> {
        let mut actions = Vec::new();
        if app_state == "title" {
            if code == "Enter" || code == "Space" {
                actions.push(InputAction::StartGame);
            }
            return actions;
        }
        if code == "Escape" {
            if chat_open {
                actions.push(InputAction::SetChatOpen(false));
            } else if is_escape_closable_state(app_state) || app_state == "paused" {
                actions.push(InputAction::ResumeGame);
            } else if app_state == "playing" {
                actions.push(InputAction::PauseGame);
            }
            return actions;
        }
        if chat_open {
            return actions;
        }
        if code == "KeyP" && (app_state == "playing" || app_state == "paused") {
            actions.push(if app_state == "playing" {
                InputAction::PauseGame
            } else {
                InputAction::ResumeGame
            });
            return actions;
        }
        if code == "KeyE" && is_key_e_toggle_state(app_state) {
            actions.push(InputAction::OpenInventory);
            return actions;
        }
        if code == "KeyM" && (app_state == "playing" || app_state == "worldmap") {
            actions.push(InputAction::OpenWorldMap);
            return actions;
        }
        if code == "KeyL" && (app_state == "playing" || app_state == "advancements") {
            actions.push(InputAction::OpenAdvancements);
            return actions;
        }
        if (code == "KeyT" || code == "Slash") && app_state == "playing" {
            actions.push(InputAction::SetChatOpen(true));
            return actions;
        }
        if code == "F5" && app_state == "playing" {
            actions.push(InputAction::ToggleCameraView);
            return actions;
        }
        if code == "KeyV" && app_state == "playing" && !repeat {
            actions.push(InputAction::CycleWeather);
            return actions;
        }
        if code == "KeyN" {
            actions.push(InputAction::ToggleMute);
            return actions;
        }
        if app_state != "playing" {
            return actions;
        }

        if let Some(rest) = code.strip_prefix("Digit")
            && let Ok(num) = rest.parse::<usize>()
            && (1..=HOTBAR_SIZE).contains(&num)
        {
            actions.push(InputAction::SelectHotbarSlot(num - 1));
        }

        if !repeat {
            match code {
                "KeyF" => actions.push(InputAction::SwapOffhand),
                "KeyG" => actions.push(InputAction::TriggerRightUse),
                "KeyQ" => actions.push(InputAction::DropActiveItem),
                "KeyO" => actions.push(InputAction::ToggleShaderPack),
                "KeyX" => actions.push(InputAction::PickTargetBlock),
                "KeyZ" if ctrl_or_meta => actions.push(InputAction::UndoLastBuild),
                "Space" => {
                    if riding_horse {
                        actions.push(InputAction::BeginHorseJumpCharge);
                    } else if is_creative
                        && self.last_space_tap_ms > 0.0
                        && (now_ms - self.last_space_tap_ms) < 280.0
                    {
                        self.last_space_tap_ms = 0.0;
                        actions.push(InputAction::ToggleCreativeFlight);
                    } else {
                        self.last_space_tap_ms = now_ms;
                        actions.push(InputAction::JumpPressed);
                    }
                }
                "KeyW" => {
                    self.double_tap_sprint =
                        register_forward_tap(self.double_tap_sprint, now_ms.max(0.0) as u64, 280);
                }
                _ => {}
            }
        }
        self.keys.insert(code.to_string());
        actions
    }

    pub fn handle_key_up(
        &mut self,
        code: &str,
        riding_horse: bool,
        horse_jump_charging: bool,
    ) -> Vec<InputAction> {
        let mut actions = Vec::new();
        if code == "KeyW" {
            self.double_tap_sprint = release_forward_key(self.double_tap_sprint);
        }
        if code == "Space" && horse_jump_charging && riding_horse {
            actions.push(InputAction::ReleaseHorseJump);
        }
        self.keys.remove(code);
        actions
    }

    pub fn handle_mouse_button(
        &mut self,
        button: u8,
        pressed: bool,
        app_state: &str,
        held_item: Option<BlockId>,
        has_target: bool,
    ) -> Vec<InputAction> {
        let mut actions = Vec::new();
        if pressed {
            if app_state != "playing" {
                return actions;
            }
            match button {
                0 => {
                    actions.push(InputAction::AttackOrBreakMinecart);
                    if !self.pointer_locked {
                        self.drag_looking = true;
                    }
                }
                2 => {
                    if held_item == Some(BlockId::BOW) {
                        self.bow_charging = true;
                        self.bow_charge = 0.15;
                        actions.push(InputAction::StartBowCharge);
                    } else if held_item != Some(BlockId::SPYGLASS) {
                        actions.push(InputAction::TriggerRightUse);
                    }
                }
                1 if has_target => actions.push(InputAction::PickTargetBlock),
                _ => {}
            }
        } else {
            match button {
                0 => {
                    self.drag_looking = false;
                    actions.push(InputAction::ResetMining);
                }
                2 => {
                    if self.bow_charging && app_state == "playing" && held_item == Some(BlockId::BOW)
                    {
                        actions.push(InputAction::ReleaseBowShot(self.bow_charge.max(0.25)));
                    }
                    self.bow_charging = false;
                    self.bow_charge = 0.0;
                }
                _ => {}
            }
        }
        actions
    }

    #[must_use]
    pub fn apply_mouse_move(
        &mut self,
        movement_x: f64,
        movement_y: f64,
        settings: &PlayerSettings,
        zoom_mode: ZoomMode,
        yaw: &mut f64,
        pitch: &mut f64,
    ) -> bool {
        let step = compute_mouse_look_step(*settings, zoom_mode);
        let (dx, dy, mult) = if self.pointer_locked {
            if self.pointer_lock_grace_moves > 0 {
                self.pointer_lock_grace_moves -= 1;
                return false;
            }
            if movement_x.abs() > 180.0 || movement_y.abs() > 180.0 {
                return false;
            }
            (movement_x, movement_y, 1.0)
        } else if self.drag_looking {
            (movement_x, movement_y, 1.4)
        } else {
            return false;
        };
        *yaw -= dx * step.yaw_rad_per_px * mult;
        *pitch = (*pitch - dy * step.pitch_rad_per_px * mult)
            .clamp(-FRAC_PI_2 + 0.03, FRAC_PI_2 - 0.03);
        true
    }

    #[must_use]
    pub const fn wheel_next_slot(current_slot: usize, delta_y: f64) -> usize {
        if delta_y > 0.0 {
            (current_slot + 1) % HOTBAR_SIZE
        } else {
            (current_slot + HOTBAR_SIZE - 1) % HOTBAR_SIZE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handles_creative_double_space_and_wheel_wrap() {
        let mut sys = InputBindingSystem::new();
        let a1 = sys.handle_key_down("Space", false, false, 100.0, "playing", false, true, false);
        assert_eq!(a1, vec![InputAction::JumpPressed]);
        let a2 = sys.handle_key_down("Space", false, false, 250.0, "playing", false, true, false);
        assert_eq!(a2, vec![InputAction::ToggleCreativeFlight]);
        assert_eq!(InputBindingSystem::wheel_next_slot(0, -10.0), 8);
        assert_eq!(InputBindingSystem::wheel_next_slot(8, 10.0), 0);
    }
}
