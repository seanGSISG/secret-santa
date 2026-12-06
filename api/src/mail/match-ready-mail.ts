import type { Mail } from "./transport";

/** Escapes a value for HTML text and for an attribute value in double quotes. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * The mail that says a match is ready: the subject, the text part, and the HTML part. It
 * names no person: whoever sees the inbox learns nothing. The body has one link, to the app.
 *
 * @example
 * const mail = { to: email, ...renderMatchReadyMail({ url }) };
 */
export function renderMatchReadyMail(names: { url: string }): Omit<Mail, "to"> {
  return {
    subject: "Your match is ready",
    text: [
      "Your Secret Santa match is ready.",
      "",
      "Open the app to see it when you are alone:",
      names.url,
      "",
      "If you did not expect this mail, you can ignore it.",
    ].join("\n"),
    html: [
      "<p>Your Secret Santa match is ready.</p>",
      `<p><a href="${escapeHtml(names.url)}">Open the app</a> to see it when you are alone.</p>`,
      "<p>If you did not expect this mail, you can ignore it.</p>",
    ].join(""),
  };
}

/**
 * The mail that says the match of a Santa changed after the draw: the subject, the text
 * part, and the HTML part. It names no person, neither the old one nor the new one. The body
 * has one link, to the app, where the Santa opens the box again.
 *
 * @example
 * const mail = { to: email, ...renderMatchChangedMail({ url }) };
 */
export function renderMatchChangedMail(names: { url: string }): Omit<Mail, "to"> {
  return {
    subject: "Your match changed",
    text: [
      "The organizer changed who takes part, and your Secret Santa match changed.",
      "",
      "Open the app to see your new match when you are alone:",
      names.url,
      "",
      "If you did not expect this mail, you can ignore it.",
    ].join("\n"),
    html: [
      "<p>The organizer changed who takes part, and your Secret Santa match changed.</p>",
      `<p><a href="${escapeHtml(names.url)}">Open the app</a> to see your new match when you are alone.</p>`,
      "<p>If you did not expect this mail, you can ignore it.</p>",
    ].join(""),
  };
}
