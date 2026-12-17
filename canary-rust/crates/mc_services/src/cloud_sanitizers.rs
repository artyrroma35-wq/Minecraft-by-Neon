//! Pure Rust port of `src/services/cloudSanitizers.ts` — defensive payload
//! sanitizers synchronized verbatim with `firebase-blueprint.json` & `firestore.rules`.

use crate::safe_url::strip_control_chars;

/// Sanitizes a multiplayer cloud room code (`[A-Z0-9_-]`, max 24 chars, min 2 -> `"SURVIVAL-1"`).
#[must_use]
pub fn sanitize_cloud_room_code(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .to_ascii_uppercase()
        .chars()
        .filter(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || *c == '_' || *c == '-')
        .take(24)
        .collect();
    if cleaned.len() >= 2 {
        cleaned
    } else {
        "SURVIVAL-1".to_string()
    }
}

/// Sanitizes a world seed string (`[A-Za-z0-9_ -]`, max 48 chars, fallback `"MINECRAFT-42"`).
#[must_use]
pub fn sanitize_cloud_seed(raw: &str) -> String {
    let filtered: String = raw
        .trim()
        .chars()
        .filter(|c| {
            c.is_ascii_alphanumeric() || *c == '_' || *c == '-' || *c == ' '
        })
        .take(48)
        .collect();
    let cleaned = filtered.trim();
    if !cleaned.is_empty() {
        cleaned.to_string()
    } else {
        "MINECRAFT-42".to_string()
    }
}

/// Sanitizes a cloud player display name (strips control chars, max 24 chars, fallback `"Стив"`).
#[must_use]
pub fn sanitize_cloud_name(raw: &str) -> String {
    let stripped = strip_control_chars(raw, false);
    let cleaned: String = stripped.trim().chars().take(24).collect();
    if !cleaned.is_empty() {
        cleaned
    } else {
        "Стив".to_string()
    }
}

/// Sanitizes a cloud chat message (strips control chars, max 240 chars).
#[must_use]
pub fn sanitize_cloud_chat_text(raw: &str) -> String {
    let stripped = strip_control_chars(raw, false);
    stripped.trim().chars().take(240).collect()
}

/// Formats a Firestore block override document ID (`{dimension}_{x}_{y}_{z}`).
#[must_use]
pub fn format_block_doc_id(dimension: &str, x: f64, y: f64, z: f64) -> String {
    format!("{}_{}_{}_{}", dimension, x.trunc() as i64, y.trunc() as i64, z.trunc() as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizers_match_firestore_rules() {
        assert_eq!(sanitize_cloud_room_code("  my room!@# 99 "), "MYROOM99");
        assert_eq!(sanitize_cloud_room_code("a"), "SURVIVAL-1");
        assert_eq!(sanitize_cloud_seed("  hello_world! "), "hello_world");
        assert_eq!(sanitize_cloud_seed("!!!"), "MINECRAFT-42");
        assert_eq!(sanitize_cloud_name("\x00\x07  "), "Стив");
        assert_eq!(sanitize_cloud_name("Алекс"), "Алекс");
        assert_eq!(format_block_doc_id("overworld", 12.9, -4.7, 0.1), "overworld_12_-4_0");
    }
}
