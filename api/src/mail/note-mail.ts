import { escapeHtml } from "./match-ready-mail";
import type { Mail } from "./transport";

/**
 * The mail of a new Elf Mail note: the subject, the text part, and the HTML part. It names
 * nobody: the person reads that their Secret Santa wrote, the Santa reads that their person
 * wrote. The note itself stays out of the mail, because it may name the person a Santa buys
 * for. The one link opens the thread in the app.
 *
 * @example
 * const mail = { to: email, ...renderNoteMail({ url: `${appUrl}/mail?thread=santa`, from: "santa" }) };
 */
export function renderNoteMail(names: { url: string; from: "santa" | "person" }): Omit<Mail, "to"> {
  const who = names.from === "santa" ? "Your Secret Santa" : "Your person";
  const intro =
    names.from === "santa"
      ? "Your Secret Santa wrote to you in Elf Mail."
      : "The person you buy for wrote to you in Elf Mail.";
  return {
    subject: `${who} sent you a note`,
    text: [
      intro,
      "",
      "Open the app to read it:",
      names.url,
      "",
      "If you did not expect this mail, you can ignore it.",
    ].join("\n"),
    html: [
      `<p>${intro}</p>`,
      `<p><a href="${escapeHtml(names.url)}">Open the app</a> to read it.</p>`,
      "<p>If you did not expect this mail, you can ignore it.</p>",
    ].join(""),
  };
}
