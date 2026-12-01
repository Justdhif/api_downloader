import { Hono } from "hono";
import type { MediaService } from "../extraction/service.js";

export interface MediaRoutesOptions {
  infoPath?: string;
}

/**
 * Builds standard Hono routes (`GET <infoPath>`, `GET /download`, `GET /methods`) for any platform module.
 */
export function createMediaRoutes(
  service: MediaService,
  options: MediaRoutesOptions = {},
): Hono {
  const router = new Hono();
  const infoPath = options.infoPath ?? "/media";

  router.get(infoPath, async (c) => {
    const url = c.req.query("url");
    const result = await service.getMedia(url);
    return c.json(result, 200);
  });

  router.get("/download", async (c) => {
    const url = c.req.query("url");
    const result = await service.getDownload(url);
    return c.json(result, 200);
  });

  router.get("/methods", (c) => {
    return c.json(
      {
        success: true,
        methods: service.getMethods(),
      },
      200,
    );
  });

  return router;
}
