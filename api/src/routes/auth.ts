import { MagicLinkVerifyQuery, SignInLinkRequest } from "@secret-santa/shared";
import { ArkErrors } from "arktype";
import { APIError } from "better-auth";
import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import { jsonBody } from "../http/json-body";
import { clientIp, type RateLimiter } from "../http/rate-limit";
import type { AppEnv } from "../http/request-env";

/**
 * The sign-in routes: `POST /api/auth/link` (ask for a link), `GET /api/auth/magic-link/verify`
 * (the link from the inbox), and `POST /api/auth/sign-out`. They are the only sign-in
 * addresses of the API: no other route of the library is mounted.
 */
export function authRoutes(deps: {
  auth: Auth;
  limiter: RateLimiter;
  appUrl: string;
  clientIpHeader: string;
}) {
  const app = new Hono<AppEnv>();

  app.post("/auth/link", jsonBody(SignInLinkRequest), async (c) => {
    const { email, next } = c.req.valid("json");
    const limit = deps.limiter.check({
      email,
      ip: clientIp(c.req.raw, c.env.remoteAddress, deps.clientIpHeader),
    });
    if (!limit.allowed) {
      return c.json(
        { message: "Too many sign-in links were asked for. Wait a few minutes and try again." },
        429,
        { "Retry-After": String(limit.retryAfterSeconds) },
      );
    }
    try {
      await deps.auth.api.signInMagicLink({
        body: { email, callbackURL: next ?? "/" },
        headers: c.req.raw.headers,
      });
    } catch (error) {
      // A request that the library refuses is a bad request, not a failure of the server.
      if (error instanceof APIError && error.status === 400) {
        const message =
          typeof error.body?.message === "string" && error.body.message !== ""
            ? error.body.message
            : "That email address is not valid.";
        return c.json({ message }, 400);
      }
      throw error;
    }
    // The answer is the same for a known and for an unknown address, so that nobody can
    // learn from it who has an account.
    return c.json({ ok: true });
  });

  app.get("/auth/magic-link/verify", async (c) => {
    // A scanner in a mail box opens links with HEAD. The route answers GET only, and a HEAD
    // request must not burn the one-time token. (Hono routes a HEAD request to the GET
    // handler with the body dropped, so the method is read here.)
    if (c.req.method === "HEAD") {
      return c.json(
        { message: "Open the link with a browser; this address answers GET only." },
        405,
      );
    }
    // A person with a damaged link gets the page that helps, not a 400 from a schema.
    const invalidLink = () => c.redirect("/sign-in?link=invalid", 302);
    const parsed = MagicLinkVerifyQuery(c.req.query());
    if (parsed instanceof ArkErrors) {
      return invalidLink();
    }
    // `callbackURL` is always set, so the library redirects and never answers with the
    // session in the body.
    const url = new URL(c.req.url);
    url.searchParams.set("callbackURL", parsed.callbackURL ?? "/");
    const response = await deps.auth.handler(
      new Request(url.toString(), { headers: c.req.raw.headers }),
    );
    // The library marks every failed verification with a redirect that carries an `error`
    // query, and a success is a redirect to exactly the agreed target. Reading the target,
    // not the query, keeps a `next` like "/today?error=session-expired" a success.
    const expectedTarget = new URL(parsed.callbackURL ?? "/", deps.appUrl).toString();
    const location = response.headers.get("location");
    const success = response.status >= 300 && response.status < 400 && location === expectedTarget;
    return success ? response : invalidLink();
  });

  app.post("/auth/sign-out", async (c) => {
    const response = await deps.auth.api.signOut({ headers: c.req.raw.headers, asResponse: true });
    const answer = c.json({ ok: true });
    // The library clears the session cookie in its own response headers.
    for (const cookie of response.headers.getSetCookie()) {
      answer.headers.append("set-cookie", cookie);
    }
    return answer;
  });

  return app;
}
