import type {
  CreateExchangeBody,
  DrawCheck,
  Exchange,
  Exclusion,
  Member,
} from "@secret-santa/shared";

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
 * Parses a major-unit budget string into integer minor units (`"50"` -> `5000`, `"50.50"` ->
 * `5050`). A comma before one or two last digits is a decimal comma (`"50,50"` -> `5050`);
 * commas between groups of three digits are separators (`"1,000"` -> `100000`). Returns `null`
 * when empty, negative, zero, non-numeric, or above the API limit (`1_000_000`).
 */
export function parseBudgetMinor(raw: string): number | null {
  const value = raw.trim();
  let cleaned: string;
  if (/^\d+,\d{1,2}$/.test(value)) {
    cleaned = value.replace(",", ".");
  } else if (/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value)) {
    cleaned = value.replaceAll(",", "");
  } else {
    return null;
  }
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

/**
 * Says who is in the draw on the People step before the draw: everyone, and that the people who
 * have not joined yet (`waiting` of `total`) see their match when they join.
 */
export function inDrawNote(total: number, waiting: number): string {
  const all = `${total} in the draw.`;
  if (waiting === 0) return all;
  return waiting === 1
    ? `${all} The 1 who hasn't joined sees their match when they do.`
    : `${all} The ${waiting} who haven't joined see their match when they do.`;
}

/**
 * Writes the state of an invited person under their name on the People step. Before the draw a
 * person without a name says so, because the draw waits for the name. After the draw a person
 * who was invited late says that they are not in the draw, unlike an invited person who is. A
 * person with a name shows their address too, which tells two people of one name apart.
 */
export function invitedState(member: Member, status: Exchange["status"]): string {
  if (status === "setup" && !member.displayName) return "Invited · needs a name";
  // The state comes before the address: a phone cuts the end of the line.
  const late = status === "drawn" && member.inDraw === false;
  const state = late ? "Invited · not in the draw" : "Invited";
  if (!member.displayName) return state;
  return late ? `${state} · ${member.email}` : `${member.email} · ${state}`;
}

/**
 * Returns the human-readable name of a member: their name (of the profile, or the one that the
 * organizer gave an invited person), else their address.
 */
export function memberLabel(member: Member): string {
  return member.displayName ?? member.email ?? "Invited person";
}

/** One row of the preview of the draw: `santa` gives to `recipient`. `own` marks the row of the reader. */
export type PreviewRow = { santa: Member; recipient: Member; own: boolean };

/**
 * The rows of a preview of the draw, listed by recipient: the organizer (`youId`) first, whose
 * Santa the screen covers, then the people in the order of the People step. A pair that names
 * a person who is no member any more has no row.
 */
export function previewRows(
  pairs: readonly { santa: string; recipient: string }[],
  members: readonly Member[],
  youId: string,
): PreviewRow[] {
  const you = members.find((member) => member.id === youId);
  const byId = new Map(members.map((member) => [member.id, member]));
  const santaOf = new Map(pairs.map((pair) => [pair.recipient, byId.get(pair.santa)]));
  return orderMembers(members, you?.email ?? undefined).flatMap((recipient) => {
    const santa = santaOf.get(recipient.id);
    return santa ? [{ santa, recipient, own: recipient.id === youId }] : [];
  });
}

/** The label of each member by id, for the texts that name the two members of a rule. */
export function memberNames(members: readonly Member[]): (memberId: string) => string {
  const labels = new Map(members.map((member) => [member.id, memberLabel(member)]));
  return (memberId) => labels.get(memberId) ?? "";
}

/**
 * The rules that stand in the way of the draw: the ones that `drawCheck.blocking` names by id,
 * for the chips and the one-click removal of the impossible-draw alert.
 */
export function blockingExclusionsOf(
  drawCheck: DrawCheck | undefined,
  exclusions: readonly Exclusion[],
): Exclusion[] {
  const blocking = new Set(drawCheck?.ok === false ? drawCheck.blocking : []);
  return exclusions.filter((rule) => blocking.has(rule.id));
}

/**
 * Writes one rule of the draw with the names of its two members: "Tom and Kate" for a pair who
 * never draw each other, "Tom can't draw Kate" for a one-way rule (`a` is the Santa).
 */
export function ruleText(rule: Exclusion, nameOf: (memberId: string) => string): string {
  return rule.oneWay
    ? `${nameOf(rule.a)} can't draw ${nameOf(rule.b)}`
    : `${nameOf(rule.a)} and ${nameOf(rule.b)}`;
}

/** The rules of an exchange as the person types them in the form. */
export type RulesInput = {
  name: string;
  budget: string;
  currency: string;
  partyDate: string;
  partyTime: string;
};

/** One message for each field of the rules form that is wrong. */
export type RulesErrors = { name?: string; budget?: string; party?: string };

