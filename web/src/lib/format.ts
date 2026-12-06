const DAY_MS = 86_400_000;

/** Formats a short calendar date such as `Dec 25`. */
export function formatPartyShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
}

/** Formats a full date and 24-hour time for the countdown panel, such as `Friday, Dec 25 · 17:00`. */
export function formatPartyDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${day} · ${time}`;
}

/** Formats a draw moment in a sentence, such as `Saturday, Dec 5 at 19:00`. */
export function formatDrawMoment(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${day} at ${time}`;
}

/**
 * Counts the calendar days from `now` until `iso`, in the browser's local calendar.
 * Returns `0` when the target moment has already passed.
 */
export function daysUntil(iso: string, now: Date = new Date()): number {
  const target = new Date(iso);
  if (Number.isNaN(target.getTime()) || target.getTime() <= now.getTime()) {
    return 0;
  }
  const startNow = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const startTarget = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.max(0, Math.round((startTarget - startNow) / DAY_MS));
}

/**
 * Formats a budget stored in minor currency units (`5000, "USD"` -> `"$50"`, `5050, "USD"` ->
 * `"$50.50"`). Falls back to `<amount> <currency>` if the code is not a known ISO currency.
 */
export function formatBudget(budgetMinor: number, currency: string): string {
  const amount = budgetMinor / 100;
  const fractionDigits = budgetMinor % 100 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(amount);
  } catch {
    return `${amount.toFixed(fractionDigits)} ${currency}`;
  }
}

/**
 * Writes the waiting line for the organizer before the draw, naming the people who have not
 * accepted their invite yet.
 */
export function formatWaitingInvitees(names: readonly string[]): string {
  const first = names[0];
  if (first === undefined) return "";
  if (names.length === 1) {
    return `${first} has not accepted their invite.`;
  }
  const second = names[1];
  if (names.length === 2 && second !== undefined) {
    return `${first} and ${second} have not accepted their invite.`;
  }
  const third = names[2];
  if (names.length === 3 && second !== undefined && third !== undefined) {
    return `${first}, ${second}, and ${third} have not accepted their invite.`;
  }
  const rest = names.length - 2;
  return `${first}, ${second ?? ""}, and ${rest} others have not accepted their invite.`;
}

/** The day line of an Elf Mail thread: `Today`, or the day such as `Sunday, Dec 6`. */
export function formatNoteDay(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (date.toDateString() === now.toDateString()) return "Today";
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
}
