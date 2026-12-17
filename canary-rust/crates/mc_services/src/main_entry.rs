//! Pure Rust port of `src/main.tsx` — application bootstrap lifecycle,
//! Tier-1 Google Maps Platform quota error interceptor, and PWA service-worker registration policy.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BootstrapEvent {
    GmpQuotaExceeded,
    ServiceWorkerRegistered,
    ServiceWorkerSkipped,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppBootstrapState {
    pub is_production: bool,
    pub service_worker_supported: bool,
    pub gmp_quota_exceeded: bool,
    pub sw_registered: bool,
    pub root_mounted: bool,
}

impl AppBootstrapState {
    #[must_use]
    pub const fn new(is_production: bool, service_worker_supported: bool) -> Self {
        Self {
            is_production,
            service_worker_supported,
            gmp_quota_exceeded: false,
            sw_registered: false,
            root_mounted: false,
        }
    }

    /// Mirrors `window.gm_authFailure = () => dispatch('gmp-quota-exceeded')`.
    pub fn on_gm_auth_failure(&mut self) -> BootstrapEvent {
        self.gmp_quota_exceeded = true;
        BootstrapEvent::GmpQuotaExceeded
    }

    /// Mirrors the `console.error` interceptor for `OverQuotaMapError` / `QuotaExceededError`.
    pub fn inspect_console_error(&mut self, message: &str) -> Option<BootstrapEvent> {
        if message.contains("OverQuotaMapError") || message.contains("QuotaExceededError") {
            self.gmp_quota_exceeded = true;
            Some(BootstrapEvent::GmpQuotaExceeded)
        } else {
            None
        }
    }

    /// Mounts the root UI tree and determines whether `/sw.js` should register.
    pub fn mount_and_check_service_worker(&mut self) -> BootstrapEvent {
        self.root_mounted = true;
        if self.is_production && self.service_worker_supported {
            self.sw_registered = true;
            BootstrapEvent::ServiceWorkerRegistered
        } else {
            BootstrapEvent::ServiceWorkerSkipped
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn intercepts_gmp_quota_errors_and_registers_sw_in_prod() {
        let mut boot = AppBootstrapState::new(true, true);
        assert_eq!(boot.inspect_console_error("normal warning"), None);
        assert_eq!(
            boot.inspect_console_error("Google Maps OverQuotaMapError"),
            Some(BootstrapEvent::GmpQuotaExceeded)
        );
        assert!(boot.gmp_quota_exceeded);
        assert_eq!(
            boot.mount_and_check_service_worker(),
            BootstrapEvent::ServiceWorkerRegistered
        );
    }
}
