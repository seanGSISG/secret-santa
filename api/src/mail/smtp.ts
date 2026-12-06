import { type } from "arktype";
import { createTransport, type SMTPSentMessageInfo, type Transporter } from "nodemailer";
import type { Mail, MailTransport } from "./transport";

/** The settings of the SMTP server that sends the mail. No value is ever logged. */
export type SmtpSettings = {
  host: string;
  port: number;
  /** Empty when the server takes mail without a sign-in (a relay on the local network). */
  user: string;
  pass: string;
  from: string;
};

// The fields of a nodemailer error that carry no secret: a code such as `EAUTH` and the SMTP
// reply code. The message of the server is left out: it can quote what the API sent.
const SmtpFailure = type({ "code?": "string", "responseCode?": "number" });

/**
 * Sends mail through an SMTP server with nodemailer: Gmail with an app password, or any
 * provider. Every mail travels over TLS, because the sign-in link in it is a credential:
 * port 465 uses TLS from the first byte (implicit TLS); any other port (587, 25, 2525) uses
 * STARTTLS, and the transport refuses to sign in or send when the server does not offer it.
 * The certificate of the server is always checked. Each step, the DNS lookup included, waits
 * at most `timeoutMs` (10 seconds by default). Every mail opens one connection, so nothing stays open between
 * requests. The transport sends the text and the HTML part.
 *
 * @example
 * const mail = new SmtpMailTransport({ host: "smtp.gmail.com", port: 587, user, pass, from: user });
 */
export class SmtpMailTransport implements MailTransport {
  private readonly from: string;
  private readonly transporter: Transporter<SMTPSentMessageInfo>;

  constructor(settings: SmtpSettings, options: { timeoutMs?: number } = {}) {
    const timeoutMs = options.timeoutMs ?? 10_000;
    this.from = settings.from;
    this.transporter = createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.port === 465,
      requireTLS: settings.port !== 465,
      // Explicit, so that NODE_TLS_REJECT_UNAUTHORIZED=0 cannot turn the check off for mail.
      tls: { rejectUnauthorized: true },
      auth: settings.user === "" ? undefined : { user: settings.user, pass: settings.pass },
      dnsTimeout: timeoutMs,
      connectionTimeout: timeoutMs,
      greetingTimeout: timeoutMs,
      socketTimeout: timeoutMs,
      logger: false,
      debug: false,
    });
  }

  async send(mail: Mail): Promise<void> {
    try {
      await this.transporter.sendMail({
        from: this.from,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
      });
    } catch (error) {
      // A new error with the safe fields only, so that no log can hold the password. The code
      // and the status stay on it for the log of a mail that goes after the answer.
      const failure = SmtpFailure(error);
      const safe =
        failure instanceof type.errors
          ? {}
          : { code: failure.code, responseCode: failure.responseCode };
      const detail = [safe.code, safe.responseCode].filter((part) => part !== undefined).join(", ");
      throw Object.assign(
        new Error(`The SMTP server did not accept the mail${detail === "" ? "" : ` (${detail})`}.`),
        safe,
      );
    }
  }
}
