import type { Context, ErrorHandler, MiddlewareHandler, NotFoundHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { AppError } from "../utils/errors.js";
import type { AppLogger } from "../utils/logger.js";
import { jsonError } from "../utils/response.js";

/**
 * Global Hono error handler that sanitizes internal failures and prevents stack/credential leaks.
 */
export function createErrorHandler(logger: AppLogger): ErrorHandler {
  return (err: Error, c: Context) => {
    if (err instanceof AppError) {
      const status = err.statusCode as ContentfulStatusCode;
      if (status >= 500) {
        logger.error(
          {
            errName: err.name,
            code: err.code,
            statusCode: status,
            path: c.req.path,
          },
          err.message,
        );
      } else {
        logger.warn(
          {
            code: err.code,
            statusCode: status,
            path: c.req.path,
          },
          err.message,
        );
      }

      const publicMessage = err.expose
        ? err.message
        : err.code === "PROVIDER_TIMEOUT"
          ? "Upstream extraction provider timed out"
          : "An unexpected internal error occurred";

      return jsonError(c, err.code, publicMessage, status);
    }

    logger.error(
      {
        errName: err.name,
        errMessage: err.message,
        path: c.req.path,
      },
      "Unhandled server error",
    );

    return jsonError(
      c,
      "INTERNAL_SERVER_ERROR",
      "An unexpected internal error occurred",
      500,
    );
  };
}

export const notFoundHandler: NotFoundHandler = (c) => {
  return jsonError(c, "NOT_FOUND", "The requested endpoint was not found", 404);
};

/**
 * Enforces an upper bound on serialized response size for buffered payloads (skips binary/audio streams).
 */
export function createResponseSizeMiddleware(maxBytes: number): MiddlewareHandler {
  return async (c, next) => {
    await next();

    const contentType = c.res.headers.get("content-type")?.toLowerCase() ?? "";
    if (
      contentType.startsWith("audio/") ||
      contentType.startsWith("application/octet-stream")
    ) {
      return;
    }

    const contentLengthHeader = c.res.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredLength = Number(contentLengthHeader);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        c.res = jsonError(
          c,
          "PAYLOAD_TOO_LARGE",
          "Response payload exceeds maximum allowed size",
          413,
        );
        return;
      }
    }

    if (c.res.body) {
      const cloned = c.res.clone();
      const buffer = await cloned.arrayBuffer();
      if (buffer.byteLength > maxBytes) {
        c.res = jsonError(
          c,
          "PAYLOAD_TOO_LARGE",
          "Response payload exceeds maximum allowed size",
          413,
        );
      }
    }
  };
}

/**
 * Logs request method, path, status, and duration without logging API keys.
 */
export function createRequestLoggerMiddleware(logger: AppLogger): MiddlewareHandler {
  return async (c, next) => {
    const start = Date.now();
    await next();
    const durationMs = Date.now() - start;

    logger.info(
      {
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs,
      },
      "HTTP request completed",
    );
  };
}
