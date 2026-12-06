import { formatBudget } from "@secret-santa/shared";
import { IGNORE_NOTE, renderMail } from "./layout";
import type { Mail } from "./transport";

/**
 * The invite mail: the subject, the text part, and the HTML part. The mail names the exchange,
 * the organizer, the budget, and the party, contains one personal link, and names no assignment.
 *
 * `timeZone` is the zone of the organizer (the invite request sends it). The party time is
 * shown in it and names it, for example `Dec 24, 6 pm CST`, so a reader in another zone does
 * not take it for their own time. Without a zone, or with a zone that the server does not
 * know, the mail leaves the party out, because the API stores a moment and no zone: a time in
 * the zone of the server would be wrong.
 *
 * @example
 * const mail = {
 *   to: email,
 *   ...renderInviteMail({ appUrl, exchange, organizerName, url, timeZone: "Europe/Berlin" }),
 * };
 */
export function renderInviteMail(invite: {
  appUrl: string;
  exchange: { name: string; budgetMinor: number; currency: string; partyAt: Date };
  organizerName: string;
  url: string;
  timeZone?: string;
}): Omit<Mail, "to"> {
  const { exchange, organizerName } = invite;
  const budget = formatBudget(exchange.budgetMinor, exchange.currency);
  const party =
    invite.timeZone === undefined
      ? undefined
      : formatPartyMoment(exchange.partyAt, invite.timeZone);
  const details = [
    { label: "Budget", value: budget },
    ...(party === undefined ? [] : [{ label: "Party", value: party }]),
  ];
  const signIn = "Sign in with the address of this mail to join.";
  return renderMail(invite.appUrl, {
    subject: `You are invited to ${exchange.name}`,
    preview: `${organizerName} invites you to a Secret Santa exchange. Budget ${budget}.${
      party === undefined ? "" : ` Party on ${party}.`
    }`,
    picture: "scene",
    lead: `${organizerName} invites you to`,
    title: exchange.name,
    details,
    button: { label: "Join the exchange", url: invite.url },
    note: `${signIn} ${IGNORE_NOTE}`,
    text: [
      `${organizerName} invites you to the Secret Santa exchange "${exchange.name}".`,
      "",
      ...details.map((detail) => `${detail.label}: ${detail.value}`),
      "",
      "Open this link to join the exchange. It works for the address of this mail only.",
      invite.url,
      "",
      signIn,
      "",
      IGNORE_NOTE,
    ],
  });
}

/**
 * A moment in a time zone, in short, with the short name of the zone: `Dec 24, 6 pm CST`, or
 * `Dec 24, 6:30 pm GMT+1` (minutes that are not zero; a zone without a short name in English).
 * `undefined` when the server does not know the zone.
 */
function formatPartyMoment(at: Date, timeZone: string): string | undefined {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZoneName: "short",
    }).formatToParts(at);
  } catch (error) {
    // `Intl` throws a RangeError for the name of a zone that it does not know.
    if (error instanceof RangeError) return undefined;
    throw error;
  }
  const part = (name: Intl.DateTimeFormatPartTypes) =>
    parts.find((one) => one.type === name)?.value ?? "";
  const minutes = part("minute") === "00" ? "" : `:${part("minute")}`;
  return `${part("month")} ${part("day")}, ${part("hour")}${minutes} ${part("dayPeriod").toLowerCase()} ${part("timeZoneName")}`;
}
