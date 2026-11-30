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
  MAIL_FROM: "santa@lsdmt.me",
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
      },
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
        MAIL_FROM: "santa@lsdmt.me",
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

  it("reads the production values when the transport is graph and all settings are there", () => {
    const env = readEnv({
      NODE_ENV: "production",
      APP_URL: "https://santa.example",
      BETTER_AUTH_SECRET: "a-secret-that-nobody-can-guess-32",
      MAIL_TRANSPORT: "graph",
      AZURE_EMAIL_TENANT_ID: "tenant",
      AZURE_EMAIL_CLIENT_ID: "client",
      AZURE_EMAIL_CLIENT_SECRET: "secret-of-the-tenant",
      MAIL_FROM: "santa@lsdmt.me",
      CLIENT_IP_HEADER: "x-vercel-forwarded-for",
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
      readEnv({ ...validSource, MAIL_TRANSPORT: "graph", MAIL_FROM: "santa@lsdmt.me" }),
    ).toThrow(/AZURE_EMAIL_/);
  });

  it("reads the graph settings when the transport is graph and all are set", () => {
    const env = readEnv({
      ...validSource,
      MAIL_TRANSPORT: "graph",
      AZURE_EMAIL_TENANT_ID: "tenant",
      AZURE_EMAIL_CLIENT_ID: "client",
      AZURE_EMAIL_CLIENT_SECRET: "secret-of-the-tenant",
      MAIL_FROM: "santa@lsdmt.me",
    });
    expect(env.mail).toEqual({
      transport: "graph",
      azureTenantId: "tenant",
      azureClientId: "client",
      azureClientSecret: "secret-of-the-tenant",
      from: "santa@lsdmt.me",
    });
  });
});
