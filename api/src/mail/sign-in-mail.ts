import { type Locale, messagesOf } from "../i18n";
import { renderMail } from "./layout";
import type { Mail } from "./transport";

/**
 * The sign-in mail: the subject, the text part, and the HTML part. The mail contains one
 * link, no password, and no name of a person. It is in the language of the request that asked
 * for it.
 *
 * @example
 * const mail = { to: email, ...renderSignInMail({ appUrl, url, locale: "en" }) };
 */
export function renderSignInMail(link: {
  appUrl: string;
  url: string;
  locale?: Locale;
}): Omit<Mail, "to"> {
  const locale = link.locale ?? "en";
  const text = messagesOf(locale).mail.signIn;
  return renderMail(
    link.appUrl,
    {
      subject: text.subject,
      preview: text.expiry,
      picture: "box",
      title: text.subject,
      body: text.expiry,
      button: { label: text.button, url: link.url },
      note: text.ignore,
      text: [text.textOpen, text.textExpiry, "", link.url, "", text.ignore],
    },
    locale,
  );
}
