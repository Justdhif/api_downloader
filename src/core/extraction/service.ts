import { BoundedExtractionCache } from "./cache.js";
import type { FallbackExtractionEngine } from "./engine.js";
import type {
  MediaExtractionResult,
  NormalizedDownload,
  NormalizedMediaData,
  ValidatedUrlResult,
} from "./types.js";

export type UrlValidatorFn = (rawUrl: unknown) => ValidatedUrlResult;

export interface MediaResolveOptions {
  includeMeta?: boolean;
}

export interface MediaInfoResponse {
  success: true;
  data: NormalizedMediaData;
  provider: string;
}

export interface MediaDownloadResponse {
  success: true;
  message: string;
  data: NormalizedMediaData & {
    primaryDownload: NormalizedDownload;
  };
  provider: string;
}

export interface MediaServiceLike {
  getMethods(): string[];
  getMedia(rawUrl: unknown, options?: MediaResolveOptions): Promise<MediaInfoResponse>;
  getDownload(
    rawUrl: unknown,
    options?: MediaResolveOptions,
  ): Promise<MediaDownloadResponse>;
}

/**
 * Reusable platform service handling URL validation, bounded TTL caching, and fallback extraction.
 */
export class MediaService implements MediaServiceLike {
  private readonly engine: FallbackExtractionEngine;
  private readonly validateUrl: UrlValidatorFn;
  private readonly cache: BoundedExtractionCache;

  constructor(
    engine: FallbackExtractionEngine,
    validateUrl: UrlValidatorFn,
    cacheTtlMs = 0,
  ) {
    this.engine = engine;
    this.validateUrl = validateUrl;
    this.cache = new BoundedExtractionCache(cacheTtlMs);
  }

  public getMethods(): string[] {
    return this.engine.getEnabledProviderNames();
  }

  public async getMedia(
    rawUrl: unknown,
    _options?: MediaResolveOptions,
  ): Promise<MediaInfoResponse> {
    const extraction = await this.resolveMedia(rawUrl);
    return {
      success: true,
      data: extraction.data,
      provider: extraction.provider,
    };
  }

  public async getDownload(
    rawUrl: unknown,
    _options?: MediaResolveOptions,
  ): Promise<MediaDownloadResponse> {
    const extraction = await this.resolveMedia(rawUrl);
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

  private async resolveMedia(rawUrl: unknown): Promise<MediaExtractionResult> {
    const { canonicalUrl } = this.validateUrl(rawUrl);

    const cached = this.cache.get(canonicalUrl);
    if (cached) {
      return cached;
    }

    const result = await this.engine.extract(canonicalUrl);
    this.cache.set(canonicalUrl, result);
    return result;
  }
}
