import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Database, type Db, openDatabase } from "../db/client";
import { memberships } from "../db/schema";
import { MemoryMailTransport } from "../mail/memory";
import { fillProfile, signInUser, type TestApp, testSettings } from "../testing";

const json = { "content-type": "application/json" };

/** The SHA-256 of a value in hex: what the database keeps of a token. */
const sha256Hex = (value: string) => createHash("sha256").update(value).digest("hex");

/**
 * A database that runs `before` first when the first UPDATE of `memberships` is awaited. The
 * change lands between the read of a request and its write, as another request would do, so a
 * test can see what happens when a row changes under a request that already read it.
 */
function changeBeforeMembershipsUpdate(db: Db, before: () => Promise<unknown>): Db {
  let armed = true;
  // Every method result of the update chain is wrapped again, so the object that the route
  // awaits in the end still runs `before` before the statement goes to the database.
  const wrapped = (value: object): object =>
    new Proxy(value, {
      get(target, prop) {
        const found = Reflect.get(target, prop);
        if (typeof found !== "function") return found;
        if (prop === "then" && armed) {
          armed = false;
          return (
            onFulfilled: (value: unknown) => unknown,
            onRejected: (reason: unknown) => unknown,
          ) => before().then(() => found.call(target, onFulfilled, onRejected), onRejected);
        }
        return (...args: unknown[]) => wrapped(found.apply(target, args) as object);
      },
    });
  return new Proxy(db, {
    get(target, prop) {
      if (prop !== "update") return Reflect.get(target, prop);
      return (table: Parameters<Db["update"]>[0]) => {
        const builder = target.update.call(target, table);
        return table === memberships ? wrapped(builder) : builder;
      };
    },
  });
}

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
        partyAt: "2099-12-24T18:00:00+01:00",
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

  it("answers 404 when a resend replaced the token between the read and the write", async () => {
    const id = await newExchange("Replaced");
    const email = await inviteOne(id);
    const cookie = await signInUser(app, mail, email);
    await fillProfile(app, cookie, "Replaced");
    const oldToken = lastToken(email);
    const freshToken = "r".repeat(43);
    const [member] = await database.db
      .select({ id: memberships.id })
      .from(memberships)
      .where(eq(memberships.email, email));
    if (!member) throw new Error("The invited membership is missing.");

    // The accept reads the row with the old token; before its UPDATE runs, the organizer
    // resends, and the row keeps a new token and a fresh expiry.
    const racing = createApp({
      db: changeBeforeMembershipsUpdate(database.db, async () => {
        await database.db
          .update(memberships)
          .set({
            inviteTokenHash: sha256Hex(freshToken),
            inviteExpiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          })
          .where(eq(memberships.id, member.id));
      }),
      mail,
      settings: testSettings,
    });

    const stale = await racing.request("/api/invites/accept", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ token: oldToken }),
    });
    expect(stale.status).toBe(404);
    expect(await stale.json()).toEqual({
      message: "This invite is old or wrong. Ask for a new one.",
    });

    // The row itself is still joinable, with the token that replaced the old one.
    expect((await acceptWith(cookie, freshToken)).status).toBe(200);
  });
});
