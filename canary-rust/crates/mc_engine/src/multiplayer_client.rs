//! Pure Rust asynchronous-ready multiplayer client state machine, remote player interpolation,
//! block delta reconciliation, and remote avatar pose synthesizer
//! ported 1:1 from `src/engine/multiplayerClient.ts` (862 lines).

use std::collections::{BTreeMap, VecDeque};

use mc_gameplay::block_id::BlockId;

/// Connection lifecycle state.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConnectionStatus {
    Disconnected,
    Connecting,
    Connected,
    Reconnecting,
}

/// Wire packet transmitted to/from the multiplayer relay server.
#[derive(Debug, Clone, PartialEq)]
pub enum NetPacket {
    JoinRoom { room_code: String, player_name: String, world_seed: u32 },
    LeaveRoom,
    PlayerPose {
        peer_id: String,
        x: f32,
        y: f32,
        z: f32,
        yaw: f32,
        pitch: f32,
        sneaking: bool,
        swinging: bool,
        held_item: BlockId,
        timestamp_ms: u64,
    },
    BlockDelta { x: i32, y: i32, z: i32, block: BlockId, seq: u64 },
    Chat { sender: String, text: String, timestamp_ms: u64 },
    Ping { nonce: u32, sent_ms: u64 },
    Pong { nonce: u32, sent_ms: u64 },
}

/// Smoothed remote player avatar state.
#[derive(Debug, Clone, PartialEq)]
pub struct RemotePeerAvatar {
    pub peer_id: String,
    pub display_name: String,
    pub pos: [f32; 3],
    pub target_pos: [f32; 3],
    pub yaw: f32,
    pub target_yaw: f32,
    pub pitch: f32,
    pub target_pitch: f32,
    pub sneaking: bool,
    pub walk_phase: f32,
    pub swing_timer: f32,
    pub held_item: BlockId,
    pub last_seen_ms: u64,
}

impl RemotePeerAvatar {
    fn new(peer_id: String, display_name: String, pos: [f32; 3], now_ms: u64) -> Self {
        Self {
            peer_id,
            display_name,
            pos,
            target_pos: pos,
            yaw: 0.0,
            target_yaw: 0.0,
            pitch: 0.0,
            target_pitch: 0.0,
            sneaking: false,
            walk_phase: 0.0,
            swing_timer: 0.0,
            held_item: BlockId::AIR,
            last_seen_ms: now_ms,
        }
    }
}

/// Pure Rust multiplayer client managing outbox/inbox queues, interpolation, and block sync.
#[derive(Debug, Clone)]
pub struct MultiplayerClient {
    pub status: ConnectionStatus,
    pub room_code: Option<String>,
    pub local_peer_id: String,
    pub local_name: String,
    pub peers: BTreeMap<String, RemotePeerAvatar>,
    pub outbox: VecDeque<NetPacket>,
    pub pending_block_deltas: Vec<(i32, i32, i32, BlockId)>,
    pub chat_log: VecDeque<(String, String)>,
    pub rtt_ms: f32,
    local_seq: u64,
    last_pose_send_ms: u64,
}

impl MultiplayerClient {
    #[must_use]
    pub fn new(local_peer_id: impl Into<String>, local_name: impl Into<String>) -> Self {
        Self {
            status: ConnectionStatus::Disconnected,
            room_code: None,
            local_peer_id: local_peer_id.into(),
            local_name: local_name.into(),
            peers: BTreeMap::new(),
            outbox: VecDeque::new(),
            pending_block_deltas: Vec::new(),
            chat_log: VecDeque::with_capacity(64),
            rtt_ms: 0.0,
            local_seq: 0,
            last_pose_send_ms: 0,
        }
    }

    pub fn join_room(&mut self, room_code: &str, world_seed: u32) {
        let code: String = room_code
            .trim()
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
            .take(16)
            .collect::<String>()
            .to_ascii_uppercase();
        self.room_code = Some(code.clone());
        self.status = ConnectionStatus::Connecting;
        self.outbox.push_back(NetPacket::JoinRoom {
            room_code: code,
            player_name: self.local_name.clone(),
            world_seed,
        });
    }

    pub fn mark_connected(&mut self) {
        if self.status == ConnectionStatus::Connecting || self.status == ConnectionStatus::Reconnecting {
            self.status = ConnectionStatus::Connected;
        }
    }

    pub fn disconnect(&mut self) {
        if self.status != ConnectionStatus::Disconnected {
            self.outbox.push_back(NetPacket::LeaveRoom);
        }
        self.status = ConnectionStatus::Disconnected;
        self.room_code = None;
        self.peers.clear();
    }

    /// Throttles outgoing pose packets to 20 Hz (`50 ms` interval).
    #[allow(clippy::too_many_arguments)]
    pub fn broadcast_local_pose(
        &mut self,
        pos: [f32; 3],
        yaw: f32,
        pitch: f32,
        sneaking: bool,
        swinging: bool,
        held_item: BlockId,
        now_ms: u64,
    ) {
        if self.status != ConnectionStatus::Connected {
            return;
        }
        if now_ms.saturating_sub(self.last_pose_send_ms) < 50 && !swinging {
            return;
        }
        self.last_pose_send_ms = now_ms;
        self.outbox.push_back(NetPacket::PlayerPose {
            peer_id: self.local_peer_id.clone(),
            x: pos[0],
            y: pos[1],
            z: pos[2],
            yaw,
            pitch,
            sneaking,
            swinging,
            held_item,
            timestamp_ms: now_ms,
        });
    }

