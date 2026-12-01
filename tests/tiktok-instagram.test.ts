import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { parseEnv, type AppEnv } from "../src/config/env.js";
import type { MediaProvider, ScraprMediaResponse } from "../src/core/extraction/types.js";
import type { SocialMetadataLookup } from "../src/core/social/social-metadata.js";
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
    LYRICS_ENABLED: "false",
    SOCIAL_META_ENABLED: "false",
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

describe("TikTok & Instagram API Endpoints (Stats + Previews)", () => {
  const silentLogger = createLogger("silent");

  it("GET /api/tiktok/media and /post return video previews, audio, and merged stats", async () => {
    const snaptik = makeProvider("snaptik", async () => ({
      status: true,
      result: {
        title: "Funny Cat Video",
        author: {
          name: "CatLover",
          username: "catlover",
          avatar: "https://p16.tiktokcdn.com/avatar.jpg",
        },
        thumbnail: "https://p16.tiktokcdn.com/thumb.jpg",
        type: "video",
        stats: {
          playCount: 50000,
          commentCount: 320,
          shareCount: 95,
        },
        downloads: [
          { type: "mp4", quality: "HD", url: "https://cdn.tiktok.example/video.mp4" },
        ],
      },
    }));

    const socialMetadata: SocialMetadataLookup = {
      fetchTikTokMetadata: vi.fn(async () => ({
        duration: 18,
        stats: {
          likes: 4200,
          views: 50500,
          comments: 320,
          shares: 95,
        },
      })),
      fetchInstagramMetadata: vi.fn(async () => undefined),
    };

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providerOverrides: {
        tiktok: [snaptik],
      },
      socialMetadata,
    });

    const res = await app.request(
      "/api/tiktok/post?url=" + encodeURIComponent("https://www.tiktok.com/@catlover/video/1234567890"),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      data: {
        title: "Funny Cat Video",
        author: "CatLover",
        authorProfile: {
          name: "CatLover",
          username: "catlover",
          avatar: "https://p16.tiktokcdn.com/avatar.jpg",
        },
        thumbnail: "https://p16.tiktokcdn.com/thumb.jpg",
        type: "video",
        mediaType: "video",
        duration: 18,
        stats: {
          likes: 4200,
          views: 50000,
          comments: 320,
          shares: 95,
        },
        previews: {
          thumbnail: "https://p16.tiktokcdn.com/thumb.jpg",
          photos: [],
          videos: [{ url: "https://cdn.tiktok.example/video.mp4", quality: "HD" }],
          audios: [],
          mediaCount: 1,
        },
        downloads: [
          { url: "https://cdn.tiktok.example/video.mp4", type: "mp4", quality: "HD" },
        ],
      },
      provider: "snaptik",
    });
  });

  it("handles TikTok multi-photo slideshow previews and ?meta=false", async () => {
    const tiktokio = makeProvider("tiktokio", async () => ({
      status: true,
      result: {
        title: "Slide Post",
        author: "slideuser",
        downloads: [
          { type: "photo", url: "https://cdn.tiktok.example/p1.jpg" },
          { type: "photo", url: "https://cdn.tiktok.example/p2.jpg" },
          { type: "music", url: "https://cdn.tiktok.example/bgm.mp3" },
        ],
      },
    }));

    const socialMetadata: SocialMetadataLookup = {
      fetchTikTokMetadata: vi.fn(async () => ({ stats: { likes: 100 } })),
      fetchInstagramMetadata: vi.fn(async () => undefined),
    };

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providerOverrides: { tiktok: [tiktokio] },
      socialMetadata,
    });

    const res = await app.request(
      "/api/tiktok/download?url=" +
        encodeURIComponent("https://www.tiktok.com/@slideuser/photo/7123456789012345678") +
        "&meta=false",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        mediaType: string;
        previews: { photos: string[]; audios: string[]; mediaCount: number };
        stats?: unknown;
      };
    };

    expect(body.data.mediaType).toBe("carousel");
    expect(body.data.previews.photos).toEqual([
      "https://cdn.tiktok.example/p1.jpg",
      "https://cdn.tiktok.example/p2.jpg",
    ]);
    expect(body.data.previews.audios).toEqual(["https://cdn.tiktok.example/bgm.mp3"]);
    expect(body.data.previews.mediaCount).toBe(2);
    expect(body.data.stats).toBeUndefined();
    expect(socialMetadata.fetchTikTokMetadata).not.toHaveBeenCalled();
  });

  it("GET /api/instagram/reel and /download return carousel/reel previews, stats, and API key auth", async () => {
    const indown = makeProvider("indown", async () => ({
      status: true,
      result: {
        title: "Instagram Media",
        thumbnail: "https://scontent.cdninstagram.com/cover.jpg",
        downloads: [
          { type: "image", quality: "Photo 1", url: "https://scontent.cdninstagram.com/p1.jpg" },
          { type: "video", quality: "HD", url: "https://scontent.cdninstagram.com/v2.mp4" },
        ],
      },
    }));

    const socialMetadata: SocialMetadataLookup = {
      fetchTikTokMetadata: vi.fn(async () => undefined),
      fetchInstagramMetadata: vi.fn(async () => ({
        title: "Sunset trip reel",
        caption: "Sunset trip reel #travel",
        author: "Traveler",
        authorProfile: {
          name: "Traveler",
          username: "@traveler",
          avatar: "https://scontent.cdninstagram.com/avatar.jpg",
        },
        stats: {
          likes: 1520,
          views: 28900,
          comments: 44,
        },
      })),
    };

    const app = createApp({
      env: makeTestEnv({
        API_AUTH_ENABLED: "true",
        API_KEY: "secret-ig-key",
      }),
      logger: silentLogger,
      providerOverrides: {
        instagram: [indown],
      },
      socialMetadata,
    });

    const unauth = await app.request(
      "/api/instagram/download?url=" + encodeURIComponent("https://www.instagram.com/reel/ABC_123xyz/"),
    );
    expect(unauth.status).toBe(401);

    const ok = await app.request(
      "/api/instagram/download?url=" + encodeURIComponent("https://www.instagram.com/reel/ABC_123xyz/"),
      { headers: { "x-api-key": "secret-ig-key" } },
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as {
      success: boolean;
      provider: string;
      data: {
        title: string;
        caption: string;
        mediaType: string;
        stats: { likes: number; views: number; comments: number };
        previews: { photos: string[]; videos: Array<{ url: string }>; mediaCount: number };
        primaryDownload: { url: string };
      };
    };

    expect(body.success).toBe(true);
    expect(body.provider).toBe("indown");
    expect(body.data.title).toBe("Sunset trip reel");
    expect(body.data.caption).toBe("Sunset trip reel #travel");
    expect(body.data.mediaType).toBe("reel");
    expect(body.data.stats).toEqual({ likes: 1520, views: 28900, comments: 44 });
    expect(body.data.previews.photos).toEqual(["https://scontent.cdninstagram.com/p1.jpg"]);
    expect(body.data.previews.videos).toEqual([
      { url: "https://scontent.cdninstagram.com/v2.mp4", quality: "HD" },
    ]);
    expect(body.data.previews.mediaCount).toBe(2);
    expect(body.data.primaryDownload.url).toBe("https://scontent.cdninstagram.com/p1.jpg");
  });
});
