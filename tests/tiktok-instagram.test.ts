import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { parseEnv, type AppEnv } from "../src/config/env.js";
import type { MediaProvider, ScraprMediaResponse } from "../src/core/extraction/types.js";
import { validateInstagramUrl } from "../src/modules/instagram/instagram.validator.js";
import { validateTikTokUrl } from "../src/modules/tiktok/tiktok.validator.js";
import { AppError } from "../src/utils/errors.js";
import { createLogger } from "../src/utils/logger.js";

function makeTestEnv(overrides: Record<string, string | undefined> = {}): AppEnv {
  return parseEnv({
    NODE_ENV: "test",
    LOG_LEVEL: "silent",
    API_AUTH_ENABLED: "false",
    RATE_LIMIT_WINDOW_MS: "60000",
    RATE_LIMIT_MAX: "100",
    PROVIDER_TIMEOUT_MS: "1000",
    EXTRACTION_TIMEOUT_MS: "4000",
    CACHE_TTL_MS: "0",
    ...overrides,
  });
}

function makeProvider(
  name: string,
  impl: (url: string) => Promise<ScraprMediaResponse>,
  enabled = true,
): MediaProvider {
  return {
    name,
    enabled,
    extract: vi.fn(impl),
  };
}

describe("TikTok & Instagram URL Validation", () => {
  it("validates TikTok video, photo, and shortlink URLs and canonicalizes tt.site", () => {
    expect(
      validateTikTokUrl("https://www.tiktok.com/@user/video/7123456789012345678?is_from_webapp=1"),
    ).toEqual({
      canonicalUrl: "https://www.tiktok.com/@user/video/7123456789012345678",
    });

    expect(validateTikTokUrl("https://vt.tiktok.com/ZSYabc123/")).toEqual({
      canonicalUrl: "https://vt.tiktok.com/ZSYabc123/",
    });

    expect(validateTikTokUrl("https://tt.site/t/abcDEF12")).toEqual({
      canonicalUrl: "https://vt.tiktok.com/abcDEF12",
    });
  });

  it("rejects invalid TikTok URLs with INVALID_TIKTOK_URL", () => {
    for (const bad of [
      "https://evil.com/@user/video/123",
      "https://www.tiktok.com/",
      "https://www.tiktok.com/@user",
      "http://www.tiktok.com/@user/video/123",
    ]) {
      try {
        validateTikTokUrl(bad);
        expect.fail(`Expected rejection for ${bad}`);
      } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        expect((err as AppError).code).toBe("INVALID_TIKTOK_URL");
      }
    }
  });

  it("validates and canonicalizes Instagram post, reel, and tv URLs", () => {
    expect(
      validateInstagramUrl("https://www.instagram.com/reel/CxYz123_Ab/?igsh=MzRlODBiNWFlZA=="),
    ).toEqual({
      id: "CxYz123_Ab",
      canonicalUrl: "https://www.instagram.com/reel/CxYz123_Ab/",
    });

    expect(
      validateInstagramUrl("https://instagram.com/someuser/p/ABC_123xyz"),
    ).toEqual({
      id: "ABC_123xyz",
      canonicalUrl: "https://www.instagram.com/p/ABC_123xyz/",
    });
  });

  it("rejects invalid Instagram URLs with INVALID_INSTAGRAM_URL", () => {
    for (const bad of [
      "https://evil.com/reel/CxYz123_Ab/",
      "https://www.instagram.com/someprofile/",
      "https://www.instagram.com/explore/",
      "http://www.instagram.com/p/ABC123/",
    ]) {
      try {
        validateInstagramUrl(bad);
        expect.fail(`Expected rejection for ${bad}`);
      } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        expect((err as AppError).code).toBe("INVALID_INSTAGRAM_URL");
      }
    }
  });
});

describe("TikTok & Instagram API Endpoints", () => {
  const silentLogger = createLogger("silent");

  it("GET /api/tiktok/methods and /api/tiktok/media extract video & music with fallback", async () => {
    const snaptik = makeProvider("snaptik", async () => ({
      status: false,
      message: "Token failed",
    }));
    const tiktokio = makeProvider("tiktokio", async () => ({
      status: true,
      result: {
        title: "Funny Cat Video",
        author: { name: "CatLover", username: "@catlover" },
        thumbnail: "https://p16.tiktokcdn.com/thumb.jpg",
        type: "video",
        downloads: [
          { type: "video", quality: "1080p", url: "https://cdn.tiktokio.com/video.mp4" },
          { type: "music", quality: "MP3", url: "https://cdn.tiktokio.com/audio.mp3" },
        ],
      },
    }));

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providerOverrides: {
        tiktok: [snaptik, tiktokio],
      },
    });

    const methodsRes = await app.request("/api/tiktok/methods");
    expect(methodsRes.status).toBe(200);
    expect(await methodsRes.json()).toEqual({
      success: true,
      methods: ["snaptik", "tiktokio"],
    });

    const mediaRes = await app.request(
      "/api/tiktok/media?url=" + encodeURIComponent("https://www.tiktok.com/@catlover/video/1234567890"),
    );
    expect(mediaRes.status).toBe(200);
    expect(await mediaRes.json()).toEqual({
      success: true,
      data: {
        title: "Funny Cat Video",
        author: "CatLover",
        thumbnail: "https://p16.tiktokcdn.com/thumb.jpg",
        type: "video",
        downloads: [
          { url: "https://cdn.tiktokio.com/video.mp4", type: "video", quality: "1080p" },
          { url: "https://cdn.tiktokio.com/audio.mp3", type: "music", quality: "MP3" },
        ],
      },
      provider: "tiktokio",
    });
  });

  it("GET /api/instagram/download extracts carousel/reel media and protects with API key when enabled", async () => {
    const indown = makeProvider("indown", async () => ({
      status: false,
      message: "Rate limited",
    }));
    const direct = makeProvider("direct", async () => ({
      status: true,
      result: {
        title: "Sunset Carousel",
        author: { name: "Traveler", username: "@traveler" },
        thumbnail: "https://scontent.cdninstagram.com/cover.jpg",
        downloads: [
          { type: "image", quality: "Photo 1", url: "https://scontent.cdninstagram.com/p1.jpg" },
          { type: "video", quality: "HD", url: "https://scontent.cdninstagram.com/v2.mp4" },
        ],
      },
    }));

    const app = createApp({
      env: makeTestEnv({
        API_AUTH_ENABLED: "true",
        API_KEY: "secret-ig-key",
      }),
      logger: silentLogger,
      providerOverrides: {
        instagram: [indown, direct],
      },
    });

    const unauth = await app.request(
      "/api/instagram/download?url=" + encodeURIComponent("https://www.instagram.com/p/ABC_123xyz/"),
    );
    expect(unauth.status).toBe(401);

    const ok = await app.request(
      "/api/instagram/download?url=" + encodeURIComponent("https://www.instagram.com/p/ABC_123xyz/"),
      { headers: { "x-api-key": "secret-ig-key" } },
    );
    expect(ok.status).toBe(200);
    const body = await ok.json();
    expect(body.success).toBe(true);
    expect(body.provider).toBe("direct");
    expect(body.data.type).toBe("media");
    expect(body.data.author).toBe("Traveler");
    expect(body.data.primaryDownload).toEqual({
      url: "https://scontent.cdninstagram.com/p1.jpg",
      type: "image",
      quality: "Photo 1",
    });
  });
});
