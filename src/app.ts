import axios from "axios";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { getEnv, type AppEnv } from "./config/env.js";
import type { MediaProvider } from "./core/extraction/types.js";
import { LrclibLyricsService, type LyricsLookup } from "./core/lyrics/lrclib.service.js";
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
import { createLogger, type AppLogger } from "./utils/logger.js";

const DEFAULT_AXIOS_MAX_CONTENT_BYTES = 5 * 1024 * 1024; // 5 MB safety cap for upstream HTML/JSON

export interface CreateAppOptions {
  env?: AppEnv;
  logger?: AppLogger;
  providers?: readonly MediaProvider[];
  providerOverrides?: Partial<Record<string, readonly MediaProvider[]>>;
  lyricsLookup?: LyricsLookup;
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

  const providerOverrides: Partial<Record<string, readonly MediaProvider[]>> = {
    ...options.providerOverrides,
    ...(options.providers ? { spotify: options.providers } : {}),
  };

  const modules = createPlatformModules({
    env,
    logger,
    providerOverrides,
    lyricsLookup,
  });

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

  app.use("/api/lyrics", authMiddleware);
  app.use("/api/lyrics/*", authMiddleware);
  app.route("/api/lyrics", createLyricsRoutes(lyricsLookup));

  app.onError(createErrorHandler(logger));
  app.notFound(notFoundHandler);

  return app;
}
