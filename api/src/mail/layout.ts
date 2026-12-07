import { type Locale, messagesOf } from "../i18n";
import type { Mail } from "./transport";

const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',Times,serif";

type Picture = { file: string; height: number };

/**
 * The pictures of the mails: the PNG files of `web/public/mail`, which the web app serves at
 * `APP_URL/mail/...`. Each is 1200 px wide and is shown 600 px wide. The name of a file contains
 * the first 8 hex digits of its SHA-256, so a cache keeps it forever: a changed picture is a new
 * file with a new name. Keep the old file: the mails that are in an inbox already still load
 * it. `layout.test.ts` checks each name, each hash, and each size. The text of each picture is
 * in the catalog of the language (`mail.pictures`).
 */
export const PICTURES = {
  /** The large picture of the invite. */
  scene: {
    file: "scene.9f2bf287.png",
    height: 272,
  },
  /** The shut box. */
  box: {
    file: "band.747dfb9d.png",
    height: 168,
  },
  /** The box with the lid open a little: something is ready to see. */
  glow: {
    file: "band-glow.6494785a.png",
    height: 168,
  },
} satisfies Record<string, Picture>;

/**
 * What one mail says. Each value is plain text: the layout escapes it. A mail names no person
 * that a Santa buys for (the secrecy rule), so no field is for one.
 */
export type MailContent = {
  subject: string;
  /** The hidden line that a mail program shows after the subject in its list. */
  preview: string;
  /** `scene` makes the mail the large one (the invite): its title is gold. */
  picture: keyof typeof PICTURES;
  /** A short line above the title. */
  lead?: string;
  title: string;
  /** Short facts under the title, each in its own pill. */
  details?: readonly { label: string; value: string }[];
  /** One paragraph under the title. */
  body?: string;
  button: { label: string; url: string };
  /** The small print under the button. */
  note: string;
  /** The lines of the plain-text part, for a mail program that shows no HTML. */
  text: readonly string[];
};

/**
 * The one layout of every mail of the app: a dark card with a picture, a title, one button, and
 * small print. It returns the subject, the plain-text part, and the HTML part. The HTML is made
 * of tables and inline styles, so that Gmail, Outlook, Apple Mail, and phones draw it; it reads
 * in full when a mail program blocks the pictures. It has no tracking picture and no tracked link.
 *
 * `appUrl` is the public origin of the app (`APP_URL`): the pictures load from it. `locale` is
 * the language of the mail: the `lang` of the page and the texts of the pictures.
 *
 * @example
 * // A new mail is one function that fills a `MailContent` with texts of the catalog:
 * const mail = messagesOf(locale).mail;
 * const html = renderMail(appUrl, {
 *   subject: mail.matchReady.title,
 *   preview: mail.matchReady.body,
 *   picture: "glow",
 *   title: mail.matchReady.title,
 *   body: mail.matchReady.body,
 *   button: { label: mail.matchReady.button, url: `${appUrl}/` },
 *   note: mail.ignore,
 *   text: [mail.matchReady.textLead, "", `${appUrl}/`, "", mail.ignore],
 * }, locale);
 * await transport.send({ to: email, ...html });
 */
export function renderMail(
  appUrl: string,
  content: MailContent,
  locale: Locale = "en",
): Omit<Mail, "to"> {
  return {
    subject: content.subject,
    text: content.text.join("\n"),
    html: page(content, locale, column(card(appUrl, content, locale))),
  };
}

/** Escapes a value for HTML text and for an attribute value in double quotes. */
function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** The document around the card: the head, the hidden preview line, and the body. */
function page(content: MailContent, locale: Locale, body: string): string {
  return `<!DOCTYPE html>
<html lang="${locale}" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(content.subject)}</title>
<!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
<style>
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  body { margin: 0; padding: 0; }
  a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }
  @media (max-width: 480px) {
    .pad { padding-left: 22px !important; padding-right: 22px !important; }
    .title { font-size: 28px !important; line-height: 34px !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;word-spacing:normal;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:transparent;">${escapeHtml(content.preview)}</div>
${body}
</body>
</html>
`;
}

