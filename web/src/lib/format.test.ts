import { formatBudget as formatBudgetIn } from "@secret-santa/shared";
import { describe, expect, it } from "vitest";
import {
  daysUntil,
  formatBudget,
  formatNoteDay,
  formatPartyShort,
  formatWaitingInvitees,
} from "./format";

describe("daysUntil", () => {
  it("counts calendar days to a future date", () => {
    const now = new Date(2026, 11, 12, 10, 0);
    const party = new Date(2026, 11, 25, 17, 0).toISOString();
    expect(daysUntil(party, now)).toBe(13);
  });

  it("returns 0 when the date is in the past", () => {
    const now = new Date(2026, 11, 26, 10, 0);
    const party = new Date(2026, 11, 25, 17, 0).toISOString();
    expect(daysUntil(party, now)).toBe(0);
  });
});

describe("formatBudget", () => {
  it("omits zero decimals for whole currency amounts", () => {
    expect(formatBudget(5000, "USD")).toBe("$50");
  });

  it("keeps two decimals when minor units are non-zero", () => {
    expect(formatBudget(2550, "USD")).toBe("$25.50");
  });

  it("writes the budget in the locale that it is given", () => {
    // German puts the comma before the cents and the sign after the amount, with a
    // non-breaking space between them. The app and the invite mail use this helper.
    expect(formatBudgetIn(5050, "EUR", "de-DE")).toBe("50,50\u00a0€");
    expect(formatBudgetIn(5000, "EUR", "de-DE")).toBe("50\u00a0€");
    expect(formatBudgetIn(5050, "EUR", "en-US")).toBe("€50.50");
  });
});

describe("formatPartyShort", () => {
  it("formats month and day", () => {
    const party = new Date(2026, 11, 25, 17, 0).toISOString();
    expect(formatPartyShort(party)).toBe("Dec 25");
  });
});

describe("formatWaitingInvitees", () => {
  it("handles one, two, three, and more names", () => {
    expect(formatWaitingInvitees(["Kate"])).toBe("Kate has not accepted their invite.");
    expect(formatWaitingInvitees(["Kate", "Jake"])).toBe(
      "Kate and Jake have not accepted their invite.",
    );
    expect(formatWaitingInvitees(["Kate", "Jake", "Lily"])).toBe(
      "Kate, Jake, and Lily have not accepted their invite.",
    );
    expect(formatWaitingInvitees(["Kate", "Jake", "Lily", "Sam"])).toBe(
      "Kate, Jake, and 2 others have not accepted their invite.",
    );
  });
});

describe("formatNoteDay", () => {
  it("says Today for a note of the same day, and the day name for an older note", () => {
    const now = new Date(2026, 11, 8, 21, 0);
    expect(formatNoteDay(new Date(2026, 11, 8, 0, 5).toISOString(), now)).toBe("Today");
    expect(formatNoteDay(new Date(2026, 11, 6, 23, 59).toISOString(), now)).toBe("Sunday, Dec 6");
  });
});
