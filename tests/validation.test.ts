import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";
import { createScraprProviders } from "../src/core/extraction/providers.js";
import {
  extractJwtExpiryMs,
  isSafeExternalHttpsUrl,
  parseSafePlatformUrl,
} from "../src/core/extraction/url-safety.js";
import { validateSpotifyTrackUrl } from "../src/modules/spotify/spotify.validator.js";
import { AppError } from "../src/utils/errors.js";

describe("Core URL Safety & Spotify URL Validation", () => {
  const validTrackId = "4cOdK2wGLETKBW3PvgPWqT";

  it("validates allowed platform hosts via parseSafePlatformUrl", () => {
    const parsed = parseSafePlatformUrl("https://www.tiktok.com/@user/video/123", {
      allowedHosts: ["www.tiktok.com", "vt.tiktok.com"],
      platformLabel: "TikTok",
    });
    expect(parsed.hostname).toBe("www.tiktok.com");
  });

  it("rejects disallowed hosts in parseSafePlatformUrl with INVALID_PLATFORM_URL", () => {
    try {
      parseSafePlatformUrl("https://evil.com/video/123", {
        allowedHosts: ["www.tiktok.com"],
        platformLabel: "TikTok",
      });
      expect.fail("Expected rejection");
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe("INVALID_PLATFORM_URL");
      expect((err as AppError).statusCode).toBe(400);
    }
  });

  it("accepts a standard open.spotify.com track URL and strips query parameters", () => {
    const result = validateSpotifyTrackUrl(
      `https://open.spotify.com/track/${validTrackId}?si=abc123&utm_source=copy`,
    );
    expect(result).toEqual({
      id: validTrackId,
      trackId: validTrackId,
      canonicalUrl: `https://open.spotify.com/track/${validTrackId}`,
    });
  });

  it("accepts localized open.spotify.com/intl-xx/track URLs", () => {
    const result = validateSpotifyTrackUrl(
      `https://open.spotify.com/intl-id/track/${validTrackId}`,
    );
    expect(result.canonicalUrl).toBe(`https://open.spotify.com/track/${validTrackId}`);
  });

  it("accepts valid Spotify track URIs and canonicalizes them to HTTPS URLs", () => {
    const result = validateSpotifyTrackUrl(`spotify:track:${validTrackId}`);
    expect(result).toEqual({
      id: validTrackId,
      trackId: validTrackId,
      canonicalUrl: `https://open.spotify.com/track/${validTrackId}`,
    });
  });

  it("rejects empty or missing URLs with INVALID_URL", () => {
    for (const bad of [undefined, null, "", "   "]) {
      expect(() => validateSpotifyTrackUrl(bad)).toThrowError(AppError);
      try {
        validateSpotifyTrackUrl(bad);
      } catch (err) {
        expect((err as AppError).code).toBe("INVALID_URL");
        expect((err as AppError).statusCode).toBe(400);
      }
    }
  });

  it("rejects malformed URLs with INVALID_URL", () => {
    expect(() => validateSpotifyTrackUrl("not-a-valid-url")).toThrowError(AppError);
    try {
      validateSpotifyTrackUrl("not-a-valid-url");
    } catch (err) {
      expect((err as AppError).code).toBe("INVALID_URL");
    }
  });

  it("rejects unknown domains, HTTP URLs, embedded credentials, ports, and SSRF hosts", () => {
    const invalidInputs = [
      `http://open.spotify.com/track/${validTrackId}`,
      `https://evil.com/track/${validTrackId}`,
      `https://open.spotify.com.evil.com/track/${validTrackId}`,
      `https://127.0.0.1/track/${validTrackId}`,
      `https://169.254.169.254/latest/meta-data/`,
      `https://localhost/track/${validTrackId}`,
      `https://open.spotify.com:8443/track/${validTrackId}`,
      `https://user:pass@open.spotify.com/track/${validTrackId}`,
    ];

    for (const input of invalidInputs) {
      expect(() => validateSpotifyTrackUrl(input)).toThrowError(AppError);
    }
  });

  it("rejects non-track Spotify URLs and URIs (album, playlist, artist, episode)", () => {
    const nonTracks = [
      `https://open.spotify.com/album/${validTrackId}`,
      `https://open.spotify.com/playlist/${validTrackId}`,
      `https://open.spotify.com/artist/${validTrackId}`,
      `https://open.spotify.com/episode/${validTrackId}`,
      `https://open.spotify.com/show/${validTrackId}`,
      `spotify:album:${validTrackId}`,
      `spotify:playlist:${validTrackId}`,
      `https://open.spotify.com/track/short`,
    ];

    for (const input of nonTracks) {
      try {
        validateSpotifyTrackUrl(input);
        expect.fail(`Expected ${input} to be rejected`);
      } catch (err) {
        expect(err).toBeInstanceOf(AppError);
        expect((err as AppError).code).toBe("INVALID_SPOTIFY_URL");
      }
    }
  });

  it("blocks unsafe external URLs and Scrapr non-downloadable synthetic endpoints", () => {
    expect(isSafeExternalHttpsUrl("https://cdn.example.com/audio.mp3")).toBe(true);
    expect(isSafeExternalHttpsUrl("http://cdn.example.com/audio.mp3")).toBe(false);
    expect(isSafeExternalHttpsUrl("https://127.0.0.1/audio.mp3")).toBe(false);
    expect(isSafeExternalHttpsUrl("https://169.254.169.254/metadata")).toBe(false);
    expect(isSafeExternalHttpsUrl("https://localhost/audio.mp3")).toBe(false);
    expect(isSafeExternalHttpsUrl("https://spotimate.app/action")).toBe(false);
    expect(
      isSafeExternalHttpsUrl("https://spotisaver.net/api/download_track.php?id=4cOdK2wGLETKBW3PvgPWqT"),
    ).toBe(false);
    expect(isSafeExternalHttpsUrl("javascript:alert(1)")).toBe(false);
  });

  it("extracts JWT expiry timestamp from signed download URLs when present", () => {
    const expSeconds = 1800000000;
    const payload = Buffer.from(JSON.stringify({ exp: expSeconds })).toString("base64url");
    const fakeJwtUrl = `https://dl.example.com/v1?token=header.${payload}.sig`;
    expect(extractJwtExpiryMs(fakeJwtUrl)).toBe(expSeconds * 1000);
    expect(extractJwtExpiryMs("https://dl.example.com/file.mp3")).toBeUndefined();
  });

  it("supports global and platform-scoped provider disabling", () => {
    const noop = async () => ({ status: false });
    const providers = createScraprProviders(
      "tiktok",
      [
        { name: "snaptik", scraper: noop },
        { name: "savetik", scraper: noop },
        { name: "ssstik", scraper: noop },
      ],
      ["savetik", "tiktok:ssstik", "spotify:snaptik"],
    );

    expect(providers.map((p) => ({ name: p.name, enabled: p.enabled }))).toEqual([
      { name: "snaptik", enabled: true },
      { name: "savetik", enabled: false },
      { name: "ssstik", enabled: false },
    ]);
  });
});

