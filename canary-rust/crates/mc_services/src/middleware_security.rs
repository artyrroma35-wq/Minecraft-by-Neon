//! Pure Rust port of `src/middleware/security.ts` — security response headers,
//! bounded fixed-window rate limiter, client IP normalization, and origin/CSWSH defense.

use std::collections::{HashMap, VecDeque};

use crate::safe_url::parse_http_url;

#[derive(Debug, Clone)]
pub struct RateLimiterOptions {
    pub window_ms: u64,
    pub max_requests: u32,
    pub key_prefix: String,
    pub max_tracked_keys: usize,
}

impl Default for RateLimiterOptions {
    fn default() -> Self {
        Self {
            window_ms: 60_000,
            max_requests: 120,
            key_prefix: "api".to_string(),
            max_tracked_keys: 5_000,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct RateBucket {
    count: u32,
    reset_at: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RateLimitVerdict {
    pub allowed: bool,
    pub remaining: u32,
    pub retry_after_sec: u64,
}

/// Bounded, memory-safe fixed-window rate limiter with FIFO key eviction and expiry pruning.
#[derive(Debug, Clone)]
pub struct FixedWindowRateLimiter {
    window_ms: u64,
    max_requests: u32,
    key_prefix: String,
    max_tracked_keys: usize,
    buckets: HashMap<String, RateBucket>,
    order: VecDeque<String>,
}

impl FixedWindowRateLimiter {
    #[must_use]
    pub fn new(options: RateLimiterOptions) -> Self {
        Self {
            window_ms: options.window_ms.max(1000),
            max_requests: options.max_requests.max(1),
            key_prefix: if options.key_prefix.is_empty() {
                "api".to_string()
            } else {
                options.key_prefix
            },
            max_tracked_keys: options.max_tracked_keys.max(100),
            buckets: HashMap::new(),
            order: VecDeque::new(),
        }
    }

    pub fn prune(&mut self, now_ms: u64) {
        self.buckets.retain(|_, b| b.reset_at > now_ms);
        self.order.retain(|k| self.buckets.contains_key(k));
        while self.buckets.len() >= self.max_tracked_keys {
            if let Some(oldest) = self.order.pop_front() {
                self.buckets.remove(&oldest);
            } else {
                break;
            }
        }
    }

    pub fn check(&mut self, client_key: &str, now_ms: u64) -> RateLimitVerdict {
        let key = format!("{}:{client_key}", self.key_prefix);
        let expired = self
            .buckets
            .get(&key)
            .is_none_or(|bucket| bucket.reset_at <= now_ms);

        if expired {
            if self.buckets.len() >= self.max_tracked_keys {
                self.prune(now_ms);
            }
            if !self.buckets.contains_key(&key) {
                self.order.push_back(key.clone());
            }
            self.buckets.insert(
                key,
                RateBucket {
                    count: 1,
                    reset_at: now_ms.saturating_add(self.window_ms),
                },
            );
            return RateLimitVerdict {
                allowed: true,
                remaining: self.max_requests.saturating_sub(1),
                retry_after_sec: self.window_ms.div_ceil(1000),
            };
        }

        let bucket = self.buckets.get_mut(&key).expect("bucket exists");
        let retry_after_sec = bucket.reset_at.saturating_sub(now_ms).div_ceil(1000).max(1);
        if bucket.count >= self.max_requests {
            return RateLimitVerdict {
                allowed: false,
                remaining: 0,
                retry_after_sec,
            };
        }

        bucket.count += 1;
        RateLimitVerdict {
            allowed: true,
            remaining: self.max_requests.saturating_sub(bucket.count),
            retry_after_sec,
        }
    }

    pub fn reset(&mut self) {
        self.buckets.clear();
        self.order.clear();
    }

    #[must_use]
    pub fn tracked_keys(&self) -> usize {
        self.buckets.len()
    }
}

/// Normalizes a client IP identifier (capped to 64 chars).
#[must_use]
pub fn extract_client_ip(req_ip: Option<&str>, socket_remote_addr: Option<&str>) -> String {
    let raw = req_ip
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| socket_remote_addr.map(str::trim).filter(|s| !s.is_empty()))
        .unwrap_or("unknown");
    raw.chars().take(64).collect()
}

/// Produces the exact baseline HTTP security headers used by the application server.
#[must_use]
pub fn build_security_headers(
    is_production: bool,
    req_secure: bool,
    x_forwarded_proto: Option<&str>,
) -> Vec<(&'static str, &'static str)> {
    let mut headers = vec![
        ("X-Content-Type-Options", "nosniff"),
        ("Referrer-Policy", "strict-origin-when-cross-origin"),
        ("X-DNS-Prefetch-Control", "off"),
        ("X-Permitted-Cross-Domain-Policies", "none"),
        ("Cross-Origin-Opener-Policy", "same-origin-allow-popups"),
        (
            "Permissions-Policy",
            "camera=(), microphone=(), payment=(), usb=(), magnetometer=(), gyroscope=()",
        ),
    ];

    let forwarded_https = x_forwarded_proto
        .and_then(|v| v.split(',').next())
        .is_some_and(|first| first.trim().eq_ignore_ascii_case("https"));

    if is_production || req_secure || forwarded_https {
        headers.push(("Strict-Transport-Security", "max-age=31536000; includeSubDomains"));
    }
    headers
}

/// Validates incoming HTTP / WebSocket origin against Host, `APP_URL`, and local dev rules.
#[must_use]
pub fn is_allowed_request_origin(
    origin_header: Option<&str>,
    host_header: Option<&str>,
    sec_fetch_site: Option<&str>,
    app_url_env: Option<&str>,
    is_production: bool,
) -> bool {
    let origin = origin_header.map(str::trim).unwrap_or("");
    let host = host_header.map(|h| h.trim().to_ascii_lowercase()).unwrap_or_default();
    let sfs = sec_fetch_site
        .map(|s| s.trim().to_ascii_lowercase())
        .unwrap_or_default();

    if sfs == "cross-site" && origin.is_empty() {
        return false;
    }
    if origin.is_empty() {
        return true;
    }

    let Some(parsed_origin) = parse_http_url(origin) else {
        return false;
    };

    if !host.is_empty() && parsed_origin.host.eq_ignore_ascii_case(&host) {
        return true;
    }

    if let Some(app_url) = app_url_env
        && let Some(configured) = parse_http_url(app_url)
        && parsed_origin.origin().eq_ignore_ascii_case(&configured.origin())
    {
        return true;
    }

    if !is_production
        && (parsed_origin.hostname == "localhost" || parsed_origin.hostname == "127.0.0.1")
    {
        return true;
    }

    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rate_limiter_enforces_window_and_resets() {
        let mut limiter = FixedWindowRateLimiter::new(RateLimiterOptions {
            window_ms: 10_000,
            max_requests: 2,
            key_prefix: "test".to_string(),
            max_tracked_keys: 100,
        });
        assert!(limiter.check("1.2.3.4", 1000).allowed);
        assert!(limiter.check("1.2.3.4", 2000).allowed);
        let third = limiter.check("1.2.3.4", 3000);
        assert!(!third.allowed);
        assert_eq!(third.remaining, 0);
        // After window expires
        assert!(limiter.check("1.2.3.4", 12_000).allowed);
    }

    #[test]
    fn origin_validation_blocks_cross_site_hijacking() {
        assert!(is_allowed_request_origin(
            Some("https://mc.example.com"),
            Some("mc.example.com"),
            None,
            None,
            true
        ));
        assert!(!is_allowed_request_origin(
            Some("https://evil.example"),
            Some("mc.example.com"),
            None,
            None,
            true
        ));
        assert!(is_allowed_request_origin(
            Some("http://localhost:3000"),
            Some("other.local"),
            None,
            None,
            false
        ));
    }
}
