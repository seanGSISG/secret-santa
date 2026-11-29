import type { Mail } from "./transport";

/** Escapes a value for HTML text and for an attribute value in double quotes. */
function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * The sign-in mail: the subject, the text part, and the HTML part. The mail contains one
 * link, no password, and no name of a person.
 *
 * @example
 * const mail = { to: email, ...renderSignInMail(link) };
 */
export function renderSignInMail(link: string): Omit<Mail, "to"> {
  return {
    subject: "Sign in to Secret Santa",
    text: [
      "Open this link to sign in to Secret Santa.",
      "It works one time and stops working after 15 minutes.",
      "",
      link,
      "",
      "If you did not ask for it, you can ignore this mail.",
    ].join("\n"),
    html: [
      "<p>Open this link to sign in to Secret Santa. It works one time and stops working after 15 minutes.</p>",
      `<p><a href="${escapeHtml(link)}">Sign in to Secret Santa</a></p>`,
      "<p>If you did not ask for it, you can ignore this mail.</p>",
    ].join(""),
  };
}
