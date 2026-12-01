import scrapr from "@coflyn/scrapr";
import {
  SPOTIFY_PROVIDER_NAMES,
  type SpotifyProviderName,
} from "../../config/env.js";
import { ProviderTimeoutError } from "../../utils/errors.js";
import type {
  ScraprSpotifyResponse,
  ScraprSpotifyScraper,
  SpotifyProvider,
} from "./spotify.types.js";

const SCRAPER_MAP: Record<SpotifyProviderName, ScraprSpotifyScraper> = {
  spotisaver: scrapr.spotify.spotisaver,
  spotidown: scrapr.spotify.spotidown,
  spotmate: scrapr.spotify.spotmate,
  soundloaders: scrapr.spotify.soundloaders,
};

/**
 * Executes an async operation with a hard timeout, always clearing the timer on completion.
 */
export async function executeWithTimeout<T>(
  operation: () => Promise<T>,
  providerName: string,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new ProviderTimeoutError(providerName, timeoutMs));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export class ScraprSpotifyProvider implements SpotifyProvider {
  public readonly name: SpotifyProviderName;
  public readonly enabled: boolean;
  private readonly scraper: ScraprSpotifyScraper;

  constructor(
    name: SpotifyProviderName,
    enabled: boolean,
    scraper: ScraprSpotifyScraper,
  ) {
    this.name = name;
    this.enabled = enabled;
    this.scraper = scraper;
  }

  async extract(canonicalUrl: string): Promise<ScraprSpotifyResponse> {
    return this.scraper(canonicalUrl);
  }
}

/**
 * Creates the ordered provider abstraction layer:
 * 1. spotidown -> 2. spotmate -> 3. soundloaders -> 4. spotisaver
 */
export function createDefaultSpotifyProviders(
  disabledProviders: readonly SpotifyProviderName[] = [],
): SpotifyProvider[] {
  const disabledSet = new Set(disabledProviders);
  return SPOTIFY_PROVIDER_NAMES.map(
    (name) => new ScraprSpotifyProvider(name, !disabledSet.has(name), SCRAPER_MAP[name]),
  );
}
