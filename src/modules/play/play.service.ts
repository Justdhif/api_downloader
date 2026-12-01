import { BoundedExtractionCache } from "../../core/extraction/cache.js";
import type { FallbackExtractionEngine } from "../../core/extraction/engine.js";
import type {
  MediaExtractionResult,
  NormalizedDownload,
  NormalizedMediaData,
} from "../../core/extraction/types.js";
import { extractTrackAndArtist, type TrackLyrics } from "../../core/lyrics/lrc-parser.js";
import type { LyricsLookup } from "../../core/lyrics/lrclib.service.js";
import { AppError } from "../../utils/errors.js";
import { validateSpotifyTrackUrl } from "../spotify/spotify.validator.js";
import { validateYouTubeUrl } from "../youtube/youtube.validator.js";
import type { SongSearchClient } from "./song-search.js";

const MAX_TEXT_QUERY_LENGTH = 200;
const URL_LIKE_PREFIX_REGEX = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
const SPOTIFY_HOSTS = new Set(["open.spotify.com"]);
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

export type PlayInputType = "spotify" | "youtube" | "query";

export interface PlayAudioDescriptor {
  url: string;
  type: string;
  quality: string;
  mimeType: string;
  duration?: number;
  streamPath: string;
}

export interface PlayResponseData extends NormalizedMediaData {
  sourceUrl: string;
  duration?: number;
  audio: PlayAudioDescriptor;
  lyrics?: TrackLyrics;
}

export interface PlayResponse {
  success: true;
  inputType: PlayInputType;
  data: PlayResponseData;
  provider: string;
}

export interface PlayResolveOptions {
  includeLyrics?: boolean;
}

export interface PlayServiceConfig {
  spotifyEngine: FallbackExtractionEngine;
  youtubeEngine: FallbackExtractionEngine;
  songSearch: SongSearchClient;
  lyricsLookup?: LyricsLookup;
  cacheTtlMs?: number;
}

function classifyPlayInput(rawInput: unknown): {
  type: PlayInputType;
  value: string;
} {
  if (typeof rawInput !== "string") {
    throw new AppError(
      "INVALID_QUERY",
      400,
      "Query parameter 'q' (or 'url') is required",
    );
  }

  const trimmed = rawInput.trim();
  if (trimmed.length === 0) {
    throw new AppError(
      "INVALID_QUERY",
      400,
      "Query parameter 'q' (or 'url') must not be empty",
    );
  }

  if (trimmed.toLowerCase().startsWith("spotify:")) {
    const validated = validateSpotifyTrackUrl(trimmed);
    return { type: "spotify", value: validated.canonicalUrl };
  }

  if (URL_LIKE_PREFIX_REGEX.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new AppError("INVALID_URL", 400, "Malformed URL provided");
    }

    const host = parsed.hostname.toLowerCase();
    if (SPOTIFY_HOSTS.has(host)) {
      const validated = validateSpotifyTrackUrl(trimmed);
      return { type: "spotify", value: validated.canonicalUrl };
    }

    if (YOUTUBE_HOSTS.has(host)) {
      const validated = validateYouTubeUrl(trimmed);
      return { type: "youtube", value: validated.canonicalUrl };
    }

    throw new AppError(
      "INVALID_URL",
      400,
      "Unsupported URL. Provide a Spotify/YouTube link or a song title + artist search query",
    );
  }

  if (trimmed.length > MAX_TEXT_QUERY_LENGTH) {
    throw new AppError(
      "INVALID_QUERY",
      400,
      "Search query exceeds maximum allowed length",
    );
  }

  return { type: "query", value: trimmed };
}

/**
 * Unified play service supporting Spotify URLs, YouTube URLs, and "title + artist" text queries.
 * Returns track metadata, playable/streamable audio info, and optional timestamped lyrics.
 */
