import type { AppEnv } from "../config/env.js";
import type { MediaProvider } from "../core/extraction/types.js";
import type { AppLogger } from "../utils/logger.js";
import { createSpotifyModule, type PlatformModule } from "./spotify/index.js";

export type { PlatformModule };

export interface CreateModulesOptions {
  env: AppEnv;
  logger: AppLogger;
  providerOverrides?: Partial<Record<string, readonly MediaProvider[]>>;
}

/**
 * Central platform module registry.
 * Add new platform modules (e.g. tiktok, instagram, youtube) here to expose `/api/<platform>/*`.
 */
export function createPlatformModules(options: CreateModulesOptions): PlatformModule[] {
  return [
    createSpotifyModule({
      env: options.env,
      logger: options.logger,
      providers: options.providerOverrides?.spotify,
    }),
  ];
}
