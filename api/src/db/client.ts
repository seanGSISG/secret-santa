import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { neon } from "@neondatabase/serverless";
import { drizzle as drizzleNeonHttp } from "drizzle-orm/neon-http";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { readEnv } from "../env";
import * as schema from "./schema";

/**
 * What the routes receive. It names only what every PostgreSQL driver of Drizzle has, without
 * `transaction`: a unit of work is one SQL statement (build rule), and the HTTP driver of Neon
 * supports no interactive transaction.
 */
export type Db = Omit<PgDatabase<PgQueryResultHKT, typeof schema>, "transaction">;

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
 * Opens the database that `DB_DRIVER` names and applies the migrations that are missing
 * (`neon-http` alone runs none: a job of the CI applies them on deploy). This is the only module
 * that knows the database driver.
 *
 * @example
 * const database = await openDatabase({ memory: true });
 * const rows = await database.db.select().from(exchanges);
 * await database.close();
 */
export async function openDatabase(options: OpenOptions = {}): Promise<Database> {
  const env = readEnv(process.env);
  switch (env.dbDriver) {
    case "neon-http":
      return openNeonHttp(env.databaseUrl);
    case "postgres":
      return openPostgres(env.databaseUrl, options);
    default:
      return openPglite(options);
  }
}

/**
 * The rows that a raw statement (`db.execute`) answers. The drivers differ: the TCP driver
 * answers the rows themselves, PGlite and Neon answer an object with `rows`.
 *
 * @example
 * const saved = rowsOf(await db.execute(sql`update ... returning id`)).length > 0;
 */
export function rowsOf(result: unknown): unknown[] {
  if (Array.isArray(result)) return result;
  if (typeof result === "object" && result !== null && "rows" in result) {
    if (Array.isArray(result.rows)) return result.rows;
  }
  throw new Error("The database driver answered a raw statement in an unknown shape.");
}

/** PGlite: PostgreSQL inside the process. The default for development and for the tests. */
async function openPglite(options: OpenOptions): Promise<Database> {
  // PGlite makes its own directory, but not the directories above it.
  if (!options.memory) await mkdir(dataDirectory, { recursive: true });
  const client = new PGlite(options.memory ? undefined : dataDirectory);
  const db = drizzlePglite({ client, schema });
  await migratePglite(db, { migrationsFolder });
  return { db, close: () => client.close() };
}

/**
 * Neon over HTTPS: one fetch per query, no open connection, no timer, so the service can sleep.
 * The connection string is the one of Neon with `-pooler` in the host (see `docs/runbook.md`).
 */
function openNeonHttp(url: string): Database {
  // `cache: "no-store"`: the answer of a query must never come from a cache.
  const client = neon(url, { fetchOptions: { cache: "no-store" } });
  const db = drizzleNeonHttp({ client, schema });
  return {
    db,
    // There is no connection to close.
    close: async () => {},
  };
}

/** A PostgreSQL server over TCP: the home install with Docker Compose, and the tests in CI. */
async function openPostgres(url: string, options: OpenOptions): Promise<Database> {
  if (options.memory) return openPostgresTestDatabase(url);
  // One connection is enough for the API. The idle timeout returns it to the server.
  const client = postgres(url, { max: 1, idle_timeout: 20, connect_timeout: 10 });
  const db = drizzlePostgres({ client, schema });
  // The server keeps its schema between starts. The migrations run on each start in production,
  // so that a new deployment always has the current schema.
  if (process.env.NODE_ENV === "production") {
    await migratePostgres(db, { migrationsFolder });
  }
  return { db, close: () => client.end({ timeout: 5 }) };
}

/**
 * A temporary database on the server, for one test file: `CREATE DATABASE` with a random name,
 * the migrations, and `DROP DATABASE` in `close`. Each test file then sees an empty database,
 * also when the suite runs against a real server with `DB_DRIVER=postgres`.
 */
async function openPostgresTestDatabase(url: string): Promise<Database> {
  const name = `secret_santa_test_${randomBytes(6).toString("hex")}`;
  await runOnPostgresDatabase(withDatabase(url, "postgres"), `create database "${name}"`);
  const client = postgres(withDatabase(url, name), {
    max: 1,
    idle_timeout: 20,
    connect_timeout: 10,
  });
  const db = drizzlePostgres({ client, schema });
  await migratePostgres(db, { migrationsFolder });
  return {
    db,
    close: async () => {
      await client.end({ timeout: 5 });
      await runOnPostgresDatabase(
        withDatabase(url, "postgres"),
        `drop database if exists "${name}"`,
      );
    },
  };
}

/** Runs one statement that cannot run inside a transaction, such as `CREATE DATABASE`. */
async function runOnPostgresDatabase(url: string, statement: string): Promise<void> {
  const client = postgres(url, { max: 1 });
  try {
    await client.unsafe(statement);
  } finally {
    await client.end();
  }
}

/** The same address with another database in the path. The name has only safe characters. */
function withDatabase(url: string, name: string): string {
  const address = new URL(url);
  address.pathname = `/${name}`;
  return address.toString();
}