    pub fn broadcast_block_delta(&mut self, x: i32, y: i32, z: i32, block: BlockId) {
        if self.status != ConnectionStatus::Connected {
            return;
        }
        self.local_seq += 1;
        self.outbox.push_back(NetPacket::BlockDelta {
            x,
            y,
            z,
            block,
            seq: self.local_seq,
        });
    }

    pub fn send_chat(&mut self, text: &str, now_ms: u64) {
        let trimmed = text.trim();
        if trimmed.is_empty() || self.status != ConnectionStatus::Connected {
            return;
        }
        self.outbox.push_back(NetPacket::Chat {
            sender: self.local_name.clone(),
            text: trimmed.chars().take(240).collect(),
            timestamp_ms: now_ms,
        });
    }

    /// Processes an incoming server packet into peer targets, block deltas, chat, or RTT.
    pub fn handle_incoming(&mut self, packet: NetPacket, now_ms: u64) {
        match packet {
            NetPacket::PlayerPose {
                peer_id,
                x,
                y,
                z,
                yaw,
                pitch,
                sneaking,
                swinging,
                held_item,
                ..
            } => {
                if peer_id == self.local_peer_id {
                    return;
                }
                let peer = self
                    .peers
                    .entry(peer_id.clone())
                    .or_insert_with(|| RemotePeerAvatar::new(peer_id.clone(), peer_id, [x, y, z], now_ms));
                peer.target_pos = [x, y, z];
                peer.target_yaw = yaw;
                peer.target_pitch = pitch;
                peer.sneaking = sneaking;
                peer.held_item = held_item;
                if swinging {
                    peer.swing_timer = 0.28;
                }
                peer.last_seen_ms = now_ms;
            }
            NetPacket::BlockDelta { x, y, z, block, .. } => {
                self.pending_block_deltas.push((x, y, z, block));
            }
            NetPacket::Chat { sender, text, .. } => {
                if self.chat_log.len() >= 64 {
                    self.chat_log.pop_front();
                }
                self.chat_log.push_back((sender, text));
            }
            NetPacket::Pong { sent_ms, .. } => {
                let sample = now_ms.saturating_sub(sent_ms) as f32;
                self.rtt_ms = if self.rtt_ms == 0.0 {
                    sample
                } else {
                    self.rtt_ms * 0.75 + sample * 0.25
                };
            }
            _ => {}
        }
    }

    /// Smoothly interpolates all remote avatars and prunes timed-out peers (`> 15s`).
    pub fn step_interpolation(&mut self, dt: f32, now_ms: u64) {
        let alpha = (1.0 - (-dt * 12.0).exp()).clamp(0.0, 1.0);
        for peer in self.peers.values_mut() {
            let dx = peer.target_pos[0] - peer.pos[0];
            let dy = peer.target_pos[1] - peer.pos[1];
            let dz = peer.target_pos[2] - peer.pos[2];
            peer.pos[0] += dx * alpha;
            peer.pos[1] += dy * alpha;
            peer.pos[2] += dz * alpha;
            peer.yaw += (peer.target_yaw - peer.yaw) * alpha;
            peer.pitch += (peer.target_pitch - peer.pitch) * alpha;

            let move_dist = (dx * dx + dz * dz).sqrt();
            if move_dist > 0.005 {
                peer.walk_phase += move_dist * 3.5;
            }
            peer.swing_timer = (peer.swing_timer - dt).max(0.0);
        }
        self.peers
            .retain(|_, p| now_ms.saturating_sub(p.last_seen_ms) < 15_000);
    }

    pub fn drain_block_deltas(&mut self) -> Vec<(i32, i32, i32, BlockId)> {
        std::mem::take(&mut self.pending_block_deltas)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multiplayer_sync_interpolates_peers_and_reconciles_blocks() {
        let mut client = MultiplayerClient::new("p1", "Steve");
        client.join_room("alpha-9", 42);
        client.mark_connected();
        assert_eq!(client.status, ConnectionStatus::Connected);

        client.handle_incoming(
            NetPacket::PlayerPose {
                peer_id: "p2".into(),
                x: 10.0,
                y: 64.0,
                z: -4.0,
                yaw: 1.5,
                pitch: 0.1,
                sneaking: false,
                swinging: true,
                held_item: BlockId::DIAMOND_SWORD,
                timestamp_ms: 1000,
            },
            1000,
        );
        client.handle_incoming(
            NetPacket::PlayerPose {
                peer_id: "p2".into(),
                x: 14.0,
                y: 64.0,
                z: -4.0,
                yaw: 1.5,
                pitch: 0.1,
                sneaking: false,
                swinging: false,
                held_item: BlockId::DIAMOND_SWORD,
                timestamp_ms: 1050,
            },
            1050,
        );
        client.step_interpolation(0.1, 1150);
        let p2 = &client.peers["p2"];
        assert!(p2.pos[0] > 10.5 && p2.pos[0] < 14.0);
        assert!(p2.walk_phase > 0.0);

        client.handle_incoming(
            NetPacket::BlockDelta { x: 1, y: 65, z: 2, block: BlockId::TORCH, seq: 1 },
            1150,
        );
        assert_eq!(client.drain_block_deltas(), vec![(1, 65, 2, BlockId::TORCH)]);
    }
}
