import type { ValidatedUrlResult } from "../../core/extraction/types.js";
import { parseSafePlatformUrl } from "../../core/extraction/url-safety.js";
import { AppError } from "../../utils/errors.js";

const MAX_INPUT_URL_LENGTH = 2048;
const SPOTIFY_TRACK_ID_REGEX = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_TRACK_URI_REGEX = /^spotify:track:([A-Za-z0-9]{22})$/;
const SPOTIFY_TRACK_PATH_REGEX =
  /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?track\/([A-Za-z0-9]{22})\/?$/i;

/**
 * Strictly validates and canonicalizes a Spotify track URL or track URI.
 */
export function validateSpotifyTrackUrl(
  rawUrl: unknown,
): ValidatedUrlResult & { trackId: string } {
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
      id: trackId,
      trackId,
      canonicalUrl: `https://open.spotify.com/track/${trackId}`,
    };
  }

  let parsed: URL;
  try {
    parsed = parseSafePlatformUrl(trimmed, {
      allowedHosts: ["open.spotify.com"],
      platformLabel: "Spotify",
      maxLength: MAX_INPUT_URL_LENGTH,
    });
  } catch (err) {
    if (err instanceof AppError && err.code === "INVALID_PLATFORM_URL") {
      throw new AppError("INVALID_SPOTIFY_URL", 400, err.message);
    }
    throw err;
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
    id: trackId,
    trackId,
    canonicalUrl: `https://open.spotify.com/track/${trackId}`,
  };
}