describe("Environment Validation", () => {
  it("parses valid defaults when auth is disabled", () => {
    const parsed = parseEnv({
      NODE_ENV: "test",
      API_AUTH_ENABLED: "false",
    });

    expect(parsed.PORT).toBe(3000);
    expect(parsed.API_AUTH_ENABLED).toBe(false);
    expect(parsed.CORS_ORIGINS).toBe("*");
    expect(parsed.RATE_LIMIT_MAX).toBe(30);
  });

  it("fails validation when API_AUTH_ENABLED is true without API_KEY", () => {
    expect(() =>
      parseEnv({
        API_AUTH_ENABLED: "true",
        API_KEY: "",
      }),
    ).toThrow(/API_KEY/);
  });

  it("supports platform-scoped DISABLED_PROVIDERS and rejects invalid characters or CORS_ORIGIN", () => {
    const valid = parseEnv({
      DISABLED_PROVIDERS: "spotisaver, tiktok:savetik",
    });
    expect(valid.DISABLED_PROVIDERS).toEqual(["spotisaver", "tiktok:savetik"]);

    expect(() =>
      parseEnv({
        DISABLED_PROVIDERS: "bad provider!",
      }),
    ).toThrow(/DISABLED_PROVIDERS/);

    expect(() =>
      parseEnv({
        CORS_ORIGIN: "not-a-url",
      }),
    ).toThrow(/Invalid CORS origin/);
  });
});
