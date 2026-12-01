import type { MediaExtractionResult } from "./types.js";
import { extractJwtExpiryMs } from "./url-safety.js";

interface CacheEntry {
  value: MediaExtractionResult;
  expiresAt: number;
}

const DEFAULT_MAX_CACHE_ENTRIES = 100;

/**
 * Bounded in-memory TTL cache that automatically respects short-lived JWT token expiration.
 */
export class BoundedExtractionCache {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(ttlMs = 0, maxEntries = DEFAULT_MAX_CACHE_ENTRIES) {
    this.ttlMs = Math.max(0, ttlMs);
    this.maxEntries = maxEntries;
  }

  public get isEnabled(): boolean {
    return this.ttlMs > 0;
  }

  public get(key: string): MediaExtractionResult | undefined {
    if (!this.isEnabled) return undefined;

    const entry = this.cache.get(key);
    if (!entry) return undefined;

    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return undefined;
    }

    return entry.value;
  }

  public set(key: string, value: MediaExtractionResult): void {
    if (!this.isEnabled) return;

    const now = Date.now();
    let expiresAt = now + this.ttlMs;

    for (const dl of value.data.downloads) {
      const tokenExp = extractJwtExpiryMs(dl.url);
      if (tokenExp !== undefined) {
        expiresAt = Math.min(expiresAt, tokenExp - 5_000);
      }
    }

    if (expiresAt <= now) {
      return;
    }

    if (this.cache.size >= this.maxEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }

    this.cache.set(key, { value, expiresAt });
  }
}
