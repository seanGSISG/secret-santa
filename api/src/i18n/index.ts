import { de } from "./de";
import { en, type Messages } from "./en";

/** The languages of the API. The first one is the default. */
export const LOCALES = ["en", "de"] as const;

export type Locale = (typeof LOCALES)[number];

const CATALOGS: Record<Locale, Messages> = { en, de };

/** Tells whether a stored value names a language of the API. */
export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((one) => one === value);
}

/**
 * Picks the language from an `Accept-Language` header: the languages in the order of their
 * weight, and the first one that the API speaks, by its primary subtag (`de-AT` is `de`).
 * Without one it is English. The web app sends the language that it shows, so the answers
 * and the mails match the screen.
 *
 * @example
 * pickLocale("fr-CH, fr;q=0.9, de;q=0.8, en;q=0.7"); // "de"
 */
export function pickLocale(header: string | null | undefined): Locale {
  const tags = (header ?? "")
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      // The name of the weight is case-insensitive in HTTP: `Q=0` excludes a language too.
      const q = params.map((param) => /^\s*q=([\d.]+)\s*$/i.exec(param)?.[1]).find(Boolean);
      return { tag: tag.trim().toLowerCase(), weight: q === undefined ? 1 : Number(q), index };
    })
    .filter((one) => one.tag !== "" && one.weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const { tag } of tags) {
    const primary = tag.split("-")[0];
    if (isLocale(primary)) return primary;
  }
  return LOCALES[0];
}

/** The texts of one language. */
export function messagesOf(locale: Locale): Messages {
  return CATALOGS[locale];
}

/** Anything with the headers of a request: a Hono context, or a `Headers` object. */
type HasHeaders = { req: { header(name: string): string | undefined } } | Headers;

/** The language of a request, from its `Accept-Language` header. */
export function localeOf(request: HasHeaders): Locale {
  const header =
    request instanceof Headers
      ? request.get("accept-language")
      : request.req.header("accept-language");
  return pickLocale(header);
}

/**
 * The messages of the answers in the language of the request.
 *
 * @example
 * if (!user) return c.json({ message: errorsOf(c).notSignedIn }, 401);
 */
export function errorsOf(request: HasHeaders): Messages["errors"] {
  return messagesOf(localeOf(request)).errors;
}

export type { Messages, PartyParts } from "./en";
