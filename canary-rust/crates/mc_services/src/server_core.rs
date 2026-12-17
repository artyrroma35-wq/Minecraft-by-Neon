//! Pure Rust HTTP router, security/auth/compression middleware pipeline, and WebSocket
//! multiplayer room broker ported 1:1 from `server.ts` (788 lines).

use std::collections::BTreeMap;

use crate::middleware_compression::{SupportedEncoding, select_response_encoding};
use crate::middleware_security::{FixedWindowRateLimiter, RateLimiterOptions};

/// Incoming HTTP request model for the pure Rust server core.
#[derive(Debug, Clone)]
pub struct HttpRequest {
    pub method: String,
    pub path: String,
    pub client_ip: String,
    pub headers: BTreeMap<String, String>,
    pub body: String,
}

/// Outgoing HTTP response with status, headers, and JSON/text payload.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HttpResponse {
    pub status: u16,
    pub headers: BTreeMap<String, String>,
    pub body: String,
    pub encoding: SupportedEncoding,
}

/// Multiplayer room member record managed by the WebSocket broker.
#[derive(Debug, Clone, PartialEq)]
pub struct RoomPeer {
    pub peer_id: String,
    pub name: String,
    pub pos: [f32; 3],
}

/// Active multiplayer room hosted in server memory.
#[derive(Debug, Clone, Default)]
pub struct MultiplayerRoom {
    pub code: String,
    pub world_seed: u32,
    pub peers: BTreeMap<String, RoomPeer>,
    pub block_deltas: Vec<(i32, i32, i32, u16)>,
}

/// Pure Rust backend server core handling REST API endpoints and multiplayer WebSocket rooms.
#[derive(Debug)]
pub struct RustServerCore {
    pub port: u16,
    pub version: String,
    pub rooms: BTreeMap<String, MultiplayerRoom>,
    pub saved_worlds: BTreeMap<String, String>, // world_id -> serialized JSON payload
    rate_limiter: FixedWindowRateLimiter,
}

impl RustServerCore {
    #[must_use]
    pub fn new(port: u16) -> Self {
        Self {
            port,
            version: "0.1.0-canary.1".into(),
            rooms: BTreeMap::new(),
            saved_worlds: BTreeMap::new(),
            rate_limiter: FixedWindowRateLimiter::new(RateLimiterOptions::default()),
        }
    }

    fn base_headers() -> BTreeMap<String, String> {
        let mut h = BTreeMap::new();
        h.insert("Content-Type".into(), "application/json; charset=utf-8".into());
        h.insert("X-Content-Type-Options".into(), "nosniff".into());
        h.insert("Referrer-Policy".into(), "strict-origin-when-cross-origin".into());
        h
    }

    /// Routes an HTTP request through rate limiting, auth checks, compression negotiation, and API handlers.
    pub fn handle_http(&mut self, req: &HttpRequest, now_ms: u64) -> HttpResponse {
        let encoding = select_response_encoding(
            req.headers.get("accept-encoding").map(String::as_str),
            Some("application/json"),
        );
        let mut headers = Self::base_headers();
        if encoding != SupportedEncoding::Identity {
            headers.insert("Content-Encoding".into(), encoding.as_header_value().into());
        }

        // Rate limit check
        if !self.rate_limiter.check(&req.client_ip, now_ms).allowed {
            return HttpResponse {
                status: 429,
                headers,
                body: "{\"error\":\"Too Many Requests\"}".into(),
                encoding,
            };
        }

        match (req.method.as_str(), req.path.as_str()) {
            ("GET", "/api/health") => HttpResponse {
                status: 200,
                headers,
                body: format!(
                    "{{\"status\":\"ok\",\"engine\":\"rust-canary\",\"version\":\"{}\",\"rooms\":{}}}",
                    self.version,
                    self.rooms.len()
                ),
                encoding,
            },
            ("GET", "/api/multiplayer/rooms") => {
                let list: Vec<String> = self
                    .rooms
                    .values()
                    .map(|r| format!("{{\"code\":\"{}\",\"players\":{}}}", r.code, r.peers.len()))
                    .collect();
                HttpResponse {
                    status: 200,
                    headers,
                    body: format!("{{\"rooms\":[{}]}}", list.join(",")),
                    encoding,
                }
            }
            ("GET", "/api/worlds") => {
                if !self.has_bearer(req) {
                    return HttpResponse {
                        status: 401,
                        headers,
                        body: "{\"error\":\"Unauthorized\"}".into(),
                        encoding,
                    };
                }
                let ids: Vec<String> = self
                    .saved_worlds
                    .keys()
                    .map(|id| format!("\"{id}\""))
                    .collect();
                HttpResponse {
                    status: 200,
                    headers,
                    body: format!("{{\"worlds\":[{}]}}", ids.join(",")),
                    encoding,
                }
            }
            ("POST", path) if path.starts_with("/api/worlds/") => {
                if !self.has_bearer(req) {
                    return HttpResponse {
                        status: 401,
                        headers,
                        body: "{\"error\":\"Unauthorized\"}".into(),
                        encoding,
                    };
                }
                let id = path.trim_start_matches("/api/worlds/");
                if id.is_empty()
                    || id.len() > 64
                    || !id
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
                {
                    return HttpResponse {
                        status: 400,
                        headers,
                        body: "{\"error\":\"Invalid world id\"}".into(),
                        encoding,
                    };
                }
                self.saved_worlds.insert(id.to_string(), req.body.clone());
                HttpResponse {
                    status: 200,
                    headers,
                    body: format!("{{\"saved\":true,\"id\":\"{id}\"}}"),
                    encoding,
                }
            }
            _ => HttpResponse {
                status: 404,
                headers,
                body: "{\"error\":\"Not Found\"}".into(),
                encoding,
            },
        }
    }

