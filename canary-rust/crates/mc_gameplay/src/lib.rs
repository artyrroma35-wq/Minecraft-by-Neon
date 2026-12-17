//! `mc_gameplay` — Complete pure Rust gameplay rules, equipment, crafting/anvil/trading,
//! enchanting, combat, mob AI/loot/animation, farming, rails, beacons, and container storage.
//!
//! Ported 1:1 from 19 modules in `src/game/`:
//! `difficulty`, `gamerules`, `statusEffects`, `beacon`, `neoCombat`, `mobAi`, `farming`, `rails`,
//! `armor`, `enchanting`, `anvil`, `trading`, `blockSupport`, `blockInspector`, `chestStorage`,
//! `inventorySort`, `kits`, `mobLoot`, `mobAnimation`.

#![forbid(unsafe_code)]

pub mod anvil;
pub mod armor;
pub mod beacon;
pub mod block_id;
pub mod block_inspector;
pub mod block_support;
pub mod blocks_registry;
pub mod builder_tools;
pub mod chest_storage;
pub mod crafting;
pub mod difficulty;
pub mod enchanting;
pub mod farming;
pub mod gamerules;
pub mod inventory_sort;
pub mod kits;
pub mod mob_ai;
pub mod mob_animation;
pub mod mob_loot;
pub mod neo_combat;
pub mod rails;
pub mod status_effects;
pub mod trading;
