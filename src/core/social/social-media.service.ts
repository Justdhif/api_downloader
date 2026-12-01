import { BoundedExtractionCache } from "../extraction/cache.js";
import { buildMediaPreviews, type FallbackExtractionEngine } from "../extraction/engine.js";
import type { MediaResolveOptions, UrlValidatorFn } from "../extraction/service.js";
import type {
  MediaAuthorProfile,
  MediaExtractionResult,
  MediaStats,
  NormalizedDownload,
  NormalizedMediaData,
  SocialMediaType,
} from "../extraction/types.js";
import type { SocialPostMetadata } from "./social-metadata.js";

const GENERIC_PLACEHOLDER_TITLES = new Set([
  "instagram media",
  "tiktok content",
  "tiktok video",
]);

export interface SocialMediaInfoResponse {
  success: true;
  data: NormalizedMediaData;
  provider: string;
}

export interface SocialMediaDownloadResponse {
  success: true;
  message: string;
  data: NormalizedMediaData & {
    primaryDownload: NormalizedDownload;
  };
  provider: string;
}

export type SocialMetadataFetcher = (
  canonicalUrl: string,
) => Promise<SocialPostMetadata | undefined>;

export interface SocialMediaServiceConfig {
  engine: FallbackExtractionEngine;
  validateUrl: UrlValidatorFn;
  cacheTtlMs?: number;
  fetchMetadata?: SocialMetadataFetcher;
  inferMediaType?: (canonicalUrl: string, data: NormalizedMediaData) => SocialMediaType;
}

