/** One mail that a transport sends. */
export type Mail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

/**
 * The one way the API sends mail. The tests and development use `MemoryMailTransport`, a
 * Vercel preview uses `OutboxMailTransport`, and production uses `GraphMailTransport`
 * (`openMailTransport` picks one). No implementation logs a mail.
 */
export interface MailTransport {
  send(mail: Mail): Promise<void>;
}
