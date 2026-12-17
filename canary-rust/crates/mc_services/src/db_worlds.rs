//! Pure Rust port of `src/db/worlds.ts` — saved worlds, waypoints, and monotonic
//! player stats repository with per-user quotas (25 worlds, 100 waypoints).

use crate::db_schema::{
    PlayerStatsRecord, PlayerWaypointRecord, SavedWorldRecord, SavedWorldSummaryRecord,
};

pub const MAX_SAVED_WORLDS_PER_USER: usize = 25;
pub const MAX_WAYPOINTS_PER_USER: usize = 100;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum WorldsDbError {
    QuotaExceeded(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SaveWorldInput {
    pub name: String,
    pub seed: String,
    pub mode: String,
    pub dimension: String,
    pub day_count: i32,
    pub blocks_mined: i32,
    pub blocks_placed: i32,
    pub mobs_defeated: i32,
    pub xp_level: i32,
    pub snapshot_json: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpsertWaypointInput {
    pub seed: String,
    pub dimension: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub color: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct UpdatePlayerStatsInput {
    pub blocks_mined: i32,
    pub blocks_placed: i32,
    pub mobs_defeated: i32,
    pub day_count: i32,
    pub xp_level: i32,
    pub advancements_unlocked: i32,
}

/// Pure-Rust in-memory relational repository faithfully implementing `src/db/worlds.ts`.
#[derive(Debug, Default, Clone)]
pub struct InMemoryWorldsRepository {
    next_world_id: i64,
    next_waypoint_id: i64,
    next_stats_id: i64,
    worlds: Vec<SavedWorldRecord>,
    waypoints: Vec<PlayerWaypointRecord>,
    stats: Vec<PlayerStatsRecord>,
}

impl InMemoryWorldsRepository {
    #[must_use]
    pub fn new() -> Self {
        Self {
            next_world_id: 1,
            next_waypoint_id: 1,
            next_stats_id: 1,
            worlds: Vec::new(),
            waypoints: Vec::new(),
            stats: Vec::new(),
        }
    }

    #[must_use]
    pub fn list_user_saved_worlds(&self, user_id: i64) -> Vec<SavedWorldSummaryRecord> {
        let mut out: Vec<SavedWorldSummaryRecord> = self
            .worlds
            .iter()
            .filter(|w| w.user_id == user_id)
            .map(SavedWorldSummaryRecord::from)
            .collect();
        out.sort_by(|a, b| b.updated_at_ms.cmp(&a.updated_at_ms));
        out.truncate(MAX_SAVED_WORLDS_PER_USER);
        out
    }

    #[must_use]
    pub fn get_user_saved_world_by_id(
        &self,
        user_id: i64,
        world_id: i64,
    ) -> Option<SavedWorldRecord> {
        self.worlds
            .iter()
            .find(|w| w.user_id == user_id && w.id == world_id)
            .cloned()
    }

    pub fn save_user_world(
        &mut self,
        user_id: i64,
        input: SaveWorldInput,
        now_ms: i64,
    ) -> Result<SavedWorldSummaryRecord, WorldsDbError> {
        if let Some(existing) = self
            .worlds
            .iter_mut()
            .find(|w| w.user_id == user_id && w.seed == input.seed)
        {
            existing.name = input.name;
            existing.mode = input.mode;
            existing.dimension = input.dimension;
            existing.day_count = input.day_count;
            existing.blocks_mined = input.blocks_mined;
            existing.blocks_placed = input.blocks_placed;
            existing.mobs_defeated = input.mobs_defeated;
            existing.xp_level = input.xp_level;
            existing.snapshot_json = input.snapshot_json;
            existing.updated_at_ms = now_ms;
            return Ok(SavedWorldSummaryRecord::from(&*existing));
        }

        let current_count = self.worlds.iter().filter(|w| w.user_id == user_id).count();
        if current_count >= MAX_SAVED_WORLDS_PER_USER {
            return Err(WorldsDbError::QuotaExceeded(format!(
                "World save limit reached ({MAX_SAVED_WORLDS_PER_USER}). Delete an older world first."
            )));
        }

        let id = self.next_world_id;
        self.next_world_id += 1;
        let rec = SavedWorldRecord {
            id,
            user_id,
            name: input.name,
            seed: input.seed,
            mode: input.mode,
            dimension: input.dimension,
            day_count: input.day_count,
            blocks_mined: input.blocks_mined,
            blocks_placed: input.blocks_placed,
            mobs_defeated: input.mobs_defeated,
            xp_level: input.xp_level,
            snapshot_json: input.snapshot_json,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        let summary = SavedWorldSummaryRecord::from(&rec);
        self.worlds.push(rec);
        Ok(summary)
    }

    pub fn delete_user_saved_world(&mut self, user_id: i64, world_id: i64) -> bool {
        let before = self.worlds.len();
        self.worlds
            .retain(|w| !(w.user_id == user_id && w.id == world_id));
        self.worlds.len() < before
    }

    #[must_use]
    pub fn list_user_waypoints(
        &self,
        user_id: i64,
        seed: Option<&str>,
    ) -> Vec<PlayerWaypointRecord> {
        let mut out: Vec<PlayerWaypointRecord> = self
            .waypoints
            .iter()
            .filter(|wp| wp.user_id == user_id && seed.is_none_or(|s| wp.seed == s))
            .cloned()
            .collect();
        out.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms));
        out.truncate(MAX_WAYPOINTS_PER_USER);
        out
    }

    pub fn create_user_waypoint(
        &mut self,
        user_id: i64,
        input: UpsertWaypointInput,
        now_ms: i64,
    ) -> Result<PlayerWaypointRecord, WorldsDbError> {
        let current_count = self
            .waypoints
            .iter()
            .filter(|wp| wp.user_id == user_id)
            .count();
        if current_count >= MAX_WAYPOINTS_PER_USER {
            return Err(WorldsDbError::QuotaExceeded(format!(
                "Waypoint limit reached ({MAX_WAYPOINTS_PER_USER}). Delete an older waypoint first."
            )));
        }

        let id = self.next_waypoint_id;
        self.next_waypoint_id += 1;
        let rec = PlayerWaypointRecord {
            id,
            user_id,
            seed: input.seed,
            dimension: input.dimension,
            name: input.name,
            x: input.x,
            y: input.y,
            z: input.z,
            color: input.color,
            created_at_ms: now_ms,
        };
        self.waypoints.push(rec.clone());
        Ok(rec)
    }

    pub fn delete_user_waypoint(&mut self, user_id: i64, waypoint_id: i64) -> bool {
        let before = self.waypoints.len();
        self.waypoints
            .retain(|wp| !(wp.user_id == user_id && wp.id == waypoint_id));
        self.waypoints.len() < before
    }

    pub fn upsert_user_player_stats(
        &mut self,
        user_id: i64,
        input: UpdatePlayerStatsInput,
        now_ms: i64,
    ) -> PlayerStatsRecord {
        if let Some(prev) = self.stats.iter_mut().find(|s| s.user_id == user_id) {
            prev.total_blocks_mined = prev.total_blocks_mined.max(input.blocks_mined);
            prev.total_blocks_placed = prev.total_blocks_placed.max(input.blocks_placed);
            prev.total_mobs_defeated = prev.total_mobs_defeated.max(input.mobs_defeated);
            prev.highest_day = prev.highest_day.max(input.day_count);
            prev.highest_xp_level = prev.highest_xp_level.max(input.xp_level);
            prev.advancements_unlocked = prev.advancements_unlocked.max(input.advancements_unlocked);
            prev.updated_at_ms = now_ms;
            return prev.clone();
        }

        let id = self.next_stats_id;
        self.next_stats_id += 1;
        let rec = PlayerStatsRecord {
            id,
            user_id,
            total_blocks_mined: input.blocks_mined.max(0),
            total_blocks_placed: input.blocks_placed.max(0),
            total_mobs_defeated: input.mobs_defeated.max(0),
            highest_day: input.day_count.max(1),
            highest_xp_level: input.xp_level.max(0),
            advancements_unlocked: input.advancements_unlocked.max(0),
            updated_at_ms: now_ms,
        };
        self.stats.push(rec.clone());
        rec
    }

    #[must_use]
    pub fn get_user_player_stats(&self, user_id: i64) -> Option<PlayerStatsRecord> {
        self.stats.iter().find(|s| s.user_id == user_id).cloned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_world_quota_and_monotonic_stats() {
        let mut repo = InMemoryWorldsRepository::new();
        for i in 0..MAX_SAVED_WORLDS_PER_USER {
            repo.save_user_world(
                1,
                SaveWorldInput {
                    name: format!("W{i}"),
                    seed: format!("S{i}"),
                    mode: "survival".into(),
                    dimension: "overworld".into(),
                    day_count: 1,
                    blocks_mined: 0,
                    blocks_placed: 0,
                    mobs_defeated: 0,
                    xp_level: 0,
                    snapshot_json: "{}".into(),
                },
                i as i64,
            )
            .expect("within quota");
        }
        // 26th unique seed exceeds quota
        assert!(
            repo.save_user_world(
                1,
                SaveWorldInput {
                    name: "Overflow".into(),
                    seed: "S-OVER".into(),
                    mode: "survival".into(),
                    dimension: "overworld".into(),
                    day_count: 1,
                    blocks_mined: 0,
                    blocks_placed: 0,
                    mobs_defeated: 0,
                    xp_level: 0,
                    snapshot_json: "{}".into(),
                },
                999,
            )
            .is_err()
        );

        let s1 = repo.upsert_user_player_stats(
            1,
            UpdatePlayerStatsInput {
                blocks_mined: 100,
                blocks_placed: 50,
                mobs_defeated: 5,
                day_count: 4,
                xp_level: 10,
                advancements_unlocked: 3,
            },
            100,
        );
        let s2 = repo.upsert_user_player_stats(
            1,
            UpdatePlayerStatsInput {
                blocks_mined: 20,
                blocks_placed: 80,
                mobs_defeated: 2,
                day_count: 2,
                xp_level: 12,
                advancements_unlocked: 1,
            },
            200,
        );
        assert_eq!(s1.total_blocks_mined, 100);
        assert_eq!(s2.total_blocks_mined, 100);
        assert_eq!(s2.total_blocks_placed, 80);
        assert_eq!(s2.highest_xp_level, 12);
    }
}
