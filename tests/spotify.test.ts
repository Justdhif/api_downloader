import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { parseEnv, type AppEnv } from "../src/config/env.js";
import type { MediaProvider, ScraprMediaResponse } from "../src/core/extraction/types.js";
import { createLogger } from "../src/utils/logger.js";

const VALID_TRACK_URL = "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT";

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

describe("Media Downloader API (Core + Spotify Module)", () => {
  const silentLogger = createLogger("silent");

  it("GET / and GET /api return API overview with registered platforms and no secrets", async () => {
    const app = createApp({
      env: makeTestEnv({
        API_AUTH_ENABLED: "true",
        API_KEY: "super-secret-value",
      }),
      logger: silentLogger,
      providers: [makeProvider("spotidown", async () => ({ status: false }))],
    });

    for (const path of ["/", "/api"]) {
      const res = await app.request(path);
      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain("super-secret-value");

      const body = JSON.parse(text) as {
        success: boolean;
        name: string;
        authRequired: boolean;
        endpoints: { health: string; platforms: string; play: string; audioStream: string; lyrics: string };
        platforms: Array<{ id: string; basePath: string; endpoints: { info: string } }>;
      };
      expect(body.success).toBe(true);
      expect(body.name).toBe("Media Downloader API");
      expect(body.authRequired).toBe(true);
      expect(body.endpoints).toEqual({
        health: "/api/health",
        platforms: "/api/platforms",
        play: "/api/play?q=<URL_OR_SONG_QUERY>",
        audioStream: "/api/audio/stream?q=<URL_OR_SONG_QUERY>",
        lyrics: "/api/lyrics?track=<TITLE>&artist=<ARTIST>",
      });
      expect(body.platforms.map((p) => p.id)).toEqual([
        "spotify",
        "tiktok",
        "instagram",
        "youtube",
      ]);
      expect(body.platforms[0]?.endpoints.info).toBe("/api/spotify/track?url=<URL>");
      expect(body.platforms[1]?.endpoints.info).toBe("/api/tiktok/media?url=<URL>");
    }
  });

  it("GET /api/health returns running status and security headers", async () => {
    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providers: [],
    });

    const res = await app.request("/api/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await res.json()).toEqual({
      success: true,
      message: "Media Downloader API is running",
    });
  });

  it("GET /api/platforms lists registered platform modules and methods", async () => {
    const providers = [
      makeProvider("spotidown", async () => ({ status: false })),
      makeProvider("spotmate", async () => ({ status: false })),
    ];

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providers,
    });

    const res = await app.request("/api/platforms");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      platforms: Array<{ id: string; basePath: string; methods: string[] }>;
    };
    expect(body.success).toBe(true);
    expect(body.platforms.map((p) => p.id)).toEqual([
      "spotify",
      "tiktok",
      "instagram",
      "youtube",
    ]);
    expect(body.platforms[0]).toEqual({
      id: "spotify",
      basePath: "/api/spotify",
      methods: ["spotidown", "spotmate"],
    });
  });

  it("GET /api/spotify/methods returns enabled providers in order", async () => {
    const providers = [
      makeProvider("spotidown", async () => ({ status: false }), false),
      makeProvider("spotmate", async () => ({ status: false })),
      makeProvider("soundloaders", async () => ({ status: false })),
      makeProvider("spotisaver", async () => ({ status: false })),
    ];

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providers,
    });

    const res = await app.request("/api/spotify/methods");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      success: true,
      methods: ["spotmate", "soundloaders", "spotisaver"],
    });
  });

  it("enforces API key authentication when API_AUTH_ENABLED is true", async () => {
    const provider = makeProvider("spotidown", async () => ({
      status: true,
      result: {
        title: "Track Title",
        downloads: [{ type: "audio", quality: "320kbps", url: "https://cdn.example.com/a.mp3" }],
      },
    }));

    const app = createApp({
      env: makeTestEnv({
        API_AUTH_ENABLED: "true",
        API_KEY: "super-secret-test-key",
      }),
      logger: silentLogger,
      providers: [provider],
    });

    const missingRes = await app.request(`/api/spotify/track?url=${encodeURIComponent(VALID_TRACK_URL)}`);
    expect(missingRes.status).toBe(401);
    expect(await missingRes.json()).toEqual({
      success: false,
      error: {
        code: "INVALID_API_KEY",
        message: "Invalid or missing API key",
      },
    });

    const wrongRes = await app.request(`/api/spotify/track?url=${encodeURIComponent(VALID_TRACK_URL)}`, {
      headers: { "x-api-key": "wrong-key" },
    });
    expect(wrongRes.status).toBe(401);

    const okRes = await app.request(`/api/spotify/track?url=${encodeURIComponent(VALID_TRACK_URL)}`, {
      headers: { "x-api-key": "super-secret-test-key" },
    });
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body.success).toBe(true);
    expect(body.provider).toBe("spotidown");
  });

  it("enforces rate limiting and returns 429 RATE_LIMITED with headers", async () => {
    const app = createApp({
      env: makeTestEnv({
        RATE_LIMIT_MAX: "2",
        RATE_LIMIT_WINDOW_MS: "60000",
      }),
      logger: silentLogger,
      providers: [],
    });

    const r1 = await app.request("/api/health", {
      headers: { "x-forwarded-for": "203.0.113.10" },
    });
    const r2 = await app.request("/api/health", {
      headers: { "x-forwarded-for": "203.0.113.10" },
    });
    const r3 = await app.request("/api/health", {
      headers: { "x-forwarded-for": "203.0.113.10" },
    });

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(r3.headers.get("retry-after")).toBeTruthy();
    expect(await r3.json()).toEqual({
      success: false,
      error: {
        code: "RATE_LIMITED",
        message: "Too many requests. Please try again later.",
      },
    });
  });

  it("normalizes provider output, filters non-audio links, and does not fabricate missing fields", async () => {
    const spotmate = makeProvider("spotmate", async () => ({
      status: true,
      result: {
        title: "Artist - Song",
        thumbnail: "https://i.scdn.co/image/cover123",
        type: "audio",
        downloads: [
          {
            type: "mp3",
            quality: "320kbps",
            url: "https://dl.spotimate.app/v1?token=abc",
          },
          {
            type: "photo",
            quality: "cover",
            url: "https://dl.spotimate.app/v1?token=cover",
          },
        ],
      },
    }));

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providers: [spotmate],
    });

    const res = await app.request(`/api/spotify/track?url=${encodeURIComponent(VALID_TRACK_URL)}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      success: true,
      data: {
        title: "Artist - Song",
        thumbnail: "https://i.scdn.co/image/cover123",
        type: "audio",
        downloads: [
          {
            url: "https://dl.spotimate.app/v1?token=abc",
            type: "mp3",
            quality: "320kbps",
          },
        ],
      },
      provider: "spotmate",
    });
    expect(body.data.artist).toBeUndefined();
    expect(body.data.album).toBeUndefined();
  });

  it("falls back through providers when earlier providers fail, throw, or return fake/empty URLs", async () => {
    const spotisaver = makeProvider("spotisaver", async () => ({
      status: false,
      message: "Upstream 503",
    }));

    const spotidown = makeProvider("spotidown", async () => {
      throw new Error("Socket hang up");
    });

    const spotmate = makeProvider("spotmate", async () => ({
      status: true,
      result: {
        title: "Song",
        downloads: [{ type: "mp3", quality: "320kbps", url: "https://spotimate.app/action" }],
      },
    }));

    const soundloaders = makeProvider("soundloaders", async () => ({
      status: true,
      result: {
        title: "Never Gonna Give You Up",
        artist: "Rick Astley",
        thumbnail: "https://i.scdn.co/image/abc",
        downloads: [
          {
            type: "audio",
            url: "https://dl.spotimate.app/v1?token=real-audio",
          },
        ],
      },
    }));

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providers: [spotisaver, spotidown, spotmate, soundloaders],
    });

    const res = await app.request(`/api/spotify/download?url=${encodeURIComponent(VALID_TRACK_URL)}`);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.provider).toBe("soundloaders");
    expect(body.data.primaryDownload).toEqual({
      url: "https://dl.spotimate.app/v1?token=real-audio",
      type: "audio",
      quality: "unknown",
    });
    expect(spotisaver.extract).toHaveBeenCalledTimes(1);
    expect(spotidown.extract).toHaveBeenCalledTimes(1);
    expect(spotmate.extract).toHaveBeenCalledTimes(1);
    expect(soundloaders.extract).toHaveBeenCalledTimes(1);
  });

  it("returns 502 EXTRACTION_FAILED when all providers fail", async () => {
    const providers = [
      makeProvider("spotisaver", async () => ({ status: false, message: "Internal error at 10.0.0.5" })),
      makeProvider("spotidown", async () => ({ status: true, result: { downloads: [] } })),
    ];

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providers,
    });

    const res = await app.request(`/api/spotify/track?url=${encodeURIComponent(VALID_TRACK_URL)}`);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      success: false,
      error: {
        code: "EXTRACTION_FAILED",
        message: "Unable to extract media from this Spotify URL",
      },
    });
  });

  it("returns 504 PROVIDER_TIMEOUT when all providers time out", async () => {
    const slowProvider = makeProvider("spotidown", async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return { status: true, result: { downloads: [{ url: "https://cdn.example.com/a.mp3" }] } };
    });

    const app = createApp({
      env: makeTestEnv({
        PROVIDER_TIMEOUT_MS: "50",
        EXTRACTION_TIMEOUT_MS: "100",
      }),
      logger: silentLogger,
      providers: [slowProvider],
    });

    const res = await app.request(`/api/spotify/track?url=${encodeURIComponent(VALID_TRACK_URL)}`);
    expect(res.status).toBe(504);
    expect(await res.json()).toEqual({
      success: false,
      error: {
        code: "PROVIDER_TIMEOUT",
        message: "All Spotify extraction providers timed out",
      },
    });
  });

  it("returns 400 INVALID_URL / INVALID_SPOTIFY_URL for bad query URLs", async () => {
    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providers: [],
    });

    const missing = await app.request("/api/spotify/track");
    expect(missing.status).toBe(400);
    expect((await missing.json()).error.code).toBe("INVALID_URL");

    const album = await app.request(
      "/api/spotify/track?url=https://open.spotify.com/album/4cOdK2wGLETKBW3PvgPWqT",
    );
    expect(album.status).toBe(400);
    expect((await album.json()).error.code).toBe("INVALID_SPOTIFY_URL");
  });

  it("returns 404 NOT_FOUND for unknown routes", async () => {
    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providers: [],
    });

    const res = await app.request("/api/unknown-route");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      success: false,
      error: {
        code: "NOT_FOUND",
        message: "The requested endpoint was not found",
      },
    });
  });

  it("enforces MAX_RESPONSE_BYTES payload limit", async () => {
    const bigTitle = "A".repeat(2000);
    const provider = makeProvider("spotidown", async () => ({
      status: true,
      result: {
        title: bigTitle,
        downloads: [{ type: "audio", quality: "320kbps", url: "https://cdn.example.com/a.mp3" }],
      },
    }));

    const app = createApp({
      env: makeTestEnv({ MAX_RESPONSE_BYTES: "256" }),
      logger: silentLogger,
      providers: [provider],
    });

    const res = await app.request(`/api/spotify/track?url=${encodeURIComponent(VALID_TRACK_URL)}`);
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe("PAYLOAD_TOO_LARGE");
  });
});
