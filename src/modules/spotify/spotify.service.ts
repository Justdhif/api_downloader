import { BoundedExtractionCache } from "../../core/extraction/cache.js";
import type { FallbackExtractionEngine } from "../../core/extraction/engine.js";
import type {
  MediaExtractionResult,
  NormalizedDownload,
  NormalizedMediaData,
} from "../../core/extraction/types.js";
import { extractTrackAndArtist } from "../../core/lyrics/lrc-parser.js";
import type { LyricsLookup } from "../../core/lyrics/lrclib.service.js";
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

export interface SpotifyResolveOptions {
  includeLyrics?: boolean;
}

/**
 * Application service for Spotify track metadata, audio link extraction, and optional lyrics enrichment.
 */
export class SpotifyService {
  private readonly engine: FallbackExtractionEngine;
  private readonly cache: BoundedExtractionCache;
  private readonly lyricsLookup?: LyricsLookup;

  constructor(
    engine: FallbackExtractionEngine,
    cacheTtlMs = 0,
    lyricsLookup?: LyricsLookup,
  ) {
    this.engine = engine;
    this.cache = new BoundedExtractionCache(cacheTtlMs);
    this.lyricsLookup = lyricsLookup;
  }

  public getMethods(): string[] {
    return this.engine.getEnabledProviderNames();
  }

  public async getTrack(
    rawUrl: unknown,
    options: SpotifyResolveOptions = {},
  ): Promise<SpotifyTrackResponse> {
    const extraction = await this.resolveTrack(rawUrl, options);
    return {
      success: true,
      data: extraction.data,
      provider: extraction.provider,
    };
  }

  public async getDownload(
    rawUrl: unknown,
    options: SpotifyResolveOptions = {},
  ): Promise<SpotifyDownloadResponse> {
    const extraction = await this.resolveTrack(rawUrl, options);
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

  private async resolveTrack(
    rawUrl: unknown,
    options: SpotifyResolveOptions,
  ): Promise<MediaExtractionResult> {
    const { canonicalUrl } = validateSpotifyTrackUrl(rawUrl);

    let extraction = this.cache.get(canonicalUrl);
    if (!extraction) {
      extraction = await this.engine.extract(canonicalUrl);
      this.cache.set(canonicalUrl, extraction);
    }

    const shouldIncludeLyrics = options.includeLyrics !== false;
    if (!shouldIncludeLyrics || !this.lyricsLookup) {
      return extraction;
    }

    const { track, artist } = extractTrackAndArtist(
      extraction.data.title,
      extraction.data.artist,
    );

    if (!track) {
      return extraction;
    }

    const lyrics = await this.lyricsLookup.findLyrics({ track, artist });
    if (!lyrics) {
      return extraction;
    }

    return {
      ...extraction,
      data: {
        ...extraction.data,
        lyrics,
      },
    };
  }
}
