import { Hono } from "hono";
import type { SpotifyController } from "./spotify.controller.js";

export function createSpotifyRoutes(controller: SpotifyController): Hono {
  const router = new Hono();

  router.get("/track", controller.getTrack);
  router.get("/download", controller.getDownload);
  router.get("/methods", controller.getMethods);

  return router;
}
