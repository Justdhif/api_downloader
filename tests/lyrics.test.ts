import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { parseEnv, type AppEnv } from "../src/config/env.js";
import type { MediaProvider, ScraprMediaResponse } from "../src/core/extraction/types.js";
import {
  extractTrackAndArtist,
  parseLrcLyrics,
  type TrackLyrics,
} from "../src/core/lyrics/lrc-parser.js";
import type { LyricsLookup } from "../src/core/lyrics/lrclib.service.js";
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
): MediaProvider {
  return {
    name,
    enabled: true,
    extract: vi.fn(impl),
  };
}

describe("LRC Lyrics Parser & Track/Artist Extraction", () => {
  it("parses LRC timestamps, ignores metadata tags, and computes start/end bounds", () => {
    const lrc = [
      "[ti:Sample Song]",
      "[ar:Sample Artist]",
      "[00:05.50]First lyric line",
      "[00:10.00][00:20.00]Repeated chorus",
    ].join("\n");

    const parsed = parseLrcLyrics(lrc, 30);
    expect(parsed).toEqual([
      { time: 0, startTime: 0, endTime: 5.5, text: "..." },
      { time: 5.5, startTime: 5.5, endTime: 10, text: "First lyric line" },
      { time: 10, startTime: 10, endTime: 20, text: "Repeated chorus" },
      { time: 20, startTime: 20, endTime: 22, text: "Repeated chorus" },
      { time: 22, startTime: 22, endTime: 30, text: "..." },
    ]);
  });

  it("extracts clean track and artist from combined titles", () => {
    expect(extractTrackAndArtist("Rick Astley - Never Gonna Give You Up", "Rick Astley")).toEqual({
      track: "Never Gonna Give You Up",
      artist: "Rick Astley",
    });

    expect(extractTrackAndArtist("Rick Astley - Never Gonna Give You Up", undefined)).toEqual({
      track: "Never Gonna Give You Up",
      artist: "Rick Astley",
    });

    expect(extractTrackAndArtist("Solo Track Title", undefined)).toEqual({
      track: "Solo Track Title",
    });
  });
});

describe("Audio Download with Lyrics Enrichment & /api/lyrics", () => {
  const silentLogger = createLogger("silent");

  it("includes timestamped lyrics alongside audio download URLs on /api/spotify/download", async () => {
    const sampleLyrics: TrackLyrics = {
      source: "lrclib",
      id: 99,
      trackName: "Never Gonna Give You Up",
      artistName: "Rick Astley",
      duration: 212,
      synced: true,
      lines: [
        { time: 0, startTime: 0, endTime: 18.7, text: "..." },
        { time: 18.7, startTime: 18.7, endTime: 22.8, text: "We're no strangers to love" },
      ],
      rawLrc: "[00:18.70] We're no strangers to love",
    };

    const lyricsLookup: LyricsLookup = {
      findLyrics: vi.fn(async () => sampleLyrics),
    };

    const provider = makeProvider("spotidown", async () => ({
      status: true,
      result: {
        title: "Rick Astley - Never Gonna Give You Up",
        artist: "Rick Astley",
        thumbnail: "https://i.scdn.co/image/cover",
        downloads: [
          {
            type: "audio",
            quality: "320kbps",
            url: "https://rapid.spotidown.app/v2?token=abc",
          },
        ],
      },
    }));

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providers: [provider],
      lyricsLookup,
    });

    const res = await app.request(`/api/spotify/download?url=${encodeURIComponent(VALID_TRACK_URL)}`);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: {
        primaryDownload: { url: string };
        lyrics?: TrackLyrics;
      };
    };

    expect(body.success).toBe(true);
    expect(body.data.primaryDownload.url).toBe("https://rapid.spotidown.app/v2?token=abc");
    expect(body.data.lyrics).toEqual(sampleLyrics);
    expect(lyricsLookup.findLyrics).toHaveBeenCalledWith({
      track: "Never Gonna Give You Up",
      artist: "Rick Astley",
    });

    // Skip lyrics lookup when ?lyrics=false is passed
    const noLyricsRes = await app.request(
      `/api/spotify/track?url=${encodeURIComponent(VALID_TRACK_URL)}&lyrics=false`,
    );
    expect(noLyricsRes.status).toBe(200);
    const noLyricsBody = (await noLyricsRes.json()) as { data: { lyrics?: TrackLyrics } };
    expect(noLyricsBody.data.lyrics).toBeUndefined();
    expect(lyricsLookup.findLyrics).toHaveBeenCalledTimes(1);
  });

  it("still returns audio download URLs when lyrics are not found", async () => {
    const lyricsLookup: LyricsLookup = {
      findLyrics: vi.fn(async () => undefined),
    };

    const provider = makeProvider("spotidown", async () => ({
      status: true,
      result: {
        title: "Instrumental Track",
        downloads: [
          {
            type: "audio",
            quality: "320kbps",
            url: "https://rapid.spotidown.app/v2?token=inst",
          },
        ],
      },
    }));

    const app = createApp({
      env: makeTestEnv(),
      logger: silentLogger,
      providers: [provider],
      lyricsLookup,
    });

    const res = await app.request(`/api/spotify/download?url=${encodeURIComponent(VALID_TRACK_URL)}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { lyrics?: TrackLyrics; primaryDownload: { url: string } } };
    expect(body.data.primaryDownload.url).toBe("https://rapid.spotidown.app/v2?token=inst");
    expect(body.data.lyrics).toBeUndefined();
  });

  it("exposes GET /api/lyrics with validation, 404 handling, and API key protection", async () => {
    const sampleLyrics: TrackLyrics = {
      source: "lrclib",
      synced: true,
      lines: [{ time: 1, startTime: 1, endTime: 5, text: "Hello" }],
      rawLrc: "[00:01.00] Hello",
    };

    const lyricsLookup: LyricsLookup = {
      findLyrics: vi.fn(async ({ track }) => (track === "found" ? sampleLyrics : undefined)),
    };

    const app = createApp({
      env: makeTestEnv({
        API_AUTH_ENABLED: "true",
        API_KEY: "lyrics-secret",
      }),
      logger: silentLogger,
      providers: [],
      lyricsLookup,
    });

    const unauth = await app.request("/api/lyrics?track=found");
    expect(unauth.status).toBe(401);

    const missing = await app.request("/api/lyrics", {
      headers: { "x-api-key": "lyrics-secret" },
    });
    expect(missing.status).toBe(400);

    const notFound = await app.request("/api/lyrics?track=unknown", {
      headers: { "x-api-key": "lyrics-secret" },
    });
    expect(notFound.status).toBe(404);

    const ok = await app.request("/api/lyrics?track=found&artist=someone&duration=180", {
      headers: { "x-api-key": "lyrics-secret" },
    });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      success: true,
      data: sampleLyrics,
    });
  });
});
