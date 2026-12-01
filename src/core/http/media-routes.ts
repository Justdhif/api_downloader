import { Hono, type Context } from "hono";
import type { MediaServiceLike } from "../extraction/service.js";

export interface MediaRoutesOptions {
  infoPath?: string;
  aliasPaths?: readonly string[];
}

function parseIncludeMeta(c: Context): boolean {
  const param = c.req.query("meta")?.trim().toLowerCase();
  return param !== "false" && param !== "0";
}

/**
 * Builds standard Hono routes (`GET <infoPath>`, optional aliases, `GET /download`, `GET /methods`).
 */
export function createMediaRoutes(
  service: MediaServiceLike,
  options: MediaRoutesOptions = {},
): Hono {
  const router = new Hono();
  const infoPath = options.infoPath ?? "/media";

  const handleInfo = async (c: Context) => {
    const url = c.req.query("url");
    const result = await service.getMedia(url, { includeMeta: parseIncludeMeta(c) });
    return c.json(result, 200);
  };

  router.get(infoPath, handleInfo);
  for (const alias of options.aliasPaths ?? []) {
    router.get(alias, handleInfo);
  }

  router.get("/download", async (c) => {
    const url = c.req.query("url");
    const result = await service.getDownload(url, { includeMeta: parseIncludeMeta(c) });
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
