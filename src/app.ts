import axios from "axios";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { getEnv, type AppEnv } from "./config/env.js";
import { FallbackExtractionEngine } from "./core/extraction/engine.js";
import type { MediaProvider } from "./core/extraction/types.js";
import { LrclibLyricsService, type LyricsLookup } from "./core/lyrics/lrclib.service.js";
import {
  PublicSocialMetadataClient,
  type SocialMetadataLookup,
} from "./core/social/social-metadata.js";
import { createAuthMiddleware } from "./middlewares/auth.middleware.js";
import {
  createErrorHandler,
  createRequestLoggerMiddleware,
  createResponseSizeMiddleware,
  notFoundHandler,
} from "./middlewares/error.middleware.js";
import { createRateLimitMiddleware } from "./middlewares/rate-limit.middleware.js";
import { createPlatformModules } from "./modules/index.js";
import { createLyricsRoutes } from "./modules/lyrics/lyrics.routes.js";
import type { FetchLike } from "./modules/play/audio-stream.js";
import { createPlayRoutes } from "./modules/play/play.routes.js";
import { PlayService } from "./modules/play/play.service.js";
import { PublicSongSearchClient, type SongSearchClient } from "./modules/play/song-search.js";
import { createSpotifyProviders } from "./modules/spotify/spotify.providers.js";
import { createYouTubeAudioProviders } from "./modules/youtube/youtube.providers.js";
import { createLogger, type AppLogger } from "./utils/logger.js";

const DEFAULT_AXIOS_MAX_CONTENT_BYTES = 5 * 1024 * 1024; // 5 MB safety cap for upstream HTML/JSON

export interface CreateAppOptions {
  env?: AppEnv;
  logger?: AppLogger;
  providers?: readonly MediaProvider[];
  providerOverrides?: Partial<Record<string, readonly MediaProvider[]>>;
  lyricsLookup?: LyricsLookup;
  socialMetadata?: SocialMetadataLookup;
  songSearch?: SongSearchClient;
  streamFetchFn?: FetchLike;
}

