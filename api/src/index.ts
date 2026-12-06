import { existsSync } from "node:fs";
import { createApp } from "./app";
import { openDatabase } from "./db/client";
import { readEnv } from "./env";
import { afterResponseSettled } from "./http/after-response";
import { createMailTransport } from "./mail/from-env";
import { staticRoutes } from "./static";

async function main(): Promise<void> {
  const env = readEnv(process.env);
  const database = await openDatabase();
  const mail = createMailTransport(env, database.db);
  const app = createApp({ db: database.db, mail, settings: env });
  // The image of the deployment holds the built web app next to the API, and one server serves
  // both. In development the web app has its own server, so the folder is not there.
  if (existsSync(new URL("../../web/dist", import.meta.url))) {
    app.route("/", staticRoutes());
  }

  // Bun gives Hono an empty request environment, so the address of the connection is passed in
  // here; the limiter reads it (or the trusted header of the deployment).
  const server = Bun.serve({
    fetch: (request, server) =>
      app.fetch(request, { remoteAddress: server.requestIP(request)?.address }),
    port: env.port,
  });
  console.log(`The API listens on http://localhost:${env.port}`);

  // Ctrl-C and `docker stop` stop the server. A restart of `bun --watch` does the same with SIGTERM.
  // The work after the answers (the mails of new notes) ends first, for at most 10 seconds; then
  // the database writes its data before the process ends.
  const stop = async () => {
    server.stop(true);
    await Promise.race([afterResponseSettled(), Bun.sleep(10_000)]);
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