/** The time of the party that a new exchange starts with. */
const PARTY_TIME = { hours: 17, text: "17:00" } as const;

/**
 * The start values of the rules form for a new exchange. The party is on the next December 25 at
 * 17:00 after `now`, in the local time of the browser: this year while that moment lies ahead,
 * else the year after. The person can change it.
 */
export function newRules(now: Date = new Date()): RulesInput {
  const thisYear = new Date(now.getFullYear(), 11, 25, PARTY_TIME.hours);
  const year = now.getFullYear() + (thisYear.getTime() > now.getTime() ? 0 : 1);
  return {
    name: "",
    budget: "50",
    currency: "USD",
    partyDate: `${year}-12-25`,
    partyTime: PARTY_TIME.text,
  };
}

/** Fills the rules form from a saved exchange, in the local time of the browser. */
export function rulesInputOf(exchange: Exchange): RulesInput {
  const party = splitIsoToLocalDateTime(exchange.partyAt);
  return {
    name: exchange.name,
    budget: formatBudgetInput(exchange.budgetMinor),
    currency: exchange.currency,
    partyDate: party.date,
    partyTime: party.time,
  };
}

/**
 * Checks the rules form. A valid form gives the body for `POST /api/exchanges` (it also fits
 * `PATCH /api/exchanges/:id`); a wrong form gives one message for each wrong field.
 */
export function validateRules(
  input: RulesInput,
): { ok: true; body: CreateExchangeBody } | { ok: false; errors: RulesErrors } {
  const errors: RulesErrors = {};
  const name = input.name.trim();
  if (name.length < 1 || name.length > 60) {
    errors.name = "Enter a name of 1 to 60 characters.";
  }
  const budgetMinor = parseBudgetMinor(input.budget);
  if (budgetMinor === null) {
    errors.budget = "Enter a budget above 0.";
  }
  const partyAt = combineLocalDateTimeToIso(input.partyDate, input.partyTime);
  if (partyAt === null) {
    errors.party = "Choose a date and a time.";
  }
  if (errors.name || budgetMinor === null || partyAt === null) {
    return { ok: false, errors };
  }
  return { ok: true, body: { name, budgetMinor, currency: input.currency, partyAt } };
}

/**
 * Reads the addresses out of typed or pasted text for the invite form. `added` holds the valid
 * addresses that are not in `current` yet, each one time; `rest` holds the words that are not
 * an address, so that the person can correct them.
 */
export function takeAddresses(
  raw: string,
  current: readonly string[],
): { added: string[]; rest: string[] } {
  const added: string[] = [];
  const rest: string[] = [];
  for (const token of splitEmailTokens(raw)) {
    if (!isValidEmail(token)) rest.push(token);
    else if (!current.includes(token) && !added.includes(token)) added.push(token);
  }
  return { added, rest };
}

/**
 * Finds the rule that says the same as a new one: for "never each other" the two-way pair of
 * the two members in any order, for a one-way rule the one-way rule of the same Santa and
 * person. A rule of the other kind between the two is not the same rule: the API says what to
 * do with it.
 */
export function findSameRule(
  exclusions: readonly Exclusion[],
  santa: string,
  person: string,
  oneWay: boolean,
): Exclusion | undefined {
  return exclusions.find(
    (rule) =>
      (rule.oneWay ?? false) === oneWay &&
      ((rule.a === santa && rule.b === person) ||
        (!oneWay && rule.a === person && rule.b === santa)),
  );
}

/**
 * Orders the people of the People step: the organizer first, then the people who accepted by
 * name, then the invited people by address. The organizer is the member with `organizerEmail`.
 */
export function orderMembers(
  members: readonly Member[],
  organizerEmail: string | undefined,
): Member[] {
  const group = (member: Member) =>
    organizerEmail !== undefined && member.email === organizerEmail ? 0 : member.accepted ? 1 : 2;
  return [...members].sort(
    (a, b) => group(a) - group(b) || memberLabel(a).localeCompare(memberLabel(b)),
  );
}

/**
 * Writes the text of the "Draw again?" confirmation. With the counts it starts with how many
 * people opened their match. With no counts (not read yet, or the read failed) it says nothing
 * about them, so that it never claims that nobody opened a match.
 */
export function drawAgainText(counts: { opened: number; members: number } | undefined): string {
  const rest =
    "A new draw changes every match. Everyone sees the reveal again and gets an email. You cannot undo this.";
  if (!counts) return rest;
  const lead =
    counts.opened > 0
      ? `${counts.opened} of ${counts.members} people opened their match.`
      : "Nobody opened their match yet.";
  return `${lead} ${rest}`;
}

/** A change of one member that the organizer confirms: a removal, or the late add to the draw. */
export type MemberChange = { kind: "remove" | "add"; member: Member };

