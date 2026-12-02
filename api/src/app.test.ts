import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { type Database, openDatabase } from "./db/client";

describe("the API", () => {
  let database: Database;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    app = createApp({ db: database.db });
  });

  afterAll(async () => {
    await database.close();
  });

  it("answers who is signed in: nobody, until sign-in exists", async () => {
    const response = await app.request("/api/me");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ user: null });
  });

  it("answers that the API and its database work", async () => {
    const response = await app.request("/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", database: "ok" });
  });

  it("accepts a request with a valid body and answers 200", async () => {
    const response = await app.request("/api/echo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Hello" }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ message: "Hello" });
  });

  it.each([
    ["a field has the wrong type", '{"message":5}', "message must be a string"],
    ["a field is missing", "{}", "message must be a string"],
    ["a field is empty", '{"message":""}', "message must be non-empty"],
    [
      "the schema does not name a field",
      '{"message":"Hello","admin":true}',
      "admin must be removed",
    ],
    ["the body is not JSON", "{not json", "Malformed JSON"],
  ])("answers 400 with a message when %s", async (_case, body, expected) => {
    const response = await app.request("/api/echo", {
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

  it("sets the security headers on every answer", async () => {
    const requests = [
      { path: "/api/me", init: undefined, status: 200 },
      { path: "/api/no-such-route", init: undefined, status: 404 },
      {
        path: "/api/echo",
        init: {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: 5 }),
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
