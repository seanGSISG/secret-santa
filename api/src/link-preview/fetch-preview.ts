import { lookup } from "node:dns/promises";
import type { LinkPreview } from "@secret-santa/shared";
import { checkUrl, isPublicAddress } from "./classifier";
import { readOpenGraph } from "./reader";

/** The whole fetch of one link has this many seconds, redirects included. */
const TIMEOUT_MS = 8_000;
/** At most this many redirects, and each target passes the rules of the address again. */
const MAX_REDIRECTS = 3;
/** At most this many bytes of the page are read; the rest of the body is dropped. */
const MAX_BYTES = 256 * 1024;
/** The fetch sends no cookie and no credential; the shop sees the name of the app. */
const USER_AGENT = "Secret Santa";

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** One answer of the resolver of names: an address and its family. */
export type ResolvedAddress = { address: string; family: number };
/** Resolves one host name to its addresses. The real one is `node:dns`. */
export type Resolver = (host: string) => Promise<ResolvedAddress[]>;
/** Fetches one URL with one init. The real one is the `fetch` of the runtime. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/**
 * The parts of the fetch that a test replaces: the resolver of names, the fetch function,
 * and the clock. The real ones are the defaults, so the route calls this module with no
 * arguments. (These three fakes are the ones the spec allows for this module, beside the
 * mail transport and the random source of the draw.)
 */
export type LinkPreviewDeps = { resolve?: Resolver; fetch?: FetchLike; now?: () => number };

const defaultResolve: Resolver = (host) => lookup(host, { all: true });
const defaultFetch: FetchLike = (url, init) => fetch(url, init);

/** The answer with no values, for the reason that stopped the fetch. */
function stopped(reason: LinkPreview["reason"]): LinkPreview {
  return { title: null, imageUrl: null, priceText: null, reason };
}

/** True when the error says that the abort of the timeout stopped the fetch. */
function isAbort(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

/** Reads at most `MAX_BYTES` of the body and decodes them as UTF-8. */
async function readBody(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (reader === undefined) return "";
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let bytes = 0;
  while (bytes < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value !== undefined) {
      // The chunk that crosses the limit is cut at the bytes that are left.
      const room = MAX_BYTES - bytes;
      const part = value.byteLength > room ? value.slice(0, room) : value;
      bytes += value.byteLength;
      chunks.push(decoder.decode(part, { stream: true }));
    }
  }
  // Over the limit: stop the download. At the end of the body this changes nothing.
  await reader.cancel();
  chunks.push(decoder.decode());
  return chunks.join("");
}

/**
 * Fetches one link that a person gave and reads the Open Graph values of the page. The
 * answer is never an error: each rule that stops the fetch names a reason, and the person
 * can save the idea in every case. Every hop of the chain — the address that the person
 * gave and each redirect target — passes the two rules of the address again before a
 * connection opens, and the whole chain has one deadline.
 *
 * @example
 * const preview = await fetchLinkPreview("https://shop.example/socks");
 */
export async function fetchLinkPreview(
  urlText: string,
  deps: LinkPreviewDeps = {},
): Promise<LinkPreview> {
  const resolve = deps.resolve ?? defaultResolve;
  const doFetch = deps.fetch ?? defaultFetch;
  const now = deps.now ?? Date.now;
  const deadline = now() + TIMEOUT_MS;

  let current = urlText;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    // Rule 1: https, no user information, a host that a public shop can own.
    const url = checkUrl(current);
    if (url === null) return stopped("blocked");

    // Rule 2: each address that the name resolves to must be public. A name with no
    // address is unreachable, not blocked.
    let addresses: ResolvedAddress[] = [];
    try {
      addresses = await resolve(url.hostname);
    } catch {
      return stopped("unreachable");
    }
    if (addresses.length === 0) return stopped("unreachable");
    if (!addresses.every((entry) => isPublicAddress(entry.address))) return stopped("blocked");

    // Rule 4: the whole chain shares one deadline; each hop gets the time that is left.
    const remaining = deadline - now();
    if (remaining <= 0) return stopped("timeout");
    let response: Response;
    try {
      response = await doFetch(url.toString(), {
        redirect: "manual",
        credentials: "omit",
        headers: { "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(remaining),
      });
    } catch (error) {
      return isAbort(error) ? stopped("timeout") : stopped("unreachable");
    }

    // Rule 3: the fetch follows no redirect by itself. Each target goes through the loop,
    // so the rules of the address run again, and a fourth redirect ends here as blocked.
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      if (location === null) return stopped("unreachable");
      try {
        current = new URL(location, url).toString();
      } catch {
        return stopped("blocked");
      }
      continue;
    }

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.startsWith("text/html")) return stopped("not-html");
    try {
      const html = await readBody(response);
      return { ...readOpenGraph(html), reason: null };
    } catch (error) {
      return isAbort(error) ? stopped("timeout") : stopped("unreachable");
    }
  }
  return stopped("blocked");
}
