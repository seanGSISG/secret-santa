import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { createAuth } from "./auth/auth";
import type { Db } from "./db/client";
import type { Env } from "./env";
import { createRateLimiter } from "./http/rate-limit";
import { securityHeaders } from "./http/security-headers";
import type { MailTransport } from "./mail/transport";
import { apiRoutes } from "./routes";

/**
 * Builds the whole API, with its security headers and its error handler.
 *
 * @example
 * const app = createApp({ db, mail, settings });
 * const response = await app.request("/api/health");
 */
export function createApp(deps: { db: Db; mail: MailTransport; settings: Env }) {
  const app = new Hono();

  app.use(securityHeaders());
  app.route(
    "/api",
    apiRoutes({
      db: deps.db,
      auth: createAuth(deps),
      limiter: createRateLimiter(),
      mail: deps.mail,
      settings: deps.settings,
    }),
  );
  app.notFound((c) => c.json({ message: "There is no route at this address." }, 404));
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ message: error.message }, error.status);
    }
    // The log has the details. The answer does not: no stack trace and no internal data.
    console.error(error);
    return c.json({ message: "The API could not process the request." }, 500);
  });

  return app;
}
