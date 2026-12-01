import axios from "axios";
import type { AppLogger } from "../../utils/logger.js";

const ITUNES_SEARCH_URL = "https://itunes.apple.com/search";
const YOUTUBE_SEARCH_URL = "https://www.youtube.com/results";
const YOUTUBE_VIDEO_ID_REGEX = /"videoId":"([A-Za-z0-9_-]{11})"/;
const SEARCH_TIMEOUT_MS = 5000;

export interface SongMetadata {
  title?: string;
  artist?: string;
  album?: string;
  thumbnail?: string;
  duration?: number;
}

export interface SongSearchClient {
  searchMetadata(query: string): Promise<SongMetadata | undefined>;
  searchYouTubeUrl(query: string): Promise<string | undefined>;
}

interface ItunesSearchResult {
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  trackTimeMillis?: number;
}

/**
 * Searches public iTunes catalog (for clean song metadata + HD cover + duration)
 * and YouTube search results (for playable audio source URL) without API keys.
 */
export class PublicSongSearchClient implements SongSearchClient {
  private readonly logger: AppLogger;

  constructor(logger: AppLogger) {
    this.logger = logger;
  }

  public async searchMetadata(query: string): Promise<SongMetadata | undefined> {
    try {
      const response = await axios.get<{ results?: ItunesSearchResult[] }>(
        ITUNES_SEARCH_URL,
        {
          params: {
            term: query,
            media: "music",
            entity: "song",
            limit: 1,
          },
          timeout: SEARCH_TIMEOUT_MS,
          maxContentLength: 256 * 1024,
        },
      );

      const item = response.data?.results?.[0];
      if (!item) return undefined;

      const duration =
        typeof item.trackTimeMillis === "number" && item.trackTimeMillis > 0
          ? Math.round(item.trackTimeMillis / 1000)
          : undefined;

      const thumbnail =
        typeof item.artworkUrl100 === "string" && item.artworkUrl100.startsWith("https://")
          ? item.artworkUrl100.replace("100x100bb", "600x600bb")
          : undefined;

      return {
        ...(item.trackName ? { title: item.trackName.trim() } : {}),
        ...(item.artistName ? { artist: item.artistName.trim() } : {}),
        ...(item.collectionName ? { album: item.collectionName.trim() } : {}),
        ...(thumbnail ? { thumbnail } : {}),
        ...(duration !== undefined ? { duration } : {}),
      };
    } catch (err) {
      this.logger.warn(
        { query, reason: err instanceof Error ? err.message : "Unknown error" },
        "iTunes metadata lookup failed; continuing with YouTube metadata",
      );
      return undefined;
    }
  }

  public async searchYouTubeUrl(query: string): Promise<string | undefined> {
    try {
      const searchQuery = `${query} audio`;
      const response = await axios.get<string>(YOUTUBE_SEARCH_URL, {
        params: { search_query: searchQuery },
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: SEARCH_TIMEOUT_MS,
        maxContentLength: 2 * 1024 * 1024,
      });

      const html = typeof response.data === "string" ? response.data : "";
      const match = YOUTUBE_VIDEO_ID_REGEX.exec(html);
      const videoId = match?.[1];
      return videoId ? `https://www.youtube.com/watch?v=${videoId}` : undefined;
    } catch (err) {
      this.logger.warn(
        { query, reason: err instanceof Error ? err.message : "Unknown error" },
        "YouTube search lookup failed",
      );
      return undefined;
    }
  }
}
