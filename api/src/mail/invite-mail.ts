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
 * The invite mail: the subject, the text part, and the HTML part. The mail names the
 * exchange and the organizer, contains one personal link, and names no assignment.
 *
 * @example
 * const mail = { to: email, ...renderInviteMail({ exchangeName, organizerName, url }) };
 */
export function renderInviteMail(names: {
  exchangeName: string;
  organizerName: string;
  url: string;
}): Omit<Mail, "to"> {
  const intro = `${names.organizerName} invites you to the Secret Santa exchange "${names.exchangeName}".`;
  return {
    subject: `You are invited to ${names.exchangeName}`,
    text: [
      intro,
      "",
      "Open this link to join the exchange. It works for the address of this mail only.",
      names.url,
      "",
      "Sign in with the address of this mail to join.",
      "",
      "If you did not expect this mail, you can ignore it.",
    ].join("\n"),
    html: [
      `<p>${escapeHtml(intro)}</p>`,
      `<p><a href="${escapeHtml(names.url)}">Join the exchange</a></p>`,
      "<p>Sign in with the address of this mail to join.</p>",
      "<p>If you did not expect this mail, you can ignore it.</p>",
    ].join(""),
  };
}
