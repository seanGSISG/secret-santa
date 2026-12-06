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
 */
export function staticRoutes(): Hono {
  const app = new Hono();
  app.use(compress());

  app.get("*", async (c, next) => {
    if (c.req.path.startsWith("/api/")) {
      await next();
      return;
    }
    const file = (await readFileAt(c.req.path)) ?? (await indexForRouter(c.req.path));
    if (!file) {
      return c.text("There is no file at this address.", 404);
    }
    return c.body(file.content, 200, {
      "Content-Type": file.type,
      "Content-Security-Policy": pageContentSecurityPolicy,
      // The files under `assets/` have a hash in their name: they can never change.
      // Every other file, also `index.html`, asks the server before a cache answers.
      "Cache-Control": c.req.path.startsWith("/assets/")
        ? "public, max-age=31536000, immutable"
        : "no-cache",
    });
  });

  return app;
}

/** Reads the file at the path of the request, or `null` when no file has the path. */
async function readFileAt(requestPath: string): Promise<StaticFile | null> {
  const path = resolveInDist(requestPath);
  if (path === null) return null;
  try {
    if (!(await stat(path)).isFile()) return null;
    return { content: new Uint8Array(await readFile(path)), type: typeOf(path) };
  } catch {
    return null;
  }
}

/** Reads `index.html` when the router of the web app owns the path (no dot in the last part). */
async function indexForRouter(requestPath: string): Promise<StaticFile | null> {
  const lastPart = requestPath.split("/").at(-1) ?? "";
  if (lastPart.includes(".")) return null;
  const index = await readFileAt("/index.html");
  return index;
}

/** The path inside `web/dist`. `null` when the path tries to leave the folder. */
function resolveInDist(requestPath: string): string | null {
  const path = resolve(distFolder, `.${requestPath}`);
  return path.startsWith(`${distFolder}${sep}`) ? path : null;
}

function typeOf(path: string): string {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return contentTypes[extension] ?? "application/octet-stream";
}
