import { IGNORE_NOTE, renderMail } from "./layout";
import type { Mail } from "./transport";

/**
 * The mail that says a match is ready: the subject, the text part, and the HTML part. It
 * names no person: whoever sees the inbox learns nothing. The body has one link, to the app.
 *
 * @example
 * const mail = { to: email, ...renderMatchReadyMail({ appUrl }) };
 */
export function renderMatchReadyMail(app: { appUrl: string }): Omit<Mail, "to"> {
  const url = `${app.appUrl}/`;
  return renderMail(app.appUrl, {
    subject: "Your match is ready",
    preview: "Open the app to see it when you are alone.",
    picture: "glow",
    title: "Your match is ready",
    body: "Open the app to see it when you are alone.",
    button: { label: "Open the app", url },
    note: IGNORE_NOTE,
    text: [
      "Your Secret Santa match is ready.",
      "",
      "Open the app to see it when you are alone:",
      url,
      "",
      IGNORE_NOTE,
    ],
  });
}

/**
 * The mail that says the match of a Santa changed after the draw: the subject, the text
 * part, and the HTML part. It names no person, neither the old one nor the new one. The body
 * has one link, to the app, where the Santa opens the box again.
 *
 * @example
 * const mail = { to: email, ...renderMatchChangedMail({ appUrl }) };
 */
export function renderMatchChangedMail(app: { appUrl: string }): Omit<Mail, "to"> {
  const url = `${app.appUrl}/`;
  return renderMail(app.appUrl, {
    subject: "Your match changed",
    preview: "Open the app to see your new match when you are alone.",
    picture: "glow",
    title: "Your match changed",
    body: "The organizer changed who takes part, and your Secret Santa match changed. Open the app to see your new match when you are alone.",
    button: { label: "Open the app", url },
    note: IGNORE_NOTE,
    text: [
      "The organizer changed who takes part, and your Secret Santa match changed.",
      "",
      "Open the app to see your new match when you are alone:",
      url,
      "",
      IGNORE_NOTE,
    ],
  });
}
