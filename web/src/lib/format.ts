import { formatBudget as formatBudgetIn } from "@secret-santa/shared";
import { intlLocale, t } from "../i18n";

/** Formats a budget in minor units in the language of the app (`5000, "USD"` -> `$50`). */
export function formatBudget(budgetMinor: number, currency: string): string {
  return formatBudgetIn(budgetMinor, currency, intlLocale);
}

const DAY_MS = 86_400_000;

/** Formats a short calendar date such as `Dec 25`. */
export function formatPartyShort(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(intlLocale, { month: "short", day: "numeric" }).format(date);
}

/** Formats a full date and 24-hour time for the countdown panel, such as `Friday, Dec 25 · 17:00`. */
export function formatPartyDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = new Intl.DateTimeFormat(intlLocale, {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
  const time = new Intl.DateTimeFormat(intlLocale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return `${day} · ${time}`;
}

/** Formats the 24-hour time of a moment, such as `19:00`. */
export function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(intlLocale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

/** Formats a draw moment in a sentence, such as `Saturday, Dec 5 at 19:00`. */
export function formatDrawMoment(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = new Intl.DateTimeFormat(intlLocale, {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
  const time = new Intl.DateTimeFormat(intlLocale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return t.format.dayAtTime(day, time);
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
 * Writes the waiting line for the organizer before the draw, naming the people who have not
 * accepted their invite yet.
 */
export function formatWaitingInvitees(names: readonly string[]): string {
  return names.length === 0 ? "" : t.format.waitingInvitees(names);
}

/** The day line of an Elf Mail thread: `Today`, or the day such as `Sunday, Dec 6`. */
export function formatNoteDay(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (date.toDateString() === now.toDateString()) return t.format.today;
  return new Intl.DateTimeFormat(intlLocale, {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
}
