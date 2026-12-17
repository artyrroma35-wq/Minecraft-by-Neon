//! Pure Rust port of `src/services/gmail.ts` — RFC 4648 base64url, RFC 2047 UTF-8
//! MIME headers, RFC 2822 raw email builder, HTML-to-text extractor, Russian invite/report
//! email templates, and Gmail REST API request builders.

use crate::cloud_saves_api::HttpRequestSpec;
use crate::cloud_saves_validation::{GameMode, WorldDimension};
use mc_telemetry::i18n::{t_biome, t_dimension};

pub const GMAIL_API_BASE: &str = "https://gmail.googleapis.com/gmail/v1/users/me";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GmailMessageSummary {
    pub id: String,
    pub thread_id: String,
    pub subject: String,
    pub from: String,
    pub to: String,
    pub date: String,
    pub snippet: String,
    pub unread: bool,
    pub starred: bool,
    pub label_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GmailMessageDetail {
    pub summary: GmailMessageSummary,
    pub body_text: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GmailWaypointInfo {
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub dimension: WorldDimension,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GmailWorldContext {
    pub seed: String,
    pub mode: GameMode,
    pub dimension: WorldDimension,
    pub day_count: u32,
    pub biome: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub blocks_mined: u64,
    pub blocks_placed: u64,
    pub mobs_defeated: u64,
    pub xp_level: u32,
    pub advancements_unlocked: u32,
    pub advancements_total: u32,
    pub room_id: String,
    pub connected_multiplayer: bool,
    pub invite_url: String,
    pub waypoints: Vec<GmailWaypointInfo>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GmailError {
    Auth(String),
    Validation(String),
    Api { status: u16, message: String },
}

const B64_STD: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_URL: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

fn encode_base64_with(bytes: &[u8], alphabet: &[u8; 64], pad: bool) -> String {
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0];
        let b1 = if chunk.len() > 1 { chunk[1] } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] } else { 0 };
        let triple = ((b0 as u32) << 16) | ((b1 as u32) << 8) | (b2 as u32);
        out.push(alphabet[((triple >> 18) & 0x3F) as usize] as char);
        out.push(alphabet[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(alphabet[((triple >> 6) & 0x3F) as usize] as char);
        } else if pad {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(alphabet[(triple & 0x3F) as usize] as char);
        } else if pad {
            out.push('=');
        }
    }
    out
}

/// Encodes a UTF-8 string into RFC 4648 base64url (no padding).
#[must_use]
pub fn encode_base64url_utf8(input: &str) -> String {
    encode_base64_with(input.as_bytes(), B64_URL, false)
}

fn b64_val(b: u8) -> Option<u8> {
    match b {
        b'A'..=b'Z' => Some(b - b'A'),
        b'a'..=b'z' => Some(b - b'a' + 26),
        b'0'..=b'9' => Some(b - b'0' + 52),
        b'+' | b'-' => Some(62),
        b'/' | b'_' => Some(63),
        _ => None,
    }
}

/// Decodes a base64url (or standard base64) UTF-8 string returned by Gmail API payloads.
#[must_use]
pub fn decode_base64url_utf8(b64url: &str) -> String {
    let vals: Vec<u8> = b64url
        .bytes()
        .filter(|&b| b != b'=' && !b.is_ascii_whitespace())
        .filter_map(b64_val)
        .collect();
    let mut out = Vec::with_capacity((vals.len() * 3) / 4);
    for chunk in vals.chunks(4) {
        if chunk.len() < 2 {
            break;
        }
        out.push((chunk[0] << 2) | (chunk[1] >> 4));
        if chunk.len() > 2 {
            out.push((chunk[1] << 4) | (chunk[2] >> 2));
        }
        if chunk.len() > 3 {
            out.push((chunk[2] << 6) | chunk[3]);
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Strips CR/LF to prevent MIME header injection and RFC 2047 encodes non-ASCII headers.
#[must_use]
pub fn encode_mime_header_utf8(raw: &str) -> String {
    let mut cleaned = String::with_capacity(raw.len());
    let mut prev_nl = false;
    for ch in raw.chars() {
        if ch == '\r' || ch == '\n' {
            if !prev_nl {
                cleaned.push(' ');
                prev_nl = true;
            }
        } else {
            prev_nl = false;
            cleaned.push(ch);
        }
    }
    let clean = cleaned.trim();
    if clean.is_empty() {
        return String::new();
    }
    if clean.bytes().all(|b| (0x20..=0x7E).contains(&b)) {
        return clean.to_string();
    }
    format!("=?UTF-8?B?{}?=", encode_base64_with(clean.as_bytes(), B64_STD, true))
}

/// Validates a recipient email address against injection and basic RFC syntax.
#[must_use]
pub fn is_valid_email_address(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.len() < 5 || trimmed.len() > 254 {
        return false;
    }
    if trimmed.chars().any(char::is_whitespace) {
        return false;
    }
    let Some((local, domain)) = trimmed.split_once('@') else {
        return false;
    };
    if local.is_empty() || domain.contains('@') {
        return false;
    }
    let Some((host, tld)) = domain.rsplit_once('.') else {
        return false;
    };
    !host.is_empty() && tld.len() >= 2
}

/// Builds a base64url-encoded RFC 2822 MIME message ready for Gmail `messages/send` or `drafts`.
pub fn build_raw_mime_email(to: &str, subject: &str, body: &str) -> Result<String, GmailError> {
    let clean_to: String = to
        .chars()
        .filter(|&c| c != '\r' && c != '\n')
        .collect::<String>()
        .trim()
        .to_string();
    if !is_valid_email_address(&clean_to) {
        return Err(GmailError::Validation(
            "Введите корректный адрес электронной почты получателя.".to_string(),
        ));
    }
    let subj = if subject.is_empty() {
        "Сообщение из Minecraft"
    } else {
        subject
    };
    let encoded_subject = encode_mime_header_utf8(subj);
    let normalized_body = body.replace("\r\n", "\n").replace('\r', "\n");
    let mime = format!(
        "To: {clean_to}\r\nSubject: {encoded_subject}\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=\"UTF-8\"\r\nContent-Transfer-Encoding: 8bit\r\n\r\n{normalized_body}"
    );
    Ok(encode_base64url_utf8(&mime))
}

#[derive(Debug, Clone, Default)]
pub struct GmailPayloadPart {
    pub mime_type: Option<String>,
    pub body_data: Option<String>,
    pub parts: Vec<GmailPayloadPart>,
}

fn strip_html_to_text(html: &str) -> String {
    let mut s = html.to_string();
    // Remove <style>...</style> and <script>...</script>
    for tag in ["style", "script"] {
        let open = format!("<{tag}");
        let close = format!("</{tag}>");
        loop {
            let lower = s.to_ascii_lowercase();
            let Some(start) = lower.find(&open) else {
                break;
            };
            let end = lower[start..]
                .find(&close)
                .map(|rel| start + rel + close.len())
                .unwrap_or(s.len());
            s.replace_range(start..end, "");
        }
    }

    // Replace <br> and </p>
    let mut out = String::with_capacity(s.len());
    let chars: Vec<char> = s.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '<' {
            let mut j = i + 1;
            while j < chars.len() && chars[j] != '>' {
                j += 1;
            }
            let tag_inner: String = chars[i + 1..j.min(chars.len())].iter().collect();
            let lower = tag_inner.trim().to_ascii_lowercase();
            if lower.starts_with("br") {
                out.push('\n');
            } else if lower == "/p" {
                out.push_str("\n\n");
            } else {
                out.push(' ');
            }
            i = if j < chars.len() { j + 1 } else { chars.len() };
        } else {
            out.push(chars[i]);
            i += 1;
        }
    }

    out = out
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"");

    // Collapse trailing spaces before newlines and 3+ consecutive newlines
    let lines: Vec<&str> = out.lines().map(str::trim_end).collect();
    let joined = lines.join("\n");
    let mut collapsed = String::with_capacity(joined.len());
    let mut nl_run = 0usize;
    for ch in joined.chars() {
        if ch == '\n' {
            nl_run += 1;
            if nl_run <= 2 {
                collapsed.push('\n');
            }
        } else {
            nl_run = 0;
            collapsed.push(ch);
        }
    }
    collapsed.trim().to_string()
}

/// Safely extracts plain-text body from a Gmail message payload without raw HTML injection.
#[must_use]
pub fn extract_plain_text_body(payload: Option<&GmailPayloadPart>) -> String {
    let Some(root) = payload else {
        return String::new();
    };

    fn find_part(part: &GmailPayloadPart, target_mime: &str) -> Option<String> {
        if part.mime_type.as_deref() == Some(target_mime)
            && let Some(data) = part.body_data.as_deref()
        {
            return Some(decode_base64url_utf8(data));
        }
        for child in &part.parts {
            if let Some(found) = find_part(child, target_mime) {
                return Some(found);
            }
        }
        None
    }

    if let Some(plain) = find_part(root, "text/plain") {
        return plain.trim().to_string();
    }
    if let Some(html) = find_part(root, "text/html") {
        return strip_html_to_text(&html);
    }
    if let Some(data) = root.body_data.as_deref() {
        return decode_base64url_utf8(data).trim().to_string();
    }
    String::new()
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EmailTemplate {
    pub subject: String,
    pub body: String,
}

#[must_use]
pub fn build_coop_invite_email_template(ctx: &GmailWorldContext) -> EmailTemplate {
    let room_code = if ctx.room_id.is_empty() {
        "SURVIVAL-1"
    } else {
        ctx.room_id.as_str()
    };
    let subject = format!("Приглашение в Minecraft — комната {room_code}");
    let mode_ru = match ctx.mode {
        GameMode::Creative => "Творческий",
        GameMode::Survival => "Выживание",
    };
    let body = [
        "Привет! Заходи ко мне в кооперативный мир Minecraft.".to_string(),
        String::new(),
        format!("Комната: {room_code}"),
        format!("Сид мира: {}", ctx.seed),
        format!("Режим: {mode_ru}"),
        format!(
            "Измерение: {} · Биом: {}",
            t_dimension(ctx.dimension.as_str()),
            t_biome(&ctx.biome)
        ),
        format!(
            "Мои координаты: X {}, Y {}, Z {}",
            ctx.x.round() as i64,
            ctx.y.round() as i64,
            ctx.z.round() as i64
        ),
        String::new(),
        format!("Ссылка для быстрого входа: {}", ctx.invite_url),
    ]
    .join("\n");
    EmailTemplate { subject, body }
}

#[must_use]
pub fn build_world_report_email_template(ctx: &GmailWorldContext) -> EmailTemplate {
    let subject = format!("Отчёт о мире Minecraft — {} (День {})", ctx.seed, ctx.day_count);
    let mode_ru = match ctx.mode {
        GameMode::Creative => "Творческий",
        GameMode::Survival => "Выживание",
    };
    let mut lines = vec![
        format!("Журнал мира Minecraft ({})", ctx.seed),
        "====================================".to_string(),
        format!("Режим: {mode_ru}"),
        format!("День: {}", ctx.day_count),
        format!("Измерение: {}", t_dimension(ctx.dimension.as_str())),
        format!("Биом: {}", t_biome(&ctx.biome)),
        format!(
            "Координаты: X {}, Y {}, Z {}",
            ctx.x.round() as i64,
            ctx.y.round() as i64,
            ctx.z.round() as i64
        ),
        format!("Добыто блоков: {}", ctx.blocks_mined),
        format!("Поставлено блоков: {}", ctx.blocks_placed),
        format!("Побеждено мобов: {}", ctx.mobs_defeated),
        format!("Уровень XP: {}", ctx.xp_level),
        format!("Достижения: {}/{}", ctx.advancements_unlocked, ctx.advancements_total),
    ];
    if !ctx.waypoints.is_empty() {
        lines.push(String::new());
        lines.push("Сохранённые метки координат:".to_string());
        for wp in ctx.waypoints.iter().take(15) {
            lines.push(format!(
                "- {}: X {}, Y {}, Z {} ({})",
                wp.name,
                wp.x,
                wp.y,
                wp.z,
                t_dimension(wp.dimension.as_str())
            ));
        }
    }
    EmailTemplate {
        subject,
        body: lines.join("\n"),
    }
}

/// Classifies a non-2xx Gmail HTTP error into `GmailError::Auth` or `GmailError::Api`.
#[must_use]
pub fn classify_gmail_http_error(status: u16, detail: &str) -> GmailError {
    if status == 401 {
        return GmailError::Auth(
            "Сессия Gmail истекла или не выданы права. Войдите через Google снова.".to_string(),
        );
    }
    let lower = detail.to_ascii_lowercase();
    if status == 403
        && (lower.contains("insufficient")
            || lower.contains("scope")
            || lower.contains("permission")
            || lower.contains("not been used")
            || lower.contains("disabled"))
    {
        return GmailError::Auth(format!(
            "Нет разрешения на доступ к Gmail{detail}. Войдите через Google снова и подтвердите доступ."
        ));
    }
    GmailError::Api {
        status,
        message: format!("Ошибка Gmail ({status}){detail}"),
    }
}

/// Builds a Gmail `messages/send` HTTP request specification.
pub fn build_send_gmail_request(
    access_token: &str,
    to: &str,
    subject: &str,
    body: &str,
) -> Result<HttpRequestSpec, GmailError> {
    let raw = build_raw_mime_email(to, subject, body)?;
    Ok(HttpRequestSpec {
        method: "POST",
        url: format!("{GMAIL_API_BASE}/messages/send"),
        headers: vec![
            ("Authorization".to_string(), format!("Bearer {access_token}")),
            ("Content-Type".to_string(), "application/json; charset=UTF-8".to_string()),
        ],
        body: Some(format!("{{\"raw\":\"{raw}\"}}")),
    })
}

/// Builds a Gmail `drafts` creation HTTP request specification.
pub fn build_create_draft_request(
    access_token: &str,
    to: &str,
    subject: &str,
    body: &str,
) -> Result<HttpRequestSpec, GmailError> {
    let raw = build_raw_mime_email(to, subject, body)?;
    Ok(HttpRequestSpec {
        method: "POST",
        url: format!("{GMAIL_API_BASE}/drafts"),
        headers: vec![
            ("Authorization".to_string(), format!("Bearer {access_token}")),
            ("Content-Type".to_string(), "application/json; charset=UTF-8".to_string()),
        ],
        body: Some(format!("{{\"message\":{{\"raw\":\"{raw}\"}}}}")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrips_base64url_cyrillic() {
        let text = "Привет, Minecraft 🌍!";
        let encoded = encode_base64url_utf8(text);
        assert!(!encoded.contains('+'));
        assert!(!encoded.contains('/'));
        assert!(!encoded.contains('='));
        assert_eq!(decode_base64url_utf8(&encoded), text);
    }

    #[test]
    fn encodes_rfc2047_and_builds_mime() {
        assert_eq!(encode_mime_header_utf8("Hello World"), "Hello World");
        assert!(encode_mime_header_utf8("Привет").starts_with("=?UTF-8?B?"));
        let raw = build_raw_mime_email("steve@example.com", "Тест", "Строка 1\r\nСтрока 2")
            .expect("valid mime");
        let decoded = decode_base64url_utf8(&raw);
        assert!(decoded.contains("To: steve@example.com"));
        assert!(decoded.contains("Строка 1\nСтрока 2"));
    }

    #[test]
    fn extracts_plain_text_from_html_safely() {
        let html = "<style>body{color:red}</style><p>Hello &amp; <b>World</b></p><script>evil()</script>";
        let part = GmailPayloadPart {
            mime_type: Some("text/html".to_string()),
            body_data: Some(encode_base64url_utf8(html)),
            parts: Vec::new(),
        };
        let text = extract_plain_text_body(Some(&part));
        assert!(text.contains("Hello &"));
        assert!(text.contains("World"));
        assert!(!text.contains("evil()"));
    }
}
