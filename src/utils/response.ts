import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ErrorCode } from "./errors.js";

export interface ErrorBody {
  success: false;
  error: {
    code: ErrorCode;
    message: string;
  };
}

export function jsonSuccess<T extends Record<string, unknown>>(
  c: Context,
  payload: T,
  status: ContentfulStatusCode = 200,
) {
  return c.json(payload, status);
}

export function jsonError(
  c: Context,
  code: ErrorCode,
  message: string,
  status: ContentfulStatusCode,
) {
  const body: ErrorBody = {
    success: false,
    error: {
      code,
      message,
    },
  };
  return c.json(body, status);
}
