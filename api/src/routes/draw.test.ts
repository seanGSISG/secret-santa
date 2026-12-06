import { ExchangeDetail, ExchangeProgress } from "@secret-santa/shared";
import { and, eq, isNotNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { assignments, draws, exchanges, memberships } from "../db/schema";
import { afterResponseSettled } from "../http/after-response";
import { MemoryMailTransport } from "../mail/memory";
import type { MailTransport } from "../mail/transport";
import { fillProfile, signInUser, type TestApp, testSettings } from "../testing";

const json = { "content-type": "application/json" };

/** The answer of `GET /api/exchanges/:id/assignments`. */
type AssignmentsAnswer = {
  draw: { id: string; createdAt: string } | null;
  assignments: {
    santa: { memberId: string; displayName: string };
    recipient: { memberId: string; displayName: string };
    revealedAt: string | null;
    giftStatus: string;
  }[];
};

/** The answer of `GET /api/exchanges/:id/my-assignment`. */
type MyAssignmentAnswer = {
  assignment: {
    recipient: {
      memberId: string;
      displayName: string;
      avatarColor: string;
      hints: string[];
      pleaseNo: string;
    };
    revealedAt: string | null;
    giftStatus: string;
  } | null;
};

/** Every address in this file is different: the sign-in limits one address to 5 links. */
let counter = 0;
const address = () => {
  counter += 1;
  return `person${counter}@family.example`;
};

/** A mail transport that fails on every mail, for the count of failed mails. */
class FailingMailTransport implements MailTransport {
  async send(): Promise<void> {
    throw new Error("The mail transport of the test fails.");
  }
}

/** A mail transport whose mails wait for `release`, then fail: the count while mails go out. */
class HeldMailTransport implements MailTransport {
  release: () => void = () => {};
  readonly #released = new Promise<void>((resolve) => {
    this.release = resolve;
  });

  async send(): Promise<void> {
    await this.#released;
    throw new Error("The mail transport of the test fails.");
  }
}

