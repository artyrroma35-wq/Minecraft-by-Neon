//! Pure Rust ViewModel port of `src/components/MultiplayerModal.tsx` — cloud room
//! join/create form, invite link builder, and remote player list view.

use mc_services::cloud_sanitizers::sanitize_cloud_room_code;
use mc_telemetry::i18n::t_dimension;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemotePlayerRow {
    pub id: String,
    pub name: String,
    pub color: String,
    pub dimension: String,
    pub x: i32,
    pub y: i32,
    pub z: i32,
}

impl RemotePlayerRow {
    #[must_use]
    pub fn location_label(&self) -> String {
        format!("{} · {}, {}", t_dimension(&self.dimension), self.x, self.z)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CloudRoomListItem {
    pub room_id: String,
    pub host_name: String,
    pub seed: String,
}

#[derive(Debug, Clone)]
pub struct MultiplayerModalState {
    pub name_input: String,
    pub room_input: String,
    pub is_public: bool,
    pub connected: bool,
    pub room_id: String,
    pub room_seed: String,
    pub auth_error: Option<String>,
    pub external_error: Option<String>,
    pub copied_link: bool,
    pub rooms: Vec<CloudRoomListItem>,
    pub players: Vec<RemotePlayerRow>,
}

impl MultiplayerModalState {
    #[must_use]
    pub fn new(
        auth_display_name: Option<&str>,
        player_name: &str,
        room_id: &str,
        room_seed: &str,
    ) -> Self {
        let default_name = auth_display_name
            .and_then(|s| s.split_whitespace().next())
            .map(|first| first.chars().take(18).collect::<String>())
            .filter(|s| !s.is_empty())
            .or_else(|| (!player_name.is_empty()).then(|| player_name.to_string()))
            .unwrap_or_else(|| "Стив".to_string());

        Self {
            name_input: default_name,
            room_input: if room_id.is_empty() {
                "SURVIVAL-1".to_string()
            } else {
                room_id.to_string()
            },
            is_public: true,
            connected: false,
            room_id: room_id.to_string(),
            room_seed: room_seed.to_string(),
            auth_error: None,
            external_error: None,
            copied_link: false,
            rooms: Vec::new(),
            players: Vec::new(),
        }
    }

    /// Sanitizes and commits the target room code prior to connecting.
    pub fn prepare_connect(&mut self, target_room: Option<&str>) -> String {
        let raw = target_room.unwrap_or(&self.room_input);
        let clean = sanitize_cloud_room_code(raw);
        self.room_input = clean.clone();
        self.auth_error = None;
        clean
    }

    #[must_use]
    pub fn build_invite_url(&self, origin: &str, pathname: &str) -> String {
        let raw = if self.connected {
            &self.room_id
        } else {
            &self.room_input
        };
        let code = sanitize_cloud_room_code(raw);
        format!("{origin}{pathname}?room={code}")
    }

    #[must_use]
    pub fn active_error(&self) -> Option<&str> {
        self.auth_error
            .as_deref()
            .or(self.external_error.as_deref())
    }

    #[must_use]
    pub fn total_online_players(&self) -> usize {
        if self.connected {
            self.players.len() + 1
        } else {
            0
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_room_code_and_builds_invite_url() {
        let mut mp = MultiplayerModalState::new(Some("Алекс Стив"), "", "", "SEED");
        assert_eq!(mp.name_input, "Алекс");
        let code = mp.prepare_connect(Some("  my room! 7 "));
        assert_eq!(code, "MYROOM7");
        assert_eq!(
            mp.build_invite_url("https://mc.app", "/"),
            "https://mc.app/?room=MYROOM7"
        );
    }
}
