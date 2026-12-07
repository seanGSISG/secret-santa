import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { createAuth } from "./auth/auth";
import { type AvatarStore, avatarStoreFromEnv } from "./avatars/store";
import type { Db } from "./db/client";
import type { Env } from "./env";
import { formatErrorForLog } from "./error-log";
import { createRateLimiter } from "./http/rate-limit";
import type { AppEnv } from "./http/request-env";
import { securityHeaders } from "./http/security-headers";
import { errorsOf } from "./i18n";
import type { LinkPreviewDeps } from "./link-preview/fetch-preview";
import type { MailTransport } from "./mail/transport";
import { apiRoutes } from "./routes";

/**
 * Builds the whole API, with its security headers and its error handler. The clock and the
 * parts of the fetch of a link and the avatar store are optional: the real ones are the
 * defaults, and the tests pass fakes.
 *
 * @example
 * const app = createApp({ db, mail, settings });
 * const response = await app.request("/api/health");
 */
export function createApp(deps: {
  db: Db;
  mail: MailTransport;
  settings: Env;
  now?: () => number;
  linkPreview?: LinkPreviewDeps;
  avatars?: AvatarStore;
}) {
  const app = new Hono<AppEnv>();

  app.use(securityHeaders());
  app.route(
    "/api",
    apiRoutes({
      db: deps.db,
      auth: createAuth(deps),
      limiter: createRateLimiter(),
      appUrl: deps.settings.appUrl,
      clientIpHeader: deps.settings.clientIpHeader,
      mail: deps.mail,
      settings: deps.settings,
      now: deps.now,
      linkPreview: deps.linkPreview,
      avatars: deps.avatars ?? avatarStoreFromEnv(deps.settings),
    }),
  );
  app.notFound((c) => c.json({ message: errorsOf(c).noRoute }, 404));
  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ message: errorsOf(c).refused(error.message, error.status) }, error.status);
    }
    // The log has the details, but never the parameters of a statement. The answer has none of
    // them: no stack trace and no internal data.
    console.error(formatErrorForLog(error));
    return c.json({ message: errorsOf(c).serverError }, 500);
  });

  return app;
}
