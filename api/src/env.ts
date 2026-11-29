import { ArkErrors, type } from "arktype";

const Env = type({
  PORT: "string.integer = '3001'",
  NODE_ENV: "'development' | 'production' | 'test' = 'development'",
  // The empty string means "not set". The checks below fill the defaults and reject what
  // must be set in production.
  APP_URL: "string = ''",
  BETTER_AUTH_SECRET: "string = ''",
  MAIL_TRANSPORT: "'memory' | 'graph' = 'memory'",
  AZURE_EMAIL_TENANT_ID: "string = ''",
  AZURE_EMAIL_CLIENT_ID: "string = ''",
  AZURE_EMAIL_CLIENT_SECRET: "string = ''",
  MAIL_FROM: "string = ''",
});

/** The settings of the API. No value of this type is ever written to a log. */
export type Env = {
  nodeEnv: "development" | "production" | "test";
  port: number;
  /** The public origin, for example `http://localhost:5173` or `https://santa.example`. */
  appUrl: string;
  /** The secret of the sign-in library. At least 32 characters. Never log it. */
  secret: string;
  mail: {
    transport: "memory" | "graph";
    azureTenantId: string;
    azureClientId: string;
    azureClientSecret: string;
    from: string;
  };
};

/**
 * Reads the settings of the API from the environment. It throws when a value is not valid,
 * so that the API does not start with a wrong setting. The message names the setting, never
 * its value.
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

  if (production && parsed.BETTER_AUTH_SECRET.length < 32) {
    throw new Error(
      "The environment of the API is not valid.\nBETTER_AUTH_SECRET must be set to at least 32 characters in production.",
    );
  }
  if (parsed.APP_URL === "") {
    if (production) {
      throw new Error(
        "The environment of the API is not valid.\nAPP_URL must be set to the public origin in production.",
      );
    }
    parsed.APP_URL = "http://localhost:5173";
  }
  if (!/^http:\/\//.test(parsed.APP_URL) && !/^https:\/\//.test(parsed.APP_URL)) {
    throw new Error(
      "The environment of the API is not valid.\nAPP_URL must start with http:// or https://.",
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

  return {
    nodeEnv,
    port: Number(parsed.PORT),
    // A trailing slash would make a second origin ("https://santa.example/" is not
    // "https://santa.example"), and the link and the cookie check the origin exactly.
    appUrl: parsed.APP_URL.replace(/\/+$/, ""),
    secret: parsed.BETTER_AUTH_SECRET,
    mail: {
      transport: parsed.MAIL_TRANSPORT,
      azureTenantId: parsed.AZURE_EMAIL_TENANT_ID,
      azureClientId: parsed.AZURE_EMAIL_CLIENT_ID,
      azureClientSecret: parsed.AZURE_EMAIL_CLIENT_SECRET,
      from: parsed.MAIL_FROM,
    },
  };
}
