import type { Db } from "../db/client";
import type { Env } from "../env";
import { GraphMailTransport } from "./graph";
import { MemoryMailTransport } from "./memory";
import { OutboxMailTransport } from "./outbox";
import { SmtpMailTransport } from "./smtp";
import type { MailTransport } from "./transport";

/**
 * The mail transport that `MAIL_TRANSPORT` names, built from the settings of `readEnv`. Both
 * entries of the API (`index.ts` for Bun, `vercel.ts` for Vercel) use it. The memory transport
 * prints each mail in development only; the outbox transport (the browser journey) writes to `db`.
 */
export function createMailTransport(env: Env, db: Db): MailTransport {
  const { mail } = env;
  switch (mail.transport) {
    case "graph":
      return new GraphMailTransport({
        tenantId: mail.azureTenantId,
        clientId: mail.azureClientId,
        clientSecret: mail.azureClientSecret,
        from: mail.from,
      });
    case "smtp":
      return new SmtpMailTransport({
        host: mail.smtpHost,
        port: mail.smtpPort,
        user: mail.smtpUser,
        pass: mail.smtpPass,
        from: mail.from,
      });
    case "outbox":
      return new OutboxMailTransport(db);
    case "memory":
      return new MemoryMailTransport(env.nodeEnv === "development");
  }
}
