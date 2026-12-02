import { createApp } from "./app";
import { openDatabase } from "./db/client";
import { readEnv } from "./env";
import { GraphMailTransport } from "./mail/graph";
import { MemoryMailTransport } from "./mail/memory";

/**
 * The entry of the API on the Vercel function runtime (the service `api` of `vercel.json`). It
 * builds the same app as `src/index.ts`, but exports the web-standard `fetch` handler that the
 * runtime calls. There is no `Bun.serve`, no signal handler (the platform ends the instance), and
 * no static routes (the `web` service serves the pages). The database is the one of `DB_DRIVER`
 * (`neon-http` on Vercel), which runs no migrations: the CI job owns them.
 */

const env = readEnv(process.env);
const database = await openDatabase();
const mail =
  env.mail.transport === "graph"
    ? new GraphMailTransport({
        tenantId: env.mail.azureTenantId,
        clientId: env.mail.azureClientId,
        clientSecret: env.mail.azureClientSecret,
        from: env.mail.from,
      })
    : new MemoryMailTransport(env.nodeEnv === "development");
const app = createApp({ db: database.db, mail, settings: env });

export default {
  // The empty env object matters: `app.fetch(request)` without one leaves `c.env` undefined in
  // the routes (Hono passes no default on this path). The address of the connection is unknown
  // here anyway; the rate limits read the header that CLIENT_IP_HEADER names.
  fetch: (request: Request) => app.fetch(request, {}),
};
