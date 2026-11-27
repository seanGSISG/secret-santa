import { Hono } from "hono";

/**
 * `GET /api/me`: the person who is signed in. The answer is `{ user: null }` until the sign-in
 * ticket adds the session.
 */
export function meRoutes() {
  const app = new Hono();

  app.get("/me", (c) => c.json({ user: null }));

  return app;
}
