import type { Config, Context } from "@netlify/functions";
import { createApp } from "../../src/app.js";

const app = createApp();

export default async (req: Request, _context: Context): Promise<Response> => {
  return app.fetch(req);
};

export const config: Config = {
  path: "/*",
  preferStatic: true,
};
