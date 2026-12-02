import type { Mail, MailTransport } from "./transport";

/**
 * Keeps every mail in `outbox`, so that a test can read what the API sent. It is the
 * transport outside production. It prints each mail only when `print` is true, which the
 * server sets in development, so that `just dev` shows the sign-in link. It prints nothing
 * in tests and in production.
 *
 * @example
 * const mail = new MemoryMailTransport(false);
 * const app = createApp({ db, mail, settings });
 * // after a request:
 * expect(mail.outbox[0]?.subject).toBe("Sign in to Secret Santa");
 */
export class MemoryMailTransport implements MailTransport {
  readonly outbox: Mail[] = [];
  private readonly print: boolean;

  constructor(print: boolean) {
    this.print = print;
  }

  async send(mail: Mail): Promise<void> {
    this.outbox.push(mail);
    if (this.print) {
      console.log(`--- mail to ${mail.to} ---\nSubject: ${mail.subject}\n${mail.text}\n---`);
    }
  }
}