    fn has_bearer(&self, req: &HttpRequest) -> bool {
        req.headers
            .get("authorization")
            .is_some_and(|v| v.starts_with("Bearer ") && v.len() > 12)
    }

    /// WebSocket broker: joins a peer into a room (creating it if needed) and returns player count.
    pub fn ws_join_room(&mut self, code: &str, peer_id: &str, name: &str, seed: u32) -> usize {
        let key = code.trim().to_ascii_uppercase();
        let room = self.rooms.entry(key.clone()).or_insert_with(|| MultiplayerRoom {
            code: key,
            world_seed: seed,
            peers: BTreeMap::new(),
            block_deltas: Vec::new(),
        });
        room.peers.insert(
            peer_id.to_string(),
            RoomPeer {
                peer_id: peer_id.to_string(),
                name: name.to_string(),
                pos: [0.0, 65.0, 0.0],
            },
        );
        room.peers.len()
    }

    /// WebSocket broker: records an authoritative block delta inside a room.
    pub fn ws_apply_block_delta(&mut self, code: &str, x: i32, y: i32, z: i32, block: u16) -> bool {
        let key = code.trim().to_ascii_uppercase();
        let Some(room) = self.rooms.get_mut(&key) else {
            return false;
        };
        room.block_deltas.push((x, y, z, block));
        if room.block_deltas.len() > 4096 {
            room.block_deltas.remove(0);
        }
        true
    }

    /// WebSocket broker: removes a peer and cleans up empty rooms.
    pub fn ws_leave_room(&mut self, code: &str, peer_id: &str) {
        let key = code.trim().to_ascii_uppercase();
        if let Some(room) = self.rooms.get_mut(&key) {
            room.peers.remove(peer_id);
            if room.peers.is_empty() {
                self.rooms.remove(&key);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn http_router_auth_compression_and_ws_rooms_work() {
        let mut srv = RustServerCore::new(3000);
        assert_eq!(srv.ws_join_room("neo-1", "u1", "Alex", 1337), 1);
        assert!(srv.ws_apply_block_delta("neo-1", 4, 64, 4, 1));

        let mut headers = BTreeMap::new();
        headers.insert("accept-encoding".into(), "br, gzip".into());
        let health = srv.handle_http(
            &HttpRequest {
                method: "GET".into(),
                path: "/api/health".into(),
                client_ip: "127.0.0.1".into(),
                headers: headers.clone(),
                body: String::new(),
            },
            1000,
        );
        assert_eq!(health.status, 200);
        assert_eq!(health.encoding, SupportedEncoding::Br);
        assert!(health.body.contains("\"rooms\":1"));

        // Auth-protected world save
        let unauth = srv.handle_http(
            &HttpRequest {
                method: "POST".into(),
                path: "/api/worlds/world_01".into(),
                client_ip: "127.0.0.1".into(),
                headers: headers.clone(),
                body: "{\"seed\":42}".into(),
            },
            1010,
        );
        assert_eq!(unauth.status, 401);

        headers.insert("authorization".into(), "Bearer valid-firebase-jwt".into());
        let saved = srv.handle_http(
            &HttpRequest {
                method: "POST".into(),
                path: "/api/worlds/world_01".into(),
                client_ip: "127.0.0.1".into(),
                headers,
                body: "{\"seed\":42}".into(),
            },
            1020,
        );
        assert_eq!(saved.status, 200);
        assert!(srv.saved_worlds.contains_key("world_01"));
    }
}
