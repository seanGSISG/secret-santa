import type { DrawCheck, Exclusion, Member } from "@secret-santa/shared";
import { describe, expect, it } from "vitest";
import {
  blockingExclusionsOf,
  combineLocalDateTimeToIso,
  formatBudgetInput,
  formatWaitingHeadline,
  isValidEmail,
  parseBudgetMinor,
  splitEmailTokens,
  splitIsoToLocalDateTime,
} from "./organize-format";

describe("organize-format", () => {
  it("splits pasted email addresses across commas, semicolons, and whitespace", () => {
    expect(splitEmailTokens("  Nina@Example.com, sam@example.com;\njake@example.com  ")).toEqual([
      "nina@example.com",
      "sam@example.com",
      "jake@example.com",
    ]);
  });

  it("validates email addresses", () => {
    expect(isValidEmail("kate@example.com")).toBe(true);
    expect(isValidEmail("not-an-email")).toBe(false);
    expect(isValidEmail("bad@localhost")).toBe(false);
  });

  it("formats and parses budgets in minor units", () => {
    expect(formatBudgetInput(5000)).toBe("50");
    expect(formatBudgetInput(5050)).toBe("50.50");
    expect(parseBudgetMinor("50")).toBe(5000);
    expect(parseBudgetMinor("50.5")).toBe(5050);
    expect(parseBudgetMinor("0")).toBeNull();
    expect(parseBudgetMinor("-10")).toBeNull();
    expect(parseBudgetMinor("abc")).toBeNull();
  });

  it("round-trips local date and time through ISO with offset", () => {
    const iso = combineLocalDateTimeToIso("2026-12-25", "17:00");
    expect(iso).not.toBeNull();
    expect(iso).toMatch(/^2026-12-25T17:00:00[+-]\d{2}:\d{2}$/);
    expect(splitIsoToLocalDateTime(iso ?? "")).toEqual({ date: "2026-12-25", time: "17:00" });
    expect(combineLocalDateTimeToIso("2026-02-31", "17:00")).toBeNull();
  });

  it("formats waiting headlines cleanly", () => {
    expect(formatWaitingHeadline(["Kate"])).toBe("Kate has not accepted");
    expect(formatWaitingHeadline(["Kate", "Jake"])).toBe("Kate and Jake have not accepted");
    expect(formatWaitingHeadline(["Kate", "Jake", "Nina"])).toBe(
      "Kate, Jake and 1 other have not accepted",
    );
  });

  it("matches blocking exclusions named by drawCheck", () => {
    const members: Member[] = [
      { id: "m1", accepted: true, displayName: "Tom", avatarColor: "pine", email: "t@e.com" },
      { id: "m2", accepted: true, displayName: "Kate", avatarColor: "violet", email: "k@e.com" },
      { id: "m3", accepted: true, displayName: "Jake", avatarColor: "sky", email: "j@e.com" },
    ];
    const exclusions: Exclusion[] = [{ id: "e1", a: "m1", b: "m2" }];
    const check: DrawCheck = {
      ok: false,
      accepted: 3,
      invited: 0,
      reason: "exclusions",
      message:
        "The rules make a draw impossible. Remove at least one of these pairs: Tom and Kate.",
    };
    expect(blockingExclusionsOf(check, exclusions, members)).toEqual(exclusions);
  });
});
