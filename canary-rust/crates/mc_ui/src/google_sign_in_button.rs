//! Pure Rust ViewModel port of `src/components/GoogleSignInButton.tsx` — Material
//! Sign-In with Google branding spec and loading state presentation.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GoogleSignInButtonProps {
    pub label: String,
    pub loading: bool,
    pub test_id: Option<String>,
}

impl Default for GoogleSignInButtonProps {
    fn default() -> Self {
        Self {
            label: "Войти через Google".to_string(),
            loading: false,
            test_id: None,
        }
    }
}

impl GoogleSignInButtonProps {
    #[must_use]
    pub fn display_text(&self) -> &str {
        if self.loading {
            "Открываем окно Google..."
        } else {
            &self.label
        }
    }

    #[must_use]
    pub const fn is_disabled(&self) -> bool {
        self.loading
    }
}

/// Official 4-color Google G brand palette (red, blue, yellow, green).
pub const GOOGLE_G_BRAND_COLORS: [&str; 4] = ["#EA4335", "#4285F4", "#FBBC05", "#34A853"];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn switches_label_while_loading() {
        let mut btn = GoogleSignInButtonProps::default();
        assert_eq!(btn.display_text(), "Войти через Google");
        assert!(!btn.is_disabled());
        btn.loading = true;
        assert_eq!(btn.display_text(), "Открываем окно Google...");
        assert!(btn.is_disabled());
    }
}
