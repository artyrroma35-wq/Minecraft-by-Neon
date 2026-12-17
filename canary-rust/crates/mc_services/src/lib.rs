//! `mc_services` — Pure Rust backend, cloud saves validation & sanitization,
//! Google Workspace API client specifications (Drive, Gmail, Sheets, Maps, OAuth scopes),
//! HTTP security/auth/compression middleware policies, PostgreSQL schema & repository models,
//! Firebase client/admin bootstrap configs, safe URL sanitizer, and native entry bootstrap.
//!
//! Ported 1:1 from all 20 non-excluded files in `src/services/`, `src/middleware/`,
//! `src/db/`, `src/utils/`, `src/lib/`, `src/firebase.ts`, and `src/main.tsx`.

#![forbid(unsafe_code)]

pub mod cloud_sanitizers;
pub mod cloud_saves_api;
pub mod cloud_saves_validation;
pub mod db_drizzle_config;
pub mod db_index;
pub mod db_schema;
pub mod db_users;
pub mod db_worlds;
pub mod firebase;
pub mod firebase_admin;
pub mod gmail;
pub mod google_drive;
pub mod google_maps_helpers;
pub mod google_service_scopes;
pub mod google_sheets;
pub mod google_workspace;
pub mod main_entry;
pub mod middleware_auth;
pub mod middleware_compression;
pub mod middleware_security;
pub mod safe_url;
pub mod server_core;
