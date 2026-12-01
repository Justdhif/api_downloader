import { AppError, ProviderTimeoutError } from "../../utils/errors.js";
import type { AppLogger } from "../../utils/logger.js";
import { executeWithTimeout } from "./timeout.js";
import type {
  MediaExtractionResult,
  MediaKind,
  MediaProvider,
  NormalizedDownload,
  NormalizedMediaData,
  ScraprDownloadItem,
  ScraprMediaResponse,
} from "./types.js";
import { isSafeExternalHttpsUrl } from "./url-safety.js";

const IMAGE_TYPES = new Set(["image", "photo", "cover", "thumbnail"]);
const AUDIO_TYPES = new Set(["audio", "music", "mp3", "m4a", "flac", "ogg", "wav", "aac"]);
const VIDEO_TYPES = new Set(["video", "mp4", "webm", "mov"]);
const IMAGE_FILE_EXT_REGEX = /\.(?:jpg|jpeg|png|webp|gif|svg)(?:\?.*)?$/i;

export interface NormalizationOptions {
  mediaKind: MediaKind;
  audioOnly?: boolean;
}

function normalizeDownloadItem(
  raw: ScraprDownloadItem,
  options: NormalizationOptions,
): NormalizedDownload | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  if (!isSafeExternalHttpsUrl(raw.url)) {
    return null;
  }

  const rawType = typeof raw.type === "string" ? raw.type.trim().toLowerCase() : "";
  const rawQuality = typeof raw.quality === "string" ? raw.quality.trim() : "";

  if (options.audioOnly) {
    if (IMAGE_TYPES.has(rawType) || rawQuality.toLowerCase().includes("cover")) {
      return null;
    }
    if (rawType !== "" && !AUDIO_TYPES.has(rawType)) {
      return null;
    }
    if (rawType === "" && IMAGE_FILE_EXT_REGEX.test(raw.url)) {
      return null;
    }
  } else if (
    rawType !== "" &&
    !AUDIO_TYPES.has(rawType) &&
    !VIDEO_TYPES.has(rawType) &&
    !IMAGE_TYPES.has(rawType)
  ) {
    return null;
  }

  const normalized: NormalizedDownload = {
    url: raw.url.trim(),
    type: rawType || options.mediaKind,
    quality: rawQuality || "unknown",
  };

  if (isSafeExternalHttpsUrl(raw.thumbnail)) {
    normalized.thumbnail = raw.thumbnail.trim();
  }

  return normalized;
}

function cleanOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function cleanAuthor(value: unknown): string | undefined {
  if (typeof value === "string") {
    return cleanOptionalString(value);
  }
  if (value && typeof value === "object") {
    const obj = value as { name?: unknown; username?: unknown };
    return cleanOptionalString(obj.name) ?? cleanOptionalString(obj.username);
  }
  return undefined;
}

function inferMediaKind(
  downloads: readonly NormalizedDownload[],
  fallbackKind: MediaKind,
): MediaKind {
  if (fallbackKind !== "media") {
    return fallbackKind;
  }

  const hasVideo = downloads.some((d) => VIDEO_TYPES.has(d.type));
  const hasImage = downloads.some((d) => IMAGE_TYPES.has(d.type));
  const hasAudio = downloads.some((d) => AUDIO_TYPES.has(d.type));

  if (hasVideo && !hasImage) return "video";
  if (hasImage && !hasVideo) return "image";
  if (hasAudio && !hasVideo && !hasImage) return "audio";
  return "media";
}

/**
 * Validates and normalizes a raw Scrapr response across media types without fabricating fields.
 */
export function normalizeMediaResponse(
  raw: unknown,
  options: NormalizationOptions = { mediaKind: "media" },
): NormalizedMediaData | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const response = raw as Partial<ScraprMediaResponse>;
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
    const normalized = normalizeDownloadItem(item, options);
    if (normalized && !seenUrls.has(normalized.url)) {
      seenUrls.add(normalized.url);
      downloads.push(normalized);
    }
  }

  if (downloads.length === 0) {
    return null;
  }

  const normalizedData: NormalizedMediaData = {
    type: inferMediaKind(downloads, options.mediaKind),
    downloads,
  };

  const title = cleanOptionalString(result.title);
  if (title) normalizedData.title = title;

  const artist = cleanOptionalString(result.artist);
  if (artist) normalizedData.artist = artist;

  const author = cleanAuthor(result.author);
  if (author) normalizedData.author = author;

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

export interface FallbackEngineConfig {
  platform: string;
  providers: readonly MediaProvider[];
  providerTimeoutMs: number;
  extractionTimeoutMs: number;
  logger: AppLogger;
  normalization?: NormalizationOptions;
}

/**
 * Generic multi-provider fallback extraction engine reusable across any media platform.
 */
export class FallbackExtractionEngine {
  private readonly platform: string;
  private readonly providers: readonly MediaProvider[];
  private readonly providerTimeoutMs: number;
  private readonly extractionTimeoutMs: number;
  private readonly logger: AppLogger;
  private readonly normalization: NormalizationOptions;

  constructor(config: FallbackEngineConfig) {
    this.platform = config.platform;
    this.providers = config.providers;
    this.providerTimeoutMs = config.providerTimeoutMs;
    this.extractionTimeoutMs = config.extractionTimeoutMs;
    this.logger = config.logger;
    this.normalization = config.normalization ?? { mediaKind: "media" };
  }

  public getEnabledProviderNames(): string[] {
    return this.providers.filter((p) => p.enabled).map((p) => p.name);
  }

  public async extract(canonicalUrl: string): Promise<MediaExtractionResult> {
    const activeProviders = this.providers.filter((provider) => provider.enabled);
    if (activeProviders.length === 0) {
      throw new AppError(
        "EXTRACTION_FAILED",
        502,
        `No ${this.platform} extraction providers are currently enabled`,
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
          { platform: this.platform, provider: provider.name },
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
        const normalized = normalizeMediaResponse(rawResponse, this.normalization);

        if (!normalized) {
          const providerMessage =
            rawResponse && typeof rawResponse.message === "string"
              ? rawResponse.message
              : "Provider returned invalid or empty media results";

          this.logger.warn(
            {
              platform: this.platform,
              provider: provider.name,
              durationMs,
              status: rawResponse?.status ?? false,
              reason: providerMessage,
            },
            "Media provider extraction failed validation",
          );
          continue;
        }

        this.logger.info(
          {
            platform: this.platform,
            provider: provider.name,
            durationMs,
            downloadCount: normalized.downloads.length,
          },
          "Media provider extraction succeeded",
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
            platform: this.platform,
            provider: provider.name,
            durationMs,
            timeout: isTimeout,
            reason: err instanceof Error ? err.message : "Unknown provider error",
          },
          "Media provider threw an error during extraction",
        );
      }
    }

    if (attemptedCount > 0 && timeoutCount === attemptedCount) {
      throw new AppError(
        "PROVIDER_TIMEOUT",
        504,
        `All ${this.platform} extraction providers timed out`,
        { expose: true },
      );
    }

    throw new AppError(
      "EXTRACTION_FAILED",
      502,
      `Unable to extract media from this ${this.platform} URL`,
      { expose: true },
    );
  }
}