describe("the draw routes", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: TestApp;
  let failingApp: TestApp;

  // The people of the permission table.
  let organizer: string;
  let bob: string;
  let alice: string;
  let carol: string;
  let stranger: string;

  // The exchanges: the main one, one with no draw, one with an impossible draw, one for
  // the log, and one for the mails that fail.
  let mainId: string;
  let emptyId: string;
  let impossibleId: string;
  let logId: string;
  let mailFailId: string;
  const memberIds = new Map<string, string>();
  /** The address behind each cookie. */
  const emails = new Map<string, string>();
  /** The organizer cookie of each exchange. */
  const organizers = new Map<string, string>();

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    app = createApp({ db: database.db, mail, settings: testSettings });
    failingApp = createApp({
      db: database.db,
      mail: new FailingMailTransport(),
      settings: testSettings,
    });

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
    carol = await signIn("Carol");
    stranger = await signIn("Zoe");

    mainId = await createExchange(organizer);
    await join(mainId, bob);
    await join(mainId, alice);
    await join(mainId, carol);
    await exclude(mainId, "Bob", "Alice");

    emptyId = await createExchange(organizer);

    impossibleId = await createExchange(carol);
    await join(impossibleId, bob);
    await join(impossibleId, alice);
    await exclude(impossibleId, "Bob", "Alice");
    await exclude(impossibleId, "Bob", "Carol");

    logId = await createExchange(carol);
    await join(logId, bob);
    await join(logId, alice);

    mailFailId = await createExchange(alice);
    await join(mailFailId, bob);
    await join(mailFailId, carol);

    for (const [name, id] of await memberTable(mainId)) memberIds.set(name, id);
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
        partyAt: "2099-12-24T18:00:00+01:00",
      }),
    });
    expect(response.status).toBe(201);
    const answer = (await response.json()) as { exchange: { id: string } };
    organizers.set(answer.exchange.id, cookie);
    return answer.exchange.id;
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

  /** Invites one address as the organizer of the exchange. */
  async function invite(cookie: string, id: string, email: string) {
    const response = await app.request(`/api/exchanges/${id}/invites`, {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ emails: [email] }),
    });
    expect(response.status).toBe(200);
  }

  /**
   * Invites one fresh address as the organizer of the exchange and, with a name, gives the
   * invited person that name: a person who is in the draw before they join.
   */
  async function inviteNamed(exchangeId: string, displayName?: string) {
    const cookie = organizers.get(exchangeId) ?? organizer;
    const email = address();
    await invite(cookie, exchangeId, email);
    const response = await app.request(`/api/exchanges/${exchangeId}`, { headers: { cookie } });
    const { members } = (await response.json()) as { members: { id: string; email: string }[] };
    const memberId = String(members.find((member) => member.email === email)?.id);
    if (displayName !== undefined) {
      const named = await app.request(`/api/exchanges/${exchangeId}/members/${memberId}`, {
        method: "PATCH",
        headers: { ...json, cookie },
        body: JSON.stringify({ displayName, avatarColor: "rose" }),
      });
      expect(named.status).toBe(200);
    }
    return { email, memberId };
  }

  /** Adds one exclusion pair, by display names of members of the exchange. */
  async function exclude(exchangeId: string, a: string, b: string) {
    const table = await memberTable(exchangeId);
    const idA = table.find(([name]) => name === a)?.[1];
    const idB = table.find(([name]) => name === b)?.[1];
    if (!idA || !idB) throw new Error(`No member ${a} or ${b} in ${exchangeId}.`);
    const cookie = organizers.get(exchangeId);
    if (!cookie) throw new Error("No organizer for this exchange.");
    const response = await app.request(`/api/exchanges/${exchangeId}/exclusions`, {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ a: idA, b: idB }),
    });
    expect(response.status).toBe(201);
  }

  /** The display names and member ids of an exchange, as the organizer reads them. */
  async function memberTable(exchangeId: string): Promise<[string, string][]> {
    const cookie = organizers.get(exchangeId) ?? organizer;
    const response = await app.request(`/api/exchanges/${exchangeId}`, { headers: { cookie } });
    expect(response.status).toBe(200);
    const answer = (await response.json()) as {
      members: { id: string; displayName: string | null }[];
    };
    return answer.members
      .filter((member) => member.displayName !== null)
      .map((member) => [member.displayName as string, member.id]);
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

  /** Runs the draw on an exchange. */
  async function drawOn(which: TestApp, cookie: string, exchangeId: string, confirm = false) {
    return which.request(`/api/exchanges/${exchangeId}/draw`, {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify(confirm ? { confirm: true } : {}),
    });
  }

  /** Reads the assignments of the current draw as the organizer. */
  async function assignmentsOf(cookie: string, exchangeId: string): Promise<AssignmentsAnswer> {
    const response = await app.request(`/api/exchanges/${exchangeId}/assignments`, {
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    return (await response.json()) as AssignmentsAnswer;
  }

  /** Reads the assignment of the person behind the cookie. */
  async function myAssignment(cookie: string, exchangeId: string): Promise<MyAssignmentAnswer> {
    const response = await app.request(`/api/exchanges/${exchangeId}/my-assignment`, {
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    return (await response.json()) as MyAssignmentAnswer;
  }

  it("answers 401 when nobody is signed in, on each route of the draw", async () => {
    for (const path of ["draw", "assignments", "my-assignment"]) {
      const method = path === "draw" ? "POST" : "GET";
      const response = await app.request(`/api/exchanges/${mainId}/${path}`, {
        method,
        headers: path === "draw" ? json : undefined,
        body: path === "draw" ? "{}" : undefined,
      });
      expect(response.status, path).toBe(401);
    }
  });

  it("answers 404 to a person who is not a member, on each route of the draw", async () => {
    const paths = ["draw", "assignments", "my-assignment"];
    for (const path of paths) {
      const response = await app.request(`/api/exchanges/${mainId}/${path}`, {
        method: path === "draw" ? "POST" : "GET",
        headers: path === "draw" ? { ...json, cookie: stranger } : { cookie: stranger },
        body: path === "draw" ? "{}" : undefined,
      });
      expect(response.status, path).toBe(404);
    }
  });

  it("answers 404 when the path parameter is not a uuid, on each route of the draw", async () => {
    for (const path of ["draw", "assignments", "my-assignment"]) {
      const response = await app.request(`/api/exchanges/not-a-uuid/${path}`, {
        method: path === "draw" ? "POST" : "GET",
        headers: path === "draw" ? { ...json, cookie: organizer } : { cookie: organizer },
        body: path === "draw" ? "{}" : undefined,
      });
      expect(response.status, path).toBe(404);
    }
  });

  it("answers 403 to a participant on the routes of the organizer", async () => {
    const response = await drawOn(app, bob, mainId);
    expect(response.status).toBe(403);
    const list = await app.request(`/api/exchanges/${mainId}/assignments`, {
      headers: { cookie: bob },
    });
    expect(list.status).toBe(403);
  });

  it("answers no draw and no assignment before the first draw", async () => {
    const answer = await assignmentsOf(organizer, emptyId);
    expect(answer).toEqual({ draw: null, assignments: [] });
    const mine = await myAssignment(organizer, emptyId);
    expect(mine).toEqual({ assignment: null });
    const asMember = await myAssignment(bob, mainId);
    expect(asMember).toEqual({ assignment: null });
  });

  it("gives every member exactly one person, nobody themselves, and no excluded pair", async () => {
    const response = await drawOn(app, organizer, mainId);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, members: 4, mailsFailed: 0 });

    const answer = await assignmentsOf(organizer, mainId);
    expect(answer.draw).not.toBeNull();
    expect(answer.assignments).toHaveLength(4);
    const santas = answer.assignments.map((pair) => pair.santa.memberId);
    const recipients = answer.assignments.map((pair) => pair.recipient.memberId);
    expect(new Set(santas)).toEqual(new Set(memberIds.values()));
    expect(new Set(recipients)).toEqual(new Set(memberIds.values()));
    for (const pair of answer.assignments) {
      expect(pair.santa.memberId).not.toBe(pair.recipient.memberId);
    }
    const excluded = [String(memberIds.get("Bob")), String(memberIds.get("Alice"))];
    for (const pair of answer.assignments) {
      const ids = [pair.santa.memberId, pair.recipient.memberId];
      const isExcluded =
        (ids[0] === excluded[0] && ids[1] === excluded[1]) ||
        (ids[0] === excluded[1] && ids[1] === excluded[0]);
      expect(isExcluded).toBe(false);
    }

    // The route of the organizer names the people, not only the ids.
    const nameOfId = new Map(
      [...memberIds.entries()].map(([name, id]) => [id, name] as [string, string]),
    );
    for (const pair of answer.assignments) {
      expect(pair.santa.displayName).toBe(nameOfId.get(pair.santa.memberId));
      expect(pair.recipient.displayName).toBe(nameOfId.get(pair.recipient.memberId));
    }

    const [exchangeRow] = await database.db
      .select()
      .from(exchanges)
      .where(eq(exchanges.id, mainId));
    expect(exchangeRow?.status).toBe("drawn");
    const drawRows = await database.db.select().from(draws).where(eq(draws.exchangeId, mainId));
    expect(drawRows).toHaveLength(1);
    const assignmentRows = await database.db
      .select()
      .from(assignments)
      .where(eq(assignments.drawId, String(answer.draw?.id)));
    expect(assignmentRows).toHaveLength(4);
  });

  it("sends one mail to each member who joined, and no subject or body names a member", async () => {
    const ready = mail.outbox.filter((m) => m.subject === "Your match is ready");
    expect(ready).toHaveLength(4);
    const wanted = new Set([organizer, bob, alice, carol].map((cookie) => emails.get(cookie)));
    expect(new Set(ready.map((m) => m.to))).toEqual(wanted);
    const names = ["Mum", "Bob", "Alice", "Carol"];
    for (const m of ready) {
      for (const name of names) {
        expect(`${m.subject}\n${m.text}\n${m.html}`).not.toContain(name);
      }
    }
  });

  it("writes no member name to the log during a draw", async () => {
    const lines: string[] = [];
    const push = (...args: unknown[]) => lines.push(args.map(String).join(" "));
    const log = vi.spyOn(console, "log").mockImplementation(push);
    const error = vi.spyOn(console, "error").mockImplementation(push);
    try {
      const response = await drawOn(app, carol, logId);
      expect(response.status).toBe(200);
    } finally {
      log.mockRestore();
      error.mockRestore();
    }
    for (const name of ["Carol", "Bob", "Alice", "Mum"]) {
      expect(
        lines.some((line) => line.includes(name)),
        name,
      ).toBe(false);
    }
    expect(lines.some((line) => line.startsWith("draw completed for exchange"))).toBe(true);
  });

  it("answers 409 with the people who make the draw impossible, and saves nothing", async () => {
    const response = await drawOn(app, carol, impossibleId);
    expect(response.status).toBe(409);
    const answer = (await response.json()) as { message: string };
    expect(answer.message).toContain("Bob");

    const drawRows = await database.db
      .select()
      .from(draws)
      .where(eq(draws.exchangeId, impossibleId));
    expect(drawRows).toHaveLength(0);
    const [exchangeRow] = await database.db
      .select()
      .from(exchanges)
      .where(eq(exchanges.id, impossibleId));
    expect(exchangeRow?.status).toBe("setup");
  });

  it("keeps the old rows and answers from the new draw when nobody opened a match", async () => {
    const first = await assignmentsOf(organizer, mainId);
    const firstDrawId = first.draw?.id ?? "";

    const response = await drawOn(app, organizer, mainId);
    expect(response.status).toBe(200);

    const second = await assignmentsOf(organizer, mainId);
    expect(second.draw?.id).not.toBe(firstDrawId);
    const drawRows = await database.db.select().from(draws).where(eq(draws.exchangeId, mainId));
    expect(drawRows).toHaveLength(2);
    const oldRows = await database.db
      .select()
      .from(assignments)
      .where(eq(assignments.drawId, firstDrawId));
    expect(oldRows).toHaveLength(4);

    const mine = await myAssignment(bob, mainId);
    const [row] = await database.db
      .select()
      .from(assignments)
      .where(
        and(
          eq(assignments.drawId, String(second.draw?.id)),
          eq(assignments.santaMemberId, String(memberIds.get("Bob"))),
        ),
      );
    expect(mine.assignment?.recipient.memberId).toBe(row?.recipientMemberId);
  });

  it("refuses a second draw after a reveal until the organizer confirms", async () => {
    const current = (await assignmentsOf(organizer, mainId)).draw?.id ?? "";
    await database.db
      .update(assignments)
      .set({ revealedAt: new Date() })
      .where(
        and(
          eq(assignments.drawId, current),
          eq(assignments.santaMemberId, String(memberIds.get("Carol"))),
        ),
      );

    const refused = await drawOn(app, organizer, mainId);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      message: "A Santa opened their match. Confirm that you want a new draw.",
      needsConfirmation: true,
    });
    const drawRows = await database.db.select().from(draws).where(eq(draws.exchangeId, mainId));
    expect(drawRows).toHaveLength(2);

    const confirmed = await drawOn(app, organizer, mainId, true);
    expect(confirmed.status).toBe(200);
    const fresh = await assignmentsOf(organizer, mainId);
    expect(fresh.draw?.id).not.toBe(current);
    const freshRows = await database.db
      .select()
      .from(assignments)
      .where(eq(assignments.drawId, String(fresh.draw?.id)));
    expect(freshRows).toHaveLength(4);
    for (const row of freshRows) {
      expect(row.revealedAt).toBeNull();
    }
  });

  it("refuses the draw of an ended exchange", async () => {
    await database.db.update(exchanges).set({ status: "ended" }).where(eq(exchanges.id, logId));
    const response = await drawOn(app, carol, logId);
    expect(response.status).toBe(409);
    const answer = (await response.json()) as { message: string };
    expect(answer.message).toBe("This exchange ended.");
  });

  it("answers the own person of a Santa, and nobody else's", async () => {
    const answer = await assignmentsOf(organizer, mainId);
    const pairs = new Map(
      answer.assignments.map((pair) => [pair.santa.memberId, pair.recipient.memberId]),
    );
    const byId = new Map(
      [...memberIds.entries()].map(([name, id]) => [id, name] as [string, string]),
    );
    for (const [cookie, name] of [
      [organizer, "Mum"],
      [bob, "Bob"],
      [alice, "Alice"],
      [carol, "Carol"],
    ] as [string, string][]) {
      const mine = await myAssignment(cookie, mainId);
      const memberId = String(memberIds.get(name));
      expect(mine.assignment?.recipient.memberId).toBe(pairs.get(memberId));
      expect(mine.assignment?.revealedAt).toBeNull();
      expect(mine.assignment?.giftStatus).toBe("idea");

      // The answer names the person of this Santa and no other member.
      const text = JSON.stringify(mine);
      const recipientName = byId.get(String(pairs.get(memberId)));
      for (const other of ["Mum", "Bob", "Alice", "Carol"]) {
        if (other === recipientName) continue;
        expect(text).not.toContain(`"displayName":"${other}"`);
      }
    }
  });

  it("keeps the draw when a mail fails, and says how many mails failed", async () => {
    const response = await drawOn(failingApp, alice, mailFailId);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, members: 3, mailsFailed: 3 });

    const drawRows = await database.db.select().from(draws).where(eq(draws.exchangeId, mailFailId));
    expect(drawRows).toHaveLength(1);
    const rows = await database.db
      .select()
      .from(assignments)
      .where(eq(assignments.drawId, String(drawRows[0]?.id)));
    expect(rows).toHaveLength(3);
    const [exchangeRow] = await database.db
      .select()
      .from(exchanges)
      .where(eq(exchanges.id, mailFailId));
    expect(exchangeRow?.status).toBe("drawn");
  });

  it("takes an invited person with a name into the draw, mails only the people who joined, and shows the person their match when they join", async () => {
    const id = await createExchange(organizer);
    await join(id, bob);
    const dana = await inviteNamed(id, "Dana");
    const withCharacter = await app.request(`/api/exchanges/${id}/members/${dana.memberId}`, {
      method: "PATCH",
      headers: { ...json, cookie: organizer },
      body: JSON.stringify({
        displayName: "Dana",
        avatarColor: "rose",
        avatarCharacter: "clarice",
      }),
    });
    expect(withCharacter.status).toBe(200);
    const sentBefore = mail.outbox.length;

    const response = await drawOn(app, organizer, id);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, members: 3, mailsFailed: 0 });
    // No mail to the person who has not joined.
    expect(
      mail.outbox
        .slice(sentBefore)
        .map((one) => one.to)
        .sort(),
    ).toEqual([emails.get(organizer), emails.get(bob)].sort());

    // The organizer reads the person by the name they gave, and so does the Santa of the person.
    const pairs = (await assignmentsOf(organizer, id)).assignments;
    expect(pairs.map((pair) => pair.recipient.displayName).sort()).toEqual(["Bob", "Dana", "Mum"]);
    const santa = pairs.find((pair) => pair.recipient.memberId === dana.memberId)?.santa;
    const santaCookie = santa?.displayName === "Bob" ? bob : organizer;
    expect((await myAssignment(santaCookie, id)).assignment?.recipient).toEqual({
      memberId: dana.memberId,
      displayName: "Dana",
      avatarColor: "rose",
      avatarCharacter: "clarice",
      hints: [],
      pleaseNo: "",
    });

    // The person joins: their match waits for them, and their own profile replaces the name.
    const cookie = await signInUser(app, mail, dana.email);
    await fillProfile(app, cookie, "Dana herself");
    const accepted = await app.request("/api/invites/accept", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ token: lastToken(dana.email) }),
    });
    expect(accepted.status).toBe(200);
    const person = pairs.find((pair) => pair.santa.memberId === dana.memberId)?.recipient;
    expect((await myAssignment(cookie, id)).assignment?.recipient.memberId).toBe(person?.memberId);
    expect((await myAssignment(santaCookie, id)).assignment?.recipient).toMatchObject({
      displayName: "Dana herself",
      avatarColor: "amber",
      // Her profile has no character, and it replaces the one that the organizer gave her.
      avatarCharacter: null,
      hints: ["warm socks"],
    });
  });

  it("refuses the draw while an invited person has no name, and saves nothing", async () => {
    const id = await createExchange(organizer);
    await join(id, bob);
    const { email } = await inviteNamed(id);

    const response = await drawOn(app, organizer, id);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: `Give this person a name before the draw: ${email}.`,
    });
    expect(await database.db.select().from(draws).where(eq(draws.exchangeId, id))).toEqual([]);
  });

  it("keeps a one-way rule in its direction: Bob never draws Mum, and the table refuses that pair only", async () => {
    const id = await createExchange(organizer);
    await join(id, bob);
    await join(id, alice);
    const ids = new Map(await memberTable(id));
    const [mumId, bobId] = [String(ids.get("Mum")), String(ids.get("Bob"))];
    const rule = await app.request(`/api/exchanges/${id}/exclusions`, {
      method: "POST",
      headers: { ...json, cookie: organizer },
      body: JSON.stringify({ a: bobId, b: mumId, oneWay: true }),
    });
    expect(rule.status).toBe(201);

    // With three people Bob must give to Alice, so only one draw is left.
    expect((await drawOn(app, organizer, id)).status).toBe(200);
    const drawn = await assignmentsOf(organizer, id);
    expect(
      drawn.assignments
        .map((pair) => `${pair.santa.displayName} to ${pair.recipient.displayName}`)
        .sort(),
    ).toEqual(["Alice to Mum", "Bob to Alice", "Mum to Bob"]);

    // The trigger of the table reads the direction: Bob to Mum is refused, Mum to Bob is there.
    const drawId = String(drawn.draw?.id);
    await database.db.delete(assignments).where(eq(assignments.drawId, drawId));
    const pair = (santaMemberId: string, recipientMemberId: string) =>
      database.db.insert(assignments).values({ drawId, santaMemberId, recipientMemberId });
    await expect(pair(bobId, mumId)).rejects.toThrow();
    await pair(mumId, bobId);
  });

  describe("the preview of the draw", () => {
    type Pair = { santa: string; recipient: string };

    /** Asks for a preview that keeps `pins`. */
    const preview = (cookie: string | undefined, id: string, pins?: Pair[]) =>
      app.request(`/api/exchanges/${id}/draw/preview`, {
        method: "POST",
        headers: cookie === undefined ? json : { ...json, cookie },
        body: JSON.stringify(pins === undefined ? {} : { pins }),
      });
    const pairsOf = async (response: Response) =>
      ((await response.json()) as { pairs: Pair[] }).pairs;
    /** Draws with the pairs of a preview. */
    const use = (id: string, pairs: Pair[]) =>
      app.request(`/api/exchanges/${id}/draw`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ first: true, pairs }),
      });
    const stale = {
      message: "The people or the rules changed since this preview. Draw again to see a new one.",
      stalePreview: true,
    };
    const savedDraws = (id: string) =>
      database.db.select().from(draws).where(eq(draws.exchangeId, id));

    /** An exchange of Mum, Bob, Alice, and Carol, where Bob and Alice never draw each other. */
    async function family() {
      const id = await createExchange(organizer);
      for (const cookie of [bob, alice, carol]) await join(id, cookie);
      await exclude(id, "Bob", "Alice");
      return { id, ids: new Map(await memberTable(id)) };
    }

    it("shows the organizer, and nobody else, one valid draw, and saves, mails, and logs nothing", async () => {
      const { id, ids } = await family();
      expect((await preview(undefined, id)).status).toBe(401);
      expect((await preview(stranger, id)).status).toBe(404);
      expect((await preview(bob, id)).status).toBe(403);

      const sentBefore = mail.outbox.length;
      const lines: string[] = [];
      const log = vi.spyOn(console, "log").mockImplementation((line) => lines.push(String(line)));
      const response = await preview(organizer, id);
      log.mockRestore();
      expect(response.status).toBe(200);
      const pairs = await pairsOf(response);

      // A draw of the four: everyone gives once and receives once, within the rules.
      const members = [...ids.values()].sort();
      expect(pairs.map((pair) => pair.santa).sort()).toEqual(members);
      expect(pairs.map((pair) => pair.recipient).sort()).toEqual(members);
      const [bobId, aliceId] = [ids.get("Bob"), ids.get("Alice")];
      for (const { santa, recipient } of pairs) {
        expect(recipient).not.toBe(santa);
        expect([santa, recipient].sort()).not.toEqual([bobId, aliceId].sort());
      }

      expect(await savedDraws(id)).toEqual([]);
      const [row] = await database.db.select().from(exchanges).where(eq(exchanges.id, id));
      expect(row).toMatchObject({ status: "setup", currentDrawId: null });
      expect(mail.outbox).toHaveLength(sentBefore);
      expect(lines).toEqual([]);
      expect((await myAssignment(bob, id)).assignment).toBeNull();
    });

    it("keeps the pinned pairs in each new preview, and names the pins that leave no draw", async () => {
      const { id, ids } = await family();
      const first = await pairsOf(await preview(organizer, id));
      const pins = first.slice(0, 2);
      for (let again = 0; again < 5; again++) {
        const next = await pairsOf(await preview(organizer, id, pins));
        for (const pin of pins) expect(next).toContainEqual(pin);
      }

      // With Carol pinned to Mum, Bob and Alice (who never draw each other) both need Carol.
      const blocked = await preview(organizer, id, [
        { santa: String(ids.get("Carol")), recipient: String(ids.get("Mum")) },
      ]);
      expect(blocked.status).toBe(409);
      expect(await blocked.json()).toEqual({
        message: "No draw keeps these pinned pairs: Carol gives to Mum. Unpin one.",
      });
    });

    it("saves exactly the pairs of the preview, and mails as every draw does", async () => {
      const { id } = await family();
      const pairs = await pairsOf(await preview(organizer, id));
      const sentBefore = mail.outbox.length;

      const response = await use(id, pairs);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, members: 4, mailsFailed: 0 });
      const saved = (await assignmentsOf(organizer, id)).assignments.map((pair) => ({
        santa: pair.santa.memberId,
        recipient: pair.recipient.memberId,
      }));
      const bySanta = (a: Pair, b: Pair) => a.santa.localeCompare(b.santa);
      expect(saved.sort(bySanta)).toEqual([...pairs].sort(bySanta));
      const ready = mail.outbox.slice(sentBefore);
      expect(ready.map((one) => one.subject)).toEqual(Array(4).fill("Your match is ready"));

      // After the draw there is no preview, and no pairs choose a new draw: that one is random.
      expect((await preview(organizer, id)).status).toBe(409);
      expect((await use(id, pairs)).status).toBe(409);
      const chosenAgain = await app.request(`/api/exchanges/${id}/draw`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ confirm: true, pairs }),
      });
      expect(chosenAgain.status).toBe(409);
      expect(await savedDraws(id)).toHaveLength(1);
    });

    it("refuses pairs that are old: a person more, a person less, or a rule that they break", async () => {
      const { id } = await family();
      const pairs = await pairsOf(await preview(organizer, id));
      const refused = async (response: Response) => {
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual(stale);
      };

      // Not a draw of everyone: a pair is missing, or one Santa has two people.
      await refused(await use(id, pairs.slice(1)));
      const [one, two] = pairs;
      if (!one || !two) throw new Error("The preview has too few pairs.");
      await refused(await use(id, [one, { ...two, santa: one.santa }, ...pairs.slice(2)]));

      // A person more, without a name yet: the answer says what the draw waits for, and that
      // the preview is old.
      const unnamed = await inviteNamed(id);
      const waiting = await use(id, pairs);
      expect(waiting.status).toBe(409);
      expect(await waiting.json()).toEqual({
        message: `Give this person a name before the draw: ${unnamed.email}.`,
        stalePreview: true,
      });
      const gone = await app.request(`/api/exchanges/${id}/members/${unnamed.memberId}`, {
        method: "DELETE",
        headers: { cookie: organizer },
      });
      expect(gone.status).toBe(200);

      // A person more: the pairs give them nobody.
      const dana = await inviteNamed(id, "Dana");
      await refused(await use(id, pairs));
      const withDana = await pairsOf(await preview(organizer, id));
      expect(withDana).toHaveLength(5);

      // The old pairs do not take Dana out with the draw: pairs and `without` do not go together.
      const without = await app.request(`/api/exchanges/${id}/draw`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ first: true, pairs, without: dana.memberId }),
      });
      expect(without.status).toBe(409);
      expect(await memberTable(id)).toHaveLength(5);

      // A person less: Dana leaves, and the pairs and the pins of that preview name her.
      const removed = await app.request(`/api/exchanges/${id}/members/${dana.memberId}`, {
        method: "DELETE",
        headers: { cookie: organizer },
      });
      expect(removed.status).toBe(200);
      await refused(await use(id, withDana));
      const pin = withDana.filter((pair) => pair.santa === dana.memberId);
      await refused(await preview(organizer, id, pin));

      // A rule that one of the pairs breaks.
      const rule = await app.request(`/api/exchanges/${id}/exclusions`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ a: one.santa, b: one.recipient, oneWay: true }),
      });
      expect(rule.status).toBe(201);
      await refused(await use(id, pairs));
      expect(await savedDraws(id)).toEqual([]);

      // A new preview fits the people and the rules of now, and its pairs draw.
      expect((await use(id, await pairsOf(await preview(organizer, id)))).status).toBe(200);
    });
  });

  it("refuses rows that break the database rules", async () => {
    const drawId = crypto.randomUUID();
    await database.db.insert(draws).values({ id: drawId, exchangeId: mainId });
    const mum = String(memberIds.get("Mum"));
    const bobId = String(memberIds.get("Bob"));
    const aliceId = String(memberIds.get("Alice"));
    const carolId = String(memberIds.get("Carol"));

    const insert = (santa: string, recipient: string) =>
      database.db
        .insert(assignments)
        .values({ drawId, santaMemberId: santa, recipientMemberId: recipient });

    // The exclusion pair of the exchange (the trigger).
    await expect(insert(bobId, aliceId)).rejects.toThrow();
    // A Santa who is their own recipient.
    await expect(insert(carolId, carolId)).rejects.toThrow();
    // One good row, then a second row for the same Santa.
    await insert(mum, carolId);
    await expect(insert(mum, bobId)).rejects.toThrow();
    // A second row for the same recipient.
    await expect(insert(aliceId, carolId)).rejects.toThrow();

    await database.db.delete(draws).where(eq(draws.id, drawId));
  });

  describe("Draw Night: the scheduled draw", () => {
    /**
     * Sets the draw time of an exchange: the API refuses a time that passed, the test may not.
     * Every member of the exchange who accepted did so an hour before.
     */
    async function setDrawAt(exchangeId: string, drawAt: Date) {
      await database.db.update(exchanges).set({ drawAt }).where(eq(exchanges.id, exchangeId));
      await database.db
        .update(memberships)
        .set({ acceptedAt: fromNow(-3600) })
        .where(and(eq(memberships.exchangeId, exchangeId), isNotNull(memberships.acceptedAt)));
    }

    /** A moment `seconds` from now. */
    const fromNow = (seconds: number) => new Date(Date.now() + seconds * 1000);

    async function detailOf(which: TestApp, cookie: string, exchangeId: string) {
      const response = await which.request(`/api/exchanges/${exchangeId}`, { headers: { cookie } });
      expect(response.status).toBe(200);
      return ExchangeDetail.assert(await response.json());
    }

    async function progressOf(cookie: string, exchangeId: string) {
      const response = await app.request(`/api/exchanges/${exchangeId}/progress`, {
        headers: { cookie },
      });
      expect(response.status).toBe(200);
      return ExchangeProgress.assert(await response.json());
    }

    const drawCount = async (exchangeId: string) =>
      (await database.db.select().from(draws).where(eq(draws.exchangeId, exchangeId))).length;

    it("draws once on the first reads at the draw time, with everyone, joined or invited", async () => {
      const id = await createExchange(organizer);
      await join(id, bob);
      await join(id, alice);
      // Dana has not joined: she is in the draw under the name of the organizer, with no mail.
      await inviteNamed(id, "Dana");
      await setDrawAt(id, fromNow(60));

      // Before the draw time a read draws nothing.
      expect((await detailOf(app, bob, id)).exchange.status).toBe("setup");

      const drawAt = fromNow(-5);
      await setDrawAt(id, drawAt);

      const lines: string[] = [];
      const log = vi.spyOn(console, "log").mockImplementation((line: string) => lines.push(line));
      const sentBefore = mail.outbox.length;
      // Three first reads at the same time, as the Today page of each person sends them.
      const [detail, mine, progress] = await (async () => {
        try {
          return await Promise.all([
            detailOf(app, bob, id),
            myAssignment(alice, id),
            progressOf(organizer, id),
          ]);
        } finally {
          log.mockRestore();
        }
      })();

      // Each read sees the complete exchange.
      expect(detail.exchange.status).toBe("drawn");
      expect(detail.exchange.drawAt).toBe(drawAt.toISOString());
      expect(mine.assignment).not.toBeNull();
      expect(progress).toMatchObject({ members: 3, invited: 1, inDraw: 4, opened: 0 });

      // One draw and one mail to each person of the draw, sent after the answers.
      await afterResponseSettled();
      expect(await drawCount(id)).toBe(1);
      const ready = mail.outbox.slice(sentBefore);
      expect(ready.map((one) => one.to).sort()).toEqual(
        [organizer, bob, alice].map((cookie) => emails.get(cookie)).sort(),
      );
      for (const one of ready) {
        for (const name of ["Mum", "Bob", "Alice", "Dana"]) {
          expect(`${one.subject}\n${one.text}\n${one.html}`).not.toContain(name);
        }
      }
      expect(lines).toEqual([`scheduled draw completed for exchange ${id} with 4 members`]);

      // A later read draws no more.
      await detailOf(app, alice, id);
      expect(await drawCount(id)).toBe(1);
      expect((await detailOf(app, organizer, id)).drawMailsFailed).toBe(0);
    });

    it("stays in setup while no draw is possible, and draws on the first read after a fix", async () => {
      const id = await createExchange(organizer);
      await join(id, bob);
      await join(id, alice);
      await join(id, carol);
      // Bob has nobody to give to.
      await exclude(id, "Bob", "Alice");
      await exclude(id, "Bob", "Mum");
      await exclude(id, "Bob", "Carol");
      await setDrawAt(id, fromNow(-1));

      expect((await detailOf(app, bob, id)).exchange.status).toBe("setup");
      expect((await progressOf(alice, id)).inDraw).toBe(0);
      expect(await drawCount(id)).toBe(0);

      const pairs = (await detailOf(app, organizer, id)).exclusions ?? [];
      const removed = await app.request(`/api/exchanges/${id}/exclusions/${pairs[0]?.id}`, {
        method: "DELETE",
        headers: { cookie: organizer },
      });
      expect(removed.status).toBe(200);
      expect((await detailOf(app, alice, id)).exchange.status).toBe("drawn");
      expect(await drawCount(id)).toBe(1);
    });

    it("leaves a Draw Night whose time passed to the reads: a preview draws and saves nothing", async () => {
      const id = await createExchange(organizer);
      await join(id, bob);
      await join(id, alice);
      await setDrawAt(id, fromNow(-1));
      const sentBefore = mail.outbox.length;

      const response = await app.request(`/api/exchanges/${id}/draw/preview`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: "{}",
      });
      expect(response.status).toBe(200);
      await afterResponseSettled();
      expect(await drawCount(id)).toBe(0);
      expect(mail.outbox).toHaveLength(sentBefore);
    });

    it("stays in setup while an invited person has no name", async () => {
      const id = await createExchange(organizer);
      await join(id, bob);
      await inviteNamed(id);
      await setDrawAt(id, fromNow(-1));

      expect((await detailOf(app, bob, id)).exchange.status).toBe("setup");
      expect(await drawCount(id)).toBe(0);
    });

    it("draws before a change of the exchange when the draw time passed, and refuses the change", async () => {
      const id = await createExchange(organizer);
      await join(id, bob);
      await setDrawAt(id, fromNow(-1));

      const response = await app.request(`/api/exchanges/${id}`, {
        method: "PATCH",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ drawAt: fromNow(3600).toISOString() }),
      });
      expect(response.status).toBe(409);
      expect(await drawCount(id)).toBe(1);
    });

    it("gives the organizer the count of the mails of the scheduled draw that did not send", async () => {
      const id = await createExchange(organizer);
      await join(id, bob);
      await join(id, alice);
      await setDrawAt(id, fromNow(-1));

      const seen = await detailOf(failingApp, bob, id);
      expect(seen.exchange.status).toBe("drawn");
      expect(seen.drawMailsFailed).toBeUndefined();
      await afterResponseSettled();
      expect((await detailOf(app, organizer, id)).drawMailsFailed).toBe(3);
    });

    it("counts no failed mail while the mails of a scheduled draw go out", async () => {
      const held = new HeldMailTransport();
      const heldApp = createApp({ db: database.db, mail: held, settings: testSettings });
      const id = await createExchange(organizer);
      await join(id, bob);
      await setDrawAt(id, fromNow(-1));

      // The read that draws answers before its mails went out.
      expect((await detailOf(heldApp, bob, id)).exchange.status).toBe("drawn");
      expect((await detailOf(app, organizer, id)).drawMailsFailed).toBe(0);
      held.release();
      await afterResponseSettled();
      expect((await detailOf(app, organizer, id)).drawMailsFailed).toBe(2);
    });

    it("changes nothing when a first draw by hand comes after the scheduled draw", async () => {
      const id = await createExchange(organizer);
      await join(id, bob);
      await join(id, alice);
      await setDrawAt(id, fromNow(-1));
      expect((await detailOf(app, bob, id)).exchange.status).toBe("drawn");
      await afterResponseSettled();
      const sentBefore = mail.outbox.length;

      const late = await app.request(`/api/exchanges/${id}/draw`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ first: true }),
      });
      expect(late.status).toBe(409);
      expect(await drawCount(id)).toBe(1);
      expect(mail.outbox.length).toBe(sentBefore);
    });

    it("removes the draw time with a draw by hand", async () => {
      const id = await createExchange(organizer);
      await join(id, bob);
      await setDrawAt(id, fromNow(3600));

      expect((await drawOn(app, organizer, id)).status).toBe(200);
      const detail = await detailOf(app, organizer, id);
      expect(detail.exchange).toMatchObject({ status: "drawn", drawAt: null });
      expect(detail.drawMailsFailed).toBe(0);
    });
  });
});
