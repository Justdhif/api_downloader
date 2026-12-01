import { Hono } from "hono";
import { streamAudioForQuery, type FetchLike } from "./audio-stream.js";
import type { PlayService } from "./play.service.js";

export interface CreatePlayRoutesOptions {
  playService: PlayService;
  maxStreamBytes: number;
  streamFetchFn?: FetchLike;
}

/**
 * Exposes Discord-friendly unified audio endpoints:
 * - `GET /api/play?q=<url_or_title_artist>`
 * - `GET /api/audio/stream?q=<url_or_title_artist>`
 */
export function createPlayRoutes(options: CreatePlayRoutesOptions): {
  playRouter: Hono;
  audioRouter: Hono;
} {
  const playRouter = new Hono();
  const audioRouter = new Hono();

  playRouter.get("/", async (c) => {
    const rawQuery = c.req.query("q") ?? c.req.query("url") ?? c.req.query("query");
    const lyricsParam = c.req.query("lyrics")?.trim().toLowerCase();
    const includeLyrics = lyricsParam !== "false" && lyricsParam !== "0";

    const result = await options.playService.play(rawQuery, { includeLyrics });
    return c.json(result, 200);
  });

  audioRouter.get("/stream", async (c) => {
    const rawQuery = c.req.query("q") ?? c.req.query("url") ?? c.req.query("query");
    const rangeHeader = c.req.header("range");

    return streamAudioForQuery(rawQuery, rangeHeader, {
      playService: options.playService,
      maxStreamBytes: options.maxStreamBytes,
      fetchFn: options.streamFetchFn,
    });
  });

  return { playRouter, audioRouter };
}
