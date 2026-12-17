//! `mc_telemetry` — Pure Rust performance metering, frame-time sparkline analytics,
//! adaptive performance governor, typed mesh & spatial-hash primitives, Photo Mode,
//! HUD preferences, debug HUD & slash-command autocomplete, player settings,
//! complete Russian localization, Command Palette, and explorer stats.

#![forbid(unsafe_code)]

pub mod command_palette;
pub mod debug_hud;
pub mod hud_prefs;
pub mod i18n;
pub mod perf_optimizer;
pub mod perf_sparkline;
pub mod photo_mode;
pub mod player_settings;
pub mod render_perf;
pub mod world_stats;
