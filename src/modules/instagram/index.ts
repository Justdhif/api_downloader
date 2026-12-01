import type { AppEnv } from "../../config/env.js";
import { FallbackExtractionEngine } from "../../core/extraction/engine.js";
import type { MediaProvider, PlatformModule } from "../../core/extraction/types.js";
import { createMediaRoutes } from "../../core/http/media-routes.js";
import { SocialMediaService } from "../../core/social/social-media.service.js";
import type { SocialMetadataLookup } from "../../core/social/social-metadata.js";
import type { AppLogger } from "../../utils/logger.js";
import { createInstagramProviders } from "./instagram.providers.js";
import { validateInstagramUrl } from "./instagram.validator.js";

export interface CreateInstagramModuleOptions {
  env: AppEnv;
  logger: AppLogger;
  providers?: readonly MediaProvider[];
  socialMetadata?: SocialMetadataLookup;
}

export function createInstagramModule(
  options: CreateInstagramModuleOptions,
): PlatformModule {
  const providers =
    options.providers ?? createInstagramProviders(options.env.DISABLED_PROVIDERS);

  const engine = new FallbackExtractionEngine({
    platform: "Instagram",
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
    validateUrl: validateInstagramUrl,
    cacheTtlMs: options.env.CACHE_TTL_MS,
    fetchMetadata: options.socialMetadata
      ? (url) => options.socialMetadata!.fetchInstagramMetadata(url)
      : undefined,
  });

  return {
    id: "instagram",
    basePath: "/api/instagram",
    infoPath: "/media",
    methods: service.getMethods(),
    router: createMediaRoutes(service, {
      infoPath: "/media",
      aliasPaths: ["/post", "/reel"],
    }),
  };
}
