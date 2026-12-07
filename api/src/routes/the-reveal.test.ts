import {
  ElfMail,
  END_AFTER_PARTY_MS,
  ExchangeDetail,
  ExchangeList,
  IdeaAnswer,
  MyIdeasAnswer,
  TheReveal,
} from "@secret-santa/shared";
import { ArkErrors, type } from "arktype";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { assignments, exchanges, memberships } from "../db/schema";

import type { MemoryMailTransport } from "../mail/memory";
import {
  changeBeforeExecute,
  fillProfile,
  quietMail,
  signInUser,
  type TestApp,
  testSettings,
} from "../testing";

/*
 * The Reveal (ticket 14): nothing before the end of the exchange, for every role; after it, each
 * member reads their own Santa, their own two threads with names, and each guess judged. The
 * exchange ends by the organizer, or on its own 24 hours after the party.
 */

/** Olga organizes. Dan and Eve accept after the draw and stay out of it. */
const people = ["Olga", "Ann", "Ben", "Cat", "Dan", "Eve"] as const;
type Person = (typeof people)[number];
const emailOf = (person: Person) => `${person.toLowerCase()}.reveal@family.example`;
const NOT_YET = { message: "The Reveal opens when the exchange ends." };
const ENDED = { message: "This exchange ended." };
const HOUR = 60 * 60 * 1000;

function parse<T>(schema: (data: unknown) => T | ArkErrors, body: unknown): T {
  const parsed = schema(body);
  if (parsed instanceof ArkErrors) throw new Error(parsed.summary);
  return parsed;
}

