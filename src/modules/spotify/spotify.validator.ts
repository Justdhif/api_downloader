import { isIP } from "node:net";
import { AppError } from "../../utils/errors.js";
import type { ValidatedSpotifyTrack } from "./spotify.types.js";

const MAX_INPUT_URL_LENGTH = 2048;
const SPOTIFY_TRACK_ID_REGEX = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_TRACK_URI_REGEX = /^spotify:track:([A-Za-z0-9]{22})$/;
const SPOTIFY_TRACK_PATH_REGEX =
  /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?track\/([A-Za-z0-9]{22})\/?$/i;

const BLOCKED_HOSTNAMES = new Set(["localhost", "localhost.localdomain", "ip6-localhost"]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((segment) => Number(segment));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a = 0, b = 0] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true; // fc00::/7
  if (
    normalized.startsWith("fe8") ||
    normalized.startsWith("fe9") ||
    normalized.startsWith("fea") ||
    normalized.startsWith("feb")
  ) {
    return true; // fe80::/10 link-local
  }
  if (normalized.startsWith("::ffff:")) {
    const mappedV4 = normalized.slice("::ffff:".length);
    if (isIP(mappedV4) === 4) {
      return isPrivateOrReservedIpv4(mappedV4);
    }
  }
  return false;
}

function isBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    lower.length === 0 ||
    BLOCKED_HOSTNAMES.has(lower) ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  ) {
    return true;
  }

  const ipVersion = isIP(lower);
  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(lower);
  }
  if (ipVersion === 6) {
    return isPrivateOrReservedIpv6(lower);
  }

  return false;
}

/**
 * Strictly validates and canonicalizes a Spotify track URL or track URI.
 * Rejects non-HTTPS URLs, unknown domains, non-track resources, malformed inputs, and SSRF vectors.
 */
export function validateSpotifyTrackUrl(rawUrl: unknown): ValidatedSpotifyTrack {
  if (typeof rawUrl !== "string") {
    throw new AppError("INVALID_URL", 400, "Query parameter 'url' is required");
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    throw new AppError("INVALID_URL", 400, "Query parameter 'url' must not be empty");
  }

  if (trimmed.length > MAX_INPUT_URL_LENGTH) {
    throw new AppError("INVALID_URL", 400, "URL exceeds maximum allowed length");
  }

  if (trimmed.toLowerCase().startsWith("spotify:")) {
    const uriMatch = SPOTIFY_TRACK_URI_REGEX.exec(trimmed);
    const trackId = uriMatch?.[1];
    if (!trackId || !SPOTIFY_TRACK_ID_REGEX.test(trackId)) {
      throw new AppError(
        "INVALID_SPOTIFY_URL",
        400,
        "Only valid Spotify track URIs (spotify:track:<id>) are supported",
      );
    }

    return {
      trackId,
      canonicalUrl: `https://open.spotify.com/track/${trackId}`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AppError("INVALID_URL", 400, "Malformed URL provided");
  }

  if (parsed.username !== "" || parsed.password !== "") {
    throw new AppError("INVALID_URL", 400, "URL must not contain embedded credentials");
  }

  if (parsed.protocol !== "https:") {
    throw new AppError(
      "INVALID_SPOTIFY_URL",
      400,
      "Spotify URL must use the HTTPS protocol",
    );
  }

  if (parsed.port !== "") {
    throw new AppError(
      "INVALID_SPOTIFY_URL",
      400,
      "Spotify URL must not specify a custom port",
    );
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== "open.spotify.com" || isBlockedHost(hostname)) {
    throw new AppError(
      "INVALID_SPOTIFY_URL",
      400,
      "URL must be from open.spotify.com",
    );
  }

  const pathMatch = SPOTIFY_TRACK_PATH_REGEX.exec(parsed.pathname);
  const trackId = pathMatch?.[1];
  if (!trackId || !SPOTIFY_TRACK_ID_REGEX.test(trackId)) {
    throw new AppError(
      "INVALID_SPOTIFY_URL",
      400,
      "Only Spotify track URLs (https://open.spotify.com/track/<id>) are supported",
    );
  }

  return {
    trackId,
    canonicalUrl: `https://open.spotify.com/track/${trackId}`,
  };
}

/**
 * Validates URLs returned by third-party Scrapr providers before exposing them to API clients.
 * Blocks non-HTTPS links, localhost/private IP targets, and known non-download placeholder endpoints.
 */
export function isSafeExternalHttpsUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== "string") {
    return false;
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > 4096) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:") {
    return false;
  }

  if (parsed.username !== "" || parsed.password !== "") {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (isBlockedHost(hostname)) {
    return false;
  }

  // Reject Scrapr Spotmate/Soundloaders synthetic fallback URL when /action/track yields no files.
  if (hostname === "spotimate.app" && parsed.pathname === "/action") {
    return false;
  }

  // Reject Scrapr Spotisaver synthetic POST endpoint URL that returns 403 HTML on direct GET.
  if (hostname === "spotisaver.net" && parsed.pathname === "/api/download_track.php") {
    return false;
  }

  return true;
}

/**
 * Extracts JWT `exp` timestamp in milliseconds from a signed download URL query token, if present.
 */
export function extractJwtExpiryMs(rawUrl: string): number | undefined {
  try {
    const parsed = new URL(rawUrl);
    const token = parsed.searchParams.get("token");
    if (!token) return undefined;

    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) return undefined;

    const payloadJson = Buffer.from(parts[1], "base64url").toString("utf8");
    const payload = JSON.parse(payloadJson) as { exp?: unknown };
    if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
      return payload.exp * 1000;
    }
  } catch {
    return undefined;
  }

  return undefined;
}
