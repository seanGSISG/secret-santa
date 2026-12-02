import { describe, expect, it } from "vitest";
import { type FetchLike, fetchLinkPreview, type Resolver } from "./fetch-preview";

/** A resolver that always answers one public address. */
const publicName: Resolver = async () => [{ address: "203.0.113.10", family: 4 }];

/** A fetch that answers one HTML page. */
const pageFetch =
  (meta: string, contentType = "text/html; charset=utf-8"): FetchLike =>
  async () =>
    new Response(`<html><head>${meta}</head></html>`, { headers: { "content-type": contentType } });

/** A fetch that must never run: the rules stop the request before it. */
const noFetch: FetchLike = async () => {
  throw new Error("The fetch must not run.");
};

describe("the fetch of a link", () => {
  it("reads the Open Graph values of the page and answers no reason", async () => {
    const answer = await fetchLinkPreview("https://shop.example/socks", {
      resolve: publicName,
      fetch: pageFetch('<meta property="og:title" content="Wool socks">'),
    });
    expect(answer).toEqual({ title: "Wool socks", imageUrl: null, priceText: null, reason: null });
  });

  it("refuses an address that breaks the rules of the address before it resolves the name", async () => {
    let resolved = 0;
    const resolve: Resolver = async () => {
      resolved += 1;
      return [{ address: "203.0.113.10", family: 4 }];
    };
    const answer = await fetchLinkPreview("http://shop.example/", { resolve, fetch: noFetch });
    expect(answer).toEqual({ title: null, imageUrl: null, priceText: null, reason: "blocked" });
    expect(resolved).toBe(0);
  });

  it.each([
    "https://203.0.113.10/",
    "https://localhost/x",
    "https://shop.local/x",
    "https://wiki.internal/x",
  ])("refuses the address %s", async (url) => {
    const answer = await fetchLinkPreview(url, { resolve: publicName, fetch: noFetch });
    expect(answer.reason).toBe("blocked");
  });

  it.each([
    "127.0.0.1",
    "10.0.0.1",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "198.18.0.1",
    "0.0.0.0",
    "240.0.0.1",
    "::1",
    "fd00::1",
    "fe80::1",
    "::ffff:10.0.0.1",
  ])("refuses a name that resolves to %s", async (address) => {
    const resolve: Resolver = async () => [{ address, family: address.includes(":") ? 6 : 4 }];
    const answer = await fetchLinkPreview("https://shop.example/", { resolve, fetch: noFetch });
    expect(answer.reason).toBe("blocked");
  });

  it("answers unreachable for a name with no address", async () => {
    const answer = await fetchLinkPreview("https://shop.example/", {
      resolve: async () => [],
      fetch: noFetch,
    });
    expect(answer.reason).toBe("unreachable");
  });

  it("answers unreachable when the resolver itself fails", async () => {
    const answer = await fetchLinkPreview("https://shop.example/", {
      resolve: async () => {
        throw new Error("ENOTFOUND");
      },
      fetch: noFetch,
    });
    expect(answer.reason).toBe("unreachable");
  });

  it("follows three redirects and reads the page", async () => {
    const page = pageFetch('<meta property="og:title" content="Socks">');
    let calls = 0;
    const fetchLike: FetchLike = async (url, init) => {
      calls += 1;
      return calls < 4
        ? new Response(null, {
            status: 301,
            headers: { location: `https://shop.example/hop-${calls}` },
          })
        : page(url, init);
    };
    const answer = await fetchLinkPreview("https://shop.example/start", {
      resolve: publicName,
      fetch: fetchLike,
    });
    expect(answer).toEqual({ title: "Socks", imageUrl: null, priceText: null, reason: null });
    expect(calls).toBe(4);
  });

  it("refuses a fourth redirect", async () => {
    let calls = 0;
    const fetchLike: FetchLike = async () => {
      calls += 1;
      return new Response(null, {
        status: 302,
        headers: { location: `https://shop.example/hop-${calls}` },
      });
    };
    const answer = await fetchLinkPreview("https://shop.example/start", {
      resolve: publicName,
      fetch: fetchLike,
    });
    expect(answer.reason).toBe("blocked");
    expect(calls).toBe(4);
  });

  it("refuses a redirect to a private address", async () => {
    const resolve: Resolver = async (host) =>
      host === "shop.example"
        ? [{ address: "203.0.113.10", family: 4 }]
        : [{ address: "10.0.0.1", family: 4 }];
    const fetchLike: FetchLike = async () =>
      new Response(null, { status: 302, headers: { location: "https://inside.example/page" } });
    const answer = await fetchLinkPreview("https://shop.example/", { resolve, fetch: fetchLike });
    expect(answer.reason).toBe("blocked");
  });

  it("refuses a redirect to an address that does not use https", async () => {
    const fetchLike: FetchLike = async () =>
      new Response(null, { status: 302, headers: { location: "http://shop.example/page" } });
    const answer = await fetchLinkPreview("https://shop.example/", {
      resolve: publicName,
      fetch: fetchLike,
    });
    expect(answer.reason).toBe("blocked");
  });

  it("answers timeout when the abort of the deadline stops the fetch", async () => {
    const fetchLike: FetchLike = async (_url, init) => {
      expect(init.signal).toBeInstanceOf(AbortSignal);
      throw new DOMException("The operation was aborted.", "AbortError");
    };
    const answer = await fetchLinkPreview("https://shop.example/", {
      resolve: publicName,
      fetch: fetchLike,
    });
    expect(answer).toEqual({ title: null, imageUrl: null, priceText: null, reason: "timeout" });
  });

  it("answers unreachable when the connection fails", async () => {
    const answer = await fetchLinkPreview("https://shop.example/", {
      resolve: publicName,
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    expect(answer.reason).toBe("unreachable");
  });

  it("answers not-html when the content type is not HTML", async () => {
    const answer = await fetchLinkPreview("https://shop.example/image.png", {
      resolve: publicName,
      fetch: pageFetch("", "image/png"),
    });
    expect(answer).toEqual({ title: null, imageUrl: null, priceText: null, reason: "not-html" });
  });

  it("reads at most 256 KB of the body and drops the rest of the page", async () => {
    const filler = `<!--${"x".repeat(256 * 1024 + 512)}-->`;
    const beyond = await fetchLinkPreview("https://shop.example/", {
      resolve: publicName,
      fetch: pageFetch(`${filler}<meta property="og:title" content="Far">`),
    });
    expect(beyond.title).toBeNull();
    expect(beyond.reason).toBeNull();

    const within = await fetchLinkPreview("https://shop.example/", {
      resolve: publicName,
      fetch: pageFetch(`<meta property="og:title" content="Near">${filler}`),
    });
    expect(within.title).toBe("Near");
  });

  it("sends no cookie and no credential, names the app, and follows no redirect by itself", async () => {
    const page = pageFetch("");
    let seen: RequestInit | undefined;
    const fetchLike: FetchLike = async (url, init) => {
      seen = init;
      return page(url, init);
    };
    await fetchLinkPreview("https://shop.example/", { resolve: publicName, fetch: fetchLike });
    expect(seen?.redirect).toBe("manual");
    expect(seen?.credentials).toBe("omit");
    expect(new Headers(seen?.headers).get("user-agent")).toBe("Secret Santa");
    expect(seen?.signal).toBeInstanceOf(AbortSignal);
  });
});
