import { renderMail } from "./layout";
import type { Mail } from "./transport";

/**
 * The sign-in mail: the subject, the text part, and the HTML part. The mail contains one
 * link, no password, and no name of a person.
 *
 * @example
 * const mail = { to: email, ...renderSignInMail({ appUrl, url }) };
 */
export function renderSignInMail(link: { appUrl: string; url: string }): Omit<Mail, "to"> {
  const ignore = "If you did not ask for it, you can ignore this mail.";
  return renderMail(link.appUrl, {
    subject: "Sign in to Secret Santa",
    preview: "The link works one time and stops working after 15 minutes.",
    picture: "box",
    title: "Sign in to Secret Santa",
    body: "The link works one time and stops working after 15 minutes.",
    button: { label: "Sign in", url: link.url },
    note: ignore,
    text: [
      "Open this link to sign in to Secret Santa.",
      "It works one time and stops working after 15 minutes.",
      "",
      link.url,
      "",
      ignore,
    ],
  });
}
