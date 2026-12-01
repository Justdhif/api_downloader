import axios from "axios";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { getEnv, type AppEnv } from "./config/env.js";
import { createAuthMiddleware } from "./middlewares/auth.middleware.js";
import {
  createErrorHandler,
  createRequestLoggerMiddleware,
  createResponseSizeMiddleware,
  notFoundHandler,
} from "./middlewares/error.middleware.js";
import { createRateLimitMiddleware } from "./middlewares/rate-limit.middleware.js";
import { SpotifyController } from "./modules/spotify/spotify.controller.js";
import { SpotifyExtractionEngine } from "./modules/spotify/spotify.engine.js";
import { createDefaultSpotifyProviders } from "./modules/spotify/spotify.providers.js";
import { createSpotifyRoutes } from "./modules/spotify/spotify.routes.js";
import { SpotifyService } from "./modules/spotify/spotify.service.js";
import type { SpotifyProvider } from "./modules/spotify/spotify.types.js";
import { createLogger, type AppLogger } from "./utils/logger.js";

const DEFAULT_AXIOS_MAX_CONTENT_BYTES = 5 * 1024 * 1024; // 5 MB safety cap for upstream HTML/JSON

export interface CreateAppOptions {
  env?: AppEnv;
  logger?: AppLogger;
  providers?: readonly SpotifyProvider[];
}

export function createApp(options: CreateAppOptions = {}): Hono {
  const env = options.env ?? getEnv();
  const logger = options.logger ?? createLogger(env.LOG_LEVEL);

  // Guard underlying HTTP client used by extraction providers against oversized upstream payloads.
  axios.defaults.timeout = env.PROVIDER_TIMEOUT_MS;
  axios.defaults.maxContentLength = DEFAULT_AXIOS_MAX_CONTENT_BYTES;
  axios.defaults.maxBodyLength = DEFAULT_AXIOS_MAX_CONTENT_BYTES;

  const providers =
    options.providers ?? createDefaultSpotifyProviders(env.DISABLED_PROVIDERS);

  const engine = new SpotifyExtractionEngine({
    providers,
    providerTimeoutMs: env.PROVIDER_TIMEOUT_MS,
    extractionTimeoutMs: env.EXTRACTION_TIMEOUT_MS,
    logger,
  });

  const spotifyService = new SpotifyService(engine, env.CACHE_TTL_MS);
  const spotifyController = new SpotifyController(spotifyService);

  const app = new Hono();

  app.use("*", secureHeaders());
  app.use(
    "*",
    cors({
      origin: env.CORS_ORIGINS,
      allowMethods: ["GET", "OPTIONS"],
      allowHeaders: ["Content-Type", "x-api-key"],
      maxAge: 86400,
    }),
  );
  app.use("*", createRequestLoggerMiddleware(logger));
  app.use("*", createResponseSizeMiddleware(env.MAX_RESPONSE_BYTES));

  const rateLimiter = createRateLimitMiddleware({
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX,
  });

  app.use("/api/*", rateLimiter);

  app.get("/api/health", (c) => {
    return c.json(
      {
        success: true,
        message: "Spotify Downloader API is running",
      },
      200,
    );
  });

  const authMiddleware = createAuthMiddleware({
    enabled: env.API_AUTH_ENABLED,
    apiKey: env.API_KEY,
  });

  app.use("/api/spotify/*", authMiddleware);
  app.route("/api/spotify", createSpotifyRoutes(spotifyController));

  app.onError(createErrorHandler(logger));
  app.notFound(notFoundHandler);

  return app;
}
