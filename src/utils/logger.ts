import pino, { type Logger } from "pino";

export type AppLogger = Logger;

export function createLogger(
  level: "fatal" | "error" | "warn" | "info" | "debug" | "trace" | "silent" = "info",
): AppLogger {
  return pino({
    level,
    base: {
      service: "spotify-downloader-api",
    },
    redact: {
      paths: [
        "req.headers['x-api-key']",
        "req.headers.authorization",
        "headers['x-api-key']",
        "headers.authorization",
        "apiKey",
        "API_KEY",
      ],
      censor: "[REDACTED]",
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}
