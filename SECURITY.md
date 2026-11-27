# Security Policy & Production Hardening Checklist

## Reporting a Vulnerability
If you discover a security vulnerability in this project, please report it privately to the repository maintainers via GitHub Security Advisories instead of opening a public issue. Include reproduction steps and affected endpoints or components.

## Built-in Application Safeguards
- **Secrets Hygiene**: `.env*` files, private keys (`*.pem`, `*.key`), and service-account JSON credentials are excluded via `.gitignore`. All server secrets are injected via environment variables at runtime.
- **Authentication & Ownership**: All Cloud SQL routes (`/api/cloud/*`) require a verified Firebase ID token (`Authorization: Bearer <token>`) and enforce strict per-user ownership checks on every query, update, and deletion.
- **Firestore Access Control**: `firestore.rules` enforces default-deny rules, strict schema validation, immutable ownership fields, server timestamps, and room-membership isolation for players, block edits, and chat messages.
- **Abuse & DoS Defenses**: Express applies security response headers, tiered JSON payload caps (`64 KB` global, `5 MB` scoped exclusively to world saves), per-IP rate limiting across API routes, and WebSocket payload, connection, origin, and message-rate limits.
- **Safe External Links & Deserialization**: Dynamic external URLs are restricted to `https:`/`http:` schemes with `rel="noopener noreferrer"`, and imported world snapshots are validated against malformed coordinates, oversized arrays, and prototype-pollution keys.

## Pre-Publication Checklist (GitHub & Public Hosting)
Before publishing the repository or sharing the live deployment broadly:
1. **Verify Git History**: Run `git status` and confirm no `.env`, service-account JSON, or private credential files are tracked.
2. **Restrict the Browser Maps Key**: In Google Cloud Console → *APIs & Services → Credentials*, restrict `VITE_GOOGLE_MAPS_API_KEY` by **HTTP referrers** (your production domain only) and by **API restrictions** (Maps JavaScript API, Places API, Geocoding API, Elevation API, Weather API).
3. **Use Hosting Secrets**: Configure `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`, and `APP_URL` exclusively in your cloud provider's secret manager. Enable `SQL_SSL=true` when connecting over a public network instead of a local Cloud SQL Auth Proxy socket.
4. **Review `firestore.rules`**: Audit `firestore.rules` and re-deploy whenever multiplayer collections or access patterns change.
5. **Keep Dependencies Updated**: Periodically run dependency security audits (`npm audit` / `bun audit`) and upgrade patched packages.
