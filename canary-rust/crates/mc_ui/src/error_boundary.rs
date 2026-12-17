//! Pure Rust ViewModel port of `src/components/ErrorBoundary.tsx` — crash
//! recovery state machine and Firestore JSON error translator.

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ErrorBoundaryState {
    pub has_error: bool,
    pub message: String,
}

fn extract_json_string_field(json: &str, key: &str) -> Option<String> {
    let needle = format!("\"{key}\"");
    let pos = json.find(&needle)?;
    let rest = &json[pos + needle.len()..];
    let colon = rest.find(':')?;
    let after = rest[colon + 1..].trim_start();
    let body = after.strip_prefix('"')?;
    let mut out = String::new();
    let mut escaped = false;
    for ch in body.chars() {
        if escaped {
            out.push(ch);
            escaped = false;
        } else if ch == '\\' {
            escaped = true;
        } else if ch == '"' {
            return Some(out);
        } else {
            out.push(ch);
        }
    }
    None
}

impl ErrorBoundaryState {
    /// Mirrors `ErrorBoundary.getDerivedStateFromError(error)`.
    #[must_use]
    pub fn from_error_message(raw_message: Option<&str>) -> Self {
        let base = raw_message
            .filter(|s| !s.is_empty())
            .unwrap_or("Неизвестная ошибка приложения");

        let message = if base.trim_start().starts_with('{')
            && let Some(err_str) = extract_json_string_field(base, "error")
        {
            if err_str.contains("Quota exceeded") {
                "Превышен дневной лимит бесплатной базы данных Firebase. Квота обновится завтра."
                    .to_string()
            } else {
                let op = extract_json_string_field(base, "operationType")
                    .unwrap_or_else(|| "firestore".to_string());
                format!("Ошибка облачной синхронизации ({op}): {err_str}")
            }
        } else {
            base.to_string()
        };

        Self {
            has_error: true,
            message,
        }
    }

    pub fn reset(&mut self) {
        self.has_error = false;
        self.message.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translates_firestore_quota_and_operation_errors() {
        let quota = ErrorBoundaryState::from_error_message(Some(
            r#"{"error":"Quota exceeded for today","operationType":"write"}"#,
        ));
        assert!(quota.has_error);
        assert!(quota.message.contains("дневной лимит"));

        let perm = ErrorBoundaryState::from_error_message(Some(
            r#"{"error":"Permission denied","operationType":"get"}"#,
        ));
        assert_eq!(perm.message, "Ошибка облачной синхронизации (get): Permission denied");
    }
}