export function createApp(options: CreateAppOptions = {}): Hono {
  const env = options.env ?? getEnv();
  const logger = options.logger ?? createLogger(env.LOG_LEVEL);

  // Guard underlying HTTP client used by extraction providers against oversized upstream payloads.
  axios.defaults.timeout = env.PROVIDER_TIMEOUT_MS;
  axios.defaults.maxContentLength = DEFAULT_AXIOS_MAX_CONTENT_BYTES;
  axios.defaults.maxBodyLength = DEFAULT_AXIOS_MAX_CONTENT_BYTES;

  const lyricsLookup =
    options.lyricsLookup ??
    new LrclibLyricsService({
      enabled: env.LYRICS_ENABLED,
      timeoutMs: env.LYRICS_TIMEOUT_MS,
      logger,
    });

  const socialMetadata =
    options.socialMetadata ??
    new PublicSocialMetadataClient({
      enabled: env.SOCIAL_META_ENABLED,
      timeoutMs: env.SOCIAL_META_TIMEOUT_MS,
      logger,
    });

  const providerOverrides: Partial<Record<string, readonly MediaProvider[]>> = {
    ...options.providerOverrides,
    ...(options.providers ? { spotify: options.providers } : {}),
  };

  const modules = createPlatformModules({
    env,
    logger,
    providerOverrides,
    lyricsLookup,
    socialMetadata,
  });

  const spotifyProviders =
    providerOverrides.spotify ?? createSpotifyProviders(env.DISABLED_PROVIDERS);
  const youtubeProviders =
    providerOverrides.youtube ?? createYouTubeAudioProviders(env.DISABLED_PROVIDERS);

  const playService = new PlayService({
    spotifyEngine: new FallbackExtractionEngine({
      platform: "Spotify",
      providers: spotifyProviders,
      providerTimeoutMs: env.PROVIDER_TIMEOUT_MS,
      extractionTimeoutMs: env.EXTRACTION_TIMEOUT_MS,
      logger,
      normalization: { mediaKind: "audio", audioOnly: true },
    }),
    youtubeEngine: new FallbackExtractionEngine({
      platform: "YouTube",
      providers: youtubeProviders,
      providerTimeoutMs: env.PROVIDER_TIMEOUT_MS,
      extractionTimeoutMs: env.EXTRACTION_TIMEOUT_MS,
      logger,
      normalization: { mediaKind: "audio", audioOnly: true },
    }),
    songSearch: options.songSearch ?? new PublicSongSearchClient(logger),
    lyricsLookup,
    cacheTtlMs: env.CACHE_TTL_MS,
  });

  const { playRouter, audioRouter } = createPlayRoutes({
    playService,
    maxStreamBytes: env.MAX_STREAM_BYTES,
    streamFetchFn: options.streamFetchFn,
  });

  const app = new Hono();

  app.use("*", secureHeaders());
  app.use(
    "*",
    cors({
      origin: env.CORS_ORIGINS,
      allowMethods: ["GET", "OPTIONS"],
      allowHeaders: ["Content-Type", "x-api-key", "Range"],
      maxAge: 86400,
    }),
  );
  app.use("*", createRequestLoggerMiddleware(logger));
  app.use("*", createResponseSizeMiddleware(env.MAX_RESPONSE_BYTES));

  const rateLimiter = createRateLimitMiddleware({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX,
  });

  app.use("/", rateLimiter);
  app.use("/api", rateLimiter);
  app.use("/api/*", rateLimiter);

  const rootPayload = {
    success: true,
    name: "Media Downloader API",
    message: "Media Downloader API is running",
    authRequired: env.API_AUTH_ENABLED,
    endpoints: {
      health: "/api/health",
      platforms: "/api/platforms",
      play: "/api/play?q=<URL_OR_SONG_QUERY>",
      audioStream: "/api/audio/stream?q=<URL_OR_SONG_QUERY>",
      lyrics: "/api/lyrics?track=<TITLE>&artist=<ARTIST>",
    },
    platforms: modules.map((mod) => ({
      id: mod.id,
      basePath: mod.basePath,
      methods: mod.methods,
      endpoints: {
        info: `${mod.basePath}${mod.infoPath}?url=<URL>`,
        download: `${mod.basePath}/download?url=<URL>`,
        methods: `${mod.basePath}/methods`,
      },
    })),
  };

  const handleRoot = (c: Context) => c.json(rootPayload, 200);

  app.get("/", handleRoot);
  app.get("/api", handleRoot);

  app.get("/api/health", (c) => {
    return c.json(
      {
        success: true,
        message: "Media Downloader API is running",
      },
      200,
    );
  });

  app.get("/api/platforms", (c) => {
    return c.json(
      {
        success: true,
        platforms: modules.map((mod) => ({
          id: mod.id,
          basePath: mod.basePath,
          methods: mod.methods,
        })),
      },
      200,
    );
  });

  const authMiddleware = createAuthMiddleware({
    enabled: env.API_AUTH_ENABLED,
    apiKey: env.API_KEY,
  });

  for (const mod of modules) {
    app.use(`${mod.basePath}/*`, authMiddleware);
    app.route(mod.basePath, mod.router);
  }

  app.use("/api/play", authMiddleware);
  app.use("/api/play/*", authMiddleware);
  app.route("/api/play", playRouter);

  app.use("/api/audio/*", authMiddleware);
  app.route("/api/audio", audioRouter);

  app.use("/api/lyrics", authMiddleware);
  app.use("/api/lyrics/*", authMiddleware);
  app.route("/api/lyrics", createLyricsRoutes(lyricsLookup));

  app.onError(createErrorHandler(logger));
  app.notFound(notFoundHandler);

  return app;
}
