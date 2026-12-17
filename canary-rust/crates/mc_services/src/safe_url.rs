//! Pure Rust port of `src/utils/safeUrl.ts` — URL sanitizer, control-character
//! stripper, and recursive prototype-pollution JSON key inspector.

use std::collections::BTreeMap;

const DANGEROUS_KEYS: [&str; 3] = ["__proto__", "constructor", "prototype"];

/// Lightweight pure-Rust JSON value for dependency-free structural inspection.
#[derive(Debug, Clone, PartialEq)]
pub enum JsonValue {
    Null,
    Bool(bool),
    Number(f64),
    String(String),
    Array(Vec<JsonValue>),
    Object(BTreeMap<String, JsonValue>),
}

/// Strips ASCII control characters from untrusted text while preserving
/// normal printable Unicode characters (including Cyrillic and emojis).
#[must_use]
pub fn strip_control_chars(raw: &str, preserve_newlines: bool) -> String {
    raw.chars()
        .filter(|&c| {
            let code = c as u32;
            if code == 0x7F {
                return false;
            }
            if code <= 0x1F {
                return preserve_newlines && (code == 0x09 || code == 0x0A || code == 0x0D);
            }
            true
        })
        .collect()
}

/// Returns true if the string contains any ASCII control character (`0x00..=0x1F` or `0x7F`).
#[inline]
#[must_use]
pub fn has_control_chars(s: &str) -> bool {
    s.bytes().any(|b| b <= 0x1F || b == 0x7F)
}

/// Parsed URL components for strict `http:` / `https:` validation.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedHttpUrl {
    pub protocol: String,
    pub host: String,
    pub hostname: String,
    pub port: Option<u16>,
    pub path_and_query: String,
}

impl ParsedHttpUrl {
    #[must_use]
    pub fn origin(&self) -> String {
        format!("{}//{}", self.protocol, self.host)
    }

    #[must_use]
    pub fn to_url_string(&self) -> String {
        format!("{}//{}{}", self.protocol, self.host, self.path_and_query)
    }
}

/// Strict parser for `http://` and `https://` URLs with rejection of embedded credentials.
#[must_use]
pub fn parse_http_url(raw: &str) -> Option<ParsedHttpUrl> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 || has_control_chars(trimmed) {
        return None;
    }

    let (protocol, rest) = if let Some(r) = trimmed.strip_prefix("https://") {
        ("https:".to_string(), r)
    } else if let Some(r) = trimmed.strip_prefix("http://") {
        ("http:".to_string(), r)
    } else {
        // Case-insensitive scheme check
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("https://") {
            ("https:".to_string(), &trimmed[8..])
        } else if lower.starts_with("http://") {
            ("http:".to_string(), &trimmed[7..])
        } else {
            return None;
        }
    };

    let authority_end = rest
        .find(['/', '?', '#'])
        .unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    let tail = &rest[authority_end..];

    if authority.is_empty() {
        return None;
    }

    // Reject embedded credentials (e.g. https://user:pass@evil.example)
    if authority.contains('@') {
        return None;
    }

    // Reject whitespace or backslashes in authority
    if authority.chars().any(|c| c.is_whitespace() || c == '\\') {
        return None;
    }

    let (hostname_raw, port) = if authority.starts_with('[') {
        let close = authority.find(']')?;
        let host_part = &authority[..=close];
        let after = &authority[close + 1..];
        let port = if let Some(p) = after.strip_prefix(':') {
            Some(p.parse::<u16>().ok()?)
        } else if after.is_empty() {
            None
        } else {
            return None;
        };
        (host_part, port)
    } else if let Some((h, p)) = authority.rsplit_once(':') {
        let port = p.parse::<u16>().ok()?;
        (h, Some(port))
    } else {
        (authority, None)
    };

    if hostname_raw.is_empty() {
        return None;
    }

    let hostname = hostname_raw.to_ascii_lowercase();
    let is_default_port =
        (protocol == "https:" && port == Some(443)) || (protocol == "http:" && port == Some(80));
    let host = match port {
        Some(p) if !is_default_port => format!("{hostname}:{p}"),
        _ => hostname.clone(),
    };

    let path_and_query = if tail.is_empty() {
        "/".to_string()
    } else if tail.starts_with('/') {
        tail.to_string()
    } else {
        format!("/{tail}")
    };

    Some(ParsedHttpUrl {
        protocol,
        host,
        hostname,
        port,
        path_and_query,
    })
}

