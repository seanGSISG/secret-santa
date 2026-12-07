import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { type Database, openDatabase } from "./db/client";
import type { MemoryMailTransport } from "./mail/memory";
import { quietMail, testSettings } from "./testing";

describe("the API", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = quietMail();
    app = createApp({ db: database.db, mail, settings: testSettings });
  });

  afterAll(async () => {
    await database.close();
  });

  it("answers who is signed in: nobody, until a session cookie is sent", async () => {
    const response = await app.request("/api/me");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user: null });
  });

  it("answers that the API and its database work", async () => {
    const response = await app.request("/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", database: "ok" });
  });

  it.each([
    ["a field has the wrong type", '{"email":5}', "email must be"],
    ["a field is missing", "{}", "email must be"],
    ["the body is not JSON", "{not json", "Malformed JSON"],
  ])("answers 400 with a message when %s", async (_case, body, expected) => {
    const response = await app.request("/api/auth/link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });

    expect(response.status).toBe(400);
    const answer: unknown = await response.json();
    expect(answer).toMatchObject({ message: expect.stringContaining(expected) });
  });

  it("answers 404 with JSON when no route has the address", async () => {
    const response = await app.request("/api/no-such-route");
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ message: "There is no route at this address." });
  });

  it("answers in the language of the Accept-Language header", async () => {
    const response = await app.request("/api/no-such-route", {
      headers: { "accept-language": "de-AT, en;q=0.5" },
    });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ message: "Unter dieser Adresse gibt es keine Route." });
  });

  it("answers a refused body in German with the refused fields, not the English summary", async () => {
    const post = (body: string) =>
      app.request("/api/auth/link", {
        method: "POST",
        headers: { "content-type": "application/json", "accept-language": "de" },
        body,
      });

    const refused = await post('{"email":5}');
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      message: "Die Anfrage enthält ungültige Angaben (email). Prüfe deine Eingaben.",
    });

    const malformed = await post("{not json");
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ message: "Die Anfrage ist ungültig." });
  });

  it("sets the security headers on every answer", async () => {
    // The verify route hands out the 302 that the sign-in library builds. That answer, too,
    // must carry the headers, so a real sign-in link is opened here.
    await app.request(
      "/api/auth/link",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "headers@family.example" }),
      },
      { remoteAddress: "198.51.100.1" },
    );
    const link = mail.outbox
      .at(-1)
      ?.text.split("\n")
      .find((line) => line.startsWith("http"));
    if (!link) throw new Error("The mail has no link.");

    const requests = [
      { path: "/api/me", init: undefined, status: 200 },
      { path: "/api/no-such-route", init: undefined, status: 404 },
      { path: link, init: undefined, status: 302 },
      {
        path: "/api/auth/link",
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: 5 }),
        },
        status: 400,
      },
    ] as const;

    for (const { path, init, status } of requests) {
      const response = await app.request(path, init);
      expect(response.status).toBe(status);

      const headers = Object.fromEntries(response.headers);
      expect(headers).toMatchObject({
        "content-security-policy":
          "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "x-frame-options": "SAMEORIGIN",
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-resource-policy": "same-origin",
      });
      // A server on plain HTTP must not ask the browser to force HTTPS for its address.
      expect(headers).not.toHaveProperty("strict-transport-security");
    }
  });
});
