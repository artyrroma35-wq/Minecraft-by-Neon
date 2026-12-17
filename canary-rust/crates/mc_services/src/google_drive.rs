//! Pure Rust port of `src/services/googleDrive.ts` — Google Drive world save
//! filename formatting, snapshot validation, Drive query escaping, and REST request specs.

use crate::cloud_saves_api::HttpRequestSpec;
use crate::safe_url::json_text_has_dangerous_keys_or_depth;

pub const DRIVE_API_BASE: &str = "https://www.googleapis.com/drive/v3";
pub const DRIVE_UPLOAD_BASE: &str = "https://www.googleapis.com/upload/drive/v3";
pub const MINECRAFT_FOLDER_NAME: &str = "Minecraft Миры";
pub const WORLD_FILE_SUFFIX: &str = ".mcworld.json";
pub const MAX_SNAPSHOT_EDITS: usize = 100_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DriveFileEntry {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    pub size: Option<u64>,
    pub modified_time: Option<String>,
    pub web_view_link: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DriveError {
    Auth(String),
    Validation(String),
    Api { status: u16, message: String },
}

#[derive(Debug, Clone, PartialEq)]
pub struct WorldSnapshotCandidate {
    pub seed: String,
    pub player_x: f64,
    pub player_y: f64,
    pub player_z: f64,
    pub edit_count: usize,
    pub raw_json: String,
}

#[must_use]
pub fn format_drive_world_file_name(raw_name: &str) -> String {
    let cleaned_chars: String = raw_name
        .trim()
        .chars()
        .filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect();
    let collapsed = cleaned_chars.split_whitespace().collect::<Vec<_>>().join(" ");
    let truncated: String = collapsed.chars().take(64).collect();
    let base = truncated.trim();
    let base = if base.is_empty() {
        "Мир Minecraft"
    } else {
        base
    };
    if base.to_ascii_lowercase().ends_with(WORLD_FILE_SUFFIX) {
        base.to_string()
    } else {
        format!("{base}{WORLD_FILE_SUFFIX}")
    }
}

#[must_use]
pub fn strip_world_file_extension(file_name: &str) -> String {
    if file_name.to_ascii_lowercase().ends_with(WORLD_FILE_SUFFIX) {
        file_name[..file_name.len() - WORLD_FILE_SUFFIX.len()].to_string()
    } else {
        file_name.to_string()
    }
}

#[must_use]
pub fn is_minecraft_world_file(name: &str, mime_type: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.ends_with(WORLD_FILE_SUFFIX)
        || (lower.ends_with(".json") && mime_type == "application/json")
}

#[must_use]
pub fn is_screenshot_image_file(name: &str, mime_type: &str) -> bool {
    if mime_type.starts_with("image/") {
        return true;
    }
    let lower = name.to_ascii_lowercase();
    lower.ends_with(".png")
        || lower.ends_with(".jpg")
        || lower.ends_with(".jpeg")
        || lower.ends_with(".webp")
}

#[must_use]
pub fn format_drive_file_size(bytes: Option<f64>) -> String {
    let Some(b) = bytes else {
        return "—".to_string();
    };
    if !b.is_finite() || b < 0.0 {
        return "—".to_string();
    }
    if b < 1024.0 {
        format!("{} Б", b.round() as u64)
    } else if b < 1024.0 * 1024.0 {
        format!("{:.1} КБ", b / 1024.0)
    } else {
        format!("{:.2} МБ", b / (1024.0 * 1024.0))
    }
}

/// Validates a deserialized world snapshot candidate before loading into the engine.
pub fn validate_world_snapshot(candidate: &WorldSnapshotCandidate) -> Result<(), DriveError> {
    if json_text_has_dangerous_keys_or_depth(&candidate.raw_json, 12) {
        return Err(DriveError::Validation(
            "Файл сохранения содержит недопустимые служебные ключи.".to_string(),
        ));
    }
    if candidate.seed.trim().is_empty() || candidate.seed.len() > 128 {
        return Err(DriveError::Validation(
            "Неверный формат сохранения мира (отсутствует seed или позиция игрока).".to_string(),
        ));
    }
    if !candidate.player_x.is_finite()
        || !candidate.player_y.is_finite()
        || !candidate.player_z.is_finite()
        || candidate.player_x.abs() > 100_000.0
        || candidate.player_z.abs() > 100_000.0
        || candidate.player_y < -128.0
        || candidate.player_y > 1024.0
    {
        return Err(DriveError::Validation(
            "Повреждённые координаты игрока в файле сохранения.".to_string(),
        ));
    }
    if candidate.edit_count > MAX_SNAPSHOT_EDITS {
        return Err(DriveError::Validation(
            "Некорректный или слишком большой список изменений блоков в файле сохранения."
                .to_string(),
        ));
    }
    Ok(())
}

#[must_use]
pub fn escape_drive_query_value(val: &str) -> String {
    val.replace('\\', "\\\\").replace('\'', "\\'")
}

#[must_use]
pub fn build_list_drive_files_query(
    folder_id: Option<&str>,
    search: Option<&str>,
    scope_all: bool,
) -> String {
    let mut clauses = vec![
        "trashed = false".to_string(),
        "mimeType != 'application/vnd.google-apps.folder'".to_string(),
    ];
    if !scope_all
        && let Some(fid) = folder_id
        && !fid.is_empty()
    {
        clauses.push(format!("'{}' in parents", escape_drive_query_value(fid)));
    }
    if let Some(q) = search.map(str::trim).filter(|s| !s.is_empty()) {
        clauses.push(format!("name contains '{}'", escape_drive_query_value(q)));
    }
    clauses.join(" and ")
}

/// Builds a multipart/related upload body for creating a new `.mcworld.json` on Drive.
#[must_use]
pub fn build_create_drive_world_request(
    access_token: &str,
    folder_id: &str,
    world_name: &str,
    seed: &str,
    mode: &str,
    snapshot_json: &str,
    boundary: &str,
) -> HttpRequestSpec {
    let file_name = format_drive_world_file_name(world_name);
    let metadata = format!(
        "{{\"name\":\"{}\",\"mimeType\":\"application/json\",\"parents\":[\"{}\"],\"description\":\"Minecraft World Save · Seed: {} · Mode: {}\"}}",
        file_name.replace('"', "\\\""),
        folder_id.replace('"', "\\\""),
        seed.replace('"', "\\\""),
        mode.replace('"', "\\\""),
    );
    let body = format!(
        "--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{metadata}\r\n--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{snapshot_json}\r\n--{boundary}--"
    );
    HttpRequestSpec {
        method: "POST",
        url: format!(
            "{DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink"
        ),
        headers: vec![
            ("Authorization".to_string(), format!("Bearer {access_token}")),
            (
                "Content-Type".to_string(),
                format!("multipart/related; boundary={boundary}"),
            ),
        ],
        body: Some(body),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_filenames_and_sizes() {
        assert_eq!(format_drive_world_file_name("Мой/Мир:*?"), "МойМир.mcworld.json");
        assert_eq!(strip_world_file_extension("Base.mcworld.json"), "Base");
        assert_eq!(format_drive_file_size(Some(512.0)), "512 Б");
        assert_eq!(format_drive_file_size(Some(2048.0)), "2.0 КБ");
        assert_eq!(format_drive_file_size(None), "—");
    }

    #[test]
    fn validates_snapshot_bounds() {
        let ok = WorldSnapshotCandidate {
            seed: "SEED".to_string(),
            player_x: 10.0,
            player_y: 64.0,
            player_z: -5.0,
            edit_count: 10,
            raw_json: r#"{"seed":"SEED"}"#.to_string(),
        };
        assert!(validate_world_snapshot(&ok).is_ok());

        let bad = WorldSnapshotCandidate {
            player_y: 2000.0,
            ..ok
        };
        assert!(validate_world_snapshot(&bad).is_err());
    }
}