/**
 * Writes the question and the text of the confirmation of one member change. After the draw
 * (`drawn`) the text says what the change does to the Santas. It names no pair and no count,
 * because only the hold-to-view list may say anything about the pairs. The Santa can be a person
 * who has not joined, who gets no mail: the text says so without saying who.
 */
export function memberChangeText(
  change: MemberChange,
  drawn: boolean,
): { title: string; text: string } {
  const who = memberLabel(change.member);
  if (change.kind === "add") {
    return {
      title: `Add ${who} to the draw?`,
      text: `${who} gets a person to buy for. One Santa gets ${who} as their new person, sees the reveal again, and gets an email if they have joined.`,
    };
  }
  const title = `Remove ${who}?`;
  // An invited person can be in the draw too: then the removal moves a Santa, as below.
  if (!change.member.accepted && !(drawn && change.member.inDraw === true)) {
    return { title, text: "The invite ends. You can invite this address again later." };
  }
  if (drawn && change.member.inDraw !== false) {
    return {
      title,
      text: `${who} leaves the exchange. The Santa who gave to ${who} gets a new person, and an email if they have joined.`,
    };
  }
  return {
    title,
    text: "This person leaves the exchange. You can invite this address again later.",
  };
}

const DAY_MS = 86_400_000;

/** The local calendar day of a moment as a day number, so that two days subtract. */
const dayNumber = (date: Date) =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;

/**
 * Writes how long ago a person was invited, in local calendar days: "Invited today",
 * "Invited yesterday", "Invited 3 days ago". With no moment it says "Invited".
 */
export function invitedAgo(iso: string | undefined, now: Date = new Date()): string {
  const invited = iso === undefined ? Number.NaN : new Date(iso).getTime();
  if (Number.isNaN(invited)) return "Invited";
  const days = Math.max(0, dayNumber(now) - dayNumber(new Date(invited)));
  if (days === 0) return "Invited today";
  return days === 1 ? "Invited yesterday" : `Invited ${days} days ago`;
}

/** One row of "Needs a nudge": a member, and what they have not done yet. */
export type Nudge = { member: Member; why: string };

/**
 * Lists the people who still need a nudge on the organizer dashboard: a person who has not
 * accepted, has no wishlist idea, or (after the draw, `drawn`) has not opened their match or
 * is not in the draw. The invited people come first, then the others by name. Before the draw
 * an invited person without a name says so: the draw waits for the name.
 * A gift is never a reason. Gifts show as counts only: a named "gift not bought" next to the
 * bought marks on the organizer's own wishlist could tell the organizer who their Santa is.
 */
export function nudgesOf(
  members: readonly Member[],
  drawn: boolean,
  now: Date = new Date(),
): Nudge[] {
  const nudges = orderMembers(members, undefined).flatMap((member): Nudge[] => {
    if (!member.accepted) {
      const invited = invitedAgo(member.invitedAt, now);
      return [{ member, why: drawn || member.displayName ? invited : `Needs a name · ${invited}` }];
    }
    const open: string[] = [];
    if (drawn && member.inDraw === false) open.push("Not in the draw");
    else if (drawn && member.opened === false) open.push("Match not opened");
    if (member.wishlistStarted === false) open.push("No wishlist yet");
    return open.length > 0 ? [{ member, why: open.join(" · ") }] : [];
  });
  // The sort is stable, so each group keeps the order by name of `orderMembers`.
  return nudges.sort((a, b) => Number(a.member.accepted) - Number(b.member.accepted));
}

/**
 * One count tile of the dashboard: `count` of `total`. `total` is null while the value waits
 * for the draw. `count` alone is null while its read is on the way or failed.
 */
export type DashboardStat = { label: string; count: number | null; total: number | null };

/**
 * The five counts of the organizer dashboard. The first two count every member. The last three
 * count the people of the draw, so they have no total before it (`drawn` false). The gift
 * counts come from `gifts`, a read of its own: without it they stay open, and the rest of the
 * dashboard does not wait.
 */
export function dashboardStats(
  members: readonly Member[],
  drawn: boolean,
  gifts: { giftsBought: number; giftsWrapped: number } | undefined,
): DashboardStat[] {
  const count = (test: (member: Member) => boolean) => members.filter(test).length;
  const inDraw = drawn ? count((member) => member.inDraw === true) : null;
  return [
    { label: "Invites accepted", count: count((member) => member.accepted), total: members.length },
    {
      label: "Wishlists started",
      count: count((member) => member.wishlistStarted === true),
      total: members.length,
    },
    {
      label: "Matches opened",
      count: drawn ? count((member) => member.opened === true) : null,
      total: inDraw,
    },
    { label: "Gifts bought", count: drawn && gifts ? gifts.giftsBought : null, total: inDraw },
    { label: "Gifts wrapped", count: drawn && gifts ? gifts.giftsWrapped : null, total: inDraw },
  ];
}
