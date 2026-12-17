//! Pure Rust port of `src/middleware/compression.ts` — HTTP `Accept-Encoding`
//! negotiation (Brotli preferred over Gzip), MIME compressibility checks, and
//! threshold decision engine (`>= 1024` bytes).

pub const MIN_COMPRESS_BYTES: usize = 1024;
pub const BROTLI_QUALITY: u32 = 4;
pub const GZIP_LEVEL: u32 = 6;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum SupportedEncoding {
    Br,
    Gzip,
    Identity,
}

impl SupportedEncoding {
    #[must_use]
    pub const fn as_header_value(self) -> &'static str {
        match self {
            Self::Br => "br",
            Self::Gzip => "gzip",
            Self::Identity => "identity",
        }
    }
}

/// Checks whether a `Content-Type` header represents a compressible payload.
#[must_use]
pub fn is_compressible_content_type(content_type: Option<&str>) -> bool {
    let Some(ct) = content_type else {
        return false;
    };
    let lower = ct.trim().to_ascii_lowercase();
    lower.starts_with("text/")
        || lower.starts_with("application/javascript")
        || lower.starts_with("application/x-javascript")
        || lower.starts_with("application/json")
        || lower.starts_with("application/xml")
        || lower.starts_with("application/wasm")
        || lower.starts_with("application/manifest+json")
        || lower.starts_with("image/svg+xml")
}

/// Selects the best supported compression encoding from an HTTP `Accept-Encoding` header.
/// Prefers Brotli (`br`) when `q_br >= q_gzip`, falling back to `gzip`.
#[must_use]
pub fn select_response_encoding(
    accept_encoding_header: Option<&str>,
    content_type: Option<&str>,
) -> SupportedEncoding {
    if !is_compressible_content_type(content_type) {
        return SupportedEncoding::Identity;
    }
    let Some(raw) = accept_encoding_header.filter(|s| !s.is_empty()) else {
        return SupportedEncoding::Identity;
    };

    let mut br_q: f64 = 0.0;
    let mut gzip_q: f64 = 0.0;

    for part in raw.split(',') {
        let mut segments = part.trim().split(';');
        let Some(enc_raw) = segments.next() else {
            continue;
        };
        let enc = enc_raw.trim().to_ascii_lowercase();
        if enc != "br" && enc != "gzip" {
            continue;
        }
        let mut q: f64 = 1.0;
        for param in segments {
            let p = param.trim().to_ascii_lowercase();
            if let Some(val_str) = p.strip_prefix("q=")
                && let Ok(parsed) = val_str.parse::<f64>()
                && parsed.is_finite()
            {
                q = parsed;
            }
        }
        if enc == "br" {
            br_q = br_q.max(q);
        } else {
            gzip_q = gzip_q.max(q);
        }
    }

    if br_q > 0.0 && br_q >= gzip_q {
        SupportedEncoding::Br
    } else if gzip_q > 0.0 {
        SupportedEncoding::Gzip
    } else if br_q > 0.0 {
        SupportedEncoding::Br
    } else {
        SupportedEncoding::Identity
    }
}

/// Full eligibility check matching Express `compressionMiddleware` decision rules.
#[must_use]
pub fn decide_response_encoding(
    method: &str,
    has_range_header: bool,
    status_code: u16,
    already_encoded: bool,
    total_bytes: usize,
    accept_encoding: Option<&str>,
    content_type: Option<&str>,
) -> SupportedEncoding {
    if method.eq_ignore_ascii_case("HEAD")
        || has_range_header
        || already_encoded
        || status_code < 200
        || status_code == 204
        || status_code == 304
        || total_bytes < MIN_COMPRESS_BYTES
    {
        return SupportedEncoding::Identity;
    }
    select_response_encoding(accept_encoding, content_type)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn negotiates_brotli_and_gzip_by_q_values() {
        assert_eq!(
            select_response_encoding(Some("gzip, deflate, br"), Some("application/json; charset=utf-8")),
            SupportedEncoding::Br
        );
        assert_eq!(
            select_response_encoding(Some("br;q=0.5, gzip;q=1.0"), Some("text/html")),
            SupportedEncoding::Gzip
        );
        assert_eq!(
            select_response_encoding(Some("br, gzip"), Some("image/png")),
            SupportedEncoding::Identity
        );
        assert_eq!(
            decide_response_encoding("GET", false, 200, false, 512, Some("br"), Some("text/plain")),
            SupportedEncoding::Identity
        );
    }
}
