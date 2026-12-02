import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { assignments, exchanges } from "../db/schema";
import { MemoryMailTransport } from "../mail/memory";
import { fillProfile, signInUser, type TestApp, testSettings } from "../testing";

const json = { "content-type": "application/json" };

/** The answer of `GET /api/exchanges/:id/progress`. */
type ProgressAnswer = {
  members: number;
  opened: number;
  giftsBought: number;
  giftsWrapped: number;
  wishlistsStarted: number;
  ideasBought: number;
};

/** Every address in this file is different: the sign-in limits one address to 5 links. */
let counter = 0;
const address = () => {
  counter += 1;
  return `person${counter}@family.example`;
};

describe("the reveal and the progress", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: TestApp;

  // The people of the tests.
  let organizer: string;
  let bob: string;
  let alice: string;
  let stranger: string;

  // The exchanges: one drawn (the main one), one with no draw, one drawn and ended, and one
  // drawn for the progress counts.
  let drawnId: string;
  let setupId: string;
  let endedId: string;
  let progressId: string;
  /** The address behind each cookie. */
  const emails = new Map<string, string>();
  /** The organizer cookie of each exchange. */
  const organizers = new Map<string, string>();

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    app = createApp({ db: database.db, mail, settings: testSettings });

    const signIn = async (name: string) => {
      const email = address();
      const cookie = await signInUser(app, mail, email);
      await fillProfile(app, cookie, name);
      emails.set(cookie, email);
      return cookie;
    };
    organizer = await signIn("Mum");
    bob = await signIn("Bob");
    alice = await signIn("Alice");
    stranger = await signIn("Zoe");

    drawnId = await createExchange(organizer);
    await join(drawnId, bob);
    await join(drawnId, alice);
    await drawNow(drawnId);

    setupId = await createExchange(organizer);
    await join(setupId, bob);
    await invite(organizer, setupId, String(emails.get(stranger)));

    endedId = await createExchange(organizer);
    await join(endedId, bob);
    await join(endedId, alice);
    await drawNow(endedId);
    await database.db.update(exchanges).set({ status: "ended" }).where(eq(exchanges.id, endedId));

    progressId = await createExchange(organizer);
    await join(progressId, bob);
    await join(progressId, alice);
    await drawNow(progressId);
  });

  afterAll(async () => {
    await database.close();
  });

  /** Creates one exchange as the signed-in organizer. */
  async function createExchange(cookie: string): Promise<string> {
    const response = await app.request("/api/exchanges", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({
        name: "Family 2026",
        budgetMinor: 5000,
        currency: "EUR",
        partyAt: "2026-12-24T18:00:00+01:00",
      }),
    });
    expect(response.status).toBe(201);
    const answer = (await response.json()) as { exchange: { id: string } };
    organizers.set(answer.exchange.id, cookie);
    return answer.exchange.id;
  }

  /** Invites one address as the organizer of the exchange. */
  async function invite(cookie: string, id: string, email: string) {
    const response = await app.request(`/api/exchanges/${id}/invites`, {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ emails: [email] }),
    });
    expect(response.status).toBe(200);
  }

  /** Invites the address of a signed-in person and accepts with their cookie. */
  async function join(exchangeId: string, cookie: string) {
    const email = emails.get(cookie);
    if (!email) throw new Error("No address for this cookie.");
    const organizerCookie = organizers.get(exchangeId);
    if (!organizerCookie) throw new Error("No organizer for this exchange.");
    await invite(organizerCookie, exchangeId, email);
    const response = await app.request("/api/invites/accept", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ token: lastToken(email) }),
    });
    expect(response.status).toBe(200);
    const answer = (await response.json()) as { exchangeId: string };
    expect(answer.exchangeId).toBe(exchangeId);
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

  /** The member id behind one display name, as the organizer reads the exchange. */
  async function memberIdOf(exchangeId: string, name: string): Promise<string> {
    const cookie = organizers.get(exchangeId);
    if (!cookie) throw new Error("No organizer for this exchange.");
    const response = await app.request(`/api/exchanges/${exchangeId}`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const answer = (await response.json()) as {
      members: { id: string; displayName: string | null }[];
    };
    const id = answer.members.find((member) => member.displayName === name)?.id;
    if (!id) throw new Error(`No member ${name} in ${exchangeId}.`);
    return id;
  }

  /** The id of the current draw of an exchange. */
  async function currentDrawId(exchangeId: string): Promise<string> {
    const [row] = await database.db
      .select({ drawId: exchanges.currentDrawId })
      .from(exchanges)
      .where(eq(exchanges.id, exchangeId));
    if (!row?.drawId) throw new Error(`No draw in ${exchangeId}.`);
    return row.drawId;
  }

  /** The assignment row of one Santa, by display name, in the current draw. */
  async function rowOf(exchangeId: string, name: string) {
    const drawId = await currentDrawId(exchangeId);
    const [row] = await database.db
      .select()
      .from(assignments)
      .where(
        and(
          eq(assignments.drawId, drawId),
          eq(assignments.santaMemberId, await memberIdOf(exchangeId, name)),
        ),
      );
    return row;
  }

  /** Runs the draw on an exchange, as its organizer. */
  async function drawNow(exchangeId: string) {
    const cookie = organizers.get(exchangeId);
    if (!cookie) throw new Error("No organizer for this exchange.");
    const response = await app.request(`/api/exchanges/${exchangeId}/draw`, {
      method: "POST",
      headers: { ...json, cookie },
      body: "{}",
    });
    expect(response.status).toBe(200);
  }

  /** Asks for the reveal as the signed-in member behind the cookie. */
  function revealOn(cookie: string, exchangeId: string) {
    return app.request(`/api/exchanges/${exchangeId}/my-assignment/reveal`, {
      method: "POST",
      headers: { cookie },
    });
  }

  /** Reads the progress as the signed-in member behind the cookie. */
  async function progressOf(cookie: string, exchangeId: string): Promise<ProgressAnswer> {
    const response = await app.request(`/api/exchanges/${exchangeId}/progress`, {
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    return (await response.json()) as ProgressAnswer;
  }

  it("answers 401 when nobody is signed in, on each of the two routes", async () => {
    const reveal = await app.request(`/api/exchanges/${drawnId}/my-assignment/reveal`, {
      method: "POST",
    });
    expect(reveal.status).toBe(401);
    const progress = await app.request(`/api/exchanges/${drawnId}/progress`);
    expect(progress.status).toBe(401);
  });

  it("answers 404 to a person who is not a member, on each of the two routes", async () => {
    const reveal = await revealOn(stranger, drawnId);
    expect(reveal.status).toBe(404);
    const progress = await app.request(`/api/exchanges/${drawnId}/progress`, {
      headers: { cookie: stranger },
    });
    expect(progress.status).toBe(404);
  });

  it("answers 404 when the path parameter is not a uuid, on each of the two routes", async () => {
    const reveal = await revealOn(bob, "not-a-uuid");
    expect(reveal.status).toBe(404);
    const progress = await app.request("/api/exchanges/not-a-uuid/progress", {
      headers: { cookie: bob },
    });
    expect(progress.status).toBe(404);
  });

  it("records the reveal one time: the first call of a member sets it, a later call answers the same time", async () => {
    const first = await revealOn(bob, drawnId);
    expect(first.status).toBe(200);
    const answer = (await first.json()) as { revealedAt: string };
    expect(answer.revealedAt).toMatch(/^\d{4}-\d{2}-\d{2}T.+Z$/);
    expect((await rowOf(drawnId, "Bob"))?.revealedAt?.toISOString()).toBe(answer.revealedAt);

    // The clock moves, so a second write would give a later time.
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await revealOn(bob, drawnId);
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual(answer);
    expect((await rowOf(drawnId, "Bob"))?.revealedAt?.toISOString()).toBe(answer.revealedAt);
  });

  it("answers 409 with the message before the draw", async () => {
    const response = await revealOn(bob, setupId);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ message: "The draw has not happened yet." });
  });

  it("answers 409 on an ended exchange", async () => {
    const response = await revealOn(bob, endedId);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ message: "This exchange ended." });
  });

  it("never touches the row of another Santa", async () => {
    expect((await rowOf(drawnId, "Bob"))?.revealedAt).not.toBeNull();
    expect((await rowOf(drawnId, "Alice"))?.revealedAt).toBeNull();
    const bobTime = (await rowOf(drawnId, "Bob"))?.revealedAt?.toISOString();

    const response = await revealOn(alice, drawnId);
    expect(response.status).toBe(200);
    expect((await rowOf(drawnId, "Alice"))?.revealedAt).not.toBeNull();
    expect((await rowOf(drawnId, "Mum"))?.revealedAt).toBeNull();
    expect((await rowOf(drawnId, "Bob"))?.revealedAt?.toISOString()).toBe(bobTime);
  });

  it("counts the accepted members and zeros before the draw", async () => {
    // Zoe is invited and did not accept, so the count names her nowhere.
    const answer = await progressOf(bob, setupId);
    expect(answer).toEqual({
      members: 2,
      opened: 0,
      giftsBought: 0,
      giftsWrapped: 0,
      wishlistsStarted: 0,
      ideasBought: 0,
    });
  });

  it("counts the reveal and the gift statuses of the current draw, the same for a participant and the organizer", async () => {
    const drawId = await currentDrawId(progressId);
    const mum = await memberIdOf(progressId, "Mum");
    const bobId = await memberIdOf(progressId, "Bob");
    const aliceId = await memberIdOf(progressId, "Alice");
    await database.db
      .update(assignments)
      .set({ revealedAt: new Date() })
      .where(and(eq(assignments.drawId, drawId), eq(assignments.santaMemberId, mum)));
    await database.db
      .update(assignments)
      .set({ giftStatus: "bought" })
      .where(and(eq(assignments.drawId, drawId), eq(assignments.santaMemberId, bobId)));
    await database.db
      .update(assignments)
      .set({ giftStatus: "wrapped" })
      .where(and(eq(assignments.drawId, drawId), eq(assignments.santaMemberId, aliceId)));

    const expected = {
      members: 3,
      opened: 1,
      giftsBought: 1,
      giftsWrapped: 1,
      wishlistsStarted: 0,
      ideasBought: 0,
    };
    expect(await progressOf(bob, progressId)).toEqual(expected);
    expect(await progressOf(organizer, progressId)).toEqual(expected);
  });

  it("names no member and no address in the answers or the log", async () => {
    const lines: string[] = [];
    const push = (...args: unknown[]) => lines.push(args.map(String).join(" "));
    const log = vi.spyOn(console, "log").mockImplementation(push);
    const error = vi.spyOn(console, "error").mockImplementation(push);
    let revealAnswer: unknown;
    let progressAnswer: ProgressAnswer | undefined;
    try {
      const reveal = await revealOn(alice, drawnId);
      expect(reveal.status).toBe(200);
      revealAnswer = await reveal.json();
      progressAnswer = await progressOf(bob, drawnId);
    } finally {
      log.mockRestore();
      error.mockRestore();
    }

    // Counts only: the six keys, no name, no id, no pair.
    expect(Object.keys(progressAnswer ?? {})).toEqual([
      "members",
      "opened",
      "giftsBought",
      "giftsWrapped",
      "wishlistsStarted",
      "ideasBought",
    ]);
    const text = `${JSON.stringify(revealAnswer)}\n${JSON.stringify(progressAnswer)}`;
    for (const name of ["Mum", "Bob", "Alice", "Zoe"]) {
      expect(text).not.toContain(name);
      expect(
        lines.some((line) => line.includes(name)),
        name,
      ).toBe(false);
    }
    for (const email of emails.values()) {
      expect(text).not.toContain(email);
    }
  });
});
