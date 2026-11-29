import { MagicLinkVerifyQuery, SignInLinkRequest } from "@secret-santa/shared";
import { ArkErrors } from "arktype";
import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import { jsonBody } from "../http/json-body";
import { clientIp, type RateLimiter } from "../http/rate-limit";

/**
 * The sign-in routes: `POST /api/auth/link` (ask for a link), `GET /api/auth/magic-link/verify`
 * (the link from the inbox), and `POST /api/auth/sign-out`. They are the only sign-in
 * addresses of the API: no other route of the library is mounted.
 */
export function authRoutes(deps: { auth: Auth; limiter: RateLimiter }) {
  const app = new Hono();

  app.post("/auth/link", jsonBody(SignInLinkRequest), async (c) => {
    const { email, next } = c.req.valid("json");
    const limit = deps.limiter.check({ email, ip: clientIp(c.req.raw, c.env) });
    if (!limit.allowed) {
      return c.json(
        { message: "Too many sign-in links were asked for. Wait a few minutes and try again." },
        429,
        { "Retry-After": String(limit.retryAfterSeconds) },
      );
    }
    await deps.auth.api.signInMagicLink({
      body: { email, callbackURL: next ?? "/" },
      headers: c.req.raw.headers,
    });
    // The answer is the same for a known and for an unknown address, so that nobody can
    // learn from it who has an account.
    return c.json({ ok: true });
  });

  app.get("/auth/magic-link/verify", async (c) => {
    const parsed = MagicLinkVerifyQuery(c.req.query());
    if (parsed instanceof ArkErrors) {
      return c.json({ message: parsed.summary }, 400);
    }
    // `callbackURL` is always set, so the library redirects and never answers with the
    // session in the body.
    const url = new URL(c.req.url);
    url.searchParams.set("callbackURL", parsed.callbackURL ?? "/");
    const response = await deps.auth.handler(
      new Request(url.toString(), { headers: c.req.raw.headers }),
    );
    // The library marks a failed verification with an `error` query on its redirect. The
    // person then lands on one clear page with a way to ask for a new link.
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location !== null) {
      if (new URL(location, c.req.url).searchParams.has("error")) {
        return c.redirect("/sign-in?link=invalid", 302);
      }
    }
    return response;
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
