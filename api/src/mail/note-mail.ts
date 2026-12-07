import { type Locale, messagesOf } from "../i18n";
import { renderMail } from "./layout";
import type { Mail } from "./transport";

/**
 * The mail of a new Elf Mail note, in the shared layout. It names nobody: the person reads that
 * their Secret Santa wrote, the Santa reads that their person wrote. The note itself stays out
 * of the mail, because it may name the person a Santa buys for. The button opens the thread.
 *
 * @example
 * const mail = { to: email, ...renderNoteMail({ appUrl, from: "santa", locale: "en" }) };
 */
export function renderNoteMail(note: {
  appUrl: string;
  from: "santa" | "person";
  locale?: Locale;
}): Omit<Mail, "to"> {
  const locale = note.locale ?? "en";
  const mail = messagesOf(locale).mail;
  const url = `${note.appUrl}/mail?thread=${note.from}`;
  const { title, body } = note.from === "santa" ? mail.note.fromSanta : mail.note.fromPerson;
  return renderMail(
    note.appUrl,
    {
      subject: title,
      preview: body,
      picture: "box",
      title,
      body,
      button: { label: mail.note.button, url },
      note: mail.ignore,
      text: [body, "", mail.note.textOpen, url, "", mail.ignore],
    },
    locale,
  );
}
