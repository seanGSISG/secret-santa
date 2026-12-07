import { formatBudget } from "@secret-santa/shared";
import { type Locale, type Messages, messagesOf, type PartyParts } from "../i18n";
import { renderMail } from "./layout";
import type { Mail } from "./transport";

/**
 * The invite mail: the subject, the text part, and the HTML part. The mail names the exchange,
 * the organizer, the budget, and the party, contains one personal link, and names no assignment.
 * It is in the language of the organizer's request.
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
  locale?: Locale;
}): Omit<Mail, "to"> {
  const { exchange, organizerName } = invite;
  const locale = invite.locale ?? "en";
  const messages = messagesOf(locale);
  const mail = messages.mail;
  const text = mail.invite;
  const budget = formatBudget(exchange.budgetMinor, exchange.currency, messages.intl);
  const party =
    invite.timeZone === undefined
      ? undefined
      : formatPartyMoment(exchange.partyAt, invite.timeZone, messages);
  const details = [
    { label: text.budget, value: budget },
    ...(party === undefined ? [] : [{ label: text.party, value: party }]),
  ];
  return renderMail(
    invite.appUrl,
    {
      subject: text.subject(exchange.name),
      preview: text.preview(organizerName, budget, party),
      picture: "scene",
      lead: text.lead(organizerName),
      title: exchange.name,
      details,
      button: { label: text.button, url: invite.url },
      note: `${text.signIn} ${mail.ignore}`,
      text: [
        text.textLead(organizerName, exchange.name),
        "",
        ...details.map((detail) => `${detail.label}: ${detail.value}`),
        "",
        text.textOpen,
        invite.url,
        "",
        text.signIn,
        "",
        mail.ignore,
      ],
    },
    locale,
  );
}

/**
 * A moment in a time zone, in short, with the short name of the zone, as the catalog writes it:
 * `Dec 24, 6 pm CST` in English. `undefined` when the server does not know the zone.
 */
function formatPartyMoment(at: Date, timeZone: string, messages: Messages): string | undefined {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat(messages.intl, {
      timeZone,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: messages.mail.invite.hour12,
      timeZoneName: "short",
    }).formatToParts(at);
  } catch (error) {
    // `Intl` throws a RangeError for the name of a zone that it does not know.
    if (error instanceof RangeError) return undefined;
    throw error;
  }
  const part = (name: keyof PartyParts) => parts.find((one) => one.type === name)?.value ?? "";
  return messages.mail.invite.partyMoment({
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    dayPeriod: part("dayPeriod"),
    timeZoneName: part("timeZoneName"),
  });
}
