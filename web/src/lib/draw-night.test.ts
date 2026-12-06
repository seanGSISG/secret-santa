import { describe, expect, it } from "vitest";
import {
  countdownParts,
  drawNightLabel,
  formatDrawWhen,
  formatTimeLeft,
  formatWaitingCount,
  validateDrawTime,
} from "./draw-night";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("countdownParts", () => {
  it("shows days, hours, and minutes while a day or more is left", () => {
    expect(countdownParts(2 * DAY + 3 * HOUR + 12 * MINUTE + 41_000)).toEqual([
      { value: "2", unit: "days" },
      { value: "03", unit: "h" },
      { value: "12", unit: "min" },
    ]);
    expect(countdownParts(DAY)[0]).toEqual({ value: "1", unit: "day" });
  });

  it("shows hours, minutes, and seconds in the last day, and zeros after the time", () => {
    expect(countdownParts(12 * MINUTE + 41_500)).toEqual([
      { value: "00", unit: "h" },
      { value: "12", unit: "min" },
      { value: "41", unit: "s" },
    ]);
    expect(countdownParts(-5_000).map((part) => part.value)).toEqual(["00", "00", "00"]);
  });
});

describe("formatDrawWhen", () => {
  const now = new Date(2026, 11, 5, 9, 0);

  it("says tonight, today, or tomorrow for the next two days", () => {
    expect(formatDrawWhen(new Date(2026, 11, 5, 19, 0).toISOString(), now)).toBe(
      "Tonight at 19:00",
    );
    expect(formatDrawWhen(new Date(2026, 11, 5, 10, 30).toISOString(), now)).toBe("Today at 10:30");
    expect(formatDrawWhen(new Date(2026, 11, 6, 19, 0).toISOString(), now)).toBe(
      "Tomorrow at 19:00",
    );
  });

  it("names the day and the date further ahead", () => {
    expect(formatDrawWhen(new Date(2026, 11, 12, 19, 0).toISOString(), now)).toBe(
      "Saturday, Dec 12 at 19:00",
    );
  });
});

describe("formatWaitingCount", () => {
  it("counts the people who have not accepted, without names", () => {
    expect(formatWaitingCount(2, 4)).toBe("2 people have not accepted yet.");
    expect(formatWaitingCount(1, 5)).toBe("1 person has not accepted yet.");
    expect(formatWaitingCount(0, 6)).toBe("All 6 people are in.");
  });
});

describe("drawNightLabel", () => {
  const drawAt = new Date(2026, 11, 5, 19, 0);

  it("says Draw Night for a day, then the weekday, then the date", () => {
    expect(drawNightLabel(drawAt.toISOString(), new Date(drawAt.getTime() + HOUR))).toBe(
      "Draw Night",
    );
    expect(drawNightLabel(drawAt.toISOString(), new Date(drawAt.getTime() + 2 * DAY))).toBe(
      "The draw was on Saturday",
    );
    expect(drawNightLabel(drawAt.toISOString(), new Date(drawAt.getTime() + 9 * DAY))).toBe(
      "The draw was on Dec 5",
    );
  });
});

describe("formatTimeLeft", () => {
  it("rounds to days, hours, or minutes", () => {
    expect(formatTimeLeft(2 * DAY + 3 * HOUR)).toBe("In 2 days");
    expect(formatTimeLeft(5 * HOUR)).toBe("In 5 hours");
    expect(formatTimeLeft(30_000)).toBe("In 1 minute");
    expect(formatTimeLeft(23 * HOUR + 40 * MINUTE)).toBe("In 1 day");
    expect(formatTimeLeft(59 * MINUTE + 30_000)).toBe("In 1 hour");
  });
});

describe("validateDrawTime", () => {
  const now = new Date(2026, 11, 5, 9, 0);
  const partyAt = new Date(2026, 11, 24, 18, 0).toISOString();

  it("takes a time ahead and before the party", () => {
    const result = validateDrawTime("2026-12-12", "19:00", partyAt, now);
    expect(result.ok && Date.parse(result.drawAt)).toBe(new Date(2026, 11, 12, 19, 0).getTime());
  });

  it("refuses an empty field, a time that passed, and a time after the party", () => {
    expect(validateDrawTime("", "19:00", partyAt, now)).toEqual({
      ok: false,
      error: "Choose a date and a time.",
    });
    expect(validateDrawTime("2026-12-01", "19:00", partyAt, now)).toEqual({
      ok: false,
      error: "Choose a time in the future.",
    });
    expect(validateDrawTime("2026-12-25", "19:00", partyAt, now)).toEqual({
      ok: false,
      error: "Choose a time before the party.",
    });
  });
});
