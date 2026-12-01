import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { getEnv } from "./config/env.js";
import { createLogger } from "./utils/logger.js";

const env = getEnv();
const logger = createLogger(env.LOG_LEVEL);
const app = createApp({ env, logger });

serve(
  {
    fetch: app.fetch,
    port: env.PORT,
  },
  (info) => {
    logger.info(
      {
        port: info.port,
        nodeEnv: env.NODE_ENV,
        authEnabled: env.API_AUTH_ENABLED,
      },
      "Spotify Downloader API listening locally",
    );
  },
);
