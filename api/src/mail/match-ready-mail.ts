import { type Locale, messagesOf } from "../i18n";
import { renderMail } from "./layout";
import type { Mail } from "./transport";

/**
 * The mail that says a match is ready: the subject, the text part, and the HTML part. It
 * names no person: whoever sees the inbox learns nothing. The body has one link, to the app.
 *
 * @example
 * const mail = { to: email, ...renderMatchReadyMail({ appUrl, locale: "en" }) };
 */
export function renderMatchReadyMail(app: { appUrl: string; locale?: Locale }): Omit<Mail, "to"> {
  const locale = app.locale ?? "en";
  const mail = messagesOf(locale).mail;
  const text = mail.matchReady;
  const url = `${app.appUrl}/`;
  return renderMail(
    app.appUrl,
    {
      subject: text.title,
      preview: text.body,
      picture: "glow",
      title: text.title,
      body: text.body,
      button: { label: text.button, url },
      note: mail.ignore,
      text: [text.textLead, "", text.textOpen, url, "", mail.ignore],
    },
    locale,
  );
}

/**
 * The mail that says the match of a Santa changed after the draw: the subject, the text
 * part, and the HTML part. It names no person, neither the old one nor the new one. The body
 * has one link, to the app, where the Santa opens the box again.
 *
 * @example
 * const mail = { to: email, ...renderMatchChangedMail({ appUrl, locale: "en" }) };
 */
export function renderMatchChangedMail(app: { appUrl: string; locale?: Locale }): Omit<Mail, "to"> {
  const locale = app.locale ?? "en";
  const mail = messagesOf(locale).mail;
  const text = mail.matchChanged;
  const url = `${app.appUrl}/`;
  return renderMail(
    app.appUrl,
    {
      subject: text.title,
      preview: text.preview,
      picture: "glow",
      title: text.title,
      body: text.body,
      button: { label: text.button, url },
      note: mail.ignore,
      text: [text.textLead, "", text.textOpen, url, "", mail.ignore],
    },
    locale,
  );
}
