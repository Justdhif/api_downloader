export type ErrorCode =
  | "INVALID_URL"
  | "INVALID_QUERY"
  | "INVALID_PLATFORM_URL"
  | "INVALID_SPOTIFY_URL"
  | "INVALID_TIKTOK_URL"
  | "INVALID_INSTAGRAM_URL"
  | "INVALID_YOUTUBE_URL"
  | "INVALID_API_KEY"
  | "RATE_LIMITED"
  | "PROVIDER_TIMEOUT"
  | "PROVIDER_ERROR"
  | "EXTRACTION_FAILED"
  | "PAYLOAD_TOO_LARGE"
  | "NOT_FOUND"
  | "INTERNAL_SERVER_ERROR";

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly expose: boolean;

  constructor(
    code: ErrorCode,
    statusCode: number,
    message: string,
    options?: { expose?: boolean; cause?: unknown },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.expose = options?.expose ?? statusCode < 500;
  }
}

export class ProviderTimeoutError extends AppError {
  public readonly provider: string;

  constructor(provider: string, timeoutMs: number) {
    super(
      "PROVIDER_TIMEOUT",
      504,
      `Provider ${provider} timed out after ${timeoutMs}ms`,
      { expose: false },
    );
    this.name = "ProviderTimeoutError";
    this.provider = provider;
  }
}

export class ProviderExecutionError extends AppError {
  public readonly provider: string;

  constructor(provider: string, message: string, cause?: unknown) {
    super("PROVIDER_ERROR", 502, message, { expose: false, cause });
    this.name = "ProviderExecutionError";
    this.provider = provider;
  }
}
