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
 * weight, and the first one that the API speaks, by its primary subtag (`de-AT` is `de`). The
 * wildcard `*` stands for every language that the header does not name, so `en;q=0, *` is
 * German. Without one it is English. The web app sends the language that it shows, so the answers
 * match the screen. A mail to a member is in the language stored for them (`storedLocale`),
 * never in the one of the request that sent it.
 *
 * @example
 * pickLocale("fr-CH, fr;q=0.9, de;q=0.8, en;q=0.7"); // "de"
 */
export function pickLocale(header: string | null | undefined): Locale {
  return matchLocale(header) ?? LOCALES[0];
}

/**
 * The language of the API that an `Accept-Language` header accepts, as `pickLocale` picks it, or
 * `undefined` when the header accepts none of them: `fr`, or `fr, en;q=0, de;q=0`.
 */
function matchLocale(header: string | null | undefined): Locale | undefined {
  const tags = (header ?? "")
    .split(",")
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      // The name of the weight is case-insensitive in HTTP: `Q=0` excludes a language too.
      const q = params.map((param) => /^\s*q=([\d.]+)\s*$/i.exec(param)?.[1]).find(Boolean);
      return { tag: tag.trim().toLowerCase(), weight: q === undefined ? 1 : Number(q), index };
    })
    .filter((one) => one.tag !== "")
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  // The languages that the header names, also with the weight 0: the wildcard is none of them.
  const named = new Set(tags.map(({ tag }) => tag.split("-")[0]));
  for (const { tag, weight } of tags) {
    if (weight <= 0) continue;
    const primary = tag === "*" ? LOCALES.find((one) => !named.has(one)) : tag.split("-")[0];
    if (isLocale(primary)) return primary;
  }
  return undefined;
}

/**
 * The language stored for a person (`profiles.locale`), or English when none is stored or the
 * stored one is no longer spoken. The mails to a member are in it.
 */
export function storedLocale(value: string | null | undefined): Locale {
  return isLocale(value) ? value : LOCALES[0];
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
 * The language that a request asks for, or `undefined` when its `Accept-Language` header names
 * none that the API speaks, or when it has none: such a request says nothing about the person,
 * so it must not change what is stored. Its answers are still in English (`localeOf`).
 */
export function requestedLocale(request: HasHeaders): Locale | undefined {
  const header =
    request instanceof Headers
      ? request.get("accept-language")
      : request.req.header("accept-language");
  return matchLocale(header);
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
