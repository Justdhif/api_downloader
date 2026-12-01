import type { ValidatedUrlResult } from "../../core/extraction/types.js";
import { parseSafePlatformUrl } from "../../core/extraction/url-safety.js";
import { AppError } from "../../utils/errors.js";

const YOUTUBE_ALLOWED_HOSTS = [
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
] as const;

const YOUTUBE_VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_PATH_ID_REGEX = /^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})\/?$/i;

/**
 * Strictly validates and canonicalizes a YouTube watch, short, embed, live, or youtu.be URL.
 */
export function validateYouTubeUrl(rawUrl: unknown): ValidatedUrlResult & { videoId: string } {
  let parsed: URL;
  try {
    parsed = parseSafePlatformUrl(rawUrl, {
      allowedHosts: YOUTUBE_ALLOWED_HOSTS,
      platformLabel: "YouTube",
    });
  } catch (err) {
    if (err instanceof AppError && err.code === "INVALID_PLATFORM_URL") {
      throw new AppError("INVALID_YOUTUBE_URL", 400, err.message);
    }
    throw err;
  }

  const host = parsed.hostname.toLowerCase();
  let videoId: string | null = null;

  if (host === "youtu.be") {
    const candidate = parsed.pathname.replace(/^\/+|\/+$/g, "");
    if (YOUTUBE_VIDEO_ID_REGEX.test(candidate)) {
      videoId = candidate;
    }
  } else if (parsed.pathname === "/watch") {
    const candidate = parsed.searchParams.get("v") ?? "";
    if (YOUTUBE_VIDEO_ID_REGEX.test(candidate)) {
      videoId = candidate;
    }
  } else {
    const pathMatch = YOUTUBE_PATH_ID_REGEX.exec(parsed.pathname);
    if (pathMatch?.[1] && YOUTUBE_VIDEO_ID_REGEX.test(pathMatch[1])) {
      videoId = pathMatch[1];
    }
  }

  if (!videoId) {
    throw new AppError(
      "INVALID_YOUTUBE_URL",
      400,
      "Only valid YouTube video URLs (youtube.com/watch?v=... or youtu.be/...) are supported",
    );
  }

  return {
    id: videoId,
    videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}