/// Validates and sanitizes an external URL before rendering or opening.
/// Strictly allows only `http:` and `https:` protocols, rejects embedded credentials
/// or control characters, and optionally restricts hostnames to an allowlist of suffixes.
#[must_use]
pub fn sanitize_external_url(raw: &str, allowed_host_suffixes: Option<&[&str]>) -> Option<String> {
    let parsed = parse_http_url(raw)?;

    if let Some(suffixes) = allowed_host_suffixes
        && !suffixes.is_empty()
    {
        let matched = suffixes.iter().any(|suffix| {
            let clean = suffix.trim_start_matches('.').to_ascii_lowercase();
            parsed.hostname == clean || parsed.hostname.ends_with(&format!(".{clean}"))
        });
        if !matched {
            return None;
        }
    }

    Some(parsed.to_url_string())
}

/// Recursively checks a `JsonValue` tree for prototype-pollution keys
/// (`__proto__`, `constructor`, `prototype`) and excessive nesting depth.
#[must_use]
pub fn has_dangerous_object_keys(value: &JsonValue, max_depth: usize) -> bool {
    fn walk(node: &JsonValue, depth: usize, max_depth: usize) -> bool {
        if depth > max_depth {
            return true;
        }
        match node {
            JsonValue::Array(items) => items.iter().any(|item| walk(item, depth + 1, max_depth)),
            JsonValue::Object(map) => map.iter().any(|(k, v)| {
                DANGEROUS_KEYS.contains(&k.as_str()) || walk(v, depth + 1, max_depth)
            }),
            _ => false,
        }
    }
    walk(value, 0, max_depth)
}

/// Fast raw JSON text scanner that detects prototype-pollution object keys or
/// nesting depth exceeding `max_depth` without external crates.
#[must_use]
pub fn json_text_has_dangerous_keys_or_depth(json: &str, max_depth: usize) -> bool {
    let bytes = json.as_bytes();
    let mut i = 0usize;
    let mut depth = 0usize;
    let mut in_string = false;
    let mut string_start = 0usize;
    let mut escaped = false;

    while i < bytes.len() {
        let b = bytes[i];
        if in_string {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_string = false;
                let content = &json[string_start..i];
                // Check if this string is followed by ':' (making it an object key)
                let mut j = i + 1;
                while j < bytes.len() && bytes[j].is_ascii_whitespace() {
                    j += 1;
                }
                if j < bytes.len() && bytes[j] == b':' && DANGEROUS_KEYS.contains(&content) {
                    return true;
                }
            }
        } else {
            match b {
                b'"' => {
                    in_string = true;
                    string_start = i + 1;
                }
                b'{' | b'[' => {
                    depth += 1;
                    if depth > max_depth {
                        return true;
                    }
                }
                b'}' | b']' => {
                    depth = depth.saturating_sub(1);
                }
                _ => {}
            }
        }
        i += 1;
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_control_chars_preserving_unicode() {
        assert_eq!(strip_control_chars("Привет\x00\x07\nМир", false), "ПриветМир");
        assert_eq!(strip_control_chars("Привет\x00\nМир", true), "Привет\nМир");
    }

    #[test]
    fn sanitizes_urls_and_blocks_dangerous_schemes() {
        assert_eq!(
            sanitize_external_url("https://docs.google.com/spreadsheets/d/123", Some(&["google.com"])),
            Some("https://docs.google.com/spreadsheets/d/123".to_string())
        );
        assert_eq!(sanitize_external_url("javascript:alert(1)", None), None);
        assert_eq!(sanitize_external_url("https://user:pass@evil.example/", None), None);
        assert_eq!(
            sanitize_external_url("https://evil.example/", Some(&["google.com"])),
            None
        );
    }

    #[test]
    fn detects_prototype_pollution_keys_and_depth() {
        let mut inner = BTreeMap::new();
        inner.insert("__proto__".to_string(), JsonValue::Bool(true));
        let root = JsonValue::Object(inner);
        assert!(has_dangerous_object_keys(&root, 12));
        assert!(json_text_has_dangerous_keys_or_depth(r#"{"a":{"constructor":1}}"#, 12));
        assert!(!json_text_has_dangerous_keys_or_depth(r#"{"seed":"42","player":{"x":0}}"#, 12));
    }
}
