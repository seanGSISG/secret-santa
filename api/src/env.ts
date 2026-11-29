import { ArkErrors, type } from "arktype";

const Env = type({
  PORT: "string.integer = '3001'",
  DB_DRIVER: "'pglite' | 'neon-http' | 'postgres' = 'pglite'",
  DATABASE_URL: "string = ''",
});

/** The settings of the API: `port` is the port of the server. */
export type Env = {
  port: number;
  dbDriver: "pglite" | "neon-http" | "postgres";
  databaseUrl: string;
};

/**
 * Reads the settings of the API from the environment. `PORT` is 3001 when it is not set.
 * `DB_DRIVER` picks the database driver (`pglite` for development and tests, `neon-http` for a
 * serverless platform, `postgres` for a PostgreSQL server over TCP). `DATABASE_URL` is the address
 * of that server; it is empty for `pglite`.
 * It throws when a value is not valid, so that the API does not start with a wrong setting.
 *
 * @example
 * const env = readEnv(process.env);
 */
export function readEnv(source: Record<string, string | undefined>): Env {
  const parsed = Env(source);
  if (parsed instanceof ArkErrors) {
    throw new Error(`The environment of the API is not valid.\n${parsed.summary}`);
  }

  // A `DATABASE_URL` without a driver is a setting that lost its second half.
  if (parsed.DATABASE_URL !== "" && source.DB_DRIVER === undefined) {
    throw new Error(
      "DATABASE_URL is set, but DB_DRIVER is not. Set DB_DRIVER to 'neon-http' or 'postgres'.",
    );
  }
  if (
    parsed.DATABASE_URL !== "" &&
    !parsed.DATABASE_URL.startsWith("postgres://") &&
    !parsed.DATABASE_URL.startsWith("postgresql://")
  ) {
    throw new Error("DATABASE_URL must start with postgres:// or postgresql://.");
  }
  if (source.NODE_ENV === "production") {
    if (parsed.DB_DRIVER === "pglite") {
      throw new Error(
        "DB_DRIVER is 'pglite' in production. Set DB_DRIVER to 'neon-http' or 'postgres'.",
      );
    }
    if (parsed.DATABASE_URL === "") {
      throw new Error(
        "DATABASE_URL is empty in production. Set it to the address of the database.",
      );
    }
  }

  return {
    port: Number(parsed.PORT),
    dbDriver: parsed.DB_DRIVER,
    databaseUrl: parsed.DATABASE_URL,
  };
}
