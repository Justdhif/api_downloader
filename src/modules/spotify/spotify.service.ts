import { BoundedExtractionCache } from "../../core/extraction/cache.js";
import type { FallbackExtractionEngine } from "../../core/extraction/engine.js";
import type {
  MediaExtractionResult,
  NormalizedDownload,
  NormalizedMediaData,
} from "../../core/extraction/types.js";
import { validateSpotifyTrackUrl } from "./spotify.validator.js";

export interface SpotifyTrackResponse {
  success: true;
  data: NormalizedMediaData;
  provider: string;
}

export interface SpotifyDownloadResponse {
  success: true;
  message: string;
  data: NormalizedMediaData & {
    primaryDownload: NormalizedDownload;
  };
  provider: string;
}

/**
 * Application service for Spotify track metadata and audio link extraction.
 */
export class SpotifyService {
  private readonly engine: FallbackExtractionEngine;
  private readonly cache: BoundedExtractionCache;

  constructor(engine: FallbackExtractionEngine, cacheTtlMs = 0) {
    this.engine = engine;
    this.cache = new BoundedExtractionCache(cacheTtlMs);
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

  private async resolveTrack(rawUrl: unknown): Promise<MediaExtractionResult> {
    const { canonicalUrl } = validateSpotifyTrackUrl(rawUrl);

    const cached = this.cache.get(canonicalUrl);
    if (cached) {
      return cached;
    }

    const result = await this.engine.extract(canonicalUrl);
    this.cache.set(canonicalUrl, result);
    return result;
  }
}
