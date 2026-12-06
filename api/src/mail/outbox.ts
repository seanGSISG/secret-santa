import type { Db } from "../db/client";
import { outbox } from "../db/schema";
import type { Mail, MailTransport } from "./transport";

/**
 * Writes each mail to the `outbox` table instead of delivering it. It is the transport of a
 * Vercel preview: the function keeps no memory between requests, and the browser journey of the
 * CI reads the sign-in and invite links from the database of the preview. `readEnv` refuses it in
 * production everywhere else.
 *
 * @example
 * const mail = new OutboxMailTransport(db);
 * const app = createApp({ db, mail, settings });
 */
export class OutboxMailTransport implements MailTransport {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  async send(mail: Mail): Promise<void> {
    await this.db.insert(outbox).values(mail);
  }
}
