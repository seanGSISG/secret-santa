import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { MemoryMailTransport } from "../mail/memory";
import { fillProfile, signInUser, type TestApp, testSettings } from "../testing";

const json = { "content-type": "application/json" };

/** Every address in this file is different: the sign-in limits one address to 5 links. */
let counter = 0;
const address = () => {
  counter += 1;
  return `guest${counter}@family.example`;
};

describe("the accept of an invite", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: TestApp;
  let organizer: string;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    app = createApp({ db: database.db, mail, settings: testSettings });
    organizer = await signInUser(app, mail, "host@family.example");
    await fillProfile(app, organizer, "Mum");
  });

  afterAll(async () => {
    await database.close();
  });

  /** Creates one exchange and returns its id. */
  async function newExchange(name = "Party"): Promise<string> {
    const response = await app.request("/api/exchanges", {
      method: "POST",
      headers: { ...json, cookie: organizer },
      body: JSON.stringify({
        name,
        budgetMinor: 3000,
        currency: "EUR",
        partyAt: "2026-12-24T18:00:00+01:00",
      }),
    });
    expect(response.status).toBe(201);
    const answer = (await response.json()) as { exchange: { id: string } };
    return answer.exchange.id;
  }

  /** Invites one address, or a fresh one, and returns it. */
  async function inviteOne(id: string, email = address()): Promise<string> {
    const response = await app.request(`/api/exchanges/${id}/invites`, {
      method: "POST",
      headers: { ...json, cookie: organizer },
      body: JSON.stringify({ emails: [email] }),
    });
    expect(response.status).toBe(200);
    return email;
  }

  /** The token of the last invite mail to one address. */
  function lastToken(email: string): string {
    const sent = mail.outbox
      .filter((m) => m.to === email && m.text.includes("/join?token="))
      .at(-1);
    const link = sent?.text.split("\n").find((line) => line.includes("/join?token="));
    const token = link?.split("token=")[1];
    if (!token) throw new Error(`No invite token in the mails to ${email}.`);
    return token;
  }

  const acceptWith = (cookie: string, token: string) =>
    app.request("/api/invites/accept", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ token }),
    });

  it("accepts a new person with a profile: they become a member and see the exchange", async () => {
    const id = await newExchange();
    const email = await inviteOne(id);
    const cookie = await signInUser(app, mail, email);
    await fillProfile(app, cookie, "Newperson");

    const response = await acceptWith(cookie, lastToken(email));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ exchangeId: id });

    const detail = await app.request(`/api/exchanges/${id}`, { headers: { cookie } });
    expect(detail.status).toBe(200);
    const answer = (await detail.json()) as { you: { accepted: boolean }; members: unknown[] };
    expect(answer.you).toMatchObject({ accepted: true });
    expect(answer.members).toHaveLength(2);

    const list = await app.request("/api/exchanges", { headers: { cookie } });
    const listed = (await list.json()) as {
      exchanges: { id: string }[];
      invitations: unknown[];
    };
    expect(listed.exchanges.map((row) => row.id)).toContain(id);
    expect(listed.invitations).toEqual([]);
  });

  it("accepts a person who has an account with one request", async () => {
    // The person signs in and fills the profile before the invite exists.
    const email = address();
    const cookie = await signInUser(app, mail, email);
    await fillProfile(app, cookie, "Existing");

    const id = await newExchange("Second");
    await inviteOne(id, email);

    const response = await acceptWith(cookie, lastToken(email));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ exchangeId: id });
  });

  it("answers 403 with a clear message when the person has no profile", async () => {
    const id = await newExchange();
    const email = await inviteOne(id);
    const cookie = await signInUser(app, mail, email);

    const response = await acceptWith(cookie, lastToken(email));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ message: "Fill your profile first." });
  });

  it("answers 403 when the session has another address than the invite", async () => {
    const id = await newExchange();
    const invited = await inviteOne(id);
    const other = await signInUser(app, mail, address());
    await fillProfile(app, other, "Other");

    const response = await acceptWith(other, lastToken(invited));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      message: "This invite is for another address. Ask the organizer for a new invite.",
    });
  });

  it("answers 404 with a clear message for a wrong token", async () => {
    const cookie = await signInUser(app, mail, address());
    await fillProfile(app, cookie, "Wrong");

    const response = await acceptWith(cookie, "x".repeat(43));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      message: "This invite is old or wrong. Ask for a new one.",
    });
  });

  it("answers 404 for a token that expired", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
    try {
      const id = await newExchange();
      const email = await inviteOne(id);
      const cookie = await signInUser(app, mail, email);
      await fillProfile(app, cookie, "Late");
      // The invite lives 30 days; 31 days later it is gone.
      vi.setSystemTime(new Date(Date.now() + 31 * 24 * 60 * 60 * 1000));

      const response = await acceptWith(cookie, lastToken(email));
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        message: "This invite is old or wrong. Ask for a new one.",
      });
      expect(id).not.toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers 200 to the same person for a used token and 404 to another person", async () => {
    const id = await newExchange();
    const email = await inviteOne(id);
    const cookie = await signInUser(app, mail, email);
    await fillProfile(app, cookie, "Twice");

    const token = lastToken(email);
    const first = await acceptWith(cookie, token);
    expect(first.status).toBe(200);

    const again = await acceptWith(cookie, token);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ exchangeId: id });

    const someoneElse = await signInUser(app, mail, address());
    await fillProfile(app, someoneElse, "Someoneelse");
    const stolen = await acceptWith(someoneElse, token);
    expect(stolen.status).toBe(404);
    expect(await stolen.json()).toEqual({
      message: "This invite is old or wrong. Ask for a new one.",
    });
  });
});
