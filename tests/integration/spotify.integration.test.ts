import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { parseEnv } from "../../src/config/env.js";
import { createLogger } from "../../src/utils/logger.js";

const runIntegration = process.env.RUN_INTEGRATION_TESTS === "true";

describe.skipIf(!runIntegration)("Spotify Live Provider Integration", () => {
  it(
    "extracts a real public Spotify track via Scrapr fallback engine",
    async () => {
      const env = parseEnv({
        NODE_ENV: "test",
        LOG_LEVEL: "silent",
        API_AUTH_ENABLED: "false",
        PROVIDER_TIMEOUT_MS: "15000",
        EXTRACTION_TIMEOUT_MS: "45000",
      });

      const app = createApp({
        env,
        logger: createLogger("silent"),
      });

      const res = await app.request(
        "/api/spotify/track?url=https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT",
      );

      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        success: boolean;
        provider: string;
        data: { downloads: Array<{ url: string }> };
      };
      expect(body.success).toBe(true);
      expect(body.data.downloads.length).toBeGreaterThan(0);
      expect(body.data.downloads[0]?.url).toMatch(/^https:\/\//);
    },
    60_000,
  );
});
