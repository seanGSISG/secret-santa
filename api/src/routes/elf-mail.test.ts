import { ElfMail, NoteToPersonAnswer } from "@secret-santa/shared";
import { ArkErrors, type } from "arktype";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { assignments, exchanges, notes } from "../db/schema";
import { MemoryMailTransport } from "../mail/memory";
import { fillProfile, signInUser, type TestApp, testSettings } from "../testing";

/** The four people. Olga organizes. After the draw: Olga → Ann → Ben → Cat → Olga. */
const people = ["Olga", "Ann", "Ben", "Cat"] as const;
type Person = (typeof people)[number];
const pairs: Record<Person, Person> = { Olga: "Ann", Ann: "Ben", Ben: "Cat", Cat: "Olga" };
const emailOf = (person: Person) => `${person.toLowerCase()}.elf@family.example`;

function parse<T>(schema: (data: unknown) => T | ArkErrors, body: unknown): T {
  const parsed = schema(body);
  if (parsed instanceof ArkErrors) throw new Error(parsed.summary);
  return parsed;
}

describe("Elf Mail", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: TestApp;
  let clock = Date.UTC(2026, 11, 6, 9);
  const cookies = new Map<Person, string>();
  const members = new Map<Person, string>();
  let exchangeId = "";

  const member = (person: Person) => members.get(person) ?? "";
  const at = (path: string) => `/api/exchanges/${exchangeId}${path}`;
  const send = async (person: Person, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "content-type": "application/json", cookie: cookies.get(person) ?? "" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, text, body: text ? JSON.parse(text) : null };
  };
  const readMail = async (person: Person) =>
    parse(ElfMail, (await send(person, "GET", at("/mail"))).body);
  const toPerson = (santa: Person, text: string, kind = "note", to: Person = pairs[santa]) =>
    send(santa, "POST", at("/mail/to-person"), { personMemberId: member(to), kind, text });
  /** The answer of the person, to the last note of their Santa that they can read. */
  const toSanta = async (person: Person, text: string) => {
    const shown = (await readMail(person)).santa.notes.filter((note) => !note.mine);
    const replyTo = shown.at(-1)?.id ?? "00000000-0000-4000-8000-000000000000";
    return send(person, "POST", at("/mail/to-santa"), { text, replyTo });
  };
  const mailsTo = (person: Person) => mail.outbox.filter((one) => one.to === emailOf(person));

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    app = createApp({ db: database.db, mail, settings: testSettings, now: () => clock });
    for (const person of people) {
      const cookie = await signInUser(app, mail, emailOf(person));
      await fillProfile(app, cookie, person);
      cookies.set(person, cookie);
    }
    const created = await send("Olga", "POST", "/api/exchanges", {
      name: "Elf family",
      budgetMinor: 3000,
      currency: "EUR",
      partyAt: "2026-12-24T18:00:00+01:00",
    });
    exchangeId = parse(type({ exchange: { id: "string" } }), created.body).exchange.id;

    // Before the draw, Elf Mail is not open.
    expect((await send("Olga", "GET", at("/mail"))).status).toBe(409);

    await send("Olga", "POST", at("/invites"), { emails: people.slice(1).map(emailOf) });
    for (const person of people.slice(1)) {
      const token = mailsTo(person).at(-1)?.text.split("token=")[1]?.split("\n")[0];
      expect((await send(person, "POST", "/api/invites/accept", { token })).status).toBe(200);
    }
    const detail = await send("Olga", "GET", at(""));
    const rows = parse(type({ members: type({ id: "string", displayName: "string" }).array() }), {
      members: detail.body.members,
    });
    for (const row of rows.members) {
      const person = people.find((one) => one === row.displayName);
      if (person) members.set(person, row.id);
    }
    expect((await send("Olga", "POST", at("/draw"), {})).status).toBe(200);
    const [drawn] = await database.db
      .select({ drawId: exchanges.currentDrawId })
      .from(exchanges)
      .where(eq(exchanges.id, exchangeId));
    const drawId = drawn?.drawId ?? "";
    await database.db.delete(assignments).where(eq(assignments.drawId, drawId));
    await database.db.insert(assignments).values(
      people.map((santa) => ({
        drawId,
        santaMemberId: member(santa),
        recipientMemberId: member(pairs[santa]),
      })),
    );
  });

  afterAll(async () => {
    await database.close();
  });

  it("lets the Santa start, and the person answer only after that", async () => {
    const empty = await readMail("Ann");
    expect(empty.santa.notes).toEqual([]);
    expect(empty.person.person.displayName).toBe("Ben");
    expect(empty.person.revealed).toBe(false);

    expect((await toSanta("Ben", "Hello?")).status).toBe(409);
    expect((await toPerson("Ann", "What size are your socks?")).status).toBe(201);
    expect((await toSanta("Ben", "Size 11.")).status).toBe(201);

    const ben = await readMail("Ben");
    expect(ben.santa.notes.map((note) => [note.mine, note.text])).toEqual([
      [false, "What size are your socks?"],
      [true, "Size 11."],
    ]);
    const ann = await readMail("Ann");
    expect(ann.person.notes.map((note) => [note.mine, note.text])).toEqual([
      [true, "What size are your socks?"],
      [false, "Size 11."],
    ]);
  });

  it("never shows the Santa to the person", async () => {
    const answer = await send("Ben", "GET", at("/mail"));
    for (const secret of ["Ann", emailOf("Ann"), member("Ann")]) {
      expect(answer.text).not.toContain(secret);
    }
  });

  it("refuses a note for a person that the Santa does not buy for", async () => {
    const before = (await database.db.select().from(notes)).length;
    expect((await toPerson("Ann", "Psst", "note", "Cat")).status).toBe(409);
    expect((await toPerson("Ann", "Psst", "note", "Ann")).status).toBe(409);
    expect((await database.db.select().from(notes)).length).toBe(before);
  });

  it("numbers the clues and takes one guess per clue, which the Santa never reads", async () => {
    const first = await toPerson("Cat", "I am taller than you.", "clue");
    expect(parse(NoteToPersonAnswer, first.body).note.clue).toEqual({ number: 1, guessed: false });
    const second = await toPerson("Cat", "I bake.", "clue");
    expect(parse(NoteToPersonAnswer, second.body).note.clue).toEqual({ number: 2, guessed: false });
    const clueId = parse(NoteToPersonAnswer, first.body).note.id;

    const guess = (person: Person, memberId: string, id = clueId) =>
      send(person, "POST", at("/mail/guesses"), { clueId: id, memberId });
    expect((await guess("Olga", member("Olga"))).status).toBe(400);
    expect((await guess("Cat", member("Ben"))).status).toBe(404);
    // A right guess is stored like a wrong one: nothing judges it before The Reveal.
    expect((await guess("Olga", member("Cat"))).status).toBe(200);
    expect((await guess("Olga", member("Ben"))).status).toBe(409);

    const olga = await readMail("Olga");
    expect(olga.santa.notes.map((note) => note.clue)).toEqual([
      { number: 1, guess: member("Cat") },
      { number: 2, guess: null },
    ]);
    const cat = await send("Cat", "GET", at("/mail"));
    expect(parse(ElfMail, cat.body).person.notes.map((note) => note.clue)).toEqual([
      { number: 1, guessed: true },
      { number: 2, guessed: false },
    ]);
    expect(cat.text).not.toContain(member("Cat"));

    // Only the Santa sends a clue.
    const replyTo = parse(NoteToPersonAnswer, second.body).note.id;
    const asPerson = await send("Olga", "POST", at("/mail/to-santa"), {
      text: "x",
      replyTo,
      kind: "clue",
    });
    expect(asPerson.status).toBe(400);
  });

  it("mails the other side once until they read, with a mail that names nobody", async () => {
    const since = mail.outbox.length;
    expect((await toPerson("Olga", "Do you like tea?")).status).toBe(201);
    expect((await toPerson("Olga", "Or coffee?")).status).toBe(201);
    const toAnn = mail.outbox.slice(since).filter((one) => one.to === emailOf("Ann"));
    expect(toAnn.map((one) => one.subject)).toEqual(["Your Secret Santa sent you a note"]);
    expect(toAnn[0]?.text).toContain(`${testSettings.appUrl}/mail?thread=santa`);

    const ann = await readMail("Ann");
    expect(ann.santa.unread).toBe(2);
    expect((await send("Ann", "POST", at("/mail/read"), { thread: "santa" })).status).toBe(200);
    expect((await readMail("Ann")).santa.unread).toBe(0);
    expect((await toPerson("Olga", "Or cocoa?")).status).toBe(201);
    expect(mail.outbox.slice(since).filter((one) => one.to === emailOf("Ann"))).toHaveLength(2);

    expect((await toSanta("Ann", "Tea, please.")).status).toBe(201);
    expect(mailsTo("Olga").at(-1)?.subject).toBe("Your person sent you a note");

    for (const one of mail.outbox.slice(since)) {
      const text = `${one.subject}\n${one.text}\n${one.html}`;
      for (const person of people) {
        expect(text).not.toContain(person);
        expect(text).not.toContain(member(person));
      }
      expect(text).not.toContain("coffee");
    }
  });

  it("refuses an empty, a long, or a fast note", async () => {
    expect((await toPerson("Ben", "   ")).status).toBe(400);
    expect((await toPerson("Ben", "x".repeat(501))).status).toBe(400);
    expect((await toPerson("Ben", "x".repeat(500))).status).toBe(201);
    let last = 0;
    for (let count = 0; count < 30; count += 1) last = (await toPerson("Ben", "Hi")).status;
    expect(last).toBe(429);
    clock += 60_000;
    expect((await toPerson("Ben", "Hi again")).status).toBe(201);
  });

  it("closes the thread of a pair that a removal changes, and starts the new pair empty", async () => {
    // Cat leaves: Ben now buys for Olga. The threads Ben → Cat and Cat → Olga go with their pairs,
    // with the guess of Olga that named Cat. Ann → Ben did not change and keeps its thread.
    const fromCat = (await readMail("Olga")).santa.notes.at(-1)?.id;
    expect((await send("Olga", "DELETE", at(`/members/${member("Cat")}`))).status).toBe(200);
    const ben = await readMail("Ben");
    expect(ben.person.person.displayName).toBe("Olga");
    expect(ben.person.notes).toEqual([]);
    expect((await readMail("Olga")).santa.notes).toEqual([]);
    expect((await readMail("Ann")).person.notes.length).toBeGreaterThan(0);
    const left = await database.db.select({ santa: notes.santaMemberId }).from(notes);
    expect(
      left.filter((row) => row.santa === member("Ben") || row.santa === member("Cat")),
    ).toEqual([]);

    // Ben writes first; an answer that Olga wrote to a note of Cat does not reach Ben.
    expect((await toPerson("Ben", "Hello, Olga.", "note", "Olga")).status).toBe(201);
    const stale = { text: "For Cat", replyTo: fromCat };
    expect((await send("Olga", "POST", at("/mail/to-santa"), stale)).status).toBe(409);
    expect((await toSanta("Olga", "Hello, Santa.")).status).toBe(201);
  });

  it("keeps the threads readable after the end, and takes no new note", async () => {
    await database.db
      .update(exchanges)
      .set({ status: "ended" })
      .where(eq(exchanges.id, exchangeId));
    const olga = await readMail("Olga");
    expect(olga.open).toBe(false);
    expect(olga.person.notes.length).toBeGreaterThan(0);
    expect((await toPerson("Olga", "Too late")).status).toBe(409);
    expect((await toSanta("Olga", "Too late")).status).toBe(409);
  });
});
