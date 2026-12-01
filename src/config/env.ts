import { existsSync } from "node:fs";
import { resolve } from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

const PROVIDER_IDENTIFIER_REGEX = /^[a-z0-9:_-]+$/;

const booleanStringSchema = (defaultValue: "true" | "false" = "false") =>
  z
    .enum(["true", "false"])
    .default(defaultValue)
    .transform((value) => value === "true");

const positiveIntSchema = (defaultValue: number, maxValue?: number) =>
  z.coerce
    .number()
    .int()
    .positive()
    .refine((value) => (maxValue === undefined ? true : value <= maxValue), {
      message: `Must be <= ${maxValue}`,
    })
    .default(defaultValue);

const nonNegativeIntSchema = (defaultValue: number, maxValue?: number) =>
  z.coerce
    .number()
    .int()
    .min(0)
    .refine((value) => (maxValue === undefined ? true : value <= maxValue), {
      message: `Must be <= ${maxValue}`,
    })
    .default(defaultValue);

const rawEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
    PORT: positiveIntSchema(3000, 65535),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    API_AUTH_ENABLED: booleanStringSchema("false"),
    API_KEY: z.string().optional(),
    CORS_ORIGIN: z.string().trim().min(1).default("*"),
    RATE_LIMIT_WINDOW_MS: positiveIntSchema(60_000, 86_400_000),
    RATE_LIMIT_MAX: positiveIntSchema(30, 100_000),
    PROVIDER_TIMEOUT_MS: positiveIntSchema(12_000, 120_000),
    EXTRACTION_TIMEOUT_MS: positiveIntSchema(30_000, 300_000),
    MAX_RESPONSE_BYTES: positiveIntSchema(1_048_576, 4_194_304),
    MAX_STREAM_BYTES: positiveIntSchema(18_874_368, 20_971_520),
    DISABLED_PROVIDERS: z.string().optional().default(""),
    CACHE_TTL_MS: nonNegativeIntSchema(0, 300_000),
    LYRICS_ENABLED: booleanStringSchema("true"),
    LYRICS_TIMEOUT_MS: positiveIntSchema(4_000, 30_000),
    SOCIAL_META_ENABLED: booleanStringSchema("true"),
    SOCIAL_META_TIMEOUT_MS: positiveIntSchema(4_000, 30_000),
  })
  .superRefine((data, ctx) => {
    if (data.API_AUTH_ENABLED) {
      const trimmedKey = data.API_KEY?.trim() ?? "";
      if (trimmedKey.length === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["API_KEY"],
          message: "API_KEY must be set and non-empty when API_AUTH_ENABLED is true",
        });
      }
    }

    if (data.EXTRACTION_TIMEOUT_MS < data.PROVIDER_TIMEOUT_MS) {
      ctx.addIssue({
        code: "custom",
        path: ["EXTRACTION_TIMEOUT_MS"],
        message: "EXTRACTION_TIMEOUT_MS must be >= PROVIDER_TIMEOUT_MS",
      });
    }

    const disabledRaw = data.DISABLED_PROVIDERS.split(",")
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.length > 0);

    for (const item of disabledRaw) {
      if (!PROVIDER_IDENTIFIER_REGEX.test(item)) {
        ctx.addIssue({
          code: "custom",
          path: ["DISABLED_PROVIDERS"],
          message: `Invalid provider identifier "${item}" in DISABLED_PROVIDERS`,
        });
      }
    }
  });

export interface AppEnv {
  NODE_ENV: "development" | "production" | "test";
  PORT: number;
  LOG_LEVEL: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent";
  API_AUTH_ENABLED: boolean;
  API_KEY: string | undefined;
  CORS_ORIGINS: "*" | string[];
  RATE_LIMIT_WINDOW_MS: number;
  RATE_LIMIT_MAX: number;
  PROVIDER_TIMEOUT_MS: number;
  EXTRACTION_TIMEOUT_MS: number;
  MAX_RESPONSE_BYTES: number;
  MAX_STREAM_BYTES: number;
  DISABLED_PROVIDERS: string[];
  CACHE_TTL_MS: number;
  LYRICS_ENABLED: boolean;
  LYRICS_TIMEOUT_MS: number;
  SOCIAL_META_ENABLED: boolean;
  SOCIAL_META_TIMEOUT_MS: number;
}

function parseCorsOrigins(raw: string): "*" | string[] {
  const trimmed = raw.trim();
  if (trimmed === "*") {
    return "*";
  }

  const origins = trimmed
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  if (origins.length === 0) {
    throw new Error("CORS_ORIGIN must be '*' or a comma-separated list of origins");
  }

  for (const origin of origins) {
    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error(`Invalid CORS origin protocol: ${origin}`);
      }
    } catch {
      throw new Error(`Invalid CORS origin URL: ${origin}`);
    }
  }

  return origins;
}

/**
 * Parses and validates raw environment variables using Zod.
 * Throws an Error with clear field-level validation issues on failure.
 */
export function parseEnv(raw: Record<string, string | undefined>): AppEnv {
  const parsed = rawEnvSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  const disabledProviders = Array.from(
    new Set(
      data.DISABLED_PROVIDERS.split(",")
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item.length > 0),
    ),
  );

  const trimmedKey = data.API_KEY?.trim();

  return {
    NODE_ENV: data.NODE_ENV,
    PORT: data.PORT,
    LOG_LEVEL: data.LOG_LEVEL,
    API_AUTH_ENABLED: data.API_AUTH_ENABLED,
    API_KEY: trimmedKey && trimmedKey.length > 0 ? trimmedKey : undefined,
    CORS_ORIGINS: parseCorsOrigins(data.CORS_ORIGIN),
    RATE_LIMIT_WINDOW_MS: data.RATE_LIMIT_WINDOW_MS,
    RATE_LIMIT_MAX: data.RATE_LIMIT_MAX,
    PROVIDER_TIMEOUT_MS: data.PROVIDER_TIMEOUT_MS,
    EXTRACTION_TIMEOUT_MS: data.EXTRACTION_TIMEOUT_MS,
    MAX_RESPONSE_BYTES: data.MAX_RESPONSE_BYTES,
    MAX_STREAM_BYTES: data.MAX_STREAM_BYTES,
    DISABLED_PROVIDERS: disabledProviders,
    CACHE_TTL_MS: data.CACHE_TTL_MS,
    LYRICS_ENABLED: data.LYRICS_ENABLED,
    LYRICS_TIMEOUT_MS: data.LYRICS_TIMEOUT_MS,
    SOCIAL_META_ENABLED: data.SOCIAL_META_ENABLED,
    SOCIAL_META_TIMEOUT_MS: data.SOCIAL_META_TIMEOUT_MS,
  };
}

let cachedEnv: AppEnv | undefined;

/**
 * Loads `.env` if present (outside tests) and returns validated application config.
 */
export function getEnv(): AppEnv {
  if (cachedEnv) {
    return cachedEnv;
  }

  if (process.env.NODE_ENV !== "test") {
    const envPath = resolve(process.cwd(), ".env");
    if (existsSync(envPath)) {
      dotenv.config({ path: envPath, quiet: true });
    }
  }

  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = undefined;
}
