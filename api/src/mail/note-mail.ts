import { IGNORE_NOTE, renderMail } from "./layout";
import type { Mail } from "./transport";

/**
 * The mail of a new Elf Mail note, in the shared layout. It names nobody: the person reads that
 * their Secret Santa wrote, the Santa reads that their person wrote. The note itself stays out
 * of the mail, because it may name the person a Santa buys for. The button opens the thread.
 *
 * @example
 * const mail = { to: email, ...renderNoteMail({ appUrl, from: "santa" }) };
 */
export function renderNoteMail(note: {
  appUrl: string;
  from: "santa" | "person";
}): Omit<Mail, "to"> {
  const url = `${note.appUrl}/mail?thread=${note.from}`;
  const title =
    note.from === "santa" ? "Your Secret Santa sent you a note" : "Your person sent you a note";
  const body =
    note.from === "santa"
      ? "Your Secret Santa wrote to you in Elf Mail."
      : "The person you buy for wrote to you in Elf Mail.";
  return renderMail(note.appUrl, {
    subject: title,
    preview: body,
    picture: "box",
    title,
    body,
    button: { label: "Read it in Elf Mail", url },
    note: IGNORE_NOTE,
    text: [body, "", "Open the app to read it:", url, "", IGNORE_NOTE],
  });
}
