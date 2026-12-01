import axios from "axios";
import type { AppLogger } from "../../utils/logger.js";
import { parseLrcLyrics, type TrackLyrics } from "./lrc-parser.js";

const LRCLIB_SEARCH_URL = "https://lrclib.net/api/search";
const LRCLIB_USER_AGENT = "MediaDownloaderAPI/1.0 (https://github.com/Justdhif/api_downloader)";
const MAX_LRCLIB_RESPONSE_BYTES = 512 * 1024; // 512 KB cap
const DEFAULT_MAX_CACHE_ENTRIES = 100;
const LYRICS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

interface LrclibRawItem {
  id?: number;
  trackName?: string;
  artistName?: string;
  duration?: number;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

export interface LyricsQuery {
  track: string;
  artist?: string;
  duration?: number;
}

export interface LyricsLookup {
  findLyrics(query: LyricsQuery): Promise<TrackLyrics | undefined>;
}

interface CacheEntry {
  value: TrackLyrics | undefined;
  expiresAt: number;
}

export interface LyricsServiceConfig {
  enabled: boolean;
  timeoutMs: number;
  logger: AppLogger;
}

/**
 * Fetches timestamped (LRC) and plain lyrics from LRCLIB with best-effort degradation.
 */
export class LrclibLyricsService implements LyricsLookup {
  private readonly enabled: boolean;
  private readonly timeoutMs: number;
  private readonly logger: AppLogger;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(config: LyricsServiceConfig) {
    this.enabled = config.enabled;
    this.timeoutMs = config.timeoutMs;
    this.logger = config.logger;
  }

  public async findLyrics(query: LyricsQuery): Promise<TrackLyrics | undefined> {
    if (!this.enabled) {
      return undefined;
    }

    const track = query.track.trim();
    const artist = query.artist?.trim();
    if (!track) {
      return undefined;
    }

    const cacheKey = `${track.toLowerCase()}::${(artist ?? "").toLowerCase()}`;
    const cached = this.getCached(cacheKey);
    if (cached !== null) {
      return cached;
    }

    try {
      const response = await axios.get<unknown>(LRCLIB_SEARCH_URL, {
        params: {
          track_name: track,
          ...(artist ? { artist_name: artist } : {}),
        },
        headers: {
          "User-Agent": LRCLIB_USER_AGENT,
          Accept: "application/json",
        },
        timeout: this.timeoutMs,
        maxContentLength: MAX_LRCLIB_RESPONSE_BYTES,
        maxBodyLength: MAX_LRCLIB_RESPONSE_BYTES,
      });

      const items = Array.isArray(response.data)
        ? (response.data as LrclibRawItem[])
        : [];

      const syncedMatch = items.find(
        (item) => typeof item?.syncedLyrics === "string" && item.syncedLyrics.trim().length > 0,
      );

      if (syncedMatch?.syncedLyrics) {
        const duration =
          typeof query.duration === "number" && query.duration > 0
            ? query.duration
            : typeof syncedMatch.duration === "number" && syncedMatch.duration > 0
              ? syncedMatch.duration
              : 215;

        const lines = parseLrcLyrics(syncedMatch.syncedLyrics, duration);
        if (lines.length > 0) {
          const lyrics: TrackLyrics = {
            source: "lrclib",
            ...(typeof syncedMatch.id === "number" ? { id: syncedMatch.id } : {}),
            ...(syncedMatch.trackName ? { trackName: syncedMatch.trackName } : {}),
            ...(syncedMatch.artistName ? { artistName: syncedMatch.artistName } : {}),
            ...(typeof syncedMatch.duration === "number"
              ? { duration: syncedMatch.duration }
              : {}),
            synced: true,
            lines,
            rawLrc: syncedMatch.syncedLyrics,
          };

          this.setCached(cacheKey, lyrics);
          return lyrics;
        }
      }

      const plainMatch = items.find(
        (item) => typeof item?.plainLyrics === "string" && item.plainLyrics.trim().length > 0,
      );

      if (plainMatch?.plainLyrics) {
        const lyrics: TrackLyrics = {
          source: "lrclib",
          ...(typeof plainMatch.id === "number" ? { id: plainMatch.id } : {}),
          ...(plainMatch.trackName ? { trackName: plainMatch.trackName } : {}),
          ...(plainMatch.artistName ? { artistName: plainMatch.artistName } : {}),
          ...(typeof plainMatch.duration === "number"
            ? { duration: plainMatch.duration }
            : {}),
          synced: false,
          lines: [],
          plainLyrics: plainMatch.plainLyrics,
        };

        this.setCached(cacheKey, lyrics);
        return lyrics;
      }

      this.setCached(cacheKey, undefined);
      return undefined;
    } catch (err) {
      this.logger.warn(
        {
          track,
          artist,
          reason: err instanceof Error ? err.message : "Unknown LRCLIB error",
        },
        "Failed to fetch lyrics from LRCLIB; continuing without lyrics",
      );
      return undefined;
    }
  }

  private getCached(key: string): TrackLyrics | undefined | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.cache.delete(key);
      return null;
    }
    return entry.value;
  }

  private setCached(key: string, value: TrackLyrics | undefined): void {
    if (this.cache.size >= DEFAULT_MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) {
        this.cache.delete(oldest);
      }
    }
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + LYRICS_CACHE_TTL_MS,
    });
  }
}
