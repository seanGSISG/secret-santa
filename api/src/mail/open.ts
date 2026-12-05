import type { Db } from "../db/client";
import type { Env } from "../env";
import { GraphMailTransport } from "./graph";
import { MemoryMailTransport } from "./memory";
import { OutboxMailTransport } from "./outbox";
import type { MailTransport } from "./transport";

/**
 * The transport that `MAIL_TRANSPORT` names: Microsoft Graph in production, the `outbox` table
 * on a Vercel preview, and memory in development (it prints each mail there) and in tests. Both
 * entries of the API (`index.ts` and `vercel.ts`) call it.
 *
 * @example
 * const mail = openMailTransport(env, database.db);
 */
export function openMailTransport(env: Env, db: Db): MailTransport {
  switch (env.mail.transport) {
    case "graph":
      return new GraphMailTransport({
        tenantId: env.mail.azureTenantId,
        clientId: env.mail.azureClientId,
        clientSecret: env.mail.azureClientSecret,
        from: env.mail.from,
      });
    case "outbox":
      return new OutboxMailTransport(db);
    case "memory":
      return new MemoryMailTransport(env.nodeEnv === "development");
  }
}
