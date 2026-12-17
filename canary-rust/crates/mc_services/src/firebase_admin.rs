//! Pure Rust port of `src/lib/firebase-admin.ts` — Firebase Admin SDK bootstrap
//! configuration parser & singleton initialization guard.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FirebaseAdminConfig {
    pub project_id: String,
}

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct FirebaseAdminRuntime {
    initialized: bool,
    config: Option<FirebaseAdminConfig>,
}

impl FirebaseAdminRuntime {
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Initializes the Firebase Admin app singleton once (idempotent like `if (!getApps().length)`).
    pub fn init_once(&mut self, project_id: impl Into<String>) -> bool {
        if self.initialized {
            return false;
        }
        let pid = project_id.into();
        if pid.trim().is_empty() {
            return false;
        }
        self.config = Some(FirebaseAdminConfig { project_id: pid });
        self.initialized = true;
        true
    }

    #[must_use]
    pub fn is_initialized(&self) -> bool {
        self.initialized
    }

    #[must_use]
    pub fn project_id(&self) -> Option<&str> {
        self.config.as_ref().map(|c| c.project_id.as_str())
    }
}

/// Extracts `"projectId"` from a `firebase-applet-config.json` string without external deps.
#[must_use]
pub fn extract_project_id_from_config_json(json: &str) -> Option<String> {
    let key_idx = json.find("\"projectId\"")?;
    let after_key = &json[key_idx + "\"projectId\"".len()..];
    let colon_idx = after_key.find(':')?;
    let after_colon = after_key[colon_idx + 1..].trim_start();
    let rest = after_colon.strip_prefix('"')?;
    let end_quote = rest.find('"')?;
    let val = rest[..end_quote].trim();
    if val.is_empty() {
        None
    } else {
        Some(val.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_project_id_and_initializes_once() {
        let json = r#"{"apiKey":"abc","projectId":"my-mc-proj-123"}"#;
        let pid = extract_project_id_from_config_json(json).expect("projectId");
        assert_eq!(pid, "my-mc-proj-123");

        let mut rt = FirebaseAdminRuntime::new();
        assert!(rt.init_once(pid));
        assert!(!rt.init_once("other-proj"));
        assert_eq!(rt.project_id(), Some("my-mc-proj-123"));
    }
}
