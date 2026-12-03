import type { IncomingMessage } from 'node:http';
import type { NextFunction, Request, Response } from 'express';

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix?: string;
  maxTrackedKeys?: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

/**
 * Extracts a normalized client identifier for rate limiting.
 * Relies on Express `trust proxy` when behind Cloud Run / reverse proxies.
 */
export function extractClientIp(req: Pick<Request, 'ip' | 'socket'>): string {
  const ip = typeof req.ip === 'string' && req.ip.trim() ? req.ip.trim() : req.socket?.remoteAddress || 'unknown';
  return ip.slice(0, 64);
}

/**
 * Security response headers middleware.
 * Intentionally omits X-Frame-Options and restrictive frame-ancestors so embedded preview hosts
 * continue working, and uses same-origin-allow-popups so Google OAuth popups succeed cleanly.
 */
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), payment=(), usb=(), magnetometer=(), gyroscope=()',
  );

  const isHttps =
    req.secure ||
    (typeof req.headers['x-forwarded-proto'] === 'string' &&
      req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase() === 'https');
  if (process.env.NODE_ENV === 'production' || isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}

/**
 * Creates a bounded, memory-safe fixed-window rate limiter middleware.
 * Automatically prunes expired buckets and caps tracked IPs to prevent memory exhaustion.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const windowMs = Math.max(1000, options.windowMs);
  const maxRequests = Math.max(1, options.maxRequests);
  const keyPrefix = options.keyPrefix || 'api';
  const maxTrackedKeys = Math.max(100, options.maxTrackedKeys ?? 5000);
  const buckets = new Map<string, RateBucket>();

  function prune(now: number): void {
    for (const [k, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(k);
      }
    }
    while (buckets.size >= maxTrackedKeys) {
      const oldestKey = buckets.keys().next().value;
      if (!oldestKey) break;
      buckets.delete(oldestKey);
    }
  }

  function check(clientKey: string, now = Date.now()): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const key = `${keyPrefix}:${clientKey}`;
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      if (buckets.size >= maxTrackedKeys) {
        prune(now);
      }
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - 1),
        retryAfterSec: Math.ceil(windowMs / 1000),
      };
    }

    if (existing.count >= maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - existing.count),
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    const ip = extractClientIp(req);
    const verdict = check(ip);
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(verdict.remaining));
    if (!verdict.allowed) {
      res.setHeader('Retry-After', String(verdict.retryAfterSec));
      res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
      return;
    }
    next();
  };

  return { middleware, check, reset: () => buckets.clear() };
}

/**
 * Validates that an incoming HTTP or WebSocket request originates from the same host
 * (or an explicitly configured APP_URL / localhost in non-production environments),
 * defending against Cross-Site WebSocket Hijacking and unauthorized cross-origin config reads.
 */
export function isAllowedRequestOrigin(
  req: Pick<IncomingMessage, 'headers'>,
  appUrlEnv = process.env.APP_URL,
): boolean {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const hostHeader = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
  const secFetchSite =
    typeof req.headers['sec-fetch-site'] === 'string'
      ? req.headers['sec-fetch-site'].trim().toLowerCase()
      : '';

  // Block explicit cross-site browser requests when Origin does not match Host
  if (secFetchSite === 'cross-site' && !originHeader) {
    return false;
  }

  if (!originHeader) {
    // Non-browser or same-origin GET without Origin header
    return true;
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  if (parsedOrigin.protocol !== 'https:' && parsedOrigin.protocol !== 'http:') {
    return false;
  }

  // Allow exact Host header match (handles reverse proxies and preview domains)
  if (hostHeader && parsedOrigin.host.toLowerCase() === hostHeader) {
    return true;
  }

  // Allow configured APP_URL origin if set
  if (appUrlEnv) {
    try {
      const configured = new URL(appUrlEnv);
      if (parsedOrigin.origin.toLowerCase() === configured.origin.toLowerCase()) {
        return true;
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }

  // Allow localhost / 127.0.0.1 in local development
  if (
    process.env.NODE_ENV !== 'production' &&
    (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1')
  ) {
    return true;
  }

  return false;
}
