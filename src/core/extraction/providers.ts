import type { MediaProvider, ScraprMediaResponse, ScraprScraperFn } from "./types.js";

export class ScraprMediaProvider implements MediaProvider {
  public readonly name: string;
  public readonly enabled: boolean;
  private readonly scraper: ScraprScraperFn;

  constructor(name: string, enabled: boolean, scraper: ScraprScraperFn) {
    this.name = name;
    this.enabled = enabled;
    this.scraper = scraper;
  }

  async extract(canonicalUrl: string): Promise<ScraprMediaResponse> {
    return this.scraper(canonicalUrl);
  }
}

export interface ProviderDefinition {
  name: string;
  scraper: ScraprScraperFn;
}

/**
 * Builds an ordered list of MediaProvider instances, supporting both global (`name`)
 * and platform-scoped (`platform:name`) disable flags.
 */
export function createScraprProviders(
  platform: string,
  definitions: readonly ProviderDefinition[],
  disabledProviders: readonly string[] = [],
): MediaProvider[] {
  const disabledSet = new Set(disabledProviders.map((entry) => entry.toLowerCase()));
  const platformPrefix = `${platform.toLowerCase()}:`;

  return definitions.map(({ name, scraper }) => {
    const normalizedName = name.toLowerCase();
    const isDisabled =
      disabledSet.has(normalizedName) ||
      disabledSet.has(`${platformPrefix}${normalizedName}`);

    return new ScraprMediaProvider(name, !isDisabled, scraper);
  });
}
