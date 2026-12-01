import scrapr from "@coflyn/scrapr";
import { createScraprProviders } from "../../core/extraction/providers.js";
import type { MediaProvider } from "../../core/extraction/types.js";

export const SPOTIFY_PROVIDER_NAMES = [
  "spotidown",
  "spotmate",
  "soundloaders",
  "spotisaver",
] as const;

export type SpotifyProviderName = (typeof SPOTIFY_PROVIDER_NAMES)[number];

/**
 * Creates the ordered Spotify provider abstraction layer:
 * 1. spotidown -> 2. spotmate -> 3. soundloaders -> 4. spotisaver
 */
export function createSpotifyProviders(
  disabledProviders: readonly string[] = [],
): MediaProvider[] {
  return createScraprProviders(
    "spotify",
    [
      { name: "spotidown", scraper: scrapr.spotify.spotidown },
      { name: "spotmate", scraper: scrapr.spotify.spotmate },
      { name: "soundloaders", scraper: scrapr.spotify.soundloaders },
      { name: "spotisaver", scraper: scrapr.spotify.spotisaver },
    ],
    disabledProviders,
  );
}
