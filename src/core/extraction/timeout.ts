import { ProviderTimeoutError } from "../../utils/errors.js";

/**
 * Executes an async operation with a hard timeout, always clearing the timer on completion.
 */
export async function executeWithTimeout<T>(
  operation: () => Promise<T>,
  providerName: string,
  timeoutMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      operation(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new ProviderTimeoutError(providerName, timeoutMs));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
