//! Pure Rust port of `src/db/users.ts` — user account upsert/lookup repository
//! with email & display-name length clamping and in-memory reference store.

use std::collections::BTreeMap;

use crate::db_schema::UserRecord;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SanitizedUserUpsert {
    pub uid: String,
    pub email: String,
    pub display_name: Option<String>,
}

/// Cleans and truncates `email` (max 320 chars) and `display_name` (max 120 chars).
#[must_use]
pub fn sanitize_user_upsert(
    uid: &str,
    email: &str,
    display_name: Option<&str>,
) -> SanitizedUserUpsert {
    let clean_email: String = email.trim().chars().take(320).collect();
    let clean_display_name = display_name.map(|s| s.trim().chars().take(120).collect());
    SanitizedUserUpsert {
        uid: uid.to_string(),
        email: clean_email,
        display_name: clean_display_name,
    }
}

/// Pure-Rust in-memory `users` repository mirroring PostgreSQL `ON CONFLICT (uid) DO UPDATE`.
#[derive(Debug, Default, Clone)]
pub struct InMemoryUserStore {
    next_id: i64,
    by_uid: BTreeMap<String, UserRecord>,
}

impl InMemoryUserStore {
    #[must_use]
    pub fn new() -> Self {
        Self {
            next_id: 1,
            by_uid: BTreeMap::new(),
        }
    }

    pub fn get_or_create_user(
        &mut self,
        uid: &str,
        email: &str,
        display_name: Option<&str>,
        now_ms: i64,
    ) -> UserRecord {
        let clean = sanitize_user_upsert(uid, email, display_name);
        if let Some(existing) = self.by_uid.get_mut(&clean.uid) {
            existing.email = clean.email;
            existing.display_name = clean.display_name;
            existing.updated_at_ms = now_ms;
            return existing.clone();
        }
        let id = self.next_id;
        self.next_id += 1;
        let record = UserRecord {
            id,
            uid: clean.uid.clone(),
            email: clean.email,
            display_name: clean.display_name,
            created_at_ms: now_ms,
            updated_at_ms: now_ms,
        };
        self.by_uid.insert(clean.uid, record.clone());
        record
    }

    #[must_use]
    pub fn get_user_by_uid(&self, uid: &str) -> Option<UserRecord> {
        self.by_uid.get(uid).cloned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upserts_and_updates_user_by_uid() {
        let mut store = InMemoryUserStore::new();
        let u1 = store.get_or_create_user("uid-1", " steve@example.com ", Some(" Steve "), 100);
        assert_eq!(u1.id, 1);
        assert_eq!(u1.email, "steve@example.com");
        assert_eq!(u1.display_name.as_deref(), Some("Steve"));

        let u2 = store.get_or_create_user("uid-1", "alex@example.com", None, 200);
        assert_eq!(u2.id, 1);
        assert_eq!(u2.email, "alex@example.com");
        assert_eq!(u2.updated_at_ms, 200);
        assert_eq!(store.get_user_by_uid("uid-1"), Some(u2));
    }
}
