//! Pure Rust server-authoritative multiplayer room state, sanitization, block delta ring,
//! and protocol message types. Ported 1:1 from `src/game/multiplayerProtocol.ts`.

use std::collections::{BTreeMap, VecDeque};

use mc_gameplay::block_id::BlockId;

use crate::dimensions::DimensionId;

const PLAYER_COLORS: [&str; 7] = [
    "#38bdf8", "#f59e0b", "#a855f7", "#22c55e", "#f43f5e", "#eab308", "#14b8a6",
];

#[derive(Debug, Clone, PartialEq)]
pub struct RemotePlayerState {
    pub id: String,
    pub name: String,
    pub color: String,
    pub dimension: DimensionId,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw: f64,
    pub pitch: f64,
    pub held_item: Option<BlockId>,
    pub swinging: bool,
    pub gliding: bool,
    pub sneaking: bool,
    pub updated_at: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BlockDelta {
    pub dimension: DimensionId,
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub id: BlockId,
    pub by: String,
    pub ts: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChatKind {
    Player,
    System,
    Command,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatMessage {
    pub id: String,
    pub sender: String,
    pub text: String,
    pub kind: ChatKind,
    pub ts: u64,
}

#[must_use]
pub fn sanitize_room_id(raw: &str) -> String {
    let clean: String = raw
        .chars()
        .filter(|c| !c.is_control())
        .collect::<String>()
        .trim()
        .to_ascii_uppercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(16)
        .collect();
    if clean.is_empty() { "MAIN".to_string() } else { clean }
}

#[must_use]
pub fn sanitize_player_name(raw: &str) -> String {
    let clean: String = raw
        .chars()
        .filter(|c| !c.is_control() && *c != '<' && *c != '>')
        .collect::<String>()
        .trim()
        .chars()
        .take(18)
        .collect();
    if clean.is_empty() { "Игрок".to_string() } else { clean }
}

fn is_valid_hex_color(raw: &str) -> bool {
    raw.len() == 7 && raw.starts_with('#') && raw[1..].bytes().all(|b| b.is_ascii_hexdigit())
}

#[derive(Debug, Clone)]
pub struct RoomData {
    pub id: String,
    pub players: BTreeMap<String, RemotePlayerState>,
    pub blocks: BTreeMap<String, BlockDelta>,
    pub block_order: VecDeque<String>,
    pub chat: VecDeque<ChatMessage>,
    pub created_at: u64,
}

#[derive(Debug)]
pub struct MultiplayerRoomState {
    rooms: BTreeMap<String, RoomData>,
    max_rooms: usize,
    max_players_per_room: usize,
    max_blocks_per_room: usize,
    max_chat_per_room: usize,
    msg_seq: u64,
}

impl MultiplayerRoomState {
    #[must_use]
    pub fn new(max_rooms: usize, max_players_per_room: usize) -> Self {
        Self {
            rooms: BTreeMap::new(),
            max_rooms: max_rooms.max(1),
            max_players_per_room: max_players_per_room.max(1),
            max_blocks_per_room: 4000,
            max_chat_per_room: 60,
            msg_seq: 1,
        }
    }

    fn evict_idle_room_if_needed(&mut self) -> bool {
        if self.rooms.len() < self.max_rooms {
            return true;
        }
        if let Some(idle_id) = self.rooms.iter().find(|(_, r)| r.players.is_empty()).map(|(k, _)| k.clone()) {
            self.rooms.remove(&idle_id);
            return true;
        }
        false
    }

    pub fn join_player(
        &mut self,
        raw_room_id: &str,
        player_id: &str,
        raw_name: &str,
        preferred_color: Option<&str>,
        now_ms: u64,
    ) -> Result<(RemotePlayerState, bool), &'static str> {
        let id = sanitize_room_id(raw_room_id);
        if !self.rooms.contains_key(&id) {
            if !self.evict_idle_room_if_needed() {
                return Err("Server room capacity reached");
            }
            self.rooms.insert(
                id.clone(),
                RoomData {
                    id: id.clone(),
                    players: BTreeMap::new(),
                    blocks: BTreeMap::new(),
                    block_order: VecDeque::new(),
                    chat: VecDeque::new(),
                    created_at: now_ms,
                },
            );
        }
        let room = self.rooms.get_mut(&id).expect("room exists");
        let name = sanitize_player_name(raw_name);
        if let Some(existing) = room.players.get_mut(player_id) {
            existing.name = name;
            existing.updated_at = now_ms;
            return Ok((existing.clone(), true));
        }
        if room.players.len() >= self.max_players_per_room {
            return Err("Room player capacity reached");
        }
        let color = preferred_color
            .filter(|c| is_valid_hex_color(c))
            .unwrap_or(PLAYER_COLORS[room.players.len() % PLAYER_COLORS.len()])
            .to_string();
        let player = RemotePlayerState {
            id: player_id.to_string(),
            name,
            color,
            dimension: DimensionId::Overworld,
            x: 0.0,
            y: 26.0,
            z: 0.0,
            yaw: 0.0,
            pitch: 0.0,
            held_item: None,
            swinging: false,
            gliding: false,
            sneaking: false,
            updated_at: now_ms,
        };
        room.players.insert(player_id.to_string(), player.clone());
        Ok((player, false))
    }

    pub fn remove_player(&mut self, raw_room_id: &str, player_id: &str) -> Option<RemotePlayerState> {
        self.rooms.get_mut(&sanitize_room_id(raw_room_id))?.players.remove(player_id)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn apply_block_delta(
        &mut self,
        raw_room_id: &str,
        player_id: &str,
        dimension: DimensionId,
        x: i32,
        y: i32,
        z: i32,
        block_id: BlockId,
        now_ms: u64,
    ) -> Option<BlockDelta> {
        if x.abs() > 100_000 || z.abs() > 100_000 || !(1..=62).contains(&y) || block_id.0 > 255 {
            return None;
        }
        let room = self.rooms.get_mut(&sanitize_room_id(raw_room_id))?;
        let key = format!("{}:{x},{y},{z}", dimension.as_str());
        let delta = BlockDelta {
            dimension,
            x,
            y,
            z,
            id: block_id,
            by: player_id.to_string(),
            ts: now_ms,
        };
        if !room.blocks.contains_key(&key) {
            room.block_order.push_back(key.clone());
        }
        room.blocks.insert(key, delta.clone());
        while room.blocks.len() > self.max_blocks_per_room {
            if let Some(old) = room.block_order.pop_front() {
                room.blocks.remove(&old);
            }
        }
        Some(delta)
    }

    pub fn add_chat_message(
        &mut self,
        raw_room_id: &str,
        sender: &str,
        text: &str,
        kind: ChatKind,
        now_ms: u64,
    ) -> Option<ChatMessage> {
        let clean: String = text
            .chars()
            .filter(|c| !c.is_control())
            .collect::<String>()
            .trim()
            .chars()
            .take(220)
            .collect();
        if clean.is_empty() {
            return None;
        }
        let room_id = sanitize_room_id(raw_room_id);
        let room = self.rooms.get_mut(&room_id)?;
        let msg = ChatMessage {
            id: format!("m_{}", self.msg_seq),
            sender: sanitize_player_name(sender),
            text: clean,
            kind,
            ts: now_ms,
        };
        self.msg_seq += 1;
        room.chat.push_back(msg.clone());
        while room.chat.len() > self.max_chat_per_room {
            room.chat.pop_front();
        }
        Some(msg)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn room_join_block_delta_and_sanitization() {
        let mut mgr = MultiplayerRoomState::new(10, 8);
        let (p, existed) = mgr.join_player(" room_1! ", "p1", "<b>Alex</b>", None, 100).unwrap();
        assert!(!existed);
        assert_eq!(p.name, "bAlex/b");
        let delta = mgr.apply_block_delta("ROOM_1", "p1", DimensionId::Overworld, 1, 20, 2, BlockId::DIAMOND_BLOCK, 110);
        assert!(delta.is_some());
        assert!(mgr.apply_block_delta("ROOM_1", "p1", DimensionId::Overworld, 1, 99, 2, BlockId::STONE, 120).is_none());
    }
}
