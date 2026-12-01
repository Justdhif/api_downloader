import scrapr from "@coflyn/scrapr";
import { createScraprProviders } from "../../core/extraction/providers.js";
import type { MediaProvider } from "../../core/extraction/types.js";

export const YOUTUBE_AUDIO_PROVIDER_NAMES = ["ytmp3gg", "ytmp3"] as const;

export type YouTubeAudioProviderName = (typeof YOUTUBE_AUDIO_PROVIDER_NAMES)[number];

/**
 * Creates the ordered YouTube MP3 extraction providers:
 * 1. ytmp3gg (mp3) -> 2. ytmp3 (mp3)
 */
export function createYouTubeAudioProviders(
  disabledProviders: readonly string[] = [],
): MediaProvider[] {
  return createScraprProviders(
    "youtube",
    [
      {
        name: "ytmp3gg",
        scraper: (url) => scrapr.youtube.ytmp3gg(url, { format: "mp3" }),
      },
      {
        name: "ytmp3",
        scraper: (url) => scrapr.youtube.ytmp3(url, "mp3"),
      },
    ],
    disabledProviders,
  );
}
