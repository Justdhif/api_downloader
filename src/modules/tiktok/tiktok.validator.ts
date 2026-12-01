import type { ValidatedUrlResult } from "../../core/extraction/types.js";
import { parseSafePlatformUrl } from "../../core/extraction/url-safety.js";
import { AppError } from "../../utils/errors.js";

const TIKTOK_ALLOWED_HOSTS = [
  "tiktok.com",
  "www.tiktok.com",
  "m.tiktok.com",
  "vt.tiktok.com",
  "vm.tiktok.com",
  "lite.tiktok.com",
  "tt.site",
  "www.tt.site",
] as const;

const TIKTOK_PATH_REGEX =
  /^\/(?:@[^/]+\/(?:video|photo)\/\d+|(?:t|v)\/[A-Za-z0-9_-]+|[A-Za-z0-9_-]{5,32})\/?$/i;

/**
 * Strictly validates and canonicalizes a TikTok post/video/photo/shortlink URL.
 */
export function validateTikTokUrl(rawUrl: unknown): ValidatedUrlResult {
  let parsed: URL;
  try {
    parsed = parseSafePlatformUrl(rawUrl, {
      allowedHosts: TIKTOK_ALLOWED_HOSTS,
      platformLabel: "TikTok",
    });
  } catch (err) {
    if (err instanceof AppError && err.code === "INVALID_PLATFORM_URL") {
      throw new AppError("INVALID_TIKTOK_URL", 400, err.message);
    }
    throw err;
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname;

  if (!TIKTOK_PATH_REGEX.test(path)) {
    throw new AppError(
      "INVALID_TIKTOK_URL",
      400,
      "URL must be a valid TikTok video, photo, or shortlink URL",
    );
  }

  // Canonicalize tt.site shortlinks to vt.tiktok.com and strip tracking query params.
  const normalizedHost =
    host === "tt.site" || host === "www.tt.site" ? "vt.tiktok.com" : host;
  const normalizedPath =
    host === "tt.site" || host === "www.tt.site"
      ? path.replace(/^\/t\//i, "/")
      : path;

  return {
    canonicalUrl: `https://${normalizedHost}${normalizedPath}`,
  };
}
