import type { AppEnv } from "../config/env.js";
import type { MediaProvider, PlatformModule } from "../core/extraction/types.js";
import type { LyricsLookup } from "../core/lyrics/lrclib.service.js";
import type { SocialMetadataLookup } from "../core/social/social-metadata.js";
import type { AppLogger } from "../utils/logger.js";
import { createInstagramModule } from "./instagram/index.js";
import { createSpotifyModule } from "./spotify/index.js";
import { createTikTokModule } from "./tiktok/index.js";
import { createYouTubeModule } from "./youtube/index.js";

export type { PlatformModule };

export interface CreateModulesOptions {
  env: AppEnv;
  logger: AppLogger;
  providerOverrides?: Partial<Record<string, readonly MediaProvider[]>>;
  lyricsLookup?: LyricsLookup;
  socialMetadata?: SocialMetadataLookup;
}

/**
 * Central platform module registry.
 * Registers Spotify, TikTok, Instagram, and YouTube extraction modules under `/api/<platform>/*`.
 */
export function createPlatformModules(options: CreateModulesOptions): PlatformModule[] {
  return [
    createSpotifyModule({
      env: options.env,
      logger: options.logger,
      providers: options.providerOverrides?.spotify,
      lyricsLookup: options.lyricsLookup,
    }),
    createTikTokModule({
      env: options.env,
      logger: options.logger,
      providers: options.providerOverrides?.tiktok,
      socialMetadata: options.socialMetadata,
    }),
    createInstagramModule({
      env: options.env,
      logger: options.logger,
      providers: options.providerOverrides?.instagram,
      socialMetadata: options.socialMetadata,
    }),
    createYouTubeModule({
      env: options.env,
      logger: options.logger,
      providers: options.providerOverrides?.youtube,
    }),
  ];
}
