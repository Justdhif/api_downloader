import { Hono } from "hono";
import type { LyricsLookup } from "../../core/lyrics/lrclib.service.js";
import { AppError } from "../../utils/errors.js";

export function createLyricsRoutes(lyricsLookup: LyricsLookup): Hono {
  const router = new Hono();

  router.get("/", async (c) => {
    const track = c.req.query("track")?.trim() ?? "";
    const artist = c.req.query("artist")?.trim() || undefined;
    const rawDuration = c.req.query("duration");
    const parsedDuration = rawDuration ? Number.parseFloat(rawDuration) : undefined;
    const duration =
      parsedDuration !== undefined && Number.isFinite(parsedDuration) && parsedDuration > 0
        ? parsedDuration
        : undefined;

    if (!track) {
      throw new AppError("INVALID_URL", 400, "Query parameter 'track' is required");
    }

    const lyrics = await lyricsLookup.findLyrics({ track, artist, duration });
    if (!lyrics) {
      return c.json(
        {
          success: false,
          error: {
            code: "NOT_FOUND",
            message: "No lyrics found for this track",
          },
        },
        404,
      );
    }

    return c.json(
      {
        success: true,
        data: lyrics,
      },
      200,
    );
  });

  return router;
}
