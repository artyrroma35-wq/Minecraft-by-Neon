//! Pure Rust port of `src/db/index.ts` — PostgreSQL pool configuration and
//! Cloud SQL scale-to-zero transient idle disconnect classifier.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostgresSslConfig {
    pub reject_unauthorized: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PostgresPoolConfig {
    pub host: Option<String>,
    pub user: Option<String>,
    pub password: Option<String>,
    pub database: Option<String>,
    pub max_connections: u32,
    pub idle_timeout_ms: u64,
    pub connection_timeout_ms: u64,
    pub statement_timeout_ms: u64,
    pub allow_exit_on_idle: bool,
    pub keep_alive: bool,
    pub keep_alive_initial_delay_ms: u64,
    pub ssl: Option<PostgresSslConfig>,
}

/// Returns true if a PostgreSQL error code or message represents a benign
/// scale-to-zero Cloud SQL / Auth Proxy idle socket reset.
#[must_use]
pub fn is_transient_idle_disconnect(code: Option<&str>, message: Option<&str>) -> bool {
    if let Some(c) = code
        && matches!(
            c,
            "ECONNRESET" | "EPIPE" | "ETIMEDOUT" | "57P01" | "57P02" | "57P03"
        )
    {
        return true;
    }
    if let Some(m) = message
        && (m.contains("Connection terminated")
            || m.contains("terminating connection due to administrator command")
            || m.contains("server closed the connection unexpectedly"))
    {
        return true;
    }
    false
}

/// Constructs a production-hardened PostgreSQL pool configuration from environment values.
#[must_use]
pub fn build_pool_config(
    host: Option<&str>,
    user: Option<&str>,
    password: Option<&str>,
    database: Option<&str>,
    sql_ssl: Option<&str>,
    pg_ssl_mode: Option<&str>,
    sql_ssl_reject_unauthorized: Option<&str>,
) -> PostgresPoolConfig {
    let use_ssl = sql_ssl == Some("true")
        || matches!(pg_ssl_mode, Some("require" | "verify-full"));

    let ssl = if use_ssl {
        Some(PostgresSslConfig {
            reject_unauthorized: sql_ssl_reject_unauthorized != Some("false"),
        })
    } else {
        None
    };

    PostgresPoolConfig {
        host: host.map(str::to_string),
        user: user.map(str::to_string),
        password: password.map(str::to_string),
        database: database.map(str::to_string),
        max_connections: 10,
        idle_timeout_ms: 5_000,
        connection_timeout_ms: 15_000,
        statement_timeout_ms: 15_000,
        allow_exit_on_idle: true,
        keep_alive: true,
        keep_alive_initial_delay_ms: 10_000,
        ssl,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_transient_cloud_sql_disconnects() {
        assert!(is_transient_idle_disconnect(Some("57P01"), None));
        assert!(is_transient_idle_disconnect(None, Some("server closed the connection unexpectedly")));
        assert!(!is_transient_idle_disconnect(Some("23505"), Some("duplicate key")));

        let cfg = build_pool_config(
            Some("localhost"),
            Some("app"),
            None,
            Some("mc"),
            None,
            Some("require"),
            Some("false"),
        );
        assert_eq!(
            cfg.ssl,
            Some(PostgresSslConfig {
                reject_unauthorized: false
            })
        );
    }
}
