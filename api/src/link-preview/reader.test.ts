import { describe, expect, it } from "vitest";
import { readOpenGraph } from "./reader";

const page = (meta: string[]) =>
  `<!doctype html><html><head><title>The shop</title>${meta.join("")}</head><body></body></html>`;

describe("the reader of the page", () => {
  it("takes the title, the image, and the price from the Open Graph tags", () => {
    const values = readOpenGraph(
      page([
        '<meta property="og:title" content="Wool socks">',
        '<meta property="og:image" content="https://cdn.example/socks.jpg">',
        '<meta property="og:price:amount" content="12.50">',
        '<meta property="og:price:currency" content="EUR">',
      ]),
    );
    expect(values).toEqual({
      title: "Wool socks",
      imageUrl: "https://cdn.example/socks.jpg",
      priceText: "12.50 EUR",
    });
  });

  it("answers a null title when the page sends no og:title", () => {
    const values = readOpenGraph(
      page(['<meta property="og:image" content="https://cdn.example/x.jpg">']),
    );
    expect(values.title).toBeNull();
  });

  it("takes the price of a shop that uses the product tags", () => {
    const values = readOpenGraph(
      page([
        '<meta property="og:title" content="Mug">',
        '<meta property="product:price:amount" content="9">',
        '<meta property="product:price:currency" content="USD">',
      ]),
    );
    expect(values.priceText).toBe("9 USD");
  });

  it("answers a null price when the page sends no amount", () => {
    const values = readOpenGraph(page(['<meta property="og:title" content="Mug">']));
    expect(values.priceText).toBeNull();
  });

  it("decodes the entities of HTML in every value", () => {
    const values = readOpenGraph(
      page([
        '<meta property="og:title" content="Socks &amp; More &#38; Co &quot;warm&quot;">',
        '<meta property="og:image" content="https://cdn.example/a.jpg?x=1&amp;y=2">',
      ]),
    );
    expect(values.title).toBe('Socks & More & Co "warm"');
    expect(values.imageUrl).toBe("https://cdn.example/a.jpg?x=1&y=2");
  });

  it("prefers the secure address of the image", () => {
    const values = readOpenGraph(
      page([
        '<meta property="og:image" content="http://cdn.example/socks.jpg">',
        '<meta property="og:image:secure_url" content="https://cdn.example/socks.jpg">',
      ]),
    );
    expect(values.imageUrl).toBe("https://cdn.example/socks.jpg");
  });

  it("drops an image that does not use https", () => {
    const values = readOpenGraph(
      page([
        '<meta property="og:title" content="Socks">',
        '<meta property="og:image" content="http://cdn.example/s.jpg">',
      ]),
    );
    expect(values.imageUrl).toBeNull();
  });

  it("cuts the title at 120 characters", () => {
    const long = "a".repeat(200);
    const values = readOpenGraph(page([`<meta property="og:title" content="${long}">`]));
    expect(values.title).toBe("a".repeat(120));
  });

  it("reads the tags in any attribute order and takes the first value of a key", () => {
    const values = readOpenGraph(
      page([
        '<meta content="First" property="og:title">',
        '<meta content="Second" property="og:title">',
        '<meta name="og:title" content="Third">',
      ]),
    );
    expect(values.title).toBe("First");
  });
});
