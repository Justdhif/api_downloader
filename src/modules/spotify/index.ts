import type { AppEnv } from "../../config/env.js";
import { FallbackExtractionEngine } from "../../core/extraction/engine.js";
import type { MediaProvider, PlatformModule } from "../../core/extraction/types.js";
import type { LyricsLookup } from "../../core/lyrics/lrclib.service.js";
import type { AppLogger } from "../../utils/logger.js";
import { SpotifyController } from "./spotify.controller.js";
import { createSpotifyProviders } from "./spotify.providers.js";
import { createSpotifyRoutes } from "./spotify.routes.js";
import { SpotifyService } from "./spotify.service.js";

export interface CreateSpotifyModuleOptions {
  env: AppEnv;
  logger: AppLogger;
  providers?: readonly MediaProvider[];
  lyricsLookup?: LyricsLookup;
}

export function createSpotifyModule(options: CreateSpotifyModuleOptions): PlatformModule {
  const providers =
    options.providers ?? createSpotifyProviders(options.env.DISABLED_PROVIDERS);

  const engine = new FallbackExtractionEngine({
    platform: "Spotify",
    providers,
    providerTimeoutMs: options.env.PROVIDER_TIMEOUT_MS,
    extractionTimeoutMs: options.env.EXTRACTION_TIMEOUT_MS,
    logger: options.logger,
    normalization: {
      mediaKind: "audio",
      audioOnly: true,
    },
  });

  const service = new SpotifyService(
    engine,
    options.env.CACHE_TTL_MS,
    options.lyricsLookup,
  );
  const controller = new SpotifyController(service);

  return {
    id: "spotify",
    basePath: "/api/spotify",
    infoPath: "/track",
    methods: service.getMethods(),
    router: createSpotifyRoutes(controller),
  };
}
