import type { Context } from "hono";
import type { SpotifyService } from "./spotify.service.js";

export class SpotifyController {
  private readonly service: SpotifyService;

  constructor(service: SpotifyService) {
    this.service = service;
  }

  public getTrack = async (c: Context) => {
    const url = c.req.query("url");
    const result = await this.service.getTrack(url);
    return c.json(result, 200);
  };

  public getDownload = async (c: Context) => {
    const url = c.req.query("url");
    const result = await this.service.getDownload(url);
    return c.json(result, 200);
  };

  public getMethods = (c: Context) => {
    return c.json(
      {
        success: true,
        methods: this.service.getMethods(),
      },
      200,
    );
  };
}
