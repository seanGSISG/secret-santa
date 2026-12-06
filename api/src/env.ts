import { emailAddress } from "@secret-santa/shared";
import { ArkErrors, type } from "arktype";

const Env = type({
  PORT: "string.integer = '3001'",
  NODE_ENV: "'development' | 'production' | 'test'",
  // The empty string means "not set". The checks below reject what must be set in production.
  APP_URL: "string = ''",
  BETTER_AUTH_SECRET: "string = ''",
  MAIL_TRANSPORT: "'memory' | 'graph' | 'smtp' | 'outbox' = 'memory'",
  AZURE_EMAIL_TENANT_ID: "string = ''",
  AZURE_EMAIL_CLIENT_ID: "string = ''",
  AZURE_EMAIL_CLIENT_SECRET: "string = ''",
  MAIL_FROM: "string = ''",
  SMTP_HOST: "string = ''",
  SMTP_PORT: type("string.integer.parse").to("1 <= number.integer <= 65535").default("587"),
  SMTP_USER: "string = ''",
  SMTP_PASS: "string = ''",
  // The name of the header that carries the address of the person, or empty (the connection).
  CLIENT_IP_HEADER: "string = ''",
  DB_DRIVER: "'pglite' | 'neon-http' | 'postgres' = 'pglite'",
  DATABASE_URL: "string = ''",
  // A comma-separated list of addresses; each one trimmed, lower-cased and checked.
  ORGANIZER_EMAILS: type("string")
    .pipe((value) => value.split(",").filter((part) => part.trim() !== ""))
    .to(emailAddress.array())
    .default(""),
  // The read-write token of the private Vercel Blob store of the avatar images, or empty (none).
  BLOB_READ_WRITE_TOKEN: "string = ''",
});

/** The settings of the API. No value of this type is ever written to a log. */
export type Env = {
  nodeEnv: "development" | "production" | "test";
  port: number;
  /** The public origin, for example `http://localhost:5173` or `https://santa.example`. */
  appUrl: string;
  /** The secret of the sign-in library. At least 32 characters. Never log it. */
  secret: string;
  /**
   * The name of the header that the deployment sets with the address of the person, or the empty
   * string: the address of the connection is then the key of the rate limits.
   */
  clientIpHeader: string;
  mail: {
    transport: "memory" | "graph" | "smtp" | "outbox";
    azureTenantId: string;
    azureClientId: string;
    azureClientSecret: string;
    from: string;
    smtpHost: string;
    /** 465 means implicit TLS, any other port STARTTLS; see `SmtpMailTransport`. */
    smtpPort: number;
    /** Empty, with `smtpPass` empty too, when the server takes mail without a sign-in. */
    smtpUser: string;
    /** Never log it. */
    smtpPass: string;
  };
  /** The database driver: `pglite` for development and tests, `neon-http` for a serverless platform, `postgres` for a server over TCP. */
  dbDriver: "pglite" | "neon-http" | "postgres";
  /** The address of the database server. Empty for `pglite`. */
  databaseUrl: string;
  /**
   * The invite-only mode (`ORGANIZER_EMAILS`): the lower-case addresses that may create an
   * exchange. When the list is not empty, only these addresses, invited people and members get a
   * sign-in link. Empty: the open mode, where anyone may sign in and create an exchange.
   */
  organizerEmails: string[];
  /**
   * The read-write token of the private Vercel Blob store that holds the avatar images. Empty:
   * the deployment has no avatar storage, and the picker offers the colors only. Never log it.
   */
  blobReadWriteToken: string;
};

/** True when the value is an origin and nothing else: no path, no query, no user information. */
const isOrigin = (value: string): boolean => {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
};

