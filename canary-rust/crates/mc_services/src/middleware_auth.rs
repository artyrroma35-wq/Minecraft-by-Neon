//! Pure Rust port of `src/middleware/auth.ts` — Bearer token extraction,
//! length/whitespace validation, and Firebase ID token claim verification gate.

pub const MAX_BEARER_TOKEN_LEN: usize = 8192;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedAuthUser {
    pub uid: String,
    pub email: Option<String>,
    pub name: Option<String>,
    pub email_verified: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AuthRejection {
    MissingToken,
    InvalidTokenFormat,
    InvalidTokenClaims,
    InvalidToken { code: String },
}

impl AuthRejection {
    #[must_use]
    pub const fn status_code(&self) -> u16 {
        401
    }

    #[must_use]
    pub const fn error_message(&self) -> &'static str {
        match self {
            Self::MissingToken => "Unauthorized: Missing token",
            Self::InvalidTokenFormat => "Unauthorized: Invalid token format",
            Self::InvalidTokenClaims => "Unauthorized: Invalid token claims",
            Self::InvalidToken { .. } => "Unauthorized: Invalid token",
        }
    }
}

/// Trait implemented by Firebase Admin token verifiers or deterministic test stubs.
pub trait IdTokenVerifier {
    fn verify_id_token(&self, token: &str) -> Result<DecodedAuthUser, String>;
}

/// Extracts and validates the Bearer token syntax from an `Authorization` header.
pub fn extract_bearer_token(auth_header: Option<&str>) -> Result<&str, AuthRejection> {
    let header = auth_header.ok_or(AuthRejection::MissingToken)?;
    let rest = header
        .strip_prefix("Bearer ")
        .ok_or(AuthRejection::MissingToken)?;
    let token = rest.trim();
    if token.is_empty()
        || token.len() > MAX_BEARER_TOKEN_LEN
        || token.chars().any(char::is_whitespace)
    {
        return Err(AuthRejection::InvalidTokenFormat);
    }
    Ok(token)
}

/// Full pure-Rust equivalent of `requireAuth`: extracts Bearer token, verifies via
/// `verifier`, and checks that `uid` is non-empty.
pub fn authenticate_request<V: IdTokenVerifier>(
    auth_header: Option<&str>,
    verifier: &V,
) -> Result<DecodedAuthUser, AuthRejection> {
    let token = extract_bearer_token(auth_header)?;
    let decoded = verifier.verify_id_token(token).map_err(|code| {
        let clean = if code.is_empty() {
            "auth/invalid-token".to_string()
        } else {
            code
        };
        AuthRejection::InvalidToken { code: clean }
    })?;
    if decoded.uid.is_empty() {
        return Err(AuthRejection::InvalidTokenClaims);
    }
    Ok(decoded)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct StubVerifier;
    impl IdTokenVerifier for StubVerifier {
        fn verify_id_token(&self, token: &str) -> Result<DecodedAuthUser, String> {
            if token == "good.jwt.token" {
                Ok(DecodedAuthUser {
                    uid: "uid-1".to_string(),
                    email: Some("steve@example.com".to_string()),
                    name: Some("Steve".to_string()),
                    email_verified: true,
                })
            } else {
                Err("auth/id-token-expired".to_string())
            }
        }
    }

    #[test]
    fn enforces_bearer_format_and_verification() {
        let v = StubVerifier;
        assert_eq!(authenticate_request(None, &v), Err(AuthRejection::MissingToken));
        assert_eq!(
            authenticate_request(Some("Bearer bad token"), &v),
            Err(AuthRejection::InvalidTokenFormat)
        );
        let user = authenticate_request(Some("Bearer good.jwt.token"), &v).expect("authed");
        assert_eq!(user.uid, "uid-1");
    }
}
