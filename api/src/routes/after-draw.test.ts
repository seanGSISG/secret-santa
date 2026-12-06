import { and, eq, isNotNull } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Database, type Db, openDatabase } from "../db/client";
import { assignments, exchanges, exclusions, ideas } from "../db/schema";
import { afterResponseSettled } from "../http/after-response";
import { MemoryMailTransport } from "../mail/memory";
import type { MailTransport } from "../mail/transport";
import { fillProfile, signInUser, type TestApp, testSettings } from "../testing";

const json = { "content-type": "application/json" };

/** The answer of `GET /api/exchanges/:id`, as the organizer or as a participant. */
type Detail = {
  members: {
    id: string;
    accepted: boolean;
    inDraw?: boolean;
    email?: string | null;
    displayName: string | null;
  }[];
  exclusions?: { a: string; b: string }[];
};

/** One row of the current draw, with display names: what a test compares. */
type Row = { santa: string; person: string; revealed: boolean; giftStatus: string };

/** A mail transport that fails on every mail, for the count of failed mails. */
class FailingMailTransport implements MailTransport {
  async send(): Promise<void> {
    throw new Error("The mail transport of the test fails.");
  }
}

describe("the changes after the draw", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: TestApp;
  let failingApp: TestApp;

  /** The cookie and the address of each person, by display name. Mum organizes. */
  const people = new Map<string, { cookie: string; email: string }>();
  const names = ["Mum", "Bob", "Alice", "Carol", "Dave", "Erin", "Zoe"];

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    app = createApp({ db: database.db, mail, settings: testSettings });
    failingApp = createApp({
      db: database.db,
      mail: new FailingMailTransport(),
      settings: testSettings,
    });
    for (const [index, name] of names.entries()) {
      const email = `after-draw-${index}@family.example`;
      const cookie = await signInUser(app, mail, email);
      await fillProfile(app, cookie, name);
      people.set(name, { cookie, email });
    }
  });

  afterAll(async () => {
    await database.close();
  });

  const cookieOf = (name: string) => people.get(name)?.cookie ?? "";
  const emailOf = (name: string) => people.get(name)?.email ?? "";

  /** One request with a JSON body, as the person with this name. */
  async function send(name: string, method: string, path: string, body?: unknown, which = app) {
    return which.request(`/api${path}`, {
      method,
      headers: { ...json, cookie: cookieOf(name) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  /** Creates an exchange of Mum where these people accepted. No draw yet. */
  async function exchangeOf(...others: string[]): Promise<string> {
    const response = await send("Mum", "POST", "/exchanges", {
      name: "Family 2026",
      budgetMinor: 5000,
      currency: "EUR",
      partyAt: "2099-12-24T18:00:00+01:00",
    });
    expect(response.status).toBe(201);
    const { exchange } = (await response.json()) as { exchange: { id: string } };
    for (const name of others) {
      await invite(exchange.id, name);
      await accept(name);
    }
    return exchange.id;
  }

  /** Invites the address of one person. */
  async function invite(id: string, name: string) {
    const response = await send("Mum", "POST", `/exchanges/${id}/invites`, {
      emails: [emailOf(name)],
    });
    expect(response.status).toBe(200);
  }

  /** Accepts the last invite that the person got. */
  async function accept(name: string) {
    const link = mail.outbox
      .filter((sent) => sent.to === emailOf(name) && sent.text.includes("/join?token="))
      .at(-1)
      ?.text.split("\n")
      .find((line) => line.includes("/join?token="));
    const response = await send(name, "POST", "/invites/accept", {
      token: link?.split("token=")[1],
    });
    expect(response.status).toBe(200);
  }

  /** The exchange as one person reads it. */
  async function detailOf(id: string, name = "Mum"): Promise<Detail> {
    const response = await send(name, "GET", `/exchanges/${id}`);
    expect(response.status).toBe(200);
    return (await response.json()) as Detail;
  }

  /** The member id of one person in one exchange, accepted or only invited. */
  async function memberId(id: string, name: string): Promise<string> {
    const { members } = await detailOf(id);
    const found = members.find((m) => m.displayName === name || m.email === emailOf(name));
    if (!found) throw new Error(`No member ${name}.`);
    return found.id;
  }

  /** Marks two people as a pair who must not draw each other. Before the draw only. */
  async function exclude(id: string, a: string, b: string) {
    const body = { a: await memberId(id, a), b: await memberId(id, b) };
    expect((await send("Mum", "POST", `/exchanges/${id}/exclusions`, body)).status).toBe(201);
  }

  /**
   * An exclusion pair of a person who came after the draw, written straight to the table. The
   * API cannot make one: it closes the exclusions at the draw, and everyone who was invited
   * before the draw is in it. The repair still never saves a pair that the table excludes.
   */
  async function excludeLate(id: string, a: string, b: string) {
    const [memberAId = "", memberBId = ""] = [await memberId(id, a), await memberId(id, b)].sort();
    await database.db.insert(exclusions).values({ exchangeId: id, memberAId, memberBId });
  }

  /**
   * Draws, then replaces the pairs of the draw by these chains, so that a test knows who
   * gives to whom: in each chain every person gives to the next, the last to the first. The
   * pairs start two minutes ago, before the marks of `boughtIdeas`.
   */
  async function drawChains(id: string, ...chains: string[][]) {
    expect((await send("Mum", "POST", `/exchanges/${id}/draw`, {})).status).toBe(200);
    const drawId = await drawIdOf(id);
    await database.db.delete(assignments).where(eq(assignments.drawId, drawId));
    const rows = [];
    for (const chain of chains) {
      for (const [index, santa] of chain.entries()) {
        rows.push({
          drawId,
          santaMemberId: await memberId(id, santa),
          recipientMemberId: await memberId(id, chain[(index + 1) % chain.length] ?? santa),
          createdAt: new Date(Date.now() - 120_000),
        });
      }
    }
    await database.db.insert(assignments).values(rows);
  }

  async function drawIdOf(id: string): Promise<string> {
    const [row] = await database.db
      .select({ drawId: exchanges.currentDrawId })
      .from(exchanges)
      .where(eq(exchanges.id, id));
    if (!row?.drawId) throw new Error("The exchange has no draw.");
    return row.drawId;
  }

  /** Every Santa opens the box and wraps the gift, so that a test sees who starts again. */
  async function everyoneOpens(id: string, ...santas: string[]) {
    for (const name of santas) {
      const reveal = await send(name, "POST", `/exchanges/${id}/my-assignment/reveal`);
      expect(reveal.status).toBe(200);
      const gift = await send(name, "PUT", `/exchanges/${id}/my-assignment/gift-status`, {
        status: "wrapped",
      });
      expect(gift.status).toBe(200);
    }
  }

  /** The pairs of the current draw by display name, as the organizer reads them. */
  async function rowsOf(id: string): Promise<Row[]> {
    const response = await send("Mum", "GET", `/exchanges/${id}/assignments`);
    expect(response.status).toBe(200);
    const answer = (await response.json()) as {
      assignments: {
        santa: { displayName: string };
        recipient: { displayName: string };
        revealedAt: string | null;
        giftStatus: string;
      }[];
    };
    return answer.assignments
      .map((pair) => ({
        santa: pair.santa.displayName,
        person: pair.recipient.displayName,
        revealed: pair.revealedAt !== null,
        giftStatus: pair.giftStatus,
      }))
      .sort((a, b) => a.santa.localeCompare(b.santa));
  }

  /** Checks the exchange: these people give once and receive once, within the rules. */
  async function expectValid(id: string, ...members: string[]): Promise<Row[]> {
    const rows = await rowsOf(id);
    expect(rows.map((row) => row.santa)).toEqual([...members].sort());
    expect(rows.map((row) => row.person).sort()).toEqual([...members].sort());
    const detail = await detailOf(id);
    const nameOf = new Map(detail.members.map((m) => [m.id, m.displayName]));
    const excluded = (detail.exclusions ?? []).map((pair) => [
      nameOf.get(pair.a),
      nameOf.get(pair.b),
    ]);
    for (const row of rows) {
      expect(row.santa).not.toBe(row.person);
      expect(excluded).not.toContainEqual([row.santa, row.person]);
      expect(excluded).not.toContainEqual([row.person, row.santa]);
    }
    return rows;
  }

  /** The mails that one action sends: the addresses by subject. */
  async function mailsOf(action: () => Promise<void>): Promise<Record<string, string[]>> {
    const before = mail.outbox.length;
    await action();
    // The mails to the Santas whose person changed go after the answer.
    await afterResponseSettled();
    const bySubject: Record<string, string[]> = {};
    for (const sent of mail.outbox.slice(before)) {
      // No mail of a change names a person of the family.
      for (const name of names)
        expect(`${sent.subject} ${sent.text} ${sent.html}`).not.toContain(name);
      const list = bySubject[sent.subject] ?? [];
      list.push(sent.to);
      bySubject[sent.subject] = list.sort();
    }
    return bySubject;
  }

  /**
   * An app where another request runs just before the first raw statement: between the
   * read and the write of a change. `db.execute` runs only the statement of the change on
   * these routes, so the other request comes exactly there.
   */
  function appWhereAnotherRequestComesFirst(other: () => Promise<void>): TestApp {
    let waiting = true;
    const db = new Proxy(database.db, {
      get(target, key) {
        if (key !== "execute") {
          const value: unknown = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        }
        return async (...statement: Parameters<Db["execute"]>) => {
          if (waiting) {
            waiting = false;
            await other();
          }
          return target.execute(...statement);
        };
      },
    });
    return createApp({ db, mail, settings: testSettings });
  }

  /** Gives each of these people one idea that their Santa marked as bought, a minute ago. */
  async function boughtIdeas(id: string, ...names: string[]) {
    for (const name of names) {
      await database.db.insert(ideas).values({
        id: crypto.randomUUID(),
        exchangeId: id,
        ownerMemberId: await memberId(id, name),
        kind: "text",
        title: "A warm scarf",
        rank: 1,
        boughtAt: new Date(Date.now() - 60_000),
      });
    }
  }

  /** The bought marks of the ideas of the Santa's person, as the Santa reads them. */
  async function shownTo(id: string, santa: string) {
    const response = await send(santa, "GET", `/exchanges/${id}/person/ideas`);
    expect(response.status).toBe(200);
    const answer = (await response.json()) as {
      ideas: { bought: boolean; boughtBefore: boolean }[];
    };
    return answer.ideas.map(({ bought, boughtBefore }) => ({ bought, boughtBefore }));
  }

  /** The people of one exchange who have an idea with a bought mark, by display name. */
  async function boughtFor(id: string): Promise<string[]> {
    const rows = await database.db
      .select({ owner: ideas.ownerMemberId })
      .from(ideas)
      .where(and(eq(ideas.exchangeId, id), isNotNull(ideas.boughtAt)));
    const nameOf = new Map((await detailOf(id)).members.map((m) => [m.id, m.displayName]));
    return rows.map((row) => nameOf.get(row.owner) ?? "").sort();
  }

  const removePath = async (id: string, name: string) =>
    `/exchanges/${id}/members/${await memberId(id, name)}`;
  const addPath = async (id: string, name: string) => `${await removePath(id, name)}/add-to-draw`;

  describe("who may change the exchange after the draw", () => {
    let id: string;
    let add: string;
    let remove: string;

    beforeAll(async () => {
      id = await exchangeOf("Bob", "Alice");
      await drawChains(id, ["Mum", "Bob", "Alice"]);
      await invite(id, "Carol");
      await accept("Carol");
      add = await addPath(id, "Carol");
      remove = await removePath(id, "Bob");
    });

    it("answers 401 when nobody is signed in", async () => {
      expect((await app.request(`/api${add}`, { method: "POST" })).status).toBe(401);
      expect((await app.request(`/api${remove}`, { method: "DELETE" })).status).toBe(401);
    });

    it("answers 404 to a person who is not a member", async () => {
      expect((await send("Zoe", "POST", add)).status).toBe(404);
      expect((await send("Zoe", "DELETE", remove)).status).toBe(404);
    });

    it("answers 403 to a participant", async () => {
      expect((await send("Alice", "POST", add)).status).toBe(403);
      expect((await send("Alice", "DELETE", remove)).status).toBe(403);
    });

    it("answers 404 for a member that the exchange does not have", async () => {
      const other = await exchangeOf("Bob");
      const stranger = `/exchanges/${id}/members/${await memberId(other, "Bob")}`;
      expect((await send("Mum", "POST", `${stranger}/add-to-draw`)).status).toBe(404);
      expect((await send("Mum", "DELETE", stranger)).status).toBe(404);
      expect((await send("Mum", "POST", `/exchanges/${id}/members/no-id/add-to-draw`)).status).toBe(
        404,
      );
    });

    it("never removes the organizer", async () => {
      expect((await send("Mum", "DELETE", await removePath(id, "Mum"))).status).toBe(409);
      await expectValid(id, "Alice", "Bob", "Mum");
    });

    it("answers 409 when the person is in the draw already", async () => {
      const response = await send("Mum", "POST", await addPath(id, "Bob"));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ message: "This person is in the draw already." });
    });

    it("answers 409 for a person who has not accepted the invite", async () => {
      await invite(id, "Dave");
      const response = await send("Mum", "POST", await addPath(id, "Dave"));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        message: "This person has not accepted the invite yet.",
      });
    });

    it("answers 409 before the draw: a person who accepts is in the next draw", async () => {
      const setup = await exchangeOf("Bob");
      const response = await send("Mum", "POST", await addPath(setup, "Bob"));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ message: "The draw has not happened yet." });
    });

    it("answers 409 on every change when the exchange ended", async () => {
      const ended = await exchangeOf("Bob", "Alice");
      await drawChains(ended, ["Mum", "Bob", "Alice"]);
      await invite(ended, "Carol");
      await accept("Carol");
      await database.db.update(exchanges).set({ status: "ended" }).where(eq(exchanges.id, ended));

      const requests: [string, string, unknown?][] = [
        ["POST", await addPath(ended, "Carol")],
        ["DELETE", await removePath(ended, "Bob")],
        ["POST", `/exchanges/${ended}/invites`, { emails: ["late@family.example"] }],
      ];
      for (const [method, path, body] of requests) {
        const response = await send("Mum", method, path, body);
        expect(response.status, path).toBe(409);
        expect(await response.json()).toEqual({ message: "This exchange ended." });
      }
      await expectValid(ended, "Alice", "Bob", "Mum");
    });
  });

  describe("removing a person", () => {
    it("sends no mail to a Santa who has not joined, and shows them the new person when they join", async () => {
      const id = await exchangeOf("Bob");
      await invite(id, "Erin");
      const erin = (await detailOf(id)).members.find((member) => member.email === emailOf("Erin"));
      const named = await send("Mum", "PATCH", `/exchanges/${id}/members/${erin?.id}`, {
        displayName: "Erin",
        avatarColor: "pine",
      });
      expect(named.status).toBe(200);
      await drawChains(id, ["Erin", "Bob", "Mum"]);

      // Erin gave to Bob: she gives to the person of Bob now, with no mail before she joins. The
      // answer is the one of every removal: it says nothing about the mails to the Santas.
      const mails = await mailsOf(async () => {
        const response = await send("Mum", "DELETE", await removePath(id, "Bob"));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true, mailFailed: false });
      });
      expect(mails).toEqual({});

      await accept("Erin");
      const mine = await send("Erin", "GET", `/exchanges/${id}/my-assignment`);
      expect(await mine.json()).toMatchObject({
        assignment: { recipient: { memberId: await memberId(id, "Mum") } },
      });
    });

    it("gives their person to their Santa, who gets a mail and sees the reveal again", async () => {
      const id = await exchangeOf("Bob", "Alice", "Carol");
      await drawChains(id, ["Mum", "Bob", "Alice", "Carol"]);
      await everyoneOpens(id, "Mum", "Bob", "Alice", "Carol");
      const lines: string[] = [];
      const log = vi.spyOn(console, "log").mockImplementation((line) => lines.push(String(line)));

      let answer: unknown;
      const mails = await mailsOf(async () => {
        const response = await send("Mum", "DELETE", await removePath(id, "Bob"));
        expect(response.status).toBe(200);
        answer = await response.json();
      });
      log.mockRestore();

      // The answer of the organizer and the log say nothing that depends on the pairs.
      expect(answer).toEqual({ ok: true, mailFailed: false });
      expect(lines).toEqual([`change after the draw for exchange ${id}: one member removed`]);
      // Only the Santa of Bob changed: Mum gives to Alice now, and starts again.
      expect(await expectValid(id, "Alice", "Carol", "Mum")).toEqual([
        { santa: "Alice", person: "Carol", revealed: true, giftStatus: "wrapped" },
        { santa: "Carol", person: "Mum", revealed: true, giftStatus: "wrapped" },
        { santa: "Mum", person: "Alice", revealed: false, giftStatus: "idea" },
      ]);
      expect(mails).toEqual({ "Your match changed": [emailOf("Mum")] });
      // Bob is no member any more.
      expect((await send("Bob", "GET", `/exchanges/${id}`)).status).toBe(404);
    });

    it("moves the remaining person of a pair into another chain", async () => {
      const id = await exchangeOf("Bob", "Alice", "Carol", "Dave");
      await drawChains(id, ["Bob", "Alice"], ["Mum", "Carol", "Dave"]);
      await everyoneOpens(id, "Mum", "Bob", "Alice", "Carol", "Dave");
      const before = await rowsOf(id);

      let answer: unknown;
      const mails = await mailsOf(async () => {
        const response = await send("Mum", "DELETE", await removePath(id, "Bob"));
        expect(response.status).toBe(200);
        answer = await response.json();
      });

      expect(answer).toEqual({ ok: true, mailFailed: false });
      const rows = await expectValid(id, "Alice", "Carol", "Dave", "Mum");
      // Alice has a new person, and one Santa of the other chain gives to Alice now.
      const toAlice = rows.find((row) => row.person === "Alice")?.santa ?? "";
      const changed = ["Alice", toAlice].sort();
      expect(mails).toEqual({ "Your match changed": changed.map(emailOf).sort() });
      for (const row of rows) {
        if (changed.includes(row.santa)) {
          expect(row).toMatchObject({ revealed: false, giftStatus: "idea" });
        } else {
          expect(row).toEqual(before.find((old) => old.santa === row.santa));
        }
      }
    });

    it("respects an exclusion pair between the Santa and the person", async () => {
      const id = await exchangeOf("Bob", "Alice", "Carol", "Dave");
      await exclude(id, "Mum", "Alice");
      await drawChains(id, ["Mum", "Bob", "Alice", "Carol", "Dave"]);

      const mails = await mailsOf(async () => {
        const response = await send("Mum", "DELETE", await removePath(id, "Bob"));
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true, mailFailed: false });
      });
      // Mum must not give to Alice: the two move into another chain, so two Santas change.
      expect(mails["Your match changed"]).toHaveLength(2);
      await expectValid(id, "Alice", "Carol", "Dave", "Mum");
    });

    it("removes a person who is not in the draw without any change of the draw", async () => {
      const id = await exchangeOf("Bob", "Alice");
      await drawChains(id, ["Mum", "Bob", "Alice"]);
      await invite(id, "Carol");
      await accept("Carol");
      await invite(id, "Dave");
      const before = await rowsOf(id);

      const mails = await mailsOf(async () => {
        for (const name of ["Carol", "Dave"]) {
          const response = await send("Mum", "DELETE", await removePath(id, name));
          expect(response.status).toBe(200);
          expect(await response.json()).toEqual({ ok: true, mailFailed: false });
        }
      });
      expect(mails).toEqual({});
      expect(await rowsOf(id)).toEqual(before);
      expect((await detailOf(id)).members).toHaveLength(3);
    });

    it("answers 409 when only one person would stay in the draw", async () => {
      const id = await exchangeOf("Bob");
      await drawChains(id, ["Mum", "Bob"]);
      const response = await send("Mum", "DELETE", await removePath(id, "Bob"));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        message: "A draw needs at least two people. Add another person before you remove this one.",
      });
      await expectValid(id, "Bob", "Mum");
    });

    it("keeps the change when the mail to the Santa fails, and tells the organizer nothing about that mail", async () => {
      const id = await exchangeOf("Bob", "Alice");
      await drawChains(id, ["Mum", "Bob", "Alice"]);
      const lines: string[] = [];
      const log = vi.spyOn(console, "log").mockImplementation((line) => lines.push(String(line)));
      const response = await send(
        "Mum",
        "DELETE",
        await removePath(id, "Bob"),
        undefined,
        failingApp,
      );
      await afterResponseSettled();
      log.mockRestore();
      // Which Santa got the mail depends on the pairs, so its failure is a log line only.
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, mailFailed: false });
      expect(lines).toContain(`a match-changed mail failed for exchange ${id}`);
      await expectValid(id, "Alice", "Mum");
    });

    it.each([
      ["another removal", "DELETE", "member", undefined, 5],
      ["a new draw", "POST", "draw", { confirm: true }, 6],
    ])(
      "does nothing when %s came between its read and its write",
      async (_case, method, what, body, members) => {
        const id = await exchangeOf("Bob", "Alice", "Carol", "Dave", "Erin");
        await drawChains(id, ["Mum", "Bob", "Alice", "Carol", "Dave", "Erin"]);
        const first = what === "member" ? await removePath(id, "Alice") : `/exchanges/${id}/draw`;
        const racing = appWhereAnotherRequestComesFirst(async () => {
          expect((await send("Mum", method, first, body)).status).toBe(200);
        });

        // The removal of Bob read the pairs before the other request changed them. Its one
        // statement must see that, and leave Bob and every pair alone.
        const response = await send(
          "Mum",
          "DELETE",
          await removePath(id, "Bob"),
          undefined,
          racing,
        );
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({
          message: "The exchange changed. Ask for the page again.",
        });
        const left = (await detailOf(id)).members.map((m) => m.displayName ?? "").sort();
        expect(left).toHaveLength(members);
        expect(left).toContain("Bob");
        await expectValid(id, ...left);
      },
    );
  });

  it.each([
    ["a removal", "DELETE", "member", undefined, 3],
    ["another new draw", "POST", "draw", {}, 4],
  ])(
    "refuses a new draw when %s came between its read and its write",
    async (_case, method, what, body, members) => {
      const id = await exchangeOf("Bob", "Alice", "Carol");
      await drawChains(id, ["Mum", "Bob", "Alice", "Carol"]);
      const first = what === "member" ? await removePath(id, "Bob") : `/exchanges/${id}/draw`;
      // The pairs that the other request saved: the draw that comes late must leave them.
      let saved: Row[] = [];
      const racing = appWhereAnotherRequestComesFirst(async () => {
        expect((await send("Mum", method, first, body)).status).toBe(200);
        saved = await rowsOf(id);
      });

      // The draw read the members and the current draw before the other request. Its one
      // statement must see that the exchange changed, and save nothing.
      const response = await send("Mum", "POST", `/exchanges/${id}/draw`, {}, racing);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        message: "The exchange changed. Ask for the page again.",
      });
      expect(await rowsOf(id)).toEqual(saved);
      expect(saved).toHaveLength(members);
    },
  );

  describe("adding a person", () => {
    it("lets the organizer invite after the draw, and marks who is in the draw", async () => {
      const id = await exchangeOf("Bob", "Alice");
      await drawChains(id, ["Mum", "Bob", "Alice"]);
      await invite(id, "Carol");
      await accept("Carol");
      await invite(id, "Dave");

      const marks = (await detailOf(id)).members.map((m) => [m.displayName, m.accepted, m.inDraw]);
      expect(marks.sort()).toEqual(
        [
          ["Mum", true, true],
          ["Bob", true, true],
          ["Alice", true, true],
          ["Carol", true, false],
          [null, false, false],
        ].sort(),
      );
      // A participant reads no mark, and the late person has no match yet.
      for (const member of (await detailOf(id, "Bob")).members) {
        expect(member).not.toHaveProperty("inDraw");
      }
      const mine = await send("Carol", "GET", `/exchanges/${id}/my-assignment`);
      expect(await mine.json()).toEqual({ assignment: null });
    });

    it("puts the person into one chain: exactly one Santa changes, gets a mail, and sees the reveal again", async () => {
      const id = await exchangeOf("Bob", "Alice", "Carol");
      await drawChains(id, ["Mum", "Bob", "Alice", "Carol"]);
      await everyoneOpens(id, "Mum", "Bob", "Alice", "Carol");
      const before = await rowsOf(id);
      await invite(id, "Dave");
      await accept("Dave");
      const lines: string[] = [];
      const log = vi.spyOn(console, "log").mockImplementation((line) => lines.push(String(line)));

      let answer: unknown;
      const mails = await mailsOf(async () => {
        const response = await send("Mum", "POST", await addPath(id, "Dave"));
        expect(response.status).toBe(200);
        answer = await response.json();
      });
      log.mockRestore();

      expect(answer).toEqual({ ok: true, mailFailed: false });
      expect(lines).toEqual([`change after the draw for exchange ${id}: one member added`]);
      const rows = await expectValid(id, "Alice", "Bob", "Carol", "Dave", "Mum");
      // One Santa gives to Dave now, and Dave gives to the old person of that Santa.
      const santa = rows.find((row) => row.person === "Dave")?.santa ?? "";
      const oldPerson = before.find((row) => row.santa === santa)?.person;
      expect(rows.find((row) => row.santa === "Dave")).toEqual({
        santa: "Dave",
        person: oldPerson,
        revealed: false,
        giftStatus: "idea",
      });
      expect(rows.find((row) => row.santa === santa)).toMatchObject({
        revealed: false,
        giftStatus: "idea",
      });
      // Nobody else sees a change: the same person, the open box, the wrapped gift.
      for (const old of before.filter((row) => row.santa !== santa)) {
        expect(rows).toContainEqual(old);
      }
      expect(mails).toEqual({
        "Your match changed": [emailOf(santa)],
        "Your match is ready": [emailOf("Dave")],
      });
      // Dave reads his own match now, and the organizer sees him in the draw.
      const mine = await send("Dave", "GET", `/exchanges/${id}/my-assignment`);
      expect(await mine.json()).toMatchObject({
        assignment: { recipient: { displayName: oldPerson }, revealedAt: null },
      });
      expect((await detailOf(id)).members.every((m) => m.inDraw === true)).toBe(true);
    });

    it("asks for the confirmation of a new draw after a change, also when no box is open", async () => {
      const id = await exchangeOf("Bob");
      await drawChains(id, ["Mum", "Bob"]);
      await invite(id, "Carol");
      await accept("Carol");
      expect((await send("Mum", "POST", await addPath(id, "Carol"))).status).toBe(200);

      // The pair of a Santa who opened the box may be a new row with no reveal, so the
      // change itself makes the new draw a thing to confirm.
      const unconfirmed = await send("Mum", "POST", `/exchanges/${id}/draw`, {});
      expect(unconfirmed.status).toBe(409);
      expect(await unconfirmed.json()).toEqual({
        message: "A person was removed or added after the draw. Confirm that you want a new draw.",
        needsConfirmation: true,
      });
      expect((await send("Mum", "POST", `/exchanges/${id}/draw`, { confirm: true })).status).toBe(
        200,
      );
      // The new draw has no change and no open box: the next draw needs no confirmation.
      expect((await send("Mum", "POST", `/exchanges/${id}/draw`, {})).status).toBe(200);
      await expectValid(id, "Bob", "Carol", "Mum");
    });

    it("respects the exclusion pairs of the new person", async () => {
      const id = await exchangeOf("Bob", "Alice");
      await drawChains(id, ["Mum", "Bob", "Alice"]);
      await invite(id, "Dave");
      await accept("Dave");
      await excludeLate(id, "Dave", "Mum");

      const response = await send("Mum", "POST", await addPath(id, "Dave"));
      expect(response.status).toBe(200);
      // Mum must not give to Dave, and Dave must not give to Mum: one place stays.
      expect(
        (await expectValid(id, "Alice", "Bob", "Dave", "Mum")).map((row) => row.person),
      ).toEqual(["Mum", "Dave", "Alice", "Bob"]);
    });

    it("counts the mails that fail, and keeps the change", async () => {
      const id = await exchangeOf("Bob");
      await drawChains(id, ["Mum", "Bob"]);
      await invite(id, "Carol");
      await accept("Carol");
      const response = await send("Mum", "POST", await addPath(id, "Carol"), undefined, failingApp);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, mailFailed: true });
      await expectValid(id, "Bob", "Carol", "Mum");
    });
  });

  describe("a screen of a Santa that is still open after their person changed", () => {
    const matchChanged = { message: "Your match changed. Ask for the page again." };

    /** Adds one idea to the wishlist of a person and gives its id. */
    async function ideaOf(id: string, name: string): Promise<string> {
      const response = await send(name, "POST", `/exchanges/${id}/ideas`, {
        kind: "text",
        title: "A book",
      });
      expect(response.status).toBe(201);
      return ((await response.json()) as { idea: { id: string } }).idea.id;
    }

    const giftStatus = (name: string, id: string, recipientMemberId: string) =>
      send(name, "PUT", `/exchanges/${id}/my-assignment/gift-status`, {
        status: "bought",
        recipientMemberId,
      });
    const bought = (name: string, method: string, ideaId: string, recipient: string) =>
      send(name, method, `/ideas/${ideaId}/bought?recipient=${recipient}`);

    it("answers 409 and writes nothing onto the new assignment, after a removal", async () => {
      const id = await exchangeOf("Bob", "Alice", "Carol");
      await drawChains(id, ["Mum", "Bob", "Alice", "Carol"]);
      const [bob, alice] = [await memberId(id, "Bob"), await memberId(id, "Alice")];
      const [bobIdea, aliceIdea, carolIdea] = [
        await ideaOf(id, "Bob"),
        await ideaOf(id, "Alice"),
        await ideaOf(id, "Carol"),
      ];
      // The screen of Mum shows Bob. Then Bob leaves, and Mum gives to Alice.
      expect((await bought("Mum", "POST", bobIdea, bob)).status).toBe(200);
      expect((await send("Mum", "DELETE", `/exchanges/${id}/members/${bob}`)).status).toBe(200);

      const requests = [
        await giftStatus("Mum", id, bob),
        await bought("Mum", "POST", bobIdea, bob),
        await bought("Mum", "DELETE", bobIdea, bob),
        // Even on an idea of the new person: the screen still shows Bob.
        await bought("Mum", "POST", aliceIdea, bob),
      ];
      for (const response of requests) {
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual(matchChanged);
      }
      expect((await rowsOf(id)).find((row) => row.santa === "Mum")).toMatchObject({
        person: "Alice",
        giftStatus: "idea",
      });
      const mine = await send("Alice", "GET", `/exchanges/${id}/ideas/mine`);
      expect(await mine.json()).toMatchObject({ boughtCount: 0 });

      // A screen that shows Alice writes as before. An idea of another person stays 404.
      expect((await bought("Mum", "POST", carolIdea, alice)).status).toBe(404);
      expect((await bought("Mum", "POST", aliceIdea, alice)).status).toBe(200);
      expect((await bought("Mum", "DELETE", aliceIdea, alice)).status).toBe(200);
      expect((await giftStatus("Mum", id, alice)).status).toBe(200);
      expect((await bought("Mum", "POST", aliceIdea, "no-id")).status).toBe(400);
    });

    it("answers 409 for the Santa whose person changed when a person was added", async () => {
      const id = await exchangeOf("Bob");
      await drawChains(id, ["Mum", "Bob"]);
      const old = new Map([
        ["Mum", await memberId(id, "Bob")],
        ["Bob", await memberId(id, "Mum")],
      ]);
      await invite(id, "Carol");
      await accept("Carol");
      expect((await send("Mum", "POST", await addPath(id, "Carol"))).status).toBe(200);

      const rows = await rowsOf(id);
      const changed = rows.find((row) => row.person === "Carol")?.santa ?? "";
      const same = changed === "Mum" ? "Bob" : "Mum";
      const stale = await giftStatus(changed, id, old.get(changed) ?? "");
      expect(stale.status).toBe(409);
      expect(await stale.json()).toEqual(matchChanged);
      // The other Santa has the same person: their open screen writes as before.
      expect((await giftStatus(same, id, old.get(same) ?? "")).status).toBe(200);
      expect((await rowsOf(id)).map((row) => [row.santa, row.giftStatus])).toEqual(
        [
          [changed, "idea"],
          [same, "bought"],
          ["Carol", "idea"],
        ].sort(([a = ""], [b = ""]) => a.localeCompare(b)),
      );
    });
  });

  describe("when no repair is possible", () => {
    it("says so for a new person, changes nothing, and a new draw takes the person in", async () => {
      const id = await exchangeOf("Bob", "Alice");
      await drawChains(id, ["Mum", "Bob", "Alice"]);
      await invite(id, "Dave");
      await accept("Dave");
      await excludeLate(id, "Dave", "Mum");
      await excludeLate(id, "Dave", "Bob");
      const before = await rowsOf(id);

      const mails = await mailsOf(async () => {
        const response = await send("Mum", "POST", await addPath(id, "Dave"));
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({
          message: "The exclusions leave no place for this person. Draw again for everyone.",
          needsNewDraw: true,
        });
      });
      expect(mails).toEqual({});
      expect(await rowsOf(id)).toEqual(before);

      // The organizer draws again: the draw takes everyone.
      expect((await send("Mum", "POST", `/exchanges/${id}/draw`, {})).status).toBe(200);
      await expectValid(id, "Alice", "Bob", "Dave", "Mum");
    });

    it("says so for a removal, changes nothing, and a new draw lets the person leave", async () => {
      // Without Bob, Mum must give to Alice (excluded), or take the place of a Santa
      // whose person she may have: only Carol, whose Santa is Alice herself.
      const id = await exchangeOf("Bob", "Alice", "Carol", "Dave", "Erin");
      for (const name of ["Alice", "Dave", "Erin"]) await exclude(id, "Mum", name);
      await drawChains(id, ["Mum", "Bob", "Alice", "Carol"], ["Dave", "Erin"]);
      await everyoneOpens(id, "Mum");
      const before = await rowsOf(id);
      const bob = await memberId(id, "Bob");

      const response = await send("Mum", "DELETE", `/exchanges/${id}/members/${bob}`);
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        message:
          "The exclusions leave no way to close the gap that this person leaves. Draw again for everyone.",
        needsNewDraw: true,
      });
      expect(await rowsOf(id)).toEqual(before);

      // A Santa opened the box: the new draw needs the confirmation, and Bob stays until then.
      const unconfirmed = await send("Mum", "POST", `/exchanges/${id}/draw`, { without: bob });
      expect(unconfirmed.status).toBe(409);
      expect(await unconfirmed.json()).toMatchObject({ needsConfirmation: true });
      expect(await rowsOf(id)).toEqual(before);

      const mails = await mailsOf(async () => {
        const drawn = await send("Mum", "POST", `/exchanges/${id}/draw`, {
          confirm: true,
          without: bob,
        });
        expect(drawn.status).toBe(200);
        expect(await drawn.json()).toEqual({ ok: true, members: 5, mailsFailed: 0 });
      });
      expect(mails).toEqual({
        "Your match is ready": ["Mum", "Alice", "Carol", "Dave", "Erin"].map(emailOf).sort(),
      });
      await expectValid(id, "Alice", "Carol", "Dave", "Erin", "Mum");
      expect((await send("Bob", "GET", `/exchanges/${id}`)).status).toBe(404);
    });

    it("keeps the person when the draw without them is impossible", async () => {
      const id = await exchangeOf("Bob", "Alice", "Carol");
      await exclude(id, "Mum", "Alice");
      await drawChains(id, ["Mum", "Bob", "Alice", "Carol"]);
      const before = await rowsOf(id);
      const bob = await memberId(id, "Bob");

      expect((await send("Mum", "DELETE", `/exchanges/${id}/members/${bob}`)).status).toBe(409);
      const drawn = await send("Mum", "POST", `/exchanges/${id}/draw`, { without: bob });
      expect(drawn.status).toBe(409);
      expect(await rowsOf(id)).toEqual(before);
      expect((await send("Bob", "GET", `/exchanges/${id}`)).status).toBe(200);
    });

    it("refuses a draw without the organizer or without an unknown member", async () => {
      const id = await exchangeOf("Bob", "Alice");
      const requests: [string, number][] = [
        [await memberId(id, "Mum"), 409],
        [crypto.randomUUID(), 404],
        ["no-id", 400],
      ];
      for (const [without, status] of requests) {
        const response = await send("Mum", "POST", `/exchanges/${id}/draw`, { without });
        expect(response.status, without).toBe(status);
      }
      expect((await detailOf(id)).members).toHaveLength(3);
    });
  });

  describe("the bought marks when the Santa of a person changes", () => {
    it("keeps the marks after a removal, and shows the new Santa that they came before", async () => {
      const id = await exchangeOf("Bob", "Alice", "Carol");
      await drawChains(id, ["Mum", "Bob", "Alice", "Carol"]);
      await boughtIdeas(id, "Mum", "Bob", "Alice", "Carol");

      expect((await send("Mum", "DELETE", await removePath(id, "Bob"))).status).toBe(200);
      // Mum gives to Alice now. The marks stay; only Mum's screen says that they came before her.
      expect(await boughtFor(id)).toEqual(["Alice", "Carol", "Mum"]);
      expect(await shownTo(id, "Mum")).toEqual([{ bought: true, boughtBefore: true }]);
      expect(await shownTo(id, "Alice")).toEqual([{ bought: true, boughtBefore: false }]);
      // The owner reads the same mark as before, and no field about it.
      const mine = await send("Alice", "GET", `/exchanges/${id}/ideas/mine`);
      const { ideas: own } = (await mine.json()) as { ideas: Record<string, unknown>[] };
      expect(own.map((idea) => [idea.bought, "boughtBefore" in idea])).toEqual([[true, false]]);

      // When Mum unmarks and marks again, the mark is hers.
      const alice = await memberId(id, "Alice");
      const [idea] = await database.db
        .select({ id: ideas.id })
        .from(ideas)
        .where(eq(ideas.ownerMemberId, alice));
      const path = `/ideas/${idea?.id}/bought?recipient=${alice}`;
      expect((await send("Mum", "DELETE", path)).status).toBe(200);
      expect((await send("Mum", "POST", path)).status).toBe(200);
      expect(await shownTo(id, "Mum")).toEqual([{ bought: true, boughtBefore: false }]);
    });

    it("keeps the marks after an add, and shows the moved person's new Santa that they came before", async () => {
      const id = await exchangeOf("Bob", "Alice", "Carol");
      await drawChains(id, ["Mum", "Bob", "Alice", "Carol"]);
      await boughtIdeas(id, "Mum", "Bob", "Alice", "Carol");
      await invite(id, "Dave");
      await accept("Dave");

      expect((await send("Mum", "POST", await addPath(id, "Dave"))).status).toBe(200);
      expect(await boughtFor(id)).toEqual(["Alice", "Bob", "Carol", "Mum"]);
      // Dave gives to the old person of one Santa: only Dave reads the marks as before him.
      for (const { santa, person } of await rowsOf(id)) {
        const expected =
          person === "Dave" ? [] : [{ bought: true, boughtBefore: santa === "Dave" }];
        expect(await shownTo(id, santa), santa).toEqual(expected);
      }
    });

    it("clears every mark and every gift status on a confirmed new draw, and none on a refused one", async () => {
      const id = await exchangeOf("Bob", "Alice", "Carol");
      await drawChains(id, ["Mum", "Bob", "Alice", "Carol"]);
      await everyoneOpens(id, "Mum", "Bob", "Alice", "Carol");
      await boughtIdeas(id, "Mum", "Bob", "Alice", "Carol");
      const carol = await memberId(id, "Carol");

      const refused = await send("Mum", "POST", `/exchanges/${id}/draw`, { without: carol });
      expect(refused.status).toBe(409);
      expect(await boughtFor(id)).toEqual(["Alice", "Bob", "Carol", "Mum"]);

      const drawn = await send("Mum", "POST", `/exchanges/${id}/draw`, {
        confirm: true,
        without: carol,
      });
      expect(drawn.status).toBe(200);
      expect(await boughtFor(id)).toEqual([]);
      const rows = await expectValid(id, "Alice", "Bob", "Mum");
      expect(rows.every((row) => row.giftStatus === "idea" && !row.revealed)).toBe(true);
    });
  });
});
