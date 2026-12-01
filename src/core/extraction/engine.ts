import { AppError, ProviderTimeoutError } from "../../utils/errors.js";
import type { AppLogger } from "../../utils/logger.js";
import { executeWithTimeout } from "./timeout.js";
import type {
  MediaAuthorProfile,
  MediaExtractionResult,
  MediaKind,
  MediaPreviews,
  MediaProvider,
  MediaStats,
  MediaVideoPreview,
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

function cleanAuthor(value: unknown): {
  author?: string;
  authorProfile?: MediaAuthorProfile;
} {
  if (typeof value === "string") {
    const cleaned = cleanOptionalString(value);
    return cleaned ? { author: cleaned } : {};
  }
  if (value && typeof value === "object") {
    const obj = value as { name?: unknown; username?: unknown; avatar?: unknown };
    const name = cleanOptionalString(obj.name);
    const username = cleanOptionalString(obj.username);
    const avatar = isSafeExternalHttpsUrl(obj.avatar) ? obj.avatar.trim() : undefined;

    const profile: MediaAuthorProfile = {
      ...(name ? { name } : {}),
      ...(username ? { username } : {}),
      ...(avatar ? { avatar } : {}),
    };

    const primaryAuthor = name ?? username;
    return {
      ...(primaryAuthor ? { author: primaryAuthor } : {}),
      ...(Object.keys(profile).length > 0 ? { authorProfile: profile } : {}),
    };
  }
  return {};
}

function cleanNonNegativeCount(...candidates: unknown[]): number | undefined {
  for (const raw of candidates) {
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
      return Math.trunc(raw);
    }
  }
  return undefined;
}

function extractStats(rawStats: unknown): MediaStats | undefined {
  if (!rawStats || typeof rawStats !== "object") {
    return undefined;
  }

  const s = rawStats as Record<string, unknown>;
  const likes = cleanNonNegativeCount(s.likes, s.likeCount, s.diggCount, s.digg_count);
  const views = cleanNonNegativeCount(s.views, s.playCount, s.play_count);
  const comments = cleanNonNegativeCount(s.comments, s.commentCount, s.comment_count);
  const shares = cleanNonNegativeCount(s.shares, s.shareCount, s.share_count);
  const saves = cleanNonNegativeCount(s.saves, s.collectCount, s.collect_count);

  const stats: MediaStats = {
    ...(likes !== undefined ? { likes } : {}),
    ...(views !== undefined ? { views } : {}),
    ...(comments !== undefined ? { comments } : {}),
    ...(shares !== undefined ? { shares } : {}),
    ...(saves !== undefined ? { saves } : {}),
  };

  return Object.keys(stats).length > 0 ? stats : undefined;
}

/**
 * Builds structured photo/video/audio preview collections from normalized downloads and thumbnail.
 */
export function buildMediaPreviews(
  downloads: readonly NormalizedDownload[],
  thumbnail?: string,
): MediaPreviews {
  const photos: string[] = [];
  const seenPhotos = new Set<string>();
  const videos: MediaVideoPreview[] = [];
  const audios: string[] = [];
  const seenAudios = new Set<string>();

  for (const item of downloads) {
    const itemType = item.type.toLowerCase();
    if (IMAGE_TYPES.has(itemType)) {
      if (!seenPhotos.has(item.url)) {
        seenPhotos.add(item.url);
        photos.push(item.url);
      }
    } else if (VIDEO_TYPES.has(itemType)) {
      videos.push({
        url: item.url,
        quality: item.quality,
        ...(item.thumbnail ? { thumbnail: item.thumbnail } : {}),
      });
    } else if (AUDIO_TYPES.has(itemType)) {
      if (!seenAudios.has(item.url)) {
        seenAudios.add(item.url);
        audios.push(item.url);
      }
    }
  }

  const resolvedThumbnail = thumbnail ?? photos[0] ?? videos[0]?.thumbnail;

  return {
    ...(resolvedThumbnail ? { thumbnail: resolvedThumbnail } : {}),
    photos,
    videos,
    audios,
    mediaCount: photos.length + videos.length,
  };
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

  const caption = cleanOptionalString(result.caption);
  if (caption) normalizedData.caption = caption;

  const artist = cleanOptionalString(result.artist);
  if (artist) normalizedData.artist = artist;

  const { author, authorProfile } = cleanAuthor(result.author);
  if (author) normalizedData.author = author;
  if (authorProfile) normalizedData.authorProfile = authorProfile;

  const stats = extractStats(result.stats);
  if (stats) normalizedData.stats = stats;

  if (
    typeof result.duration === "number" &&
    Number.isFinite(result.duration) &&
    result.duration > 0
  ) {
    normalizedData.duration = Math.round(result.duration);
  }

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
