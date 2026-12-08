import { de } from "./de";
import { en, type Messages } from "./en";

/** The languages of the app. The first one is the default. */
export const LOCALES = ["en", "de"] as const;

export type Locale = (typeof LOCALES)[number];

const CATALOGS: Record<Locale, Messages> = { en, de };

/** The locale of `Intl` for each language: the dates, the times, and the numbers. */
const INTL_LOCALES: Record<Locale, string> = { en: "en-US", de: "de-DE" };

/**
 * Picks the language of the app from the languages of the browser, in their order: the first
 * one that the app speaks, by its primary subtag (`de-AT` is `de`). Without one it is English.
 *
 * @example
 * pickLocale(["fr-FR", "de-AT", "en-GB"]); // "de"
 */
export function pickLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const primary = tag.trim().toLowerCase().split("-")[0];
    const found = LOCALES.find((one) => one === primary);
    if (found !== undefined) return found;
  }
  return LOCALES[0];
}

/** The languages of the browser. The tests read the English text whatever the machine speaks. */
function browserLanguages(): readonly string[] {
  if (import.meta.env?.MODE === "test" || typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

/** The language of the app, chosen once when it starts. */
export const locale: Locale = pickLocale(browserLanguages());

/** The locale that `Intl` formats the dates, the times, and the numbers in. */
export const intlLocale = INTL_LOCALES[locale];

/**
 * The texts of the app in its language. A component reads them where it renders.
 *
 * @example
 * <Button>{t.common.tryAgain}</Button>
 */
export const t: Messages = CATALOGS[locale];

/**
 * The texts of another language than the one of the app: for a text that another person reads
 * in their own language.
 *
 * @example
 * messagesOf("de").mailPage.starters[0]; // "Welche Größe trägst du?"
 */
export function messagesOf(other: Locale): Messages {
  return CATALOGS[other];
}

export type { Messages };
