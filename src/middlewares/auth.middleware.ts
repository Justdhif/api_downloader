import { createHash, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { AppError } from "../utils/errors.js";

export interface AuthConfig {
  enabled: boolean;
  apiKey?: string;
}

function constantTimeEquals(provided: string, expected: string): boolean {
  const providedDigest = createHash("sha256").update(provided, "utf8").digest();
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Verifies the `x-api-key` header in constant time when API authentication is enabled.
 */
export function createAuthMiddleware(config: AuthConfig): MiddlewareHandler {
  return async (c, next) => {
    if (!config.enabled) {
      await next();
      return;
    }

    const expectedKey = config.apiKey;
    if (!expectedKey) {
      throw new AppError(
        "INTERNAL_SERVER_ERROR",
        500,
        "Authentication is misconfigured",
        { expose: false },
      );
    }

    const providedKey = c.req.header("x-api-key")?.trim();
    if (!providedKey || !constantTimeEquals(providedKey, expectedKey)) {
      throw new AppError(
        "INVALID_API_KEY",
        401,
        "Invalid or missing API key",
        { expose: true },
      );
    }

    await next();
  };
}
