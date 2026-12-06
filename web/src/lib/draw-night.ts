import { combineLocalDateTimeToIso, splitIsoToLocalDateTime } from "./organize-format";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** How often a screen of Draw Night reads its data again while it is visible (spec #4: 10 s). */
export const POLL_MS = 10_000;

/** One number of the countdown and its unit, for example `{ value: "03", unit: "h" }`. */
export type CountdownPart = { value: string; unit: string };

const twoDigits = (value: number) => String(value).padStart(2, "0");

/**
 * The parts of the countdown for `msLeft` milliseconds: days, hours, and minutes while a day or
 * more is left (`2 days 03 h 12 min`), then hours, minutes, and seconds (`00 h 12 min 41 s`).
 */
export function countdownParts(msLeft: number): CountdownPart[] {
  const left = Math.max(0, msLeft);
  const days = Math.floor(left / DAY_MS);
  const hours = Math.floor((left % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((left % HOUR_MS) / MINUTE_MS);
  if (days > 0) {
    return [
      { value: String(days), unit: days === 1 ? "day" : "days" },
      { value: twoDigits(hours), unit: "h" },
      { value: twoDigits(minutes), unit: "min" },
    ];
  }
  return [
    { value: twoDigits(hours), unit: "h" },
    { value: twoDigits(minutes), unit: "min" },
    { value: twoDigits(Math.floor((left % MINUTE_MS) / 1000)), unit: "s" },
  ];
}

const clock = (date: Date) =>
  new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }).format(
    date,
  );

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/**
 * The draw time in a sentence, in the local calendar of the browser: `Tonight at 19:00` (from
 * 17:00), `Today at 10:00`, `Tomorrow at 19:00`, or `Saturday, Dec 5 at 19:00`.
 */
export function formatDrawWhen(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const time = clock(date);
  if (sameDay(date, now)) return `${date.getHours() >= 17 ? "Tonight" : "Today"} at ${time}`;
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  if (sameDay(date, tomorrow)) return `Tomorrow at ${time}`;
  const day = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
  return `${day} at ${time}`;
}

/**
 * What the draw waits for, as a count and without names: `2 people have not accepted yet.`, or
 * `All 6 people are in.` when nobody is missing.
 */
export function formatWaitingCount(invited: number, accepted: number): string {
  if (invited === 1) return "1 person has not accepted yet.";
  if (invited > 1) return `${invited} people have not accepted yet.`;
  return `All ${accepted} ${accepted === 1 ? "person is" : "people are"} in.`;
}

/**
 * The label above "Your match is ready" after a scheduled draw: `Draw Night` for a day after
 * the draw time, then `The draw was on Saturday` for a week, then `The draw was on Dec 5`.
 */
export function drawNightLabel(drawAtIso: string, now: Date = new Date()): string {
  const drawAt = new Date(drawAtIso);
  const since = now.getTime() - drawAt.getTime();
  if (Number.isNaN(since) || since < DAY_MS) return "Draw Night";
  const day =
    since < 6 * DAY_MS
      ? new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(drawAt)
      : new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(drawAt);
  return `The draw was on ${day}`;
}

/** The pill of the scheduled draw on the Draw step: `In 2 days`, `In 5 hours`, `In 12 minutes`. */
export function formatTimeLeft(msLeft: number): string {
  const unit = (count: number, word: string) => `In ${count} ${word}${count === 1 ? "" : "s"}`;
  const minutes = Math.max(1, Math.ceil(msLeft / MINUTE_MS));
  if (minutes < 60) return unit(minutes, "minute");
  const hours = Math.round(msLeft / HOUR_MS);
  if (hours < 24) return unit(hours, "hour");
  return unit(Math.round(msLeft / DAY_MS), "day");
}

/**
 * Checks the date and time fields of the draw time before `PATCH /api/exchanges/:id`, with the
 * rules of the API: a moment ahead of `now` and before the party.
 */
export function validateDrawTime(
  date: string,
  time: string,
  partyAt: string,
  now: Date = new Date(),
): { ok: true; drawAt: string } | { ok: false; error: string } {
  const drawAt = combineLocalDateTimeToIso(date, time);
  if (drawAt === null) return { ok: false, error: "Choose a date and a time." };
  const moment = Date.parse(drawAt);
  if (moment <= now.getTime()) return { ok: false, error: "Choose a time in the future." };
  if (moment >= Date.parse(partyAt)) return { ok: false, error: "Choose a time before the party." };
  return { ok: true, drawAt };
}

/** The fields of a new draw time: tomorrow at 19:00 in the local calendar. */
export function defaultDrawFields(now: Date = new Date()): { date: string; time: string } {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 19, 0);
  return splitIsoToLocalDateTime(tomorrow.toISOString());
}
