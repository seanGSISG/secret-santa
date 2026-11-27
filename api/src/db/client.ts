import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "./schema";

/** What the routes receive. It names only what every PostgreSQL driver of Drizzle has. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

/** An open database. Call `close` when the process ends, so that the data on disk is complete. */
export type Database = {
  db: Db;
  close: () => Promise<void>;
};

type OpenOptions = {
  /** `true`: a database in memory, for tests. The default is the data directory on disk, for `just dev`. */
  memory?: boolean;
};

// Paths are relative to this file, so that they do not depend on the working directory.
const migrationsFolder = fileURLToPath(new URL("../../drizzle/", import.meta.url));
const dataDirectory = fileURLToPath(new URL("../../../data/pglite/", import.meta.url));

/**
 * Opens the local PostgreSQL and applies the migrations that are missing.
 * This is the only module that knows the database driver. The production database is reached over
 * HTTP; ticket 04 adds that driver here.
 *
 * @example
 * const database = await openDatabase({ memory: true });
 * const rows = await database.db.select().from(exchanges);
 * await database.close();
 */
export async function openDatabase(options: OpenOptions = {}): Promise<Database> {
  // PGlite makes its own directory, but not the directories above it.
  if (!options.memory) await mkdir(dataDirectory, { recursive: true });
  const client = new PGlite(options.memory ? undefined : dataDirectory);
  const pglite = drizzle({ client, schema });
  await migrate(pglite, { migrationsFolder });
  return { db: pglite, close: () => client.close() };
}
