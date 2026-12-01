import type { AppEnv } from "../../config/env.js";
import { FallbackExtractionEngine } from "../../core/extraction/engine.js";
import { MediaService } from "../../core/extraction/service.js";
import type { MediaProvider, PlatformModule } from "../../core/extraction/types.js";
import { createMediaRoutes } from "../../core/http/media-routes.js";
import type { AppLogger } from "../../utils/logger.js";
import { createInstagramProviders } from "./instagram.providers.js";
import { validateInstagramUrl } from "./instagram.validator.js";

export interface CreateInstagramModuleOptions {
  env: AppEnv;
  logger: AppLogger;
  providers?: readonly MediaProvider[];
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

  const service = new MediaService(
    engine,
    validateInstagramUrl,
    options.env.CACHE_TTL_MS,
  );

  return {
    id: "instagram",
    basePath: "/api/instagram",
    infoPath: "/media",
    methods: service.getMethods(),
    router: createMediaRoutes(service, { infoPath: "/media" }),
  };
}
