import type { ValidatedUrlResult } from "../../core/extraction/types.js";
import { parseSafePlatformUrl } from "../../core/extraction/url-safety.js";
import { AppError } from "../../utils/errors.js";

const INSTAGRAM_ALLOWED_HOSTS = [
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
  "instagr.am",
  "www.instagr.am",
] as const;

const INSTAGRAM_PATH_REGEX =
  /^\/(?:[A-Za-z0-9._]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)\/?$/i;

/**
 * Strictly validates and canonicalizes an Instagram post, reel, or IGTV URL.
 */
export function validateInstagramUrl(rawUrl: unknown): ValidatedUrlResult {
  let parsed: URL;
  try {
    parsed = parseSafePlatformUrl(rawUrl, {
      allowedHosts: INSTAGRAM_ALLOWED_HOSTS,
      platformLabel: "Instagram",
    });
  } catch (err) {
    if (err instanceof AppError && err.code === "INVALID_PLATFORM_URL") {
      throw new AppError("INVALID_INSTAGRAM_URL", 400, err.message);
    }
    throw err;
  }

  const pathMatch = INSTAGRAM_PATH_REGEX.exec(parsed.pathname);
  const resourceType = pathMatch?.[1]?.toLowerCase();
  const shortcode = pathMatch?.[2];

  if (!resourceType || !shortcode) {
    throw new AppError(
      "INVALID_INSTAGRAM_URL",
      400,
      "Only Instagram post, reel, or TV URLs (/p/, /reel/, /reels/, /tv/) are supported",
    );
  }

  return {
    id: shortcode,
    canonicalUrl: `https://www.instagram.com/${resourceType}/${shortcode}/`,
  };
}
