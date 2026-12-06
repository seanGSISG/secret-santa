import { describe, expect, it } from "vitest";
import { readEnv } from "./env";

const validSource = {
  NODE_ENV: "development",
  PORT: "3001",
  APP_URL: "http://localhost:5173",
  BETTER_AUTH_SECRET: "a-secret-that-nobody-can-guess-32",
  MAIL_TRANSPORT: "memory",
  CLIENT_IP_HEADER: "",
};

/** Production with the mail settings in place, so that a test can break one other setting. */
const validProductionSource = {
  ...validSource,
  NODE_ENV: "production",
  APP_URL: "https://santa.example",
  MAIL_TRANSPORT: "graph",
  AZURE_EMAIL_TENANT_ID: "tenant",
  AZURE_EMAIL_CLIENT_ID: "client",
  AZURE_EMAIL_CLIENT_SECRET: "secret-of-the-tenant",
  MAIL_FROM: "santa@family.example",
};

describe("the settings of the API", () => {
  it("reads the valid values", () => {
    expect(readEnv(validSource)).toEqual({
      nodeEnv: "development",
      port: 3001,
      appUrl: "http://localhost:5173",
      secret: "a-secret-that-nobody-can-guess-32",
      clientIpHeader: "",
      mail: {
        transport: "memory",
        azureTenantId: "",
        azureClientId: "",
        azureClientSecret: "",
        from: "",
        smtpHost: "",
        smtpPort: 587,
        smtpUser: "",
        smtpPass: "",
      },
      dbDriver: "pglite",
      databaseUrl: "",
      organizerEmails: [],
    });
    expect(readEnv({ ...validSource, PORT: "4000" }).port).toBe(4000);
    expect(
      readEnv({ ...validSource, CLIENT_IP_HEADER: "x-vercel-forwarded-for" }).clientIpHeader,
    ).toBe("x-vercel-forwarded-for");
  });

  it("uses the local origin outside production when APP_URL is not set", () => {
    const { appUrl, ...rest } = readEnv({ NODE_ENV: "development" });
    expect(appUrl).toBe("http://localhost:5173");
    expect(rest.clientIpHeader).toBe("");
  });

  it("throws when PORT is not a number", () => {
    expect(() => readEnv({ ...validSource, PORT: "http" })).toThrow(/PORT/);
  });

  it("throws when NODE_ENV is not set: no environment is the default", () => {
    expect(() => readEnv({})).toThrow(/NODE_ENV/);
    expect(() => readEnv({ NODE_ENV: "staging" })).toThrow(/NODE_ENV/);
  });

  it.each([
    ["a path", "https://santa.example/today"],
    ["a query", "https://santa.example?next=/"],
    ["user information", "https://santa:pass@santa.example"],
    ["a space", "https://santa.example /"],
    ["a trailing slash", "http://localhost:5173/"],
    ["no protocol", "santa.example"],
  ])("throws when APP_URL has %s", (_case, appUrl) => {
    expect(() => readEnv({ ...validSource, APP_URL: appUrl })).toThrow(/APP_URL/);
  });

  it.each([
    ["it is missing", { ...validProductionSource, BETTER_AUTH_SECRET: undefined }],
    ["it is shorter than 32 characters", { ...validProductionSource, BETTER_AUTH_SECRET: "short" }],
    [
      "it is one repeated character",
      {
        ...validProductionSource,
        BETTER_AUTH_SECRET: "x".repeat(40),
      },
    ],
  ])("throws when NODE_ENV is production and the secret %s", (_case, source) => {
    expect(() => readEnv(source)).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("throws when the secret is one repeated character outside production", () => {
    expect(() => readEnv({ ...validSource, BETTER_AUTH_SECRET: "7".repeat(20) })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it("throws when NODE_ENV is production and APP_URL is not set", () => {
    expect(() =>
      readEnv({
        NODE_ENV: "production",
        BETTER_AUTH_SECRET: "a-secret-that-nobody-can-guess-32",
        MAIL_TRANSPORT: "graph",
        AZURE_EMAIL_TENANT_ID: "tenant",
        AZURE_EMAIL_CLIENT_ID: "client",
        AZURE_EMAIL_CLIENT_SECRET: "secret-of-the-tenant",
        MAIL_FROM: "santa@family.example",
      }),
    ).toThrow(/APP_URL/);
  });

  it("throws when NODE_ENV is production and the mail transport is memory", () => {
    expect(() =>
      readEnv({
        ...validSource,
        NODE_ENV: "production",
        APP_URL: "https://santa.example",
      }),
    ).toThrow(/MAIL_TRANSPORT/);
  });

  it("refuses the outbox transport in production outside a Vercel preview", () => {
    const outboxProduction = {
      ...validProductionSource,
      MAIL_TRANSPORT: "outbox",
      DB_DRIVER: "neon-http",
      DATABASE_URL: "postgres://db:5432/app",
    };
    expect(() => readEnv(outboxProduction)).toThrow(/MAIL_TRANSPORT/);
    expect(() => readEnv({ ...outboxProduction, VERCEL_ENV: "production" })).toThrow(
      /MAIL_TRANSPORT/,
    );
  });

  it("reads a Vercel preview: the outbox transport and the host of the deployment", () => {
    const env = readEnv({
      NODE_ENV: "production",
      VERCEL_ENV: "preview",
      VERCEL_URL: "v2-abc123-team.vercel.app",
      BETTER_AUTH_SECRET: "a-secret-that-nobody-can-guess-32",
      MAIL_TRANSPORT: "outbox",
      DB_DRIVER: "neon-http",
      DATABASE_URL: "postgres://db:5432/app",
    });
    expect(env.mail.transport).toBe("outbox");
    expect(env.appUrl).toBe("https://v2-abc123-team.vercel.app");
  });

  it("reads the production values when the transport is graph and all settings are there", () => {
    const env = readEnv({
      NODE_ENV: "production",
      APP_URL: "https://santa.example",
      BETTER_AUTH_SECRET: "a-secret-that-nobody-can-guess-32",
      MAIL_TRANSPORT: "graph",
      AZURE_EMAIL_TENANT_ID: "tenant",
      AZURE_EMAIL_CLIENT_ID: "client",
      AZURE_EMAIL_CLIENT_SECRET: "secret-of-the-tenant",
      MAIL_FROM: "santa@family.example",
      CLIENT_IP_HEADER: "x-vercel-forwarded-for",
      DB_DRIVER: "postgres",
      DATABASE_URL: "postgres://db:5432/app",
    });
    expect(env.nodeEnv).toBe("production");
    expect(env.mail.transport).toBe("graph");
    expect(env.clientIpHeader).toBe("x-vercel-forwarded-for");
  });

  it.each([
    ["an underscore", "x_forwarded_for"],
    ["a space", "x forwarded for"],
    ["a value", "198.51.100.1"],
  ])("throws when CLIENT_IP_HEADER has %s", (_case, clientIpHeader) => {
    expect(() => readEnv({ ...validSource, CLIENT_IP_HEADER: clientIpHeader })).toThrow(
      /CLIENT_IP_HEADER/,
    );
  });

  it("throws when the transport is graph and one mail setting is missing", () => {
    expect(() =>
      readEnv({ ...validSource, MAIL_TRANSPORT: "graph", MAIL_FROM: "santa@family.example" }),
    ).toThrow(/AZURE_EMAIL_/);
  });

  it("reads the graph settings when the transport is graph and all are set", () => {
    const env = readEnv({
      ...validSource,
      MAIL_TRANSPORT: "graph",
      AZURE_EMAIL_TENANT_ID: "tenant",
      AZURE_EMAIL_CLIENT_ID: "client",
      AZURE_EMAIL_CLIENT_SECRET: "secret-of-the-tenant",
      MAIL_FROM: "santa@family.example",
    });
    expect(env.mail).toEqual({
      transport: "graph",
      azureTenantId: "tenant",
      azureClientId: "client",
      azureClientSecret: "secret-of-the-tenant",
      from: "santa@family.example",
      smtpHost: "",
      smtpPort: 587,
      smtpUser: "",
      smtpPass: "",
    });
  });

  /** Production with Gmail over SMTP, the way a self-hosted install sets it. */
  const smtpProductionSource = {
    ...validProductionSource,
    MAIL_TRANSPORT: "smtp",
    AZURE_EMAIL_TENANT_ID: "",
    AZURE_EMAIL_CLIENT_ID: "",
    AZURE_EMAIL_CLIENT_SECRET: "",
    DB_DRIVER: "postgres",
    DATABASE_URL: "postgres://db:5432/app",
    SMTP_HOST: "smtp.gmail.com",
    SMTP_USER: "santa@gmail.example",
    SMTP_PASS: "app-password-of-gmail",
    MAIL_FROM: "santa@gmail.example",
  };

  it("accepts smtp in production and reads its settings, with port 587 by default", () => {
    const env = readEnv(smtpProductionSource);
    expect(env.mail).toMatchObject({
      transport: "smtp",
      smtpHost: "smtp.gmail.com",
      smtpPort: 587,
      smtpUser: "santa@gmail.example",
      smtpPass: "app-password-of-gmail",
      from: "santa@gmail.example",
    });
    expect(readEnv({ ...smtpProductionSource, SMTP_PORT: "465" }).mail.smtpPort).toBe(465);
  });

  it.each(["SMTP_HOST", "MAIL_FROM"])(
    "throws and names %s when the transport is smtp and it is missing",
    (setting) => {
      expect(() => readEnv({ ...smtpProductionSource, [setting]: "" })).toThrow(
        new RegExp(`${setting} must be set when MAIL_TRANSPORT is smtp`),
      );
    },
  );

  it("throws when only one of SMTP_USER and SMTP_PASS is set", () => {
    expect(() => readEnv({ ...smtpProductionSource, SMTP_USER: "" })).toThrow(
      /SMTP_USER and SMTP_PASS must be set together/,
    );
    expect(() => readEnv({ ...smtpProductionSource, SMTP_PASS: "" })).toThrow(
      /SMTP_USER and SMTP_PASS must be set together/,
    );
  });

  it.each(["587x", "0", "65536"])("throws when SMTP_PORT is %s: not a TCP port", (port) => {
    expect(() => readEnv({ ...smtpProductionSource, SMTP_PORT: port })).toThrow(/SMTP_PORT/);
  });

  it("accepts smtp without a sign-in for a relay on the local network", () => {
    const env = readEnv({ ...smtpProductionSource, SMTP_USER: "", SMTP_PASS: "" });
    expect(env.mail).toMatchObject({ transport: "smtp", smtpUser: "", smtpPass: "" });
  });

  it("uses the pglite driver and no database address when nothing is set", () => {
    expect(readEnv(validSource)).toMatchObject({ dbDriver: "pglite", databaseUrl: "" });
  });

  it("reads the driver and the address of the database", () => {
    for (const driver of ["neon-http", "postgres"] as const) {
      expect(
        readEnv({
          ...validSource,
          DB_DRIVER: driver,
          DATABASE_URL: "postgres://db.example.com:5432/app",
        }),
      ).toMatchObject({
        dbDriver: driver,
        databaseUrl: "postgres://db.example.com:5432/app",
      });
    }
  });

  it("throws and names the two drivers when an address is set without a driver", () => {
    expect(() =>
      readEnv({ ...validSource, DATABASE_URL: "postgres://db.example.com:5432/app" }),
    ).toThrow(/DB_DRIVER.*'neon-http'.*'postgres'/);
  });

  it("throws when a driver is not one of the three", () => {
    expect(() => readEnv({ ...validSource, DB_DRIVER: "mysql" })).toThrow(/DB_DRIVER/);
  });

  it.each(["http://db.example.com", "postgresq://db.example.com"])(
    "throws when the address of the database starts with neither postgres protocol: %s",
    (url) => {
      expect(() => readEnv({ ...validSource, DB_DRIVER: "postgres", DATABASE_URL: url })).toThrow(
        /postgres/,
      );
    },
  );

  it("accepts both postgres protocols in the address", () => {
    expect(
      readEnv({
        ...validSource,
        DB_DRIVER: "postgres",
        DATABASE_URL: "postgresql://db:5432/app",
      }),
    ).toMatchObject({
      databaseUrl: "postgresql://db:5432/app",
    });
  });

  it("throws in production when the driver is pglite", () => {
    expect(() => readEnv(validProductionSource)).toThrow(/pglite/);
  });

  it("throws in production when the driver has no address", () => {
    expect(() => readEnv({ ...validProductionSource, DB_DRIVER: "postgres" })).toThrow(
      /DATABASE_URL/,
    );
  });

  it("accepts a complete database setting in production", () => {
    expect(
      readEnv({
        ...validProductionSource,
        DB_DRIVER: "postgres",
        DATABASE_URL: "postgres://db:5432/app",
      }),
    ).toMatchObject({ dbDriver: "postgres" });
  });

  it("reads ORGANIZER_EMAILS as a list of lower-case addresses, and empty as the open mode", () => {
    expect(readEnv(validSource).organizerEmails).toEqual([]);
    expect(readEnv({ ...validSource, ORGANIZER_EMAILS: "" }).organizerEmails).toEqual([]);
    expect(
      readEnv({ ...validSource, ORGANIZER_EMAILS: " Mum@Family.example ,, dad@family.example," })
        .organizerEmails,
    ).toEqual(["mum@family.example", "dad@family.example"]);
  });

  it("throws when ORGANIZER_EMAILS holds something that is not an address", () => {
    expect(() =>
      readEnv({ ...validSource, ORGANIZER_EMAILS: "mum@family.example;dad@family.example" }),
    ).toThrow(/ORGANIZER_EMAILS/);
    expect(() => readEnv({ ...validSource, ORGANIZER_EMAILS: "mum@family.example, mum" })).toThrow(
      /ORGANIZER_EMAILS/,
    );
  });

  it("throws when ORGANIZER_EMAILS is set but names no address, instead of opening the site", () => {
    for (const value of [",", " ", " , ,"]) {
      expect(() => readEnv({ ...validSource, ORGANIZER_EMAILS: value })).toThrow(
        /ORGANIZER_EMAILS names no email address/,
      );
    }
  });
});
