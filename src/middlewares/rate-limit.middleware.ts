import { createHash } from "node:crypto";
import type { Context, MiddlewareHandler } from "hono";
import { jsonError } from "../utils/response.js";

export interface RateLimitConfig {
  windowMs: number;
  max: number;
  maxEntries?: number;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const DEFAULT_MAX_ENTRIES = 10_000;

function resolveClientIdentifier(c: Context): string {
  const apiKey = c.req.header("x-api-key")?.trim();
  if (apiKey) {
    const hash = createHash("sha256").update(apiKey, "utf8").digest("hex").slice(0, 16);
    return `key:${hash}`;
  }

  const netlifyIp = c.req.header("x-nf-client-connection-ip")?.trim();
  if (netlifyIp) {
    return `ip:${netlifyIp}`;
  }

  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) {
    const firstIp = forwarded.split(",")[0]?.trim();
    if (firstIp) {
      return `ip:${firstIp}`;
    }
  }

  const realIp = c.req.header("x-real-ip")?.trim();
  if (realIp) {
    return `ip:${realIp}`;
  }

  return "ip:unknown";
}

/**
 * In-memory fixed-window rate limiter with bounded storage (serverless-safe, no background timers).
 */
export function createRateLimitMiddleware(config: RateLimitConfig): MiddlewareHandler {
  const buckets = new Map<string, RateLimitBucket>();
  const maxEntries = config.maxEntries ?? DEFAULT_MAX_ENTRIES;

  function pruneExpired(now: number): void {
    if (buckets.size < maxEntries) {
      return;
    }

    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) {
        buckets.delete(key);
      }
    }

    // Evict oldest entries if map is still at capacity under heavy unique-key traffic.
    while (buckets.size >= maxEntries) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  return async (c, next) => {
    const now = Date.now();
    const clientKey = resolveClientIdentifier(c);
    let bucket = buckets.get(clientKey);

    if (!bucket || bucket.resetAt <= now) {
      pruneExpired(now);
      bucket = {
        count: 0,
        resetAt: now + config.windowMs,
      };
      buckets.set(clientKey, bucket);
    }

    bucket.count += 1;

    const remaining = Math.max(0, config.max - bucket.count);
    const resetSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

    c.header("X-RateLimit-Limit", String(config.max));
    c.header("X-RateLimit-Remaining", String(remaining));
    c.header("X-RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > config.max) {
      c.header("Retry-After", String(resetSeconds));
      return jsonError(
        c,
        "RATE_LIMITED",
        "Too many requests. Please try again later.",
        429,
      );
    }

    await next();
  };
}