/** True when the origin is this computer: the host is `localhost`, `127.0.0.1`, or `[::1]`. */
const isLoopback = (origin: string): boolean =>
  ["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname);

/**
 * Reads the settings of the API from the environment. `PORT` is 3001 when it is not set;
 * `DB_DRIVER` picks the database driver and `DATABASE_URL` is the address of that server.
 * In production, `MAIL_TRANSPORT=outbox` is allowed only when `APP_URL` is a loopback origin: the
 * browser journey of the CI. It throws when a value is not valid, so that the API does not start
 * with a wrong setting. The message names the setting, never its value.
 *
 * @example
 * const env = readEnv(process.env);
 */
export function readEnv(source: Record<string, string | undefined>): Env {
  const parsed = Env(source);
  if (parsed instanceof ArkErrors) {
    throw new Error(`The environment of the API is not valid.\n${parsed.summary}`);
  }
  const nodeEnv = parsed.NODE_ENV;
  const production = nodeEnv === "production";

  if (parsed.APP_URL === "") {
    if (production) {
      throw new Error(
        "The environment of the API is not valid.\nAPP_URL must be set to the public origin in production.",
      );
    }
    parsed.APP_URL = "http://localhost:5173";
  }
  if (!isOrigin(parsed.APP_URL)) {
    throw new Error(
      "The environment of the API is not valid.\nAPP_URL must be an origin only, for example https://santa.example: no path, no query, no user information, no trailing slash.",
    );
  }
  // Only the transports that deliver mail are allowed in production. The one exception is the
  // browser journey of the CI: the app runs on this computer and keeps its mail in the `outbox`
  // table. A real deployment cannot take it, because its links and its sign-in would then point
  // at the loopback origin and work for nobody.
  const delivers = parsed.MAIL_TRANSPORT === "graph" || parsed.MAIL_TRANSPORT === "smtp";
  const journey = parsed.MAIL_TRANSPORT === "outbox" && isLoopback(parsed.APP_URL);
  if (production && !delivers && !journey) {
    throw new Error(
      "The environment of the API is not valid.\nMAIL_TRANSPORT must be graph or smtp in production (outbox only when APP_URL is a loopback origin, for the browser journey): the other transports deliver no mail and report no error.",
    );
  }
  if (production && parsed.BETTER_AUTH_SECRET.length < 32) {
    throw new Error(
      "The environment of the API is not valid.\nBETTER_AUTH_SECRET must be set to at least 32 characters in production.",
    );
  }
  if (parsed.BETTER_AUTH_SECRET !== "" && /^(.)\1+$/.test(parsed.BETTER_AUTH_SECRET)) {
    throw new Error(
      "The environment of the API is not valid.\nBETTER_AUTH_SECRET is one repeated character; set a real secret.",
    );
  }
  if (!/^[A-Za-z0-9-]*$/.test(parsed.CLIENT_IP_HEADER)) {
    throw new Error(
      "The environment of the API is not valid.\nCLIENT_IP_HEADER must be a header name (letters, digits, hyphens) or empty.",
    );
  }

  if (parsed.MAIL_TRANSPORT === "graph") {
    for (const setting of [
      "AZURE_EMAIL_TENANT_ID",
      "AZURE_EMAIL_CLIENT_ID",
      "AZURE_EMAIL_CLIENT_SECRET",
      "MAIL_FROM",
    ]) {
      if (source[setting] === undefined || source[setting] === "") {
        throw new Error(
          `The environment of the API is not valid.\n${setting} must be set when MAIL_TRANSPORT is graph.`,
        );
      }
    }
  }
  if (parsed.MAIL_TRANSPORT === "smtp") {
    for (const setting of ["SMTP_HOST", "MAIL_FROM"] as const) {
      if (parsed[setting] === "") {
        throw new Error(
          `The environment of the API is not valid.\n${setting} must be set when MAIL_TRANSPORT is smtp.`,
        );
      }
    }
    if ((parsed.SMTP_USER === "") !== (parsed.SMTP_PASS === "")) {
      throw new Error(
        "The environment of the API is not valid.\nSMTP_USER and SMTP_PASS must be set together, or both left empty for a server without sign-in.",
      );
    }
  }

  // A list that names no address is a mistake, not a wish for the open mode.
  if ((source.ORGANIZER_EMAILS ?? "") !== "" && parsed.ORGANIZER_EMAILS.length === 0) {
    throw new Error(
      "The environment of the API is not valid.\nORGANIZER_EMAILS names no email address. Set one or more addresses separated by commas, or leave it empty for an open site.",
    );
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
  if (production) {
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
    nodeEnv,
    port: Number(parsed.PORT),
    appUrl: parsed.APP_URL,
    secret: parsed.BETTER_AUTH_SECRET,
    clientIpHeader: parsed.CLIENT_IP_HEADER,
    mail: {
      transport: parsed.MAIL_TRANSPORT,
      azureTenantId: parsed.AZURE_EMAIL_TENANT_ID,
      azureClientId: parsed.AZURE_EMAIL_CLIENT_ID,
      azureClientSecret: parsed.AZURE_EMAIL_CLIENT_SECRET,
      from: parsed.MAIL_FROM,
      smtpHost: parsed.SMTP_HOST,
      smtpPort: parsed.SMTP_PORT,
      smtpUser: parsed.SMTP_USER,
      smtpPass: parsed.SMTP_PASS,
    },
    dbDriver: parsed.DB_DRIVER,
    databaseUrl: parsed.DATABASE_URL,
    organizerEmails: parsed.ORGANIZER_EMAILS,
    blobReadWriteToken: parsed.BLOB_READ_WRITE_TOKEN,
  };
}