describe("The Reveal", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: TestApp;
  const cookies = new Map<Person, string>();
  const members = new Map<Person, string>();

  const member = (person: Person) => members.get(person) ?? "";
  const send = async (person: Person, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json", cookie: cookies.get(person) ?? "" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  const ok = async (person: Person, method: string, path: string, body?: unknown) => {
    const answer = await send(person, method, path, body);
    if (answer.status >= 300) {
      throw new Error(
        `${method} ${path} answered ${answer.status}: ${JSON.stringify(answer.body)}`,
      );
    }
    return answer.body;
  };

  /** Olga creates an exchange; the others accept; Olga draws with `pairs` when it has them. */
  const exchangeOf = async (
    invitees: readonly Person[],
    pairs?: Partial<Record<Person, Person>>,
  ) => {
    const created = await ok("Olga", "POST", "/api/exchanges", {
      name: "Reveal family",
      budgetMinor: 3000,
      currency: "EUR",
      partyAt: "2099-12-24T18:00:00+01:00",
    });
    const id = parse(type({ exchange: { id: "string" } }), created).exchange.id;
    const at = (path: string) => `/api/exchanges/${id}${path}`;
    const join = async (joining: readonly Person[]) => {
      if (joining.length === 0) return;
      await ok("Olga", "POST", at("/invites"), { emails: joining.map(emailOf) });
      for (const person of joining) {
        const sent = mail.outbox.filter((one) => one.to === emailOf(person)).at(-1);
        const token = sent?.text.split("token=")[1]?.split("\n")[0];
        await ok(person, "POST", "/api/invites/accept", { token });
      }
      const detail = parse(ExchangeDetail, await ok("Olga", "GET", at("")));
      for (const row of detail.members) {
        const person = people.find((one) => one === row.displayName);
        if (person) members.set(person, row.id);
      }
    };
    await join(invitees);
    if (pairs) {
      await ok("Olga", "POST", at("/draw"), {});
      const [drawn] = await database.db
        .select({ drawId: exchanges.currentDrawId })
        .from(exchanges)
        .where(eq(exchanges.id, id));
      const drawId = drawn?.drawId ?? "";
      await database.db.delete(assignments).where(eq(assignments.drawId, drawId));
      await database.db.insert(assignments).values(
        people.flatMap((santa) => {
          const person = pairs[santa];
          if (!person) return [];
          return [{ drawId, santaMemberId: member(santa), recipientMemberId: member(person) }];
        }),
      );
    }
    /** The status and the end of the exchange in the database, without a request that ends it. */
    const stored = async () => {
      const [row] = await database.db
        .select({ status: exchanges.status, endedAt: exchanges.endedAt })
        .from(exchanges)
        .where(eq(exchanges.id, id));
      return row;
    };
    /** Moves the party, as only time can after the draw. */
    const partyAt = (at: Date) =>
      database.db.update(exchanges).set({ partyAt: at }).where(eq(exchanges.id, id));
    return { id, at, join, partyAt, stored };
  };

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = quietMail();
    app = createApp({ db: database.db, mail, settings: testSettings });
    for (const person of people) {
      const cookie = await signInUser(app, mail, emailOf(person));
      await fillProfile(app, cookie, person);
      cookies.set(person, cookie);
    }
  });

  afterAll(async () => {
    await database.close();
  });

  describe("in a family that wrote in Elf Mail", () => {
    const pairs: Partial<Record<Person, Person>> = {
      Olga: "Ann",
      Ann: "Ben",
      Ben: "Cat",
      Cat: "Olga",
    };
    let family: Awaited<ReturnType<typeof exchangeOf>>;
    /** An idea of Ann that Olga, her Santa, marked bought before the end. */
    let annIdea = "";
    /** The Santa of `person` sends a clue; returns its id. */
    const clueTo = async (person: Person, text: string) => {
      const from = people.find((santa) => pairs[santa] === person) ?? "Olga";
      await ok(from, "POST", family.at("/mail/to-person"), {
        personMemberId: member(person),
        kind: "clue",
        text,
      });
      const shown = parse(ElfMail, await ok(person, "GET", family.at("/mail"))).santa.notes;
      return shown.at(-1)?.id ?? "";
    };
    const guess = (person: Person, clueId: string, guessed: Person) =>
      ok(person, "POST", family.at("/mail/guesses"), { clueId, memberId: member(guessed) });

    beforeAll(async () => {
      family = await exchangeOf(["Ann", "Ben", "Cat"], pairs);
      const idea = { kind: "text", title: "Warm socks" };
      annIdea = parse(IdeaAnswer, await ok("Ann", "POST", family.at("/ideas"), idea)).idea.id;
      await ok("Olga", "POST", `/api/ideas/${annIdea}/bought`);
      await ok("Olga", "POST", family.at("/mail/to-person"), {
        personMemberId: member("Ann"),
        kind: "note",
        text: "What size are your socks?",
      });
      const first = await clueTo("Ann", "I am shorter than you.");
      const shown = parse(ElfMail, await ok("Ann", "GET", family.at("/mail"))).santa.notes;
      await ok("Ann", "POST", family.at("/mail/to-santa"), {
        text: "Size 11.",
        replyTo: shown[0]?.id,
      });
      await guess("Ann", first, "Ben");
      await guess("Ann", await clueTo("Ann", "I drew the card on your fridge."), "Olga");
      await clueTo("Ann", "I bake.");

      // Dan and Eve join after the draw and stay out of it. Ben guesses Dan, and then Dan
      // leaves: a removal outside the draw keeps Elf Mail.
      await family.join(["Dan", "Eve"]);
      await guess("Ben", await clueTo("Ben", "I sing."), "Dan");
      await ok("Olga", "DELETE", family.at(`/members/${member("Dan")}`));
    });

    it("answers 404 before the end, for the organizer, a participant, and a member outside the draw", async () => {
      for (const person of ["Olga", "Ann", "Eve"] as const) {
        expect(await send(person, "GET", family.at("/the-reveal")), person).toEqual({
          status: 404,
          body: NOT_YET,
        });
      }
      // A person of another exchange learns nothing either.
      const stranger = await send("Dan", "GET", family.at("/the-reveal"));
      expect(stranger.status).toBe(404);
    });

    describe("after the organizer ends the exchange", () => {
      beforeAll(async () => {
        await ok("Olga", "POST", family.at("/end"));
      });

      it("shows each member their own Santa and their own threads, with each guess judged", async () => {
        const detail = parse(ExchangeDetail, await ok("Ann", "GET", family.at("")));
        const of = (person: Person) => ({
          memberId: member(person),
          displayName: person,
          avatarColor: "amber",
          avatarCharacter: null,
        });
        const note = (mine: boolean, text: string, clue: unknown = null) => ({
          id: expect.any(String),
          mine,
          text,
          sentAt: expect.any(String),
          clue,
        });

        const ann = parse(TheReveal, await ok("Ann", "GET", family.at("/the-reveal")));
        expect(ann).toEqual({
          endedAt: detail.exchange.endedAt,
          santa: {
            member: of("Olga"),
            notes: [
              note(false, "What size are your socks?"),
              note(false, "I am shorter than you.", {
                number: 1,
                guess: { member: of("Ben"), right: false },
              }),
              note(true, "Size 11."),
              note(false, "I drew the card on your fridge.", {
                number: 2,
                guess: { member: of("Olga"), right: true },
              }),
              note(false, "I bake.", { number: 3, guess: null }),
            ],
          },
          person: {
            member: of("Ben"),
            // Ben guessed Dan, who left: the guess names nobody, and it is wrong.
            notes: [note(true, "I sing.", { number: 1, guess: { member: null, right: false } })],
          },
        });

        // Olga, the organizer, reads the same rule: her own Santa and her own threads.
        const olga = parse(TheReveal, await ok("Olga", "GET", family.at("/the-reveal")));
        expect(olga.santa).toEqual({ member: of("Cat"), notes: [] });
        expect(olga.person.member).toEqual(of("Ann"));
        expect(olga.person.notes.map((one) => [one.mine, one.text])).toEqual([
          [true, "What size are your socks?"],
          [true, "I am shorter than you."],
          [false, "Size 11."],
          [true, "I drew the card on your fridge."],
          [true, "I bake."],
        ]);
        expect(olga.person.notes.map((one) => one.clue?.guess ?? null)).toEqual([
          null,
          { member: of("Ben"), right: false },
          null,
          { member: of("Olga"), right: true },
          null,
        ]);
      });

      it("closes the wishlist: a new idea, an order, a change, and a removal answer 409", async () => {
        const writes = [
          await send("Ann", "POST", family.at("/ideas"), { kind: "text", title: "Late" }),
          await send("Ann", "PUT", family.at("/ideas/rank"), { ids: [annIdea] }),
          await send("Ann", "PATCH", `/api/ideas/${annIdea}`, { title: "Changed" }),
          await send("Ann", "DELETE", `/api/ideas/${annIdea}`),
        ];
        for (const answer of writes) expect(answer).toEqual({ status: 409, body: ENDED });
        // Anybody but the owner gets the 404 of before.
        expect((await send("Olga", "PATCH", `/api/ideas/${annIdea}`, { title: "x" })).status).toBe(
          404,
        );
        const mine = parse(MyIdeasAnswer, await ok("Ann", "GET", family.at("/ideas/mine")));
        expect(mine.ideas.map((one) => one.title)).toEqual(["Warm socks"]);
      });

      it("freezes the bought marks: a mark and an unmark answer 409 and change nothing", async () => {
        for (const method of ["POST", "DELETE"]) {
          const answer = await send("Olga", method, `/api/ideas/${annIdea}/bought`);
          expect(answer, method).toEqual({ status: 409, body: ENDED });
        }
        const mine = parse(MyIdeasAnswer, await ok("Ann", "GET", family.at("/ideas/mine")));
        expect(mine.boughtCount).toBe(1);
      });

      it("answers 409 to a member who was not in the draw", async () => {
        expect(await send("Eve", "GET", family.at("/the-reveal"))).toEqual({
          status: 409,
          body: { message: "You were not in the draw, so The Reveal has nothing for you." },
        });
      });

      it("keeps the moment of the end by the organizer when the party time passes", async () => {
        const before = parse(ExchangeDetail, await ok("Ann", "GET", family.at(""))).exchange
          .endedAt;
        await family.partyAt(new Date(Date.now() - 48 * HOUR));
        const after = parse(ExchangeDetail, await ok("Ann", "GET", family.at(""))).exchange;
        expect(after).toMatchObject({ status: "ended", endedAt: before });
      });
    });
  });

  it("refuses a new order of the wishlist in its statement when the exchange ends after the read", async () => {
    const open = await exchangeOf(["Ann"]);
    const add = async (title: string) =>
      parse(IdeaAnswer, await ok("Ann", "POST", open.at("/ideas"), { kind: "text", title })).idea
        .id;
    const first = await add("First");
    const second = await add("Second");
    const racing = createApp({
      db: changeBeforeExecute(database.db, () =>
        database.db.update(exchanges).set({ status: "ended" }).where(eq(exchanges.id, open.id)),
      ),
      mail,
      settings: testSettings,
    });
    const answer = await racing.request(open.at("/ideas/rank"), {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: cookies.get("Ann") ?? "" },
      body: JSON.stringify({ ids: [second, first] }),
    });
    expect({ status: answer.status, body: await answer.json() }).toEqual({
      status: 409,
      body: ENDED,
    });
    const mine = parse(MyIdeasAnswer, await ok("Ann", "GET", open.at("/ideas/mine")));
    expect(mine.ideas.map((one) => one.title)).toEqual(["First", "Second"]);
  });

  describe("a party that has started", () => {
    const PAST = { message: "Choose a party date in the future." };
    const STARTED = { message: "The party has started." };
    afterEach(() => {
      vi.useRealTimers();
    });
    /** The clock of the app (not the one of the database) at `at`. */
    const appClockAt = (at: number) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(at);
    };
    /** Sets the moments of an exchange in setup, and when its members accepted. */
    const setMoments = async (
      id: string,
      moments: { partyAt: Date; drawAt?: Date; acceptedAt?: Date },
    ) => {
      await database.db
        .update(exchanges)
        .set({ partyAt: moments.partyAt, drawAt: moments.drawAt ?? null })
        .where(eq(exchanges.id, id));
      if (moments.acceptedAt) {
        await database.db
          .update(memberships)
          .set({ acceptedAt: moments.acceptedAt })
          .where(eq(memberships.exchangeId, id));
      }
    };

    it("refuses a party date in the past on create and on change", async () => {
      const body = { name: "Too late", budgetMinor: 3000, currency: "EUR" };
      const past = new Date(Date.now() - HOUR).toISOString();
      expect(await send("Olga", "POST", "/api/exchanges", { ...body, partyAt: past })).toEqual({
        status: 400,
        body: PAST,
      });
      const open = await exchangeOf(["Ann"]);
      expect(await send("Olga", "PATCH", open.at(""), { partyAt: past })).toEqual({
        status: 400,
        body: PAST,
      });
      const detail = parse(ExchangeDetail, await ok("Olga", "GET", open.at("")));
      expect(detail.exchange.partyAt).toBe(new Date("2099-12-24T17:00:00Z").toISOString());
    });

    it("draws by hand 1 ms before the party moment, and not at it, not even a confirmed new draw", async () => {
      const party = Date.now() + 60_000;
      const before = await exchangeOf(["Ann"]);
      const at = await exchangeOf(["Ann"]);
      await setMoments(before.id, { partyAt: new Date(party) });
      await setMoments(at.id, { partyAt: new Date(party) });

      appClockAt(party - 1);
      expect((await send("Olga", "POST", before.at("/draw"), {})).status).toBe(200);
      appClockAt(party);
      expect(await send("Olga", "POST", at.at("/draw"), {})).toEqual({
        status: 409,
        body: STARTED,
      });
      expect(await send("Olga", "POST", before.at("/draw"), { confirm: true })).toEqual({
        status: 409,
        body: STARTED,
      });
      expect(await at.stored()).toEqual({ status: "setup", endedAt: null });
    });

    it("refuses the draw in its statement when the party starts after the read", async () => {
      // The route reads a party ahead; the party has started when the statement of the draw runs.
      const late = await exchangeOf(["Ann"]);
      const racing = createApp({
        db: changeBeforeExecute(database.db, () => late.partyAt(new Date(Date.now() - 1_000))),
        mail,
        settings: testSettings,
      });
      const answer = await racing.request(late.at("/draw"), {
        method: "POST",
        headers: { "content-type": "application/json", cookie: cookies.get("Olga") ?? "" },
        body: "{}",
      });
      expect({ status: answer.status, body: await answer.json() }).toEqual({
        status: 409,
        body: STARTED,
      });
      expect(await late.stored()).toEqual({ status: "setup", endedAt: null });
      expect((await send("Ann", "GET", late.at("/the-reveal"))).status).toBe(404);
    });

    it("lets Draw Night draw 1 ms before the party moment, and not at it", async () => {
      const party = Date.now() + 60_000;
      const moments = {
        partyAt: new Date(party),
        drawAt: new Date(party - 10),
        acceptedAt: new Date(party - 20),
      };
      const before = await exchangeOf(["Ann"]);
      const at = await exchangeOf(["Ann"]);
      await setMoments(before.id, moments);
      await setMoments(at.id, moments);

      appClockAt(party - 1);
      const drawn = parse(ExchangeDetail, await ok("Ann", "GET", before.at("")));
      expect(drawn.exchange.status).toBe("drawn");
      appClockAt(party);
      const notDrawn = parse(ExchangeDetail, await ok("Ann", "GET", at.at("")));
      expect(notDrawn.exchange.status).toBe("setup");
      expect(await ok("Ann", "GET", at.at("/my-assignment"))).toEqual({ assignment: null });
      vi.useRealTimers();
      expect(await at.stored()).toEqual({ status: "setup", endedAt: null });
    });

    it("repairs the draw 1 ms before the party moment, and not at it; a removal outside the draw stays", async () => {
      const party = Date.now() + 60_000;
      const family = await exchangeOf(["Ann", "Ben", "Cat"], {
        Olga: "Ann",
        Ann: "Ben",
        Ben: "Cat",
        Cat: "Olga",
      });
      await family.partyAt(new Date(party));
      await family.join(["Dan", "Eve"]);
      await ok("Olga", "POST", family.at("/mail/to-person"), {
        personMemberId: member("Ann"),
        kind: "note",
        text: "Still there?",
      });
      const annThread = async () =>
        parse(ElfMail, await ok("Ann", "GET", family.at("/mail"))).santa.notes.length;
      const revision = async () => {
        const [row] = await database.db
          .select({ revision: exchanges.drawRevision })
          .from(exchanges)
          .where(eq(exchanges.id, family.id));
        return row?.revision;
      };

      appClockAt(party);
      expect(
        await send("Olga", "POST", family.at(`/members/${member("Eve")}/add-to-draw`)),
      ).toEqual({ status: 409, body: STARTED });
      expect(await send("Olga", "DELETE", family.at(`/members/${member("Ann")}`))).toEqual({
        status: 409,
        body: STARTED,
      });
      expect(await revision()).toBe(0);
      expect(await annThread()).toBe(1);
      // Dan is not in the draw: his removal moves no pair.
      expect((await send("Olga", "DELETE", family.at(`/members/${member("Dan")}`))).status).toBe(
        200,
      );
      expect(await annThread()).toBe(1);

      appClockAt(party - 1);
      expect(
        (await send("Olga", "POST", family.at(`/members/${member("Eve")}/add-to-draw`))).status,
      ).toBe(200);
      expect((await send("Olga", "DELETE", family.at(`/members/${member("Ann")}`))).status).toBe(
        200,
      );
      expect(await revision()).toBe(2);
    });

    it("refuses a repair in its statement when the party starts after the read", async () => {
      const family = await exchangeOf(["Ann", "Ben"], { Olga: "Ann", Ann: "Ben", Ben: "Olga" });
      await family.join(["Eve"]);
      const racing = createApp({
        db: changeBeforeExecute(database.db, () => family.partyAt(new Date(Date.now() - 1_000))),
        mail,
        settings: testSettings,
      });
      const answer = await racing.request(family.at(`/members/${member("Eve")}/add-to-draw`), {
        method: "POST",
        headers: { cookie: cookies.get("Olga") ?? "" },
      });
      expect({ status: answer.status, body: await answer.json() }).toEqual({
        status: 409,
        body: STARTED,
      });
      const [row] = await database.db
        .select({ revision: exchanges.drawRevision })
        .from(exchanges)
        .where(eq(exchanges.id, family.id));
      expect(row?.revision).toBe(0);
    });

    it("lets the organizer move a party that started while its draw time has passed", async () => {
      const open = await exchangeOf(["Ann"]);
      await setMoments(open.id, {
        partyAt: new Date(Date.now() - 60_000),
        drawAt: new Date(Date.now() - 120_000),
        acceptedAt: new Date(Date.now() - 180_000),
      });
      const partyAt = "2099-12-24T18:00:00+01:00";
      const moved = await send("Olga", "PATCH", open.at(""), { partyAt });
      expect(moved.status).toBe(200);
      expect(moved.body.exchange).toMatchObject({
        status: "setup",
        partyAt: new Date(partyAt).toISOString(),
      });
    });
  });

  describe("the end on its own", () => {
    it("ends a drawn exchange on the first read of a member 24 hours after the party", async () => {
      const pair = await exchangeOf(["Ann"], { Olga: "Ann", Ann: "Olga" });
      const statusIn = async (person: Person) => {
        const list = parse(ExchangeList, await ok(person, "GET", "/api/exchanges"));
        return list.exchanges.find((one) => one.id === pair.id)?.status;
      };

      await pair.partyAt(new Date(Date.now() - END_AFTER_PARTY_MS + HOUR));
      expect(await statusIn("Ann")).toBe("drawn");
      expect((await send("Ann", "GET", pair.at("/the-reveal"))).status).toBe(404);

      // The first request after the time is a write: it finds Elf Mail closed.
      const party = new Date(Date.now() - END_AFTER_PARTY_MS - HOUR);
      await pair.partyAt(party);
      const late = await send("Ann", "POST", pair.at("/mail/to-person"), {
        personMemberId: member("Olga"),
        kind: "note",
        text: "Too late",
      });
      expect(late).toEqual({
        status: 409,
        body: { message: "Elf Mail closed when the exchange ended." },
      });
      expect(await statusIn("Olga")).toBe("ended");
      const ended = parse(ExchangeDetail, await ok("Olga", "GET", pair.at(""))).exchange;
      expect(ended.endedAt).toBe(new Date(party.getTime() + END_AFTER_PARTY_MS).toISOString());

      const reveal = parse(TheReveal, await ok("Ann", "GET", pair.at("/the-reveal")));
      expect(reveal.santa.member.displayName).toBe("Olga");
      expect(reveal.endedAt).toBe(ended.endedAt);
    });

    it("ends the exchange in the list of a member before any other read", async () => {
      const pair = await exchangeOf(["Ann"], { Olga: "Ann", Ann: "Olga" });
      await pair.partyAt(new Date(Date.now() - END_AFTER_PARTY_MS - HOUR));
      const list = parse(ExchangeList, await ok("Ann", "GET", "/api/exchanges"));
      expect(list.exchanges.find((one) => one.id === pair.id)?.status).toBe("ended");
    });

    it("refuses an invite that is accepted first after the time, and ends the exchange", async () => {
      const pair = await exchangeOf(["Ann"], { Olga: "Ann", Ann: "Olga" });
      await ok("Olga", "POST", pair.at("/invites"), { emails: [emailOf("Eve")] });
      const sent = mail.outbox.filter((one) => one.to === emailOf("Eve")).at(-1);
      const token = sent?.text.split("token=")[1]?.split("\n")[0];
      const party = new Date(Date.now() - END_AFTER_PARTY_MS - HOUR);
      await pair.partyAt(party);

      expect(await send("Eve", "POST", "/api/invites/accept", { token })).toEqual({
        status: 409,
        body: { message: "This exchange ended." },
      });
      expect(await pair.stored()).toEqual({
        status: "ended",
        endedAt: new Date(party.getTime() + END_AFTER_PARTY_MS),
      });
      const detail = parse(ExchangeDetail, await ok("Olga", "GET", pair.at("")));
      const eve = detail.members.find((row) => row.email === emailOf("Eve"));
      expect(eve?.accepted).toBe(false);
    });

    it("refuses a bought mark that comes first after the time, and ends the exchange", async () => {
      const pair = await exchangeOf(["Ann"], { Olga: "Ann", Ann: "Olga" });
      const idea = { kind: "text", title: "A scarf" };
      const id = parse(IdeaAnswer, await ok("Ann", "POST", pair.at("/ideas"), idea)).idea.id;
      await pair.partyAt(new Date(Date.now() - END_AFTER_PARTY_MS - HOUR));
      expect(await send("Olga", "POST", `/api/ideas/${id}/bought`)).toEqual({
        status: 409,
        body: ENDED,
      });
      expect((await pair.stored())?.status).toBe("ended");
      // Anybody but the Santa of the owner gets the 404 of before: the answer tells nobody else
      // that the idea exists.
      expect((await send("Ann", "POST", `/api/ideas/${id}/bought`)).status).toBe(404);
    });

    it("does not end an exchange that was never drawn", async () => {
      const unsorted = await exchangeOf(["Ann"]);
      await unsorted.partyAt(new Date(Date.now() - 72 * HOUR));
      const detail = parse(ExchangeDetail, await ok("Ann", "GET", unsorted.at(""))).exchange;
      expect(detail).toMatchObject({ status: "setup", endedAt: null });
    });
  });
});
