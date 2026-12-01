import type { AppEnv } from "../../config/env.js";
import { FallbackExtractionEngine } from "../../core/extraction/engine.js";
import type { MediaProvider, PlatformModule } from "../../core/extraction/types.js";
import { createMediaRoutes } from "../../core/http/media-routes.js";
import { SocialMediaService } from "../../core/social/social-media.service.js";
import type { SocialMetadataLookup } from "../../core/social/social-metadata.js";
import type { AppLogger } from "../../utils/logger.js";
import { createTikTokProviders } from "./tiktok.providers.js";
import { validateTikTokUrl } from "./tiktok.validator.js";

export interface CreateTikTokModuleOptions {
  env: AppEnv;
  logger: AppLogger;
  providers?: readonly MediaProvider[];
  socialMetadata?: SocialMetadataLookup;
}

export function createTikTokModule(options: CreateTikTokModuleOptions): PlatformModule {
  const providers =
    options.providers ?? createTikTokProviders(options.env.DISABLED_PROVIDERS);

  const engine = new FallbackExtractionEngine({
    platform: "TikTok",
    providers,
    providerTimeoutMs: options.env.PROVIDER_TIMEOUT_MS,
    extractionTimeoutMs: options.env.EXTRACTION_TIMEOUT_MS,
    logger: options.logger,
    normalization: {
      mediaKind: "media",
    },
  });

  const service = new SocialMediaService({
    engine,
    validateUrl: validateTikTokUrl,
    cacheTtlMs: options.env.CACHE_TTL_MS,
    fetchMetadata: options.socialMetadata
      ? (url) => options.socialMetadata!.fetchTikTokMetadata(url)
      : undefined,
  });

  return {
    id: "tiktok",
    basePath: "/api/tiktok",
    infoPath: "/media",
    methods: service.getMethods(),
    router: createMediaRoutes(service, {
      infoPath: "/media",
      aliasPaths: ["/post"],
    }),
  };
}
