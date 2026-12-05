import type { DrawCheck, Exclusion, Member } from "@secret-santa/shared";

/** Common three-letter currency codes shown in the budget picker. */
export const CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "CAD",
  "AUD",
  "CHF",
  "SEK",
  "NOK",
  "DKK",
  "NZD",
] as const;

/** Email shape check matching the shared schema before sending invites. */
const EMAIL_PATTERN =
  /^(?:[A-Za-z0-9_'+-]+\.)*[A-Za-z0-9_'+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

/** Splits pasted or typed email input on commas, semicolons, and whitespace. */
export function splitEmailTokens(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part !== "");
}

/** Checks whether a normalized email string matches the expected address format. */
export function isValidEmail(address: string): boolean {
  return address.length <= 254 && EMAIL_PATTERN.test(address);
}

/** Returns the display symbol for a three-letter ISO currency code (for example `$` for USD). */
export function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    }).formatToParts(0);
    return parts.find((part) => part.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

/** Formats minor currency units into a plain editable amount (`5000` -> `"50"`, `5050` -> `"50.50"`). */
export function formatBudgetInput(budgetMinor: number): string {
  if (budgetMinor % 100 === 0) return String(budgetMinor / 100);
  return (budgetMinor / 100).toFixed(2);
}

/**
 * Parses a major-unit budget string (`"50"` or `"50.50"`) into integer minor units (`5000`, `5050`).
 * Returns `null` when empty, negative, zero, non-numeric, or above the API limit (`1_000_000`).
 */
export function parseBudgetMinor(raw: string): number | null {
  const cleaned = raw.trim().replaceAll(",", "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return null;
  const minor = Math.round(Number(cleaned) * 100);
  if (!Number.isInteger(minor) || minor < 1 || minor > 1_000_000) return null;
  return minor;
}

/** Splits an ISO timestamp into local `YYYY-MM-DD` and `HH:MM` input values. */
export function splitIsoToLocalDateTime(iso: string): { date: string; time: string } {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return { date: "", time: "" };
  const year = String(parsed.getFullYear()).padStart(4, "0");
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  const hours = String(parsed.getHours()).padStart(2, "0");
  const minutes = String(parsed.getMinutes()).padStart(2, "0");
  return { date: `${year}-${month}-${day}`, time: `${hours}:${minutes}` };
}

/**
 * Combines local `YYYY-MM-DD` and `HH:MM` values into an ISO 8601 string with the browser's
 * timezone offset (for example `2026-12-25T17:00:00-05:00`). Returns `null` if invalid.
 */
export function combineLocalDateTimeToIso(date: string, time: string): string | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time.trim());
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hours = Number(timeMatch[1]);
  const minutes = Number(timeMatch[2]);
  const local = new Date(year, month - 1, day, hours, minutes, 0, 0);
  if (
    Number.isNaN(local.getTime()) ||
    local.getFullYear() !== year ||
    local.getMonth() !== month - 1 ||
    local.getDate() !== day ||
    local.getHours() !== hours ||
    local.getMinutes() !== minutes
  ) {
    return null;
  }

  const offsetMinutes = -local.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absOffset = Math.abs(offsetMinutes);
  const offHours = String(Math.floor(absOffset / 60)).padStart(2, "0");
  const offMins = String(absOffset % 60).padStart(2, "0");
  return `${date.trim()}T${time.trim()}:00${sign}${offHours}:${offMins}`;
}

/** Formats a short party date and 24-hour time for the "At the draw" rail (`Dec 25 at 17:00`). */
export function formatPartyCompact(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${day} at ${time}`;
}

/** Joins names for waiting alerts ("Kate has not accepted" / "Kate and Jake have not accepted"). */
export function formatWaitingHeadline(names: readonly string[]): string {
  const first = names[0];
  if (first === undefined) return "";
  if (names.length === 1) return `${first} has not accepted`;
  const second = names[1];
  if (names.length === 2 && second !== undefined) return `${first} and ${second} have not accepted`;
  const rest = names.length - 2;
  return `${first}, ${second ?? ""} and ${rest} ${rest === 1 ? "other" : "others"} have not accepted`;
}

/** Returns the human-readable name of a member (displayName when accepted, else email). */
export function memberLabel(member: Member): string {
  return member.displayName ?? member.email ?? "Invited person";
}

/**
 * Matches the blocking exclusion pairs named in `drawCheck.message` back to the exchange's
 * exclusion rows so the UI can show their avatars and offer a one-click removal.
 */
export function blockingExclusionsOf(
  drawCheck: DrawCheck | undefined,
  exclusions: readonly Exclusion[],
  members: readonly Member[],
): Exclusion[] {
  if (!drawCheck || drawCheck.ok || !drawCheck.message) return [];
  const accepted = new Map(members.filter((m) => m.accepted).map((m) => [m.id, memberLabel(m)]));
  const active = exclusions.filter((pair) => accepted.has(pair.a) && accepted.has(pair.b));
  if (active.length === 0) return [];

  const msg = drawCheck.message;
  const matched = active.filter((pair) => {
    const nameA = accepted.get(pair.a) ?? "";
    const nameB = accepted.get(pair.b) ?? "";
    return msg.includes(`${nameA} and ${nameB}`) || msg.includes(`${nameB} and ${nameA}`);
  });
  if (matched.length > 0) return matched;
  if (drawCheck.reason === "no-recipient") {
    return active.filter((pair) => {
      const nameA = accepted.get(pair.a) ?? "";
      const nameB = accepted.get(pair.b) ?? "";
      return msg.includes(nameA) || msg.includes(nameB);
    });
  }
  return [];
}
