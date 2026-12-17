//! `mc_ui` — Pure Rust UI ViewModels, modal state machines, HUD projections,
//! interactive reducers, and layout specifications ported 1:1 from all 28
//! non-excluded `src/components/*.tsx` files.

#![forbid(unsafe_code)]

pub mod advancements_modal;
pub mod anvil_modal;
pub mod app_controller;
pub mod beacon_modal;
pub mod chat_console;
pub mod chest_modal;
pub mod command_palette_modal;
pub mod compass_hud;
pub mod controls_modal;
pub mod debug_overlay;
pub mod enchant_modal;
pub mod error_boundary;
pub mod furnace_modal;
pub mod game_hud;
pub mod game_over_modal;
pub mod geo_explorer_modal;
pub mod gmail_modal;
pub mod google_drive_modal;
pub mod google_maps_modal;
pub mod google_sign_in_button;
pub mod google_workspace_modal;
pub mod inventory_modal;
pub mod item_icon;
pub mod minimap;
pub mod mobile_controls;
pub mod multiplayer_modal;
pub mod neo_journal_modal;
pub mod pause_modal;
pub mod photo_mode_overlay;
pub mod smithing_modal;
pub mod title_screen;
pub mod trade_modal;
pub mod world_map_modal;
pub mod worlds_modal;
