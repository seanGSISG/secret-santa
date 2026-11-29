import { describe, expect, it } from "vitest";
import { readEnv } from "./env";

describe("the settings of the API", () => {
  it("uses port 3001 when PORT is not set", () => {
    expect(readEnv({ PATH: "/usr/bin" })).toEqual({
      nodeEnv: "development",
      port: 3001,
      appUrl: "http://localhost:5173",
      secret: "",
      mail: {
        transport: "memory",
        azureTenantId: "",
        azureClientId: "",
        azureClientSecret: "",
        from: "",
      },
    });
    expect(readEnv({ PORT: "4000" }).port).toBe(4000);
  });

  it("throws a message for the person when PORT is not a number", () => {
    expect(() => readEnv({ PORT: "http" })).toThrow(/PORT/);
  });

  it("uses the local origin outside production and drops a trailing slash", () => {
    expect(readEnv({ APP_URL: "http://localhost:5173/" }).appUrl).toBe("http://localhost:5173");
  });

  it.each([
    ["it is missing", { NODE_ENV: "production", APP_URL: "https://santa.example" }],
    [
      "it is shorter than 32 characters",
      { NODE_ENV: "production", APP_URL: "https://santa.example", BETTER_AUTH_SECRET: "short" },
    ],
  ])("throws when NODE_ENV is production and the secret %s", (_case, source) => {
    expect(() => readEnv(source)).toThrow(/BETTER_AUTH_SECRET/);
  });

  it("throws when NODE_ENV is production and APP_URL is not set", () => {
    expect(() => readEnv({ NODE_ENV: "production", BETTER_AUTH_SECRET: "x".repeat(32) })).toThrow(
      /APP_URL/,
    );
  });

  it("throws when the transport is graph and one mail setting is missing", () => {
    expect(() => readEnv({ MAIL_TRANSPORT: "graph", MAIL_FROM: "santa@lsdmt.me" })).toThrow(
      /AZURE_EMAIL_/,
    );
  });

  it("reads the graph settings when the transport is graph and all are set", () => {
    const env = readEnv({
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
