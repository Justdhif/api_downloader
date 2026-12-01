import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { parseEnv, type AppEnv } from "../src/config/env.js";
import type { MediaProvider, ScraprMediaResponse } from "../src/core/extraction/types.js";
import type { TrackLyrics } from "../src/core/lyrics/lrc-parser.js";
import type { LyricsLookup } from "../src/core/lyrics/lrclib.service.js";
import type { SongSearchClient } from "../src/modules/play/song-search.js";
import { validateYouTubeUrl } from "../src/modules/youtube/youtube.validator.js";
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
    ...overrides,
  });
}

function makeProvider(
  name: string,
  impl: (url: string) => Promise<ScraprMediaResponse>,
): MediaProvider {
  return {
    name,
    enabled: true,
    extract: vi.fn(impl),
  };
}

describe("YouTube URL Validation", () => {
  it("validates and canonicalizes watch, shortlink, and shorts URLs", () => {
    expect(
      validateYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123"),
    ).toEqual({
      id: "dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      canonicalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });

    expect(validateYouTubeUrl("https://youtu.be/dQw4w9WgXcQ?si=abc")).toEqual({
      id: "dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      canonicalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });

    expect(validateYouTubeUrl("https://music.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({
      id: "dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      canonicalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });
  });

  it("rejects invalid YouTube URLs with INVALID_YOUTUBE_URL", () => {
    for (const bad of [
      "https://evil.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com/watch?v=short",
      "https://www.youtube.com/playlist?list=PL123",
      "http://youtu.be/dQw4w9WgXcQ",
    ]) {
      try {
        validateYouTubeUrl(bad);
        expect.fail(`Expected rejection for ${bad}`);
      } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        expect((err as AppError).code).toBe("INVALID_YOUTUBE_URL");
      }
    }
  });
});

describe("Unified /api/play & /api/audio/stream", () => {
  const silentLogger = createLogger("silent");

  it("resolves song title + artist query into metadata, audio info, streamPath, and lyrics", async () => {
    const sampleLyrics: TrackLyrics = {
      source: "lrclib",
      duration: 214,
      synced: true,
      lines: [{ time: 1, startTime: 1, endTime: 5, text: "Sample line" }],
      rawLrc: "[00:01.00] Sample line",
    };

    const songSearch: SongSearchClient = {
      searchMetadata: vi.fn(async () => ({
        title: "Never Gonna Give You Up",
        artist: "Rick Astley",
        album: "Whenever You Need Somebody",
        thumbnail: "https://is1-ssl.mzstatic.com/cover600.jpg",
        duration: 214,
      })),
      searchYouTubeUrl: vi.fn(async () => "https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    };

    const lyricsLookup: LyricsLookup = {
      findLyrics: vi.fn(async () => sampleLyrics),
    };

    const ytmp3gg = makeProvider("ytmp3gg", async () => ({
      status: true,
      result: {
        title: "YouTube Raw Title",
        thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        type: "audio",
        downloads: [
          {
            type: "audio",
            quality: "128kbps",
            url: "https://cdn.ytmp3.example/output.mp3",
          },
        ],
      },
    }));

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providerOverrides: { youtube: [ytmp3gg] },
      songSearch,
      lyricsLookup,
    });

    const res = await app.request("/api/play?q=Never+Gonna+Give+You+Up+Rick+Astley");
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      inputType: string;
      provider: string;
      data: {
        title: string;
        artist: string;
        album: string;
        duration: number;
        sourceUrl: string;
        audio: { url: string; mimeType: string; streamPath: string; duration: number };
        lyrics: TrackLyrics;
      };
    };

    expect(body.success).toBe(true);
    expect(body.inputType).toBe("query");
    expect(body.provider).toBe("ytmp3gg");
    expect(body.data.title).toBe("Never Gonna Give You Up");
    expect(body.data.artist).toBe("Rick Astley");
    expect(body.data.album).toBe("Whenever You Need Somebody");
    expect(body.data.duration).toBe(214);
    expect(body.data.sourceUrl).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(body.data.audio).toEqual({
      url: "https://cdn.ytmp3.example/output.mp3",
      type: "audio",
      quality: "128kbps",
      mimeType: "audio/mpeg",
      duration: 214,
      streamPath:
        "/api/audio/stream?q=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ",
    });
    expect(body.data.lyrics).toEqual(sampleLyrics);
  });

  it("rejects empty queries and unsupported/SSRF URLs on /api/play", async () => {
    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
    });

    const missing = await app.request("/api/play");
    expect(missing.status).toBe(400);
    expect((await missing.json()).error.code).toBe("INVALID_QUERY");

    const badUrl = await app.request("/api/play?q=" + encodeURIComponent("https://127.0.0.1/audio.mp3"));
    expect(badUrl.status).toBe(400);
    expect((await badUrl.json()).error.code).toBe("INVALID_URL");
  });

  it("streams binary audio via /api/audio/stream with proper headers and size enforcement", async () => {
    const spotifyProvider = makeProvider("spotidown", async () => ({
      status: true,
      result: {
        title: "Never Gonna Give You Up",
        artist: "Rick Astley",
        downloads: [
          {
            type: "audio",
            quality: "320kbps",
            url: "https://rapid.spotidown.app/v2?token=stream-test",
          },
        ],
      },
    }));

    const mp3Chunk = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00, 0x01, 0x02, 0x03]);
    const streamFetchFn = vi.fn(async () => {
      return new Response(mp3Chunk, {
        status: 200,
        headers: {
          "content-type": "audio/mpeg",
          "content-length": String(mp3Chunk.byteLength),
          "accept-ranges": "bytes",
        },
      });
    });

    const app = createApp({
      env: makeTestEnv({ MAX_RESPONSE_BYTES: "64", MAX_STREAM_BYTES: "1024" }),
      logger: silentLogger,
      providerOverrides: { spotify: [spotifyProvider] },
      streamFetchFn,
    });

    const res = await app.request(
      "/api/audio/stream?q=" +
        encodeURIComponent("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"),
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(res.headers.get("content-disposition")).toBe(
      'attachment; filename="Rick Astley - Never Gonna Give You Up.mp3"',
    );
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes).toEqual(mp3Chunk);
  });

  it("rejects HTML error pages and oversized files on /api/audio/stream", async () => {
    const spotifyProvider = makeProvider("spotidown", async () => ({
      status: true,
      result: {
        title: "Track",
        downloads: [
          { type: "audio", quality: "320kbps", url: "https://rapid.spotidown.app/v2?token=abc" },
        ],
      },
    }));

    // Upstream returns HTML
    const htmlApp = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providerOverrides: { spotify: [spotifyProvider] },
      streamFetchFn: vi.fn(async () => {
        return new Response("<html>Blocked</html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }),
    });

    const htmlRes = await htmlApp.request(
      "/api/audio/stream?q=" +
        encodeURIComponent("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"),
    );
    expect(htmlRes.status).toBe(502);

    // Upstream exceeds MAX_STREAM_BYTES
    const bigApp = createApp({
      env: makeTestEnv({ MAX_STREAM_BYTES: "100" }),
      logger: silentLogger,
      providerOverrides: { spotify: [spotifyProvider] },
      streamFetchFn: vi.fn(async () => {
        return new Response(new Uint8Array(200), {
          status: 200,
          headers: {
            "content-type": "audio/mpeg",
            "content-length": "200",
          },
        });
      }),
    });

    const bigRes = await bigApp.request(
      "/api/audio/stream?q=" +
        encodeURIComponent("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT"),
    );
    expect(bigRes.status).toBe(413);
    expect((await bigRes.json()).error.code).toBe("PAYLOAD_TOO_LARGE");
  });
});
