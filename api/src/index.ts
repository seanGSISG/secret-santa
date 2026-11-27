import { createApp } from "./app";
import { openDatabase } from "./db/client";
import { env } from "./env";

// The migration runs when the server starts. A new deployment then always has the current schema.
const database = await openDatabase();
const app = createApp({ db: database.db });

Bun.serve({ fetch: app.fetch, port: env.port });
console.log(`The API listens on http://localhost:${env.port}`);
