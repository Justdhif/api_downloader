import type { AppEnv } from "../../config/env.js";
import { FallbackExtractionEngine } from "../../core/extraction/engine.js";
import { MediaService } from "../../core/extraction/service.js";
import type { MediaProvider, PlatformModule } from "../../core/extraction/types.js";
import { createMediaRoutes } from "../../core/http/media-routes.js";
import type { AppLogger } from "../../utils/logger.js";
import { createYouTubeAudioProviders } from "./youtube.providers.js";
import { validateYouTubeUrl } from "./youtube.validator.js";

export interface CreateYouTubeModuleOptions {
  env: AppEnv;
  logger: AppLogger;
  providers?: readonly MediaProvider[];
}

export function createYouTubeModule(options: CreateYouTubeModuleOptions): PlatformModule {
  const providers =
    options.providers ?? createYouTubeAudioProviders(options.env.DISABLED_PROVIDERS);

  const engine = new FallbackExtractionEngine({
    platform: "YouTube",
    providers,
    providerTimeoutMs: options.env.PROVIDER_TIMEOUT_MS,
    extractionTimeoutMs: options.env.EXTRACTION_TIMEOUT_MS,
    logger: options.logger,
    normalization: {
      mediaKind: "audio",
      audioOnly: true,
    },
  });

  const service = new MediaService(engine, validateYouTubeUrl, options.env.CACHE_TTL_MS);

  return {
    id: "youtube",
    basePath: "/api/youtube",
    infoPath: "/media",
    methods: service.getMethods(),
    router: createMediaRoutes(service, { infoPath: "/media" }),
  };
}