export class PlayService {
  private readonly spotifyEngine: FallbackExtractionEngine;
  private readonly youtubeEngine: FallbackExtractionEngine;
  private readonly songSearch: SongSearchClient;
  private readonly lyricsLookup?: LyricsLookup;
  private readonly cache: BoundedExtractionCache;

  constructor(config: PlayServiceConfig) {
    this.spotifyEngine = config.spotifyEngine;
    this.youtubeEngine = config.youtubeEngine;
    this.songSearch = config.songSearch;
    this.lyricsLookup = config.lyricsLookup;
    this.cache = new BoundedExtractionCache(config.cacheTtlMs ?? 0);
  }

  public async play(
    rawInput: unknown,
    options: PlayResolveOptions = {},
  ): Promise<PlayResponse> {
    const classified = classifyPlayInput(rawInput);

    let sourceUrl = classified.value;
    let extraction: MediaExtractionResult | undefined;
    let duration: number | undefined;
    let metaOverrides: {
      title?: string;
      artist?: string;
      album?: string;
      thumbnail?: string;
    } = {};

    if (classified.type === "spotify") {
      extraction = await this.extractWithCache(
        `spotify:${sourceUrl}`,
        () => this.spotifyEngine.extract(sourceUrl),
      );
    } else if (classified.type === "youtube") {
      extraction = await this.extractWithCache(
        `youtube:${sourceUrl}`,
        () => this.youtubeEngine.extract(sourceUrl),
      );
    } else {
      const [catalogMeta, youtubeUrl] = await Promise.all([
        this.songSearch.searchMetadata(classified.value),
        this.songSearch.searchYouTubeUrl(classified.value),
      ]);

      if (!youtubeUrl) {
        throw new AppError(
          "EXTRACTION_FAILED",
          502,
          "No playable audio found for this song query",
          { expose: true },
        );
      }

      sourceUrl = youtubeUrl;
      extraction = await this.extractWithCache(
        `youtube:${youtubeUrl}`,
        () => this.youtubeEngine.extract(youtubeUrl),
      );

      if (catalogMeta) {
        duration = catalogMeta.duration;
        metaOverrides = {
          ...(catalogMeta.title ? { title: catalogMeta.title } : {}),
          ...(catalogMeta.artist ? { artist: catalogMeta.artist } : {}),
          ...(catalogMeta.album ? { album: catalogMeta.album } : {}),
          ...(catalogMeta.thumbnail ? { thumbnail: catalogMeta.thumbnail } : {}),
        };
      }
    }

    const mergedData: NormalizedMediaData = {
      ...extraction.data,
      ...metaOverrides,
    };

    let lyrics: TrackLyrics | undefined;
    if (options.includeLyrics !== false && this.lyricsLookup) {
      const { track, artist } = extractTrackAndArtist(
        mergedData.title,
        mergedData.artist,
      );
      if (track) {
        lyrics = await this.lyricsLookup.findLyrics({ track, artist, duration });
        if (duration === undefined && typeof lyrics?.duration === "number") {
          duration = lyrics.duration;
        }
      }
    }

    const primaryDownload: NormalizedDownload = mergedData.downloads[0]!;
    const audio: PlayAudioDescriptor = {
      url: primaryDownload.url,
      type: primaryDownload.type,
      quality: primaryDownload.quality,
      mimeType: "audio/mpeg",
      ...(duration !== undefined ? { duration } : {}),
      streamPath: `/api/audio/stream?q=${encodeURIComponent(sourceUrl)}`,
    };

    return {
      success: true,
      inputType: classified.type,
      data: {
        ...mergedData,
        sourceUrl,
        ...(duration !== undefined ? { duration } : {}),
        audio,
        ...(lyrics ? { lyrics } : {}),
      },
      provider: extraction.provider,
    };
  }

  private async extractWithCache(
    cacheKey: string,
    loader: () => Promise<MediaExtractionResult>,
  ): Promise<MediaExtractionResult> {
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const result = await loader();
    this.cache.set(cacheKey, result);
    return result;
  }
}
