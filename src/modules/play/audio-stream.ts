import { isSafeExternalHttpsUrl } from "../../core/extraction/url-safety.js";
import { AppError } from "../../utils/errors.js";
import type { PlayService } from "./play.service.js";

const DEFAULT_STREAM_TIMEOUT_MS = 20_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function sanitizeFilename(rawTitle?: string, rawArtist?: string): string {
  const combined =
    rawArtist && rawTitle && !rawTitle.toLowerCase().includes(rawArtist.toLowerCase())
      ? `${rawArtist} - ${rawTitle}`
      : rawTitle || "audio";

  const asciiSafe = combined
    .replace(/[^\w\s.-]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);

  return `${asciiSafe || "audio"}.mp3`;
}

function createByteLimitedStream(
  upstreamBody: ReadableStream<Uint8Array>,
  maxBytes: number,
): ReadableStream<Uint8Array> {
  const reader = upstreamBody.getReader();
  let totalBytes = 0;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done || !value) {
        controller.close();
        return;
      }

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        controller.error(
          new AppError("PAYLOAD_TOO_LARGE", 413, "Audio stream exceeds maximum allowed size"),
        );
        return;
      }

      controller.enqueue(value);
    },
    async cancel(reason) {
      await reader.cancel(reason);
    },
  });
}

export interface StreamAudioOptions {
  playService: PlayService;
  maxStreamBytes: number;
  timeoutMs?: number;
  fetchFn?: FetchLike;
}

/**
 * Streams validated audio bytes directly from the resolved upstream provider without buffering in RAM.
 */
export async function streamAudioForQuery(
  rawQuery: unknown,
  rangeHeader: string | undefined,
  options: StreamAudioOptions,
): Promise<Response> {
  const playResult = await options.playService.play(rawQuery, { includeLyrics: false });
  const targetUrl = playResult.data.audio.url;

  if (!isSafeExternalHttpsUrl(targetUrl)) {
    throw new AppError("EXTRACTION_FAILED", 502, "Resolved audio URL failed safety validation");
  }

  const fetchImpl = options.fetchFn ?? fetch;
  const headers: Record<string, string> = {};
  if (rangeHeader) {
    headers.Range = rangeHeader;
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetchImpl(targetUrl, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_STREAM_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") {
      throw new AppError("PROVIDER_TIMEOUT", 504, "Upstream audio stream timed out");
    }
    throw new AppError("EXTRACTION_FAILED", 502, "Unable to stream audio from upstream provider");
  }

  if (!upstreamRes.ok && upstreamRes.status !== 206) {
    throw new AppError(
      "EXTRACTION_FAILED",
      502,
      "Upstream provider rejected audio stream request",
    );
  }

  const upstreamContentType =
    upstreamRes.headers.get("content-type")?.toLowerCase() ?? "";
  if (
    upstreamContentType.includes("text/html") ||
    upstreamContentType.includes("application/json")
  ) {
    throw new AppError(
      "EXTRACTION_FAILED",
      502,
      "Upstream provider returned non-audio content",
    );
  }

  const contentLengthHeader = upstreamRes.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > options.maxStreamBytes) {
      await upstreamRes.body?.cancel();
      throw new AppError(
        "PAYLOAD_TOO_LARGE",
        413,
        "Audio file exceeds maximum allowed streaming size",
      );
    }
  }

  if (!upstreamRes.body) {
    throw new AppError("EXTRACTION_FAILED", 502, "Upstream provider returned empty audio body");
  }

  const responseContentType = upstreamContentType.startsWith("audio/")
    ? upstreamContentType
    : "audio/mpeg";
  const filename = sanitizeFilename(playResult.data.title, playResult.data.artist);

  const responseHeaders = new Headers({
    "Content-Type": responseContentType,
    "Content-Disposition": `attachment; filename="${filename}"`,
    "Cache-Control": "no-store",
  });

  if (contentLengthHeader) {
    responseHeaders.set("Content-Length", contentLengthHeader);
  }
  const acceptRanges = upstreamRes.headers.get("accept-ranges");
  if (acceptRanges) {
    responseHeaders.set("Accept-Ranges", acceptRanges);
  }
  const contentRange = upstreamRes.headers.get("content-range");
  if (contentRange) {
    responseHeaders.set("Content-Range", contentRange);
  }

  const limitedStream = createByteLimitedStream(upstreamRes.body, options.maxStreamBytes);
  return new Response(limitedStream, {
    status: upstreamRes.status === 206 ? 206 : 200,
    headers: responseHeaders,
  });
}
