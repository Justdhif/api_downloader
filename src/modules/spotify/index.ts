import type { Hono } from "hono";
import type { AppEnv } from "../../config/env.js";
import { FallbackExtractionEngine } from "../../core/extraction/engine.js";
import type { MediaProvider } from "../../core/extraction/types.js";
import type { AppLogger } from "../../utils/logger.js";
import { SpotifyController } from "./spotify.controller.js";
import { createSpotifyProviders } from "./spotify.providers.js";
import { createSpotifyRoutes } from "./spotify.routes.js";
import { SpotifyService } from "./spotify.service.js";

export interface PlatformModule {
  readonly id: string;
  readonly basePath: string;
  readonly methods: string[];
  readonly router: Hono;
}

export interface CreateSpotifyModuleOptions {
  env: AppEnv;
  logger: AppLogger;
  providers?: readonly MediaProvider[];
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

  const service = new SpotifyService(engine, options.env.CACHE_TTL_MS);
  const controller = new SpotifyController(service);

  return {
    id: "spotify",
    basePath: "/api/spotify",
    methods: service.getMethods(),
    router: createSpotifyRoutes(controller),
  };
}
