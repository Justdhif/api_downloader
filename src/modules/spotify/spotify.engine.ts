import { AppError, ProviderTimeoutError } from "../../utils/errors.js";
import type { AppLogger } from "../../utils/logger.js";
import { executeWithTimeout } from "./spotify.providers.js";
import type {
  NormalizedDownload,
  NormalizedTrackData,
  ScraprSpotifyDownload,
  ScraprSpotifyResponse,
  SpotifyExtractionResult,
  SpotifyProvider,
} from "./spotify.types.js";
import { isSafeExternalHttpsUrl } from "./spotify.validator.js";

const IMAGE_TYPES = new Set(["image", "photo", "cover", "thumbnail"]);
const ALLOWED_AUDIO_TYPES = new Set(["audio", "mp3", "m4a", "flac", "ogg", "wav", "aac"]);
const IMAGE_FILE_EXT_REGEX = /\.(?:jpg|jpeg|png|webp|gif|svg)(?:\?.*)?$/i;

function normalizeDownloadItem(raw: ScraprSpotifyDownload): NormalizedDownload | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  if (!isSafeExternalHttpsUrl(raw.url)) {
    return null;
  }

  const rawType = typeof raw.type === "string" ? raw.type.trim().toLowerCase() : "";
  const rawQuality = typeof raw.quality === "string" ? raw.quality.trim() : "";

  if (IMAGE_TYPES.has(rawType) || rawQuality.toLowerCase().includes("cover")) {
    return null;
  }

  if (rawType !== "" && !ALLOWED_AUDIO_TYPES.has(rawType)) {
    return null;
  }

  if (rawType === "" && IMAGE_FILE_EXT_REGEX.test(raw.url)) {
    return null;
  }

  return {
    url: raw.url.trim(),
    type: rawType || "audio",
    quality: rawQuality || "unknown",
  };
}

function cleanOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Validates and normalizes a raw Scrapr provider response without fabricating missing fields.
 */
export function normalizeScraprResponse(raw: unknown): NormalizedTrackData | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const response = raw as Partial<ScraprSpotifyResponse>;
  if (response.status !== true || !response.result || typeof response.result !== "object") {
    return null;
  }

  const result = response.result;
  if (!Array.isArray(result.downloads) || result.downloads.length === 0) {
    return null;
  }

  const seenUrls = new Set<string>();
  const downloads: NormalizedDownload[] = [];
  for (const item of result.downloads) {
    const normalized = normalizeDownloadItem(item);
    if (normalized && !seenUrls.has(normalized.url)) {
      seenUrls.add(normalized.url);
      downloads.push(normalized);
    }
  }

  if (downloads.length === 0) {
    return null;
  }

  const normalizedData: NormalizedTrackData = {
    type: "audio",
    downloads,
  };

  const title = cleanOptionalString(result.title);
  if (title) normalizedData.title = title;

  const artist = cleanOptionalString(result.artist);
  if (artist) normalizedData.artist = artist;

  const album = cleanOptionalString(result.album);
  if (album) normalizedData.album = album;

  if (isSafeExternalHttpsUrl(result.thumbnail)) {
    normalizedData.thumbnail = result.thumbnail.trim();
  }

  if (
    typeof result.trackCount === "number" &&
    Number.isInteger(result.trackCount) &&
    result.trackCount > 0
  ) {
    normalizedData.trackCount = result.trackCount;
  }

  return normalizedData;
}

export interface SpotifyEngineConfig {
  providers: readonly SpotifyProvider[];
  providerTimeoutMs: number;
  extractionTimeoutMs: number;
  logger: AppLogger;
}

/**
 * Orchestrates controlled fallback extraction across configured Spotify providers.
 */
export class SpotifyExtractionEngine {
  private readonly providers: readonly SpotifyProvider[];
  private readonly providerTimeoutMs: number;
  private readonly extractionTimeoutMs: number;
  private readonly logger: AppLogger;

  constructor(config: SpotifyEngineConfig) {
    this.providers = config.providers;
    this.providerTimeoutMs = config.providerTimeoutMs;
    this.extractionTimeoutMs = config.extractionTimeoutMs;
    this.logger = config.logger;
  }

  public getEnabledProviderNames(): string[] {
    return this.providers.filter((p) => p.enabled).map((p) => p.name);
  }

  public async extract(canonicalUrl: string): Promise<SpotifyExtractionResult> {
    const activeProviders = this.providers.filter((provider) => provider.enabled);
    if (activeProviders.length === 0) {
      throw new AppError(
        "EXTRACTION_FAILED",
        502,
        "No Spotify extraction providers are currently enabled",
        { expose: true },
      );
    }

    const deadline = Date.now() + this.extractionTimeoutMs;
    let timeoutCount = 0;
    let attemptedCount = 0;

    for (const provider of activeProviders) {
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        timeoutCount += 1;
        this.logger.warn(
          { provider: provider.name },
          "Skipping provider because overall extraction timeout budget was exhausted",
        );
        break;
      }

      attemptedCount += 1;
      const timeoutMs = Math.min(this.providerTimeoutMs, remainingMs);
      const startedAt = Date.now();

      try {
        const rawResponse = await executeWithTimeout(
          () => provider.extract(canonicalUrl),
          provider.name,
          timeoutMs,
        );

        const durationMs = Date.now() - startedAt;
        const normalized = normalizeScraprResponse(rawResponse);

        if (!normalized) {
          const providerMessage =
            rawResponse && typeof rawResponse.message === "string"
              ? rawResponse.message
              : "Provider returned invalid or empty audio results";

          this.logger.warn(
            {
              provider: provider.name,
              durationMs,
              status: rawResponse?.status ?? false,
              reason: providerMessage,
            },
            "Spotify provider extraction failed validation",
          );
          continue;
        }

        this.logger.info(
          {
            provider: provider.name,
            durationMs,
            downloadCount: normalized.downloads.length,
          },
          "Spotify provider extraction succeeded",
        );

        return {
          data: normalized,
          provider: provider.name,
        };
      } catch (err) {
        const durationMs = Date.now() - startedAt;
        const isTimeout = err instanceof ProviderTimeoutError;
        if (isTimeout) {
          timeoutCount += 1;
        }

        this.logger.warn(
          {
            provider: provider.name,
            durationMs,
            timeout: isTimeout,
            reason: err instanceof Error ? err.message : "Unknown provider error",
          },
          "Spotify provider threw an error during extraction",
        );
      }
    }

    if (attemptedCount > 0 && timeoutCount === attemptedCount) {
      throw new AppError(
        "PROVIDER_TIMEOUT",
        504,
        "All Spotify extraction providers timed out",
        { expose: true },
      );
    }

    throw new AppError(
      "EXTRACTION_FAILED",
      502,
      "Unable to extract audio from this Spotify URL",
      { expose: true },
    );
  }
}
