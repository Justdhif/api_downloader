import scrapr from "@coflyn/scrapr";
import { createScraprProviders } from "../../core/extraction/providers.js";
import type { MediaProvider } from "../../core/extraction/types.js";

export const TIKTOK_PROVIDER_NAMES = [
  "snaptik",
  "tiktokio",
  "tikdownloader",
  "ssstik",
] as const;

export type TikTokProviderName = (typeof TIKTOK_PROVIDER_NAMES)[number];

/**
 * Creates the ordered serverless-compatible TikTok provider layer
 * (`savetik` requires Puppeteer + local Chrome and is excluded for serverless safety).
 */
export function createTikTokProviders(
  disabledProviders: readonly string[] = [],
): MediaProvider[] {
  return createScraprProviders(
    "tiktok",
    [
      { name: "snaptik", scraper: scrapr.tiktok.snaptik },
      { name: "tiktokio", scraper: scrapr.tiktok.tiktokio },
      { name: "tikdownloader", scraper: scrapr.tiktok.tikdownloader },
      { name: "ssstik", scraper: scrapr.tiktok.ssstik },
    ],
    disabledProviders,
  );
}
