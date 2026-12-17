//! Pure Rust port of `src/db/schema.ts` — strongly typed PostgreSQL table
//! schemas (`users`, `saved_worlds`, `player_waypoints`, `player_stats`) and records.

pub const TABLE_USERS: &str = "users";
pub const TABLE_SAVED_WORLDS: &str = "saved_worlds";
pub const TABLE_PLAYER_WAYPOINTS: &str = "player_waypoints";
pub const TABLE_PLAYER_STATS: &str = "player_stats";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UserRecord {
    pub id: i64,
    pub uid: String,
    pub email: String,
    pub display_name: Option<String>,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedWorldRecord {
    pub id: i64,
    pub user_id: i64,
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
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SavedWorldSummaryRecord {
    pub id: i64,
    pub user_id: i64,
    pub name: String,
    pub seed: String,
    pub mode: String,
    pub dimension: String,
    pub day_count: i32,
    pub blocks_mined: i32,
    pub blocks_placed: i32,
    pub mobs_defeated: i32,
    pub xp_level: i32,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

impl From<&SavedWorldRecord> for SavedWorldSummaryRecord {
    fn from(w: &SavedWorldRecord) -> Self {
        Self {
            id: w.id,
            user_id: w.user_id,
            name: w.name.clone(),
            seed: w.seed.clone(),
            mode: w.mode.clone(),
            dimension: w.dimension.clone(),
            day_count: w.day_count,
            blocks_mined: w.blocks_mined,
            blocks_placed: w.blocks_placed,
            mobs_defeated: w.mobs_defeated,
            xp_level: w.xp_level,
            created_at_ms: w.created_at_ms,
            updated_at_ms: w.updated_at_ms,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlayerWaypointRecord {
    pub id: i64,
    pub user_id: i64,
    pub seed: String,
    pub dimension: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub z: i32,
    pub color: String,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlayerStatsRecord {
    pub id: i64,
    pub user_id: i64,
    pub total_blocks_mined: i32,
    pub total_blocks_placed: i32,
    pub total_mobs_defeated: i32,
    pub highest_day: i32,
    pub highest_xp_level: i32,
    pub advancements_unlocked: i32,
    pub updated_at_ms: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ForeignKeySpec {
    pub from_table: &'static str,
    pub from_column: &'static str,
    pub to_table: &'static str,
    pub to_column: &'static str,
    pub on_delete_cascade: bool,
}

/// Declarative relational graph mirroring Drizzle `usersRelations` / child tables.
pub const SCHEMA_FOREIGN_KEYS: [ForeignKeySpec; 3] = [
    ForeignKeySpec {
        from_table: TABLE_SAVED_WORLDS,
        from_column: "user_id",
        to_table: TABLE_USERS,
        to_column: "id",
        on_delete_cascade: true,
    },
    ForeignKeySpec {
        from_table: TABLE_PLAYER_WAYPOINTS,
        from_column: "user_id",
        to_table: TABLE_USERS,
        to_column: "id",
        on_delete_cascade: true,
    },
    ForeignKeySpec {
        from_table: TABLE_PLAYER_STATS,
        from_column: "user_id",
        to_table: TABLE_USERS,
        to_column: "id",
        on_delete_cascade: true,
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn foreign_keys_all_cascade_delete_on_users() {
        for fk in SCHEMA_FOREIGN_KEYS {
            assert_eq!(fk.to_table, TABLE_USERS);
            assert!(fk.on_delete_cascade);
        }
    }
}
