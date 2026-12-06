import type { DrawCheck, Exclusion, Member } from "@secret-santa/shared";
import { describe, expect, it } from "vitest";
import {
  blockingExclusionsOf,
  combineLocalDateTimeToIso,
  dashboardStats,
  drawAgainText,
  findSameRule,
  formatBudgetInput,
  formatWaitingHeadline,
  inDrawNote,
  invitedAgo,
  invitedState,
  isValidEmail,
  memberChangeText,
  newRules,
  nudgesOf,
  orderMembers,
  parseBudgetMinor,
  previewRows,
  rulesInputOf,
  ruleText,
  splitEmailTokens,
  splitIsoToLocalDateTime,
  takeAddresses,
  validateRules,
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

  it("reads a decimal comma as a decimal and a group comma as a separator", () => {
    expect(parseBudgetMinor("50,50")).toBe(5050);
    expect(parseBudgetMinor("50,5")).toBe(5050);
    expect(parseBudgetMinor("1,000")).toBe(100000);
    expect(parseBudgetMinor("1,000.50")).toBe(100050);
    expect(parseBudgetMinor("1,0000")).toBeNull();
    expect(parseBudgetMinor("5,0,0")).toBeNull();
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

  it("takes the blocking rules from the ids of drawCheck, and writes each rule with its direction", () => {
    const exclusions: Exclusion[] = [
      { id: "e1", a: "m1", b: "m2" },
      { id: "e2", a: "m3", b: "m1", oneWay: true },
      { id: "e3", a: "m2", b: "m3", oneWay: false },
    ];
    const check: DrawCheck = {
      ok: false,
      accepted: 3,
      invited: 0,
      reason: "exclusions",
      message: "The rules make a draw impossible.",
      blocking: ["e2", "e1"],
    };
    expect(blockingExclusionsOf(check, exclusions).map((rule) => rule.id)).toEqual(["e1", "e2"]);
    expect(blockingExclusionsOf({ ok: true, accepted: 3, invited: 0 }, exclusions)).toEqual([]);
    expect(blockingExclusionsOf(undefined, exclusions)).toEqual([]);

    const names = new Map([
      ["m1", "Tom"],
      ["m2", "Kate"],
      ["m3", "Jake"],
    ]);
    const nameOf = (id: string) => names.get(id) ?? "";
    expect(exclusions.map((rule) => ruleText(rule, nameOf))).toEqual([
      "Tom and Kate",
      "Jake can't draw Tom",
      "Kate and Jake",
    ]);
  });

  it("starts a new exchange on the next December 25 at 17:00 that lies ahead", () => {
    const dateAt = (year: number, month: number, day: number, hours = 0, minutes = 0) =>
      newRules(new Date(year, month - 1, day, hours, minutes)).partyDate;
    expect(dateAt(2026, 12, 5)).toBe("2026-12-25");
    expect(dateAt(2026, 12, 25, 16, 59)).toBe("2026-12-25");
    expect(dateAt(2026, 12, 25, 17, 0)).toBe("2027-12-25");
    expect(dateAt(2026, 12, 26)).toBe("2027-12-25");
    expect(dateAt(2027, 1, 3)).toBe("2027-12-25");
    expect(newRules().partyTime).toBe("17:00");
  });

  it("gives the body of a valid rules form and one message for each wrong field", () => {
    const rules = newRules(new Date(2026, 11, 5));
    const valid = validateRules({ ...rules, name: "  Family 2026 ", budget: "42.50" });
    expect(valid).toEqual({
      ok: true,
      body: {
        name: "Family 2026",
        budgetMinor: 4250,
        currency: "USD",
        partyAt: combineLocalDateTimeToIso("2026-12-25", "17:00"),
      },
    });

    expect(validateRules({ ...rules, budget: "0", partyTime: "" })).toEqual({
      ok: false,
      errors: {
        name: "Enter a name of 1 to 60 characters.",
        budget: "Enter a budget above 0.",
        party: "Choose a date and a time.",
      },
    });
  });

  it("fills the rules form from a saved exchange and reads it back unchanged", () => {
    const partyAt = combineLocalDateTimeToIso("2026-12-25", "17:00") ?? "";
    const input = rulesInputOf({
      id: "x1",
      name: "Family 2026",
      budgetMinor: 5050,
      currency: "EUR",
      partyAt,
      status: "setup",
    });
    expect(input).toEqual({
      name: "Family 2026",
      budget: "50.50",
      currency: "EUR",
      partyDate: "2026-12-25",
      partyTime: "17:00",
    });
    expect(validateRules(input)).toMatchObject({ ok: true, body: { budgetMinor: 5050, partyAt } });
  });

  it("takes new valid addresses one time and keeps the words that are not an address", () => {
    expect(takeAddresses("Nina@Example.com, sam@example.com nina@example.com", [])).toEqual({
      added: ["nina@example.com", "sam@example.com"],
      rest: [],
    });
    expect(takeAddresses("sam@example.com; sam@ kate", ["sam@example.com"])).toEqual({
      added: [],
      rest: ["sam@", "kate"],
    });
  });

  it("lists a preview of the draw by recipient, with the row of the organizer first", () => {
    const members: Member[] = [
      { id: "m1", accepted: true, displayName: "Tom", email: "tom@e.com" },
      { id: "m2", accepted: false, displayName: "Jo", email: "jo@e.com" },
      { id: "m3", accepted: true, displayName: "Olive", email: "olive@e.com" },
      { id: "m4", accepted: true, displayName: "Kate", email: "kate@e.com" },
    ];
    const pairs = [
      { santa: "m1", recipient: "m2" },
      { santa: "m2", recipient: "m3" },
      { santa: "m3", recipient: "m4" },
      { santa: "m4", recipient: "m1" },
      // A person who left since the preview has no row.
      { santa: "m1", recipient: "gone" },
      { santa: "gone", recipient: "m9" },
    ];
    const rows = previewRows(pairs, members, "m3");
    expect(rows.map((row) => [row.santa.id, row.recipient.id, row.own])).toEqual([
      ["m2", "m3", true],
      ["m3", "m4", false],
      ["m4", "m1", false],
      ["m1", "m2", false],
    ]);
  });

  it("finds the same rule: a pair in both orders, a one-way rule in its direction only", () => {
    const exclusions: Exclusion[] = [
      { id: "e1", a: "m1", b: "m2" },
      { id: "e2", a: "m3", b: "m1", oneWay: true },
    ];
    expect(findSameRule(exclusions, "m1", "m2", false)?.id).toBe("e1");
    expect(findSameRule(exclusions, "m2", "m1", false)?.id).toBe("e1");
    expect(findSameRule(exclusions, "m1", "m2", true)).toBeUndefined();
    expect(findSameRule(exclusions, "m3", "m1", true)?.id).toBe("e2");
    expect(findSameRule(exclusions, "m1", "m3", true)).toBeUndefined();
    expect(findSameRule(exclusions, "m1", "m3", false)).toBeUndefined();
  });

  it("orders the organizer first, then accepted people, then invited people", () => {
    const members: Member[] = [
      { id: "m1", accepted: false, email: "zed@e.com" },
      { id: "m2", accepted: true, displayName: "Mom", email: "mom@e.com" },
      { id: "m3", accepted: false, email: "amy@e.com" },
      { id: "m4", accepted: true, displayName: "Tom", email: "tom@e.com" },
      { id: "m5", accepted: true, displayName: "Dad", email: "dad@e.com" },
    ];
    expect(orderMembers(members, "tom@e.com").map((member) => member.id)).toEqual([
      "m4",
      "m5",
      "m2",
      "m3",
      "m1",
    ]);
  });

  it("writes the draw-again text with and without opened matches", () => {
    expect(drawAgainText({ opened: 4, members: 6 })).toMatch(
      /^4 of 6 people opened their match\. A new draw/,
    );
    expect(drawAgainText({ opened: 0, members: 6 })).toMatch(
      /^Nobody opened their match yet\. A new draw/,
    );
    expect(drawAgainText(undefined)).toMatch(/^A new draw changes every match\./);
  });

  it("writes the confirmation of a member change before and after the draw", () => {
    const kate: Member = { id: "m1", accepted: true, displayName: "Kate", inDraw: true };
    const late: Member = { id: "m2", accepted: true, displayName: "Nina", inDraw: false };
    const invited: Member = { id: "m3", accepted: false, email: "jake@e.com" };

    expect(memberChangeText({ kind: "remove", member: kate }, true)).toEqual({
      title: "Remove Kate?",
      text: "Kate leaves the exchange. The Santa who gave to Kate gets a new person, and an email if they have joined.",
    });
    expect(memberChangeText({ kind: "remove", member: kate }, false).text).toBe(
      "This person leaves the exchange. You can invite this address again later.",
    );
    expect(memberChangeText({ kind: "remove", member: late }, true).text).toBe(
      "This person leaves the exchange. You can invite this address again later.",
    );
    expect(memberChangeText({ kind: "remove", member: invited }, true)).toEqual({
      title: "Remove jake@e.com?",
      text: "The invite ends. You can invite this address again later.",
    });
    // An invited person with a name is in the draw: their removal moves a Santa too.
    const inDraw: Member = { ...invited, displayName: "Jake", inDraw: true };
    expect(memberChangeText({ kind: "remove", member: inDraw }, true).text).toBe(
      "Jake leaves the exchange. The Santa who gave to Jake gets a new person, and an email if they have joined.",
    );
    expect(memberChangeText({ kind: "remove", member: inDraw }, false).text).toBe(
      "The invite ends. You can invite this address again later.",
    );
    expect(memberChangeText({ kind: "add", member: late }, true).title).toBe(
      "Add Nina to the draw?",
    );
  });

  it("writes the state of an invited person: no name before the draw, late after it", () => {
    const named: Member = { id: "m1", accepted: false, email: "jo@e.com", displayName: "Jo" };
    const unnamed: Member = { id: "m2", accepted: false, email: "sam@e.com" };
    expect(invitedState(named, "setup")).toBe("jo@e.com · Invited");
    expect(invitedState(unnamed, "setup")).toBe("Invited · needs a name");
    // After the draw: a person of the draw, and a person who was invited after it.
    expect(invitedState({ ...named, inDraw: true }, "drawn")).toBe("jo@e.com · Invited");
    expect(invitedState({ ...named, inDraw: false }, "drawn")).toBe(
      "Invited · not in the draw · jo@e.com",
    );
    expect(invitedState({ ...unnamed, inDraw: false }, "drawn")).toBe("Invited · not in the draw");
  });

  it("says that everyone is in the draw, and when the people who have not joined see their match", () => {
    expect(inDrawNote(5, 0)).toBe("5 in the draw.");
    expect(inDrawNote(5, 1)).toBe(
      "5 in the draw. The 1 who hasn't joined sees their match when they do.",
    );
    expect(inDrawNote(9, 4)).toBe(
      "9 in the draw. The 4 who haven't joined see their match when they do.",
    );
  });

  it("writes how long ago a person was invited, in calendar days", () => {
    const now = new Date(2026, 11, 5, 9, 0);
    expect(invitedAgo(new Date(2026, 11, 5, 0, 30).toISOString(), now)).toBe("Invited today");
    expect(invitedAgo(new Date(2026, 11, 4, 23, 50).toISOString(), now)).toBe("Invited yesterday");
    expect(invitedAgo(new Date(2026, 11, 2, 18, 0).toISOString(), now)).toBe("Invited 3 days ago");
    expect(invitedAgo(undefined, now)).toBe("Invited");
  });

  describe("the organizer dashboard", () => {
    const now = new Date(2026, 11, 5, 9, 0);
    const invitedAt = new Date(2026, 11, 2, 9, 0).toISOString();
    const person = (name: string, statuses: Partial<Member> = {}): Member => ({
      id: name,
      accepted: true,
      displayName: name,
      inDraw: false,
      wishlistStarted: true,
      opened: false,
      ...statuses,
    });
    const invited = (email: string): Member => ({
      id: email,
      accepted: false,
      email,
      invitedAt,
      inDraw: false,
      wishlistStarted: false,
      opened: false,
    });

    it("lists the invited people first and then the people with no wishlist, before the draw", () => {
      const members = [
        person("Tom"),
        person("Dad", { wishlistStarted: false }),
        { ...invited("kate@e.com"), displayName: "Kate" },
        invited("jake@e.com"),
      ];
      // Before the draw an invited person without a name says so: the draw waits for it.
      expect(nudgesOf(members, false, now)).toEqual([
        { member: members[3], why: "Needs a name · Invited 3 days ago" },
        { member: members[2], why: "Invited 3 days ago" },
        { member: members[1], why: "No wishlist yet" },
      ]);
      expect(dashboardStats(members, false, undefined)).toEqual([
        { label: "Invites accepted", count: 2, total: 4 },
        { label: "Wishlists started", count: 1, total: 4 },
        { label: "Matches opened", count: null, total: null },
        { label: "Gifts bought", count: null, total: null },
        { label: "Gifts wrapped", count: null, total: null },
      ]);
    });

    it("adds the unopened matches and the late people after the draw, and never a gift", () => {
      const members = [
        person("Tom", { inDraw: true, opened: true }),
        person("Kate", { inDraw: true }),
        person("Jake", { inDraw: true, wishlistStarted: false }),
        person("Nina", { wishlistStarted: false }),
      ];
      expect(nudgesOf(members, true, now).map((nudge) => [nudge.member.id, nudge.why])).toEqual([
        ["Jake", "Match not opened · No wishlist yet"],
        ["Kate", "Match not opened"],
        ["Nina", "Not in the draw · No wishlist yet"],
      ]);
      // The counts after the draw are over the three people of the draw. The gift counts show
      // as `/progress` answers them: one gift bought and one wrapped are two bought.
      expect(dashboardStats(members, true, { giftsBought: 2, giftsWrapped: 1 })).toEqual([
        { label: "Invites accepted", count: 4, total: 4 },
        { label: "Wishlists started", count: 2, total: 4 },
        { label: "Matches opened", count: 1, total: 3 },
        { label: "Gifts bought", count: 2, total: 3 },
        { label: "Gifts wrapped", count: 1, total: 3 },
      ]);
      // Without the read of the gifts, only the gift counts stay open.
      expect(dashboardStats(members, true, undefined).slice(2)).toEqual([
        { label: "Matches opened", count: 1, total: 3 },
        { label: "Gifts bought", count: null, total: 3 },
        { label: "Gifts wrapped", count: null, total: 3 },
      ]);
    });

    it("lists nobody when every person is done", () => {
      const members = [
        person("Tom", { inDraw: true, opened: true }),
        person("Mom", { inDraw: true, opened: true }),
      ];
      expect(nudgesOf(members, true, now)).toEqual([]);
    });
  });
});
