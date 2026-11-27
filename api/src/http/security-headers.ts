import { secureHeaders } from "hono/secure-headers";

/**
 * Sets security headers on every response of the API. Use it first, so that it also covers the
 * answers of the error handler and the 404 answer.
 *
 * The content security policy is strict, because the API sends data and no active page.
 * It does not stop the development server of Vite. A browser applies a policy to a page, not to
 * the data that the page reads. `web/vite.config.ts` sets the development policy on the pages.
 *
 * There is no Strict-Transport-Security header. Development and a server at home run on plain HTTP.
 * A browser that receives the header on `localhost` then forces HTTPS for that address.
 */
export const securityHeaders = () =>
  secureHeaders({
    strictTransportSecurity: false,
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      baseUri: ["'none'"],
      frameAncestors: ["'none'"],
      formAction: ["'none'"],
    },
  });
