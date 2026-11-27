const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;

/**
 * Strips ASCII control characters from untrusted text while preserving
 * normal printable Unicode characters (including Cyrillic and emojis).
 */
export function stripControlChars(raw: string, preserveNewlines = false): string {
  if (preserveNewlines) {
    return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  }
  return raw.replace(CONTROL_CHARS_RE, '');
}

/**
 * Validates and sanitizes an external URL before rendering in an <a href> or opening.
 * Strictly allows only http: and https: protocols (blocking javascript:, data:, vbscript:, file:, etc.)
 * and rejects embedded credentials or control characters.
 * Optionally restricts hostnames to an explicit allowlist of exact domains or suffixes.
 */
export function sanitizeExternalUrl(
  raw: unknown,
  allowedHostSuffixes?: readonly string[],
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (CONTROL_CHARS_RE.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  // Reject embedded credentials (e.g. https://user:pass@evil.example)
  if (parsed.username || parsed.password) {
    return null;
  }

  if (allowedHostSuffixes && allowedHostSuffixes.length > 0) {
    const host = parsed.hostname.toLowerCase();
    const matched = allowedHostSuffixes.some((suffix) => {
      const cleanSuffix = suffix.toLowerCase().replace(/^\./, '');
      return host === cleanSuffix || host.endsWith(`.${cleanSuffix}`);
    });
    if (!matched) return null;
  }

  return parsed.toString();
}

/**
 * Recursively checks a deserialized JSON value for prototype-pollution keys
 * (__proto__, constructor, prototype) and excessive nesting depth.
 */
export function hasDangerousObjectKeys(value: unknown, maxDepth = 12): boolean {
  const visited = new WeakSet<object>();

  function walk(node: unknown, depth: number): boolean {
    if (depth > maxDepth) return true;
    if (!node || typeof node !== 'object') return false;
    if (visited.has(node)) return false;
    visited.add(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        if (walk(node[i], depth + 1)) return true;
      }
      return false;
    }

    for (const key of Object.keys(node as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(key)) return true;
      if (walk((node as Record<string, unknown>)[key], depth + 1)) return true;
    }
    return false;
  }

  return walk(value, 0);
}
