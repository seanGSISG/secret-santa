import { createApp } from "./app";
import { openDatabase } from "./db/client";
import { readEnv } from "./env";
import { GraphMailTransport } from "./mail/graph";
import { MemoryMailTransport } from "./mail/memory";

async function main(): Promise<void> {
  const env = readEnv(process.env);
  // The migration runs when the server starts. A new deployment then always has the current schema.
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

  // Bun gives Hono an empty request environment, so the address of the connection is passed in
  // here; the limiter reads it (or the trusted header of the deployment).
  const server = Bun.serve({
    fetch: (request, server) =>
      app.fetch(request, { remoteAddress: server.requestIP(request)?.address }),
    port: env.port,
  });
  console.log(`The API listens on http://localhost:${env.port}`);

  // Ctrl-C and `docker stop` stop the server. A restart of `bun --watch` does the same with SIGTERM.
  // The database writes its data before the process ends.
  const stop = async () => {
    server.stop(true);
    await database.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

// A failed start ends the process with code 1. `bun --watch` would else wait for a change of a
// file, and `just dev` would not show that the API is down.
main().catch((error: unknown) => {
  console.error("The API did not start.", error);
  process.exit(1);
});
