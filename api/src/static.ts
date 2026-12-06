import { readFile, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { pageContentSecurityPolicy } from "./http/security-headers";

// The path is relative to this file, so that it does not depend on the working directory.
const distFolder = resolve(fileURLToPath(new URL("../../web/dist", import.meta.url)));

/** The types of the files that the build of the web app emits. */
const contentTypes: Record<string, string> = {
  avif: "image/avif",
  css: "text/css; charset=utf-8",
  gif: "image/gif",
  html: "text/html; charset=utf-8",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  js: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  otf: "font/otf",
  png: "image/png",
  svg: "image/svg+xml",
  ttf: "font/ttf",
  txt: "text/plain; charset=utf-8",
  webmanifest: "application/manifest+json",
  webp: "image/webp",
  woff: "font/woff",
  woff2: "font/woff2",
};

type StaticFile = {
  content: Uint8Array<ArrayBuffer>;
  type: string;
};

/**
 * The routes that serve the built web app (`web/dist`), for the image of the deployment: a file
 * answers as it is, and a path that matches no file and has no dot in its last part answers
 * `index.html`, so that the router of the web app reads the path. A path under `/api/` never gets
 * `index.html`: the API answers its own 404 in JSON.
 *
 * Every answer carries the policy of the page, so that the middleware of the security headers
 * sends that policy and not the policy of the API. Text files go out compressed (gzip), as a CDN
 * would send them, so that the first screen stays small on a slow phone connection.
 *
 * `folder` is `web/dist`. A test passes another folder.
 */
export function staticRoutes(folder: string = distFolder): Hono {
  const app = new Hono();
  app.use(compress());

  app.get("*", async (c, next) => {
    if (c.req.path.startsWith("/api/")) {
      await next();
      return;
    }
    const exact = await readFileAt(folder, c.req.path);
    const file = exact ?? (await indexForRouter(folder, c.req.path));
    if (!file) {
      return c.text("There is no file at this address.", 404);
    }
    // The files under `assets/` and the pictures of the mails under `mail/` have a hash in their
    // name: they can never change. Every other file, also `index.html`, asks the server before
    // a cache answers.
    const mailPicture = exact !== null && c.req.path.startsWith("/mail/");
    const hashedName = mailPicture || (exact !== null && c.req.path.startsWith("/assets/"));
    return c.body(file.content, 200, {
      "Content-Type": file.type,
      "Content-Security-Policy": pageContentSecurityPolicy,
      "Cache-Control": hashedName ? "public, max-age=31536000, immutable" : "no-cache",
      // A mail program loads the pictures of a mail from another origin. Every other file is
      // for the pages of the app only (the middleware of the security headers says so).
      ...(mailPicture ? { "Cross-Origin-Resource-Policy": "cross-origin" } : {}),
    });
  });

  return app;
}

/** Reads the file at the path of the request, or `null` when no file has the path. */
async function readFileAt(folder: string, requestPath: string): Promise<StaticFile | null> {
  const path = resolveIn(folder, requestPath);
  if (path === null) return null;
  try {
    if (!(await stat(path)).isFile()) return null;
    return { content: new Uint8Array(await readFile(path)), type: typeOf(path) };
  } catch {
    return null;
  }
}

/** Reads `index.html` when the router of the web app owns the path (no dot in the last part). */
async function indexForRouter(folder: string, requestPath: string): Promise<StaticFile | null> {
  const lastPart = requestPath.split("/").at(-1) ?? "";
  if (lastPart.includes(".")) return null;
  return readFileAt(folder, "/index.html");
}

/** The path inside the folder. `null` when the path tries to leave the folder. */
function resolveIn(folder: string, requestPath: string): string | null {
  const path = resolve(folder, `.${requestPath}`);
  return path.startsWith(`${folder}${sep}`) ? path : null;
}

function typeOf(path: string): string {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return contentTypes[extension] ?? "application/octet-stream";
}
