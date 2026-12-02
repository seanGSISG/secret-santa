/**
 * The reader of a shop page. It takes the values of the Open Graph meta tags, decodes the
 * entities of HTML, and cuts each value to its limit. No other tag is read, and no package
 * parses the page: a small scan of the `meta` tags is enough.
 */

/** The values that the reader takes from one page; null for each value that it did not find. */
export type OpenGraph = { title: string | null; imageUrl: string | null; priceText: string | null };

/** The title is cut at 120 characters: the limit that the body of the API also accepts. */
const TITLE_LIMIT = 120;
/** An address of an image longer than this is not kept. */
const IMAGE_URL_LIMIT = 2000;
/** The price becomes a short text. */
const PRICE_LIMIT = 40;

/** The named entities that appear in the values of the meta tags. */
const namedEntities: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

/** Decodes the entities of HTML: the named ones above, and the numeric ones. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g, (whole, body: string) => {
    if (body.startsWith("#")) {
      const code =
        body.startsWith("#x") || body.startsWith("#X")
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff) return whole;
      try {
        return String.fromCodePoint(code);
      } catch {
        return whole;
      }
    }
    return namedEntities[body] ?? whole;
  });
}

/** One attribute of one tag, from its value in double or single quotes, or null. */
function attributeOf(tag: string, name: string): string | null {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i"));
  const value = match?.[1] ?? match?.[2];
  return value === undefined ? null : value;
}

/** The meta tags of one page: the first value of each key, from `property` or `name`. */
function metaTags(html: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const key = attributeOf(tag, "property") ?? attributeOf(tag, "name");
    const content = attributeOf(tag, "content");
    if (key !== null && content !== null && !tags.has(key.toLowerCase())) {
      tags.set(key.toLowerCase(), content);
    }
  }
  return tags;
}

/**
 * Reads the Open Graph values of one page: `og:title`; `og:image:secure_url` or `og:image`;
 * `og:price:amount` or `product:price:amount`, with `og:price:currency` or
 * `product:price:currency` behind it when the page sends one. The address of the image must
 * use `https`; every other value of the image is dropped.
 *
 * @example
 * const values = readOpenGraph('<meta property="og:title" content="Wool socks">');
 * values.title; // "Wool socks"
 */
export function readOpenGraph(html: string): OpenGraph {
  const tags = metaTags(html);

  const title = decodeEntities(tags.get("og:title") ?? "")
    .trim()
    .slice(0, TITLE_LIMIT);

  const image = decodeEntities(
    tags.get("og:image:secure_url") ?? tags.get("og:image") ?? "",
  ).trim();
  const imageUrl = image.startsWith("https://") && image.length <= IMAGE_URL_LIMIT ? image : null;

  const amount = decodeEntities(
    tags.get("og:price:amount") ?? tags.get("product:price:amount") ?? "",
  ).trim();
  const currency = decodeEntities(
    tags.get("og:price:currency") ?? tags.get("product:price:currency") ?? "",
  ).trim();
  const priceText =
    amount === ""
      ? null
      : `${amount}${currency === "" ? "" : ` ${currency}`}`.slice(0, PRICE_LIMIT);

  return { title: title === "" ? null : title, imageUrl, priceText };
}
