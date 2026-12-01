import type { SpotifyExtractionEngine } from "./spotify.engine.js";
import type {
  NormalizedDownload,
  NormalizedTrackData,
  SpotifyExtractionResult,
} from "./spotify.types.js";
import {
  extractJwtExpiryMs,
  validateSpotifyTrackUrl,
} from "./spotify.validator.js";

interface CacheEntry {
  value: SpotifyExtractionResult;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 100;

export interface SpotifyTrackResponse {
  success: true;
  data: NormalizedTrackData;
  provider: string;
}

export interface SpotifyDownloadResponse {
  success: true;
  message: string;
  data: NormalizedTrackData & {
    primaryDownload: NormalizedDownload;
  };
  provider: string;
}

/**
 * Application service coordinating URL validation, short-lived bounded caching, and extraction.
 */
export class SpotifyService {
  private readonly engine: SpotifyExtractionEngine;
  private readonly cacheTtlMs: number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(engine: SpotifyExtractionEngine, cacheTtlMs = 0) {
    this.engine = engine;
    this.cacheTtlMs = Math.max(0, cacheTtlMs);
  }

  public getMethods(): string[] {
    return this.engine.getEnabledProviderNames();
  }

  public async getTrack(rawUrl: unknown): Promise<SpotifyTrackResponse> {
    const extraction = await this.resolveTrack(rawUrl);
    return {
      success: true,
      data: extraction.data,
      provider: extraction.provider,
    };
  }

  public async getDownload(rawUrl: unknown): Promise<SpotifyDownloadResponse> {
    const extraction = await this.resolveTrack(rawUrl);
    const primaryDownload = extraction.data.downloads[0]!;

    return {
      success: true,
      message: "Audio download URLs resolved; file has not been downloaded by the server",
      data: {
        ...extraction.data,
        primaryDownload,
      },
      provider: extraction.provider,
    };
  }

  private async resolveTrack(rawUrl: unknown): Promise<SpotifyExtractionResult> {
    const { canonicalUrl } = validateSpotifyTrackUrl(rawUrl);

    if (this.cacheTtlMs > 0) {
      const cached = this.getFromCache(canonicalUrl);
      if (cached) {
        return cached;
      }
    }

    const result = await this.engine.extract(canonicalUrl);

    if (this.cacheTtlMs > 0) {
      this.setInCache(canonicalUrl, result);
    }

    return result;
  }

  private getFromCache(key: string): SpotifyExtractionResult | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;

    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return undefined;
    }

    return entry.value;
  }

  private setInCache(key: string, value: SpotifyExtractionResult): void {
    const now = Date.now();
    let expiresAt = now + this.cacheTtlMs;

    for (const dl of value.data.downloads) {
      const tokenExp = extractJwtExpiryMs(dl.url);
      if (tokenExp !== undefined) {
        // Leave a 5-second safety margin before token expiration.
        expiresAt = Math.min(expiresAt, tokenExp - 5_000);
      }
    }

    if (expiresAt <= now) {
      return;
    }

    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }

    this.cache.set(key, { value, expiresAt });
  }
}
