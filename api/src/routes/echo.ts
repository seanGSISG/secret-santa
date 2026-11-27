import { EchoMessage } from "@secret-santa/shared";
import { Hono } from "hono";
import { jsonBody } from "../http/json-body";

/**
 * `POST /api/echo`: answers with the body that it received. The walking skeleton uses the route to
 * prove that the API validates a body. Replace it with the first real route that has a body.
 */
export function echoRoutes() {
  const app = new Hono();

  app.post("/echo", jsonBody(EchoMessage), (c) => c.json(c.req.valid("json")));

  return app;
}
