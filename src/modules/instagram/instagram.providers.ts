import scrapr from "@coflyn/scrapr";
import { createScraprProviders } from "../../core/extraction/providers.js";
import type { MediaProvider } from "../../core/extraction/types.js";

export const INSTAGRAM_PROVIDER_NAMES = [
  "indown",
  "snapsave",
  "direct",
] as const;

export type InstagramProviderName = (typeof INSTAGRAM_PROVIDER_NAMES)[number];

/**
 * Creates the ordered serverless-compatible Instagram provider layer
 * (`snapinsta` requires Playwright + Chrome and is excluded for serverless safety).
 */
export function createInstagramProviders(
  disabledProviders: readonly string[] = [],
): MediaProvider[] {
  return createScraprProviders(
    "instagram",
    [
      { name: "indown", scraper: scrapr.instagram.indown },
      { name: "snapsave", scraper: scrapr.instagram.snapsave },
      { name: "direct", scraper: scrapr.instagram.direct },
    ],
    disabledProviders,
  );
}