function mergeAuthorProfiles(
  base?: MediaAuthorProfile,
  extra?: MediaAuthorProfile,
): MediaAuthorProfile | undefined {
  const merged: MediaAuthorProfile = {
    ...(extra?.name ?? base?.name ? { name: base?.name ?? extra?.name } : {}),
    ...(extra?.username ?? base?.username
      ? { username: base?.username ?? extra?.username }
      : {}),
    ...(extra?.avatar ?? base?.avatar ? { avatar: base?.avatar ?? extra?.avatar } : {}),
  };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function mergeStats(base?: MediaStats, extra?: MediaStats): MediaStats | undefined {
  const merged: MediaStats = {
    ...(extra?.likes !== undefined || base?.likes !== undefined
      ? { likes: base?.likes ?? extra?.likes }
      : {}),
    ...(extra?.views !== undefined || base?.views !== undefined
      ? { views: base?.views ?? extra?.views }
      : {}),
    ...(extra?.comments !== undefined || base?.comments !== undefined
      ? { comments: base?.comments ?? extra?.comments }
      : {}),
    ...(extra?.shares !== undefined || base?.shares !== undefined
      ? { shares: base?.shares ?? extra?.shares }
      : {}),
    ...(extra?.saves !== undefined || base?.saves !== undefined
      ? { saves: base?.saves ?? extra?.saves }
      : {}),
  };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

function defaultInferMediaType(
  canonicalUrl: string,
  data: NormalizedMediaData,
): SocialMediaType {
  const lowerUrl = canonicalUrl.toLowerCase();
  if (lowerUrl.includes("/reel/") || lowerUrl.includes("/reels/")) {
    return "reel";
  }

  const photosCount = data.previews?.photos.length ?? 0;
  const videosCount = data.previews?.videos.length ?? 0;

  if (photosCount > 1 || (photosCount > 0 && videosCount > 0)) {
    return "carousel";
  }
  if (videosCount > 0) {
    return "video";
  }
  if (photosCount === 1) {
    return "photo";
  }
  return "post";
}

function isGenericTitle(title?: string): boolean {
  if (!title) return true;
  return GENERIC_PLACEHOLDER_TITLES.has(title.trim().toLowerCase());
}

/**
 * Shared service for TikTok and Instagram posts/reels, enriching extracted media with
 * engagement stats (likes, views, comments) and structured photo/video previews.
 */
export class SocialMediaService {
  private readonly engine: FallbackExtractionEngine;
  private readonly validateUrl: UrlValidatorFn;
  private readonly cache: BoundedExtractionCache;
  private readonly fetchMetadata?: SocialMetadataFetcher;
  private readonly inferMediaType: (
    canonicalUrl: string,
    data: NormalizedMediaData,
  ) => SocialMediaType;

  constructor(config: SocialMediaServiceConfig) {
    this.engine = config.engine;
    this.validateUrl = config.validateUrl;
    this.cache = new BoundedExtractionCache(config.cacheTtlMs ?? 0);
    this.fetchMetadata = config.fetchMetadata;
    this.inferMediaType = config.inferMediaType ?? defaultInferMediaType;
  }

  public getMethods(): string[] {
    return this.engine.getEnabledProviderNames();
  }

  public async getMedia(
    rawUrl: unknown,
    options: MediaResolveOptions = {},
  ): Promise<SocialMediaInfoResponse> {
    const extraction = await this.resolveMedia(rawUrl, options);
    return {
      success: true,
      data: extraction.data,
      provider: extraction.provider,
    };
  }

  public async getDownload(
    rawUrl: unknown,
    options: MediaResolveOptions = {},
  ): Promise<SocialMediaDownloadResponse> {
    const extraction = await this.resolveMedia(rawUrl, options);
    const primaryDownload = extraction.data.downloads[0]!;

    return {
      success: true,
      message: "Media download URLs resolved; file has not been downloaded by the server",
      data: {
        ...extraction.data,
        primaryDownload,
      },
      provider: extraction.provider,
    };
  }

  private async resolveMedia(
    rawUrl: unknown,
    options: MediaResolveOptions,
  ): Promise<MediaExtractionResult> {
    const { canonicalUrl } = this.validateUrl(rawUrl);

    let extraction = this.cache.get(canonicalUrl);
    if (!extraction) {
      extraction = await this.engine.extract(canonicalUrl);
      this.cache.set(canonicalUrl, extraction);
    }

    const shouldFetchMeta = options.includeMeta !== false;
    const extraMeta =
      shouldFetchMeta && this.fetchMetadata
        ? await this.fetchMetadata(canonicalUrl)
        : undefined;

    const base = extraction.data;
    const previews = buildMediaPreviews(base.downloads, base.thumbnail ?? extraMeta?.thumbnail);
    if (previews.photos.length === 0 && extraMeta?.photos && extraMeta.photos.length > 0) {
      previews.photos = extraMeta.photos;
      previews.mediaCount = previews.photos.length + previews.videos.length;
    }

    const mergedStats = mergeStats(base.stats, extraMeta?.stats);
    const mergedAuthorProfile = mergeAuthorProfiles(
      base.authorProfile,
      extraMeta?.authorProfile,
    );

    const resolvedTitle = !isGenericTitle(base.title)
      ? base.title
      : (extraMeta?.title ?? base.title);
    const resolvedCaption = base.caption ?? extraMeta?.caption;
    const resolvedAuthor = base.author ?? extraMeta?.author;
    const resolvedThumbnail = base.thumbnail ?? extraMeta?.thumbnail ?? previews.thumbnail;
    const resolvedDuration = base.duration ?? extraMeta?.duration;

    const enriched: NormalizedMediaData = {
      ...base,
      ...(resolvedTitle ? { title: resolvedTitle } : {}),
      ...(resolvedCaption ? { caption: resolvedCaption } : {}),
      ...(resolvedAuthor ? { author: resolvedAuthor } : {}),
      ...(mergedAuthorProfile ? { authorProfile: mergedAuthorProfile } : {}),
      ...(resolvedThumbnail ? { thumbnail: resolvedThumbnail } : {}),
      ...(resolvedDuration !== undefined ? { duration: resolvedDuration } : {}),
      ...(mergedStats ? { stats: mergedStats } : {}),
      previews,
    };

    enriched.mediaType = this.inferMediaType(canonicalUrl, enriched);

    return {
      ...extraction,
      data: enriched,
    };
  }
}
