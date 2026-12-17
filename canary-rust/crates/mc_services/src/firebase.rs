//! Pure Rust port of `src/firebase.ts` — strictly in-memory per-service OAuth
//! access token vault, Firestore error telemetry formatter, and sign-in state machine.

use std::collections::HashMap;

use crate::google_service_scopes::GoogleServiceId;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OperationType {
    Create,
    Update,
    Delete,
    List,
    Get,
    Write,
}

impl OperationType {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::Update => "update",
            Self::Delete => "delete",
            Self::List => "list",
            Self::Get => "get",
            Self::Write => "write",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AuthProviderInfo {
    pub provider_id: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct FirestoreAuthInfo {
    pub user_id: Option<String>,
    pub email: Option<String>,
    pub email_verified: Option<bool>,
    pub is_anonymous: Option<bool>,
    pub tenant_id: Option<String>,
    pub provider_info: Vec<AuthProviderInfo>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FirestoreErrorInfo {
    pub error: String,
    pub operation_type: OperationType,
    pub path: Option<String>,
    pub auth_info: FirestoreAuthInfo,
}

impl FirestoreErrorInfo {
    #[must_use]
    pub fn format_diagnostic(&self) -> String {
        format!(
            "Firestore Error [{}] path={} uid={} error={}",
            self.operation_type.as_str(),
            self.path.as_deref().unwrap_or("<none>"),
            self.auth_info.user_id.as_deref().unwrap_or("<anon>"),
            self.error
        )
    }
}

/// Strictly in-memory per-service OAuth access token vault (never persisted to disk).
#[derive(Debug, Default, Clone)]
pub struct ServiceTokenVault {
    tokens: HashMap<GoogleServiceId, String>,
    is_signing_in: bool,
    revision: u64,
}

impl ServiceTokenVault {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    #[must_use]
    pub fn get_service_access_token(&self, service: GoogleServiceId) -> Option<&str> {
        self.tokens.get(&service).map(String::as_str)
    }

    pub fn set_service_access_token(&mut self, service: GoogleServiceId, token: String) {
        self.tokens.insert(service, token);
        self.revision += 1;
    }

    pub fn clear_service_access_token(&mut self, service: GoogleServiceId) -> bool {
        if self.tokens.remove(&service).is_some() {
            self.revision += 1;
            true
        } else {
            false
        }
    }

    pub fn clear_all_service_access_tokens(&mut self) -> bool {
        if !self.tokens.is_empty() {
            self.tokens.clear();
            self.revision += 1;
            true
        } else {
            false
        }
    }

    pub fn begin_sign_in(&mut self) {
        self.is_signing_in = true;
    }

    pub fn end_sign_in(&mut self) {
        self.is_signing_in = false;
    }

    /// Mirrors `onAuthStateChanged`: clears all cached OAuth tokens on sign-out
    /// unless a sign-in popup flow is currently in progress.
    pub fn on_auth_state_changed(&mut self, signed_in: bool) -> bool {
        if !signed_in && !self.is_signing_in {
            self.clear_all_service_access_tokens()
        } else {
            false
        }
    }

    #[must_use]
    pub fn revision(&self) -> u64 {
        self.revision
    }
}

/// Pure-Rust re-exports matching `src/firebase.ts`.
pub use crate::cloud_sanitizers::{
    format_block_doc_id, sanitize_cloud_chat_text, sanitize_cloud_name, sanitize_cloud_room_code,
    sanitize_cloud_seed,
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vault_clears_tokens_on_logout_unless_signing_in() {
        let mut vault = ServiceTokenVault::new();
        vault.set_service_access_token(GoogleServiceId::Drive, "tok_drive".to_string());
        assert_eq!(vault.get_service_access_token(GoogleServiceId::Drive), Some("tok_drive"));

        vault.begin_sign_in();
        assert!(!vault.on_auth_state_changed(false));
        assert!(vault.get_service_access_token(GoogleServiceId::Drive).is_some());

        vault.end_sign_in();
        assert!(vault.on_auth_state_changed(false));
        assert_eq!(vault.get_service_access_token(GoogleServiceId::Drive), None);
    }
}
