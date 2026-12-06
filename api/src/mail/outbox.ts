import type { Db } from "../db/client";
import { outbox } from "../db/schema";
import type { Mail, MailTransport } from "./transport";

/**
 * Writes each mail to the `outbox` table instead of delivering it. It is the transport of the
 * browser journey: the journey reads the sign-in and invite links from the database of the app.
 * In production `readEnv` takes it only when `APP_URL` is a loopback origin.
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