/** The table that centres a 600 px column. Outlook on Windows gets a table of a fixed width. */
function column(inner: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center" style="padding:24px 12px 32px;">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
${inner}
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>`;
}

/**
 * The card: the picture, then the words and the button. The card is dark in the light and in the
 * dark mode of a mail program, like the app. The colours are also in `bgcolor`, for a mail
 * program that drops a style.
 */
function card(appUrl: string, content: MailContent, locale: Locale): string {
  const picture = PICTURES[content.picture];
  const large = content.picture === "scene";
  const details = content.details ?? [];
  const text = `font-family:${SANS};font-size:16px;line-height:24px;color:#d5dbd5;`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#0b1512" style="max-width:600px;margin:0 auto;background-color:#0b1512;border-radius:20px;">
<tr><td align="center" bgcolor="#0b2a36" style="padding:0;background-color:#0b2a36;border-radius:20px 20px 0 0;"><img src="${escapeHtml(`${appUrl}/mail/${picture.file}`)}" width="600" height="${picture.height}" alt="${escapeHtml(messagesOf(locale).mail.pictures[content.picture])}" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;border-radius:20px 20px 0 0;font-family:${SANS};font-size:14px;line-height:20px;color:#a9b8b0;"></td></tr>
<tr><td class="pad" align="center" style="padding:${large ? 22 : 24}px 32px 30px;">
${content.lead === undefined ? "" : `<p style="margin:0 0 4px;${text}">${escapeHtml(content.lead)}</p>\n`}<h1 class="title" style="margin:0 0 ${details.length > 0 ? 18 : 10}px;font-family:${SERIF};font-size:34px;line-height:40px;font-weight:normal;color:${large ? "#e7b65a" : "#f3f6f1"};">${escapeHtml(content.title)}</h1>
${details.length > 0 ? `<p style="margin:0 0 16px;font-family:${SANS};font-size:15px;line-height:22px;">${details.map(pill).join("")}</p>\n` : ""}${content.body === undefined ? "" : `<p style="margin:0 0 24px;${text}">${escapeHtml(content.body)}</p>\n`}${button(content.button)}
<p style="margin:26px 0 0;font-family:${SANS};font-size:13px;line-height:19px;color:#93a199;">${escapeHtml(content.note)}</p>
<p style="margin:16px 0 0;font-family:${SERIF};font-size:15px;line-height:20px;font-style:italic;color:#c9a04e;">Secret Santa</p>
</td></tr>
</table>`;
}

/** One fact in a pill: a quiet label and a bold value. */
function pill(detail: { label: string; value: string }): string {
  return `<span style="display:inline-block;margin:0 3px 8px;padding:7px 15px;border:1px solid #2c4d48;border-radius:19px;background-color:#102a27;font-family:${SANS};font-size:15px;line-height:22px;color:#f3f6f1;white-space:nowrap;"><span style="color:#a9b8b0;">${escapeHtml(detail.label)}</span>&nbsp; <strong style="font-weight:bold;">${escapeHtml(detail.value)}</strong></span>`;
}

/**
 * The gold button. Outlook on Windows draws the VML shape, which needs a width: the width is an
 * estimate from the length of the label. Each other mail program draws the link.
 */
function button(link: { label: string; url: string }): string {
  const width = Math.round(link.label.length * 10.4 + 76);
  const url = escapeHtml(link.url);
  const label = escapeHtml(link.label);
  return (
    `<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:52px;v-text-anchor:middle;width:${width}px;" arcsize="50%" stroke="f" fillcolor="#e9b949"><w:anchorlock/><center style="color:#251e0c;font-family:Arial,sans-serif;font-size:17px;font-weight:bold;">${label}</center></v:roundrect><![endif]-->` +
    `<!--[if !mso]><!-- --><a href="${url}" target="_blank" style="display:inline-block;padding:15px 36px;border-radius:26px;background-color:#e9b949;font-family:${SANS};font-size:17px;line-height:22px;font-weight:bold;color:#251e0c;text-decoration:none;box-shadow:0 10px 26px -10px rgba(233,185,73,.7);">${label}</a><!--<![endif]-->`
  );
}
