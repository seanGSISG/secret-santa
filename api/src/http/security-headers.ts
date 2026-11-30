import type { MiddlewareHandler } from "hono";
import { secureHeaders } from "hono/secure-headers";

/**
 * The content security policy of the pages of the web app. The build has no inline script, so the
 * policy can be strict. `img-src` allows `https:` because the wishlists show the images of the
 * shops (ticket 06). `vercel.json` sends the same policy on Vercel, and the static routes of the
 * API send it at home.
 */
export const pageContentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/**
 * Sets security headers and the cache rule on every response of the API. Use it first, so that it
 * also covers the answers of the error handler and the 404 answer.
 *
 * The answers of the API carry data that belongs to one signed-in person, so they are never
 * stored: `Cache-Control: no-store`. A static route sets its own cache rule (see
 * `api/src/static.ts`); a rule that is already there stays.
 *
 * The content security policy is strict, because the API sends data and no active page. A static
 * route marks its answer with the policy of the page (see `api/src/static.ts`); `overwrite: false`
 * keeps that policy.
 *
 * It does not stop the development server of Vite. A browser applies a policy to a page, not to
 * the data that the page reads. `web/vite.config.ts` sets the development policy on the pages.
 *
 * There is no Strict-Transport-Security header. Development and a server at home run on plain HTTP.
 * A browser that receives the header on `localhost` then forces HTTPS for that address.
 */
export const securityHeaders = (): MiddlewareHandler => {
  const headers = secureHeaders({
    strictTransportSecurity: false,
    overwrite: false,
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      baseUri: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'none'"],
    },
  });
  return async (c, next) => {
    await headers(c, next);
    if (!c.res.headers.has("Cache-Control")) {
      c.res.headers.set("Cache-Control", "no-store");
    }
  };
};
