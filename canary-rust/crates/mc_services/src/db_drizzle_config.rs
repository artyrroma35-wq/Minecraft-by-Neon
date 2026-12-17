//! Pure Rust port of `src/db/drizzle.config.ts` — PostgreSQL migration &
//! schema configuration validator.

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DrizzleDbCredentials {
    pub host: String,
    pub user: String,
    pub password: String,
    pub database: String,
    pub ssl: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DrizzleConfig {
    pub schema: String,
    pub out: String,
    pub dialect: &'static str,
    pub schema_filter: Vec<&'static str>,
    pub db_credentials: DrizzleDbCredentials,
    pub verbose: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DrizzleConfigError {
    MissingEnvVar(&'static str),
}

impl DrizzleConfigError {
    #[must_use]
    pub fn message(&self) -> String {
        match self {
            Self::MissingEnvVar(var) => format!("{var} must be set in environment variables."),
        }
    }
}

/// Validates required PostgreSQL admin environment variables and builds `DrizzleConfig`.
pub fn build_drizzle_config(
    sql_host: Option<&str>,
    sql_db_name: Option<&str>,
    sql_admin_user: Option<&str>,
    sql_admin_password: Option<&str>,
) -> Result<DrizzleConfig, DrizzleConfigError> {
    let host = sql_host
        .filter(|s| !s.is_empty())
        .ok_or(DrizzleConfigError::MissingEnvVar("SQL_HOST"))?;
    let database = sql_db_name
        .filter(|s| !s.is_empty())
        .ok_or(DrizzleConfigError::MissingEnvVar("SQL_DB_NAME"))?;
    let user = sql_admin_user
        .filter(|s| !s.is_empty())
        .ok_or(DrizzleConfigError::MissingEnvVar("SQL_ADMIN_USER"))?;
    let password = sql_admin_password
        .filter(|s| !s.is_empty())
        .ok_or(DrizzleConfigError::MissingEnvVar("SQL_ADMIN_PASSWORD"))?;

    Ok(DrizzleConfig {
        schema: "./src/db/schema.ts".to_string(),
        out: "./drizzle".to_string(),
        dialect: "postgresql",
        schema_filter: vec!["public"],
        db_credentials: DrizzleDbCredentials {
            host: host.to_string(),
            user: user.to_string(),
            password: password.to_string(),
            database: database.to_string(),
            ssl: false,
        },
        verbose: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_required_env_vars() {
        assert_eq!(
            build_drizzle_config(None, Some("db"), Some("u"), Some("p")),
            Err(DrizzleConfigError::MissingEnvVar("SQL_HOST"))
        );
        let cfg = build_drizzle_config(Some("127.0.0.1"), Some("mc"), Some("admin"), Some("secret"))
            .expect("valid cfg");
        assert_eq!(cfg.dialect, "postgresql");
        assert_eq!(cfg.schema_filter, vec!["public"]);
    }
}
