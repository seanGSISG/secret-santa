import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { securityHeaders } from "./http/security-headers";
import { PICTURES } from "./mail/layout";
import { staticRoutes } from "./static";

// `web/public` is the part of `web/dist` that needs no build: the pictures of the mails are there.
const publicFolder = fileURLToPath(new URL("../../web/public", import.meta.url));
const app = new Hono().use(securityHeaders()).route("/", staticRoutes(publicFolder));

describe("the static routes", () => {
  it.each(Object.values(PICTURES))(
    "serves the mail picture $file to a mail program, for a cache to keep",
    async (picture) => {
      const response = await app.request(`/mail/${picture.file}`);

      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("image/png");
      expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
      expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("cross-origin");
    },
  );

  it("keeps every other file for the pages of the app, and out of a cache", async () => {
    const response = await app.request("/favicon.svg");

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-cache");
    expect(response.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
  });

  it("answers 404 for a mail picture that does not exist", async () => {
    const response = await app.request("/mail/scene.00000000.png");

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
});
