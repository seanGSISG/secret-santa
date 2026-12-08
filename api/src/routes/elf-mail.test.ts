import { ElfMail, NoteToPersonAnswer } from "@secret-santa/shared";
import { ArkErrors, type } from "arktype";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { assignments, exchanges, notes } from "../db/schema";
import { afterResponseSettled } from "../http/after-response";
import { MemoryMailTransport } from "../mail/memory";
import type { Mail, MailTransport } from "../mail/transport";
import {
  changeBeforeExecute,
  fillProfile,
  signInUser,
  type TestApp,
  testSettings,
} from "../testing";

/** The four people. Olga organizes. After the draw: Olga → Ann → Ben → Cat → Olga. */
const people = ["Olga", "Ann", "Ben", "Cat"] as const;
type Person = (typeof people)[number];
const pairs: Record<Person, Person> = { Olga: "Ann", Ann: "Ben", Ben: "Cat", Cat: "Olga" };
const emailOf = (person: Person) => `${person.toLowerCase()}.elf@family.example`;
const STARTED_FRESH = "Elf Mail started fresh. Ask for the page again.";

function parse<T>(schema: (data: unknown) => T | ArkErrors, body: unknown): T {
  const parsed = schema(body);
  if (parsed instanceof ArkErrors) throw new Error(parsed.summary);
  return parsed;
}

describe("Elf Mail", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  /** While set, a mail waits for it before it counts as sent: a mail server that hangs. */
  let gate: Promise<void> | undefined;
  const transport: MailTransport = {
    send: async (one: Mail) => {
      if (gate) await gate;
      await mail.send(one);
    },
  };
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
  /** Marks the notes of the other side read, up to the newest note of the thread. */
  const markRead = async (person: Person, thread: "santa" | "person") => {
    const shown = await readMail(person);
    const upTo = (thread === "santa" ? shown.santa : shown.person).notes.at(-1)?.id;
    return send(person, "POST", at("/mail/read"), { thread, upTo });
  };

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    app = createApp({ db: database.db, mail: transport, settings: testSettings, now: () => clock });
    for (const person of people) {
      const cookie = await signInUser(app, mail, emailOf(person));
      await fillProfile(app, cookie, person);
      cookies.set(person, cookie);
    }
    const created = await send("Olga", "POST", "/api/exchanges", {
      name: "Elf family",
      budgetMinor: 3000,
      currency: "EUR",
      partyAt: "2099-12-24T18:00:00+01:00",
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
    expect((await guess("Cat", member("Ben"))).body).toEqual({ message: STARTED_FRESH });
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
    const toAnn = () => mail.outbox.slice(since).filter((one) => one.to === emailOf("Ann"));
    expect((await toPerson("Olga", "Do you like tea?")).status).toBe(201);
    expect((await toPerson("Olga", "Or coffee?")).status).toBe(201);
    await afterResponseSettled();
    expect(toAnn().map((one) => one.subject)).toEqual(["Your Secret Santa sent you a note"]);
    expect(toAnn()[0]?.text).toContain(`${testSettings.appUrl}/mail?thread=santa`);

    // Ann's screen showed the notes up to "Do you like tea?": the later one stays unread.
    const ann = await readMail("Ann");
    expect(ann.santa.unread).toBe(2);
    const tea = ann.santa.notes.find((note) => note.text === "Do you like tea?")?.id;
    const upTo = { thread: "santa", upTo: tea };
    expect((await send("Ann", "POST", at("/mail/read"), upTo)).status).toBe(200);
    expect((await readMail("Ann")).santa.unread).toBe(1);
    expect((await markRead("Ann", "santa")).status).toBe(200);
    expect((await readMail("Ann")).santa.unread).toBe(0);
    expect((await toPerson("Olga", "Or cocoa?")).status).toBe(201);
    await afterResponseSettled();
    expect(toAnn()).toHaveLength(2);

    expect((await toSanta("Ann", "Tea, please.")).status).toBe(201);
    await afterResponseSettled();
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

  it("mails in the language of the reader, never in the one of the anonymous Santa", async () => {
    /** A request of `person` with an `Accept-Language` header. */
    const inLanguage = (person: Person, language: string, path: string, body?: unknown) =>
      app.request(path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "content-type": "application/json",
          "accept-language": language,
          cookie: cookies.get(person) ?? "",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const note = (text: string) => ({ personMemberId: member("Ben"), kind: "note", text });
    const lastToBen = () => mailsTo("Ben").at(-1)?.subject;

    // Ben's app speaks German: his mails are German, though his Santa Ann writes in English.
    expect((await inLanguage("Ben", "de-DE", "/api/me")).status).toBe(200);
    expect((await markRead("Ben", "santa")).status).toBe(200);
    expect((await inLanguage("Ann", "en", at("/mail/to-person"), note("Hi"))).status).toBe(201);
    await afterResponseSettled();
    expect(lastToBen()).toBe("Dein Wichtel hat dir geschrieben");

    // A request of Ben without the header leaves his language as it is.
    expect((await send("Ben", "GET", "/api/me")).status).toBe(200);
    expect((await markRead("Ben", "santa")).status).toBe(200);
    expect((await inLanguage("Ann", "en", at("/mail/to-person"), note("Yo"))).status).toBe(201);
    await afterResponseSettled();
    expect(lastToBen()).toBe("Dein Wichtel hat dir geschrieben");

    // So does a request that accepts no language of the API, though its answer is English.
    expect((await inLanguage("Ben", "fr, en;q=0, de;q=0", "/api/me")).status).toBe(200);
    expect((await markRead("Ben", "santa")).status).toBe(200);
    expect((await inLanguage("Ann", "en", at("/mail/to-person"), note("Salut"))).status).toBe(201);
    await afterResponseSettled();
    expect(lastToBen()).toBe("Dein Wichtel hat dir geschrieben");

    // Ben's app speaks English again: a Santa who writes in German sends no German mail.
    expect((await inLanguage("Ben", "en-GB", "/api/me")).status).toBe(200);
    expect((await markRead("Ben", "santa")).status).toBe(200);
    expect((await inLanguage("Ann", "de", at("/mail/to-person"), note("Hallo"))).status).toBe(201);
    await afterResponseSettled();
    expect(lastToBen()).toBe("Your Secret Santa sent you a note");
  });

  it("tells the Santa the language of their person, never the person the one of their Santa", async () => {
    // The suggested first notes are written in the person's language, so a note that the Santa
    // sends unchanged does not show the language of the Santa.
    const ask = (person: Person, language: string) =>
      app.request("/api/me", {
        headers: { "accept-language": language, cookie: cookies.get(person) ?? "" },
      });
    expect((await ask("Ben", "de")).status).toBe(200);
    expect((await ask("Ann", "en")).status).toBe(200);
    expect((await readMail("Ann")).person.person.locale).toBe("de");
    expect((await ask("Ben", "en")).status).toBe(200);
    expect((await readMail("Ann")).person.person.locale).toBe("en");
    // The person's own answer names no language of their Santa.
    expect(JSON.stringify((await readMail("Ben")).santa)).not.toContain("locale");
  });

  it("answers before the mail goes out, so a note with a mail takes no longer", async () => {
    // Ann read everything, so the next note is worth a mail. The mail server hangs until the
    // test lets it go: a route that waits for its mail never answers here, so no time is
    // measured. The gate opens when the test ends, also when it fails: a mail that hangs must
    // not stop the tests after this one. Vitest does not stop a test that timed out, so the
    // test writes nothing after its one request.
    expect((await markRead("Ann", "santa")).status).toBe(200);
    let release = () => {};
    gate = new Promise((resolve) => {
      release = resolve;
    });
    onTestFinished(async () => {
      gate = undefined;
      release();
      await afterResponseSettled();
    });
    const since = mail.outbox.length;
    expect((await toPerson("Olga", "Snow on the day?")).status).toBe(201);
    expect(mail.outbox.length).toBe(since);

    gate = undefined;
    release();
    await afterResponseSettled();
    expect(mail.outbox.slice(since).map((one) => one.to)).toEqual([emailOf("Ann")]);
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

  it("starts Elf Mail fresh for everyone after a change, and says so until each saw it", async () => {
    const olgaBefore = await readMail("Olga");
    const fromCat = olgaBefore.santa.notes.at(-1)?.id;
    const clueOfCat = olgaBefore.santa.notes.find((note) => note.clue !== null)?.id;
    expect(olgaBefore.restarted).toBe(false);

    // Cat leaves, and Ben now buys for Olga. Every thread of the exchange is empty, also
    // Ann → Ben, which did not change: no thread tells whose Santa changed.
    expect((await send("Olga", "DELETE", at(`/members/${member("Cat")}`))).status).toBe(200);
    expect(await database.db.select().from(notes)).toEqual([]);
    for (const person of ["Olga", "Ann", "Ben"] as const) {
      const fresh = await readMail(person);
      expect(fresh.restarted, person).toBe(true);
      expect([...fresh.santa.notes, ...fresh.person.notes], person).toEqual([]);
    }
    expect((await readMail("Ben")).person.person.displayName).toBe("Olga");

    // A late answer, guess, or note gets the one answer that names no change.
    const late = [
      await send("Olga", "POST", at("/mail/to-santa"), { text: "For Cat", replyTo: fromCat }),
      await send("Olga", "POST", at("/mail/guesses"), {
        clueId: clueOfCat,
        memberId: member("Ann"),
      }),
      await toPerson("Ben", "Still Cat?", "note", "Cat"),
    ];
    for (const answer of late) expect(answer.body).toEqual({ message: STARTED_FRESH });

    // The notice stays until the person saw it.
    expect((await send("Olga", "POST", at("/mail/seen"))).status).toBe(200);
    expect((await readMail("Olga")).restarted).toBe(false);
    expect((await readMail("Ann")).restarted).toBe(true);

    expect((await toPerson("Ben", "Hello, Olga.", "note", "Olga")).status).toBe(201);
    expect((await toSanta("Olga", "Hello, Santa.")).status).toBe(201);
  });

  it("keeps Elf Mail when a member outside the draw leaves", async () => {
    // Dan is invited and never accepts: his removal changes no pair, so nothing restarts.
    const email = "dan.elf@family.example";
    expect((await send("Olga", "POST", at("/invites"), { emails: [email] })).status).toBe(200);
    const detail = await send("Olga", "GET", at(""));
    const listed = parse(
      type({ members: type({ id: "string", "email?": "string | null" }).array() }),
      {
        members: detail.body.members,
      },
    );
    const dan = listed.members.find((row) => row.email === email)?.id;
    const before = await database.db.select().from(notes);
    expect(before.length).toBeGreaterThan(0);
    expect((await send("Olga", "DELETE", at(`/members/${dan}`))).status).toBe(200);
    expect(await database.db.select().from(notes)).toEqual(before);
    expect((await readMail("Olga")).restarted).toBe(false);
  });

  it("refuses a note when Elf Mail starts fresh between the read and the write", async () => {
    // Ann still buys for Ben. A change of the draw commits while her request runs.
    const racing = createApp({
      db: changeBeforeExecute(database.db, () =>
        database.db
          .update(exchanges)
          .set({ drawRevision: sql`${exchanges.drawRevision} + 1` })
          .where(eq(exchanges.id, exchangeId)),
      ),
      mail: transport,
      settings: testSettings,
    });
    const before = (await database.db.select().from(notes)).length;
    const answer = await racing.request(at("/mail/to-person"), {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookies.get("Ann") ?? "" },
      body: JSON.stringify({ personMemberId: member("Ben"), kind: "note", text: "Late" }),
    });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({ message: STARTED_FRESH });
    expect(await database.db.select().from(notes)).toEqual([]);
    expect(before).toBeGreaterThan(0);
  });

  it("keeps the threads readable after the end, and takes no new note", async () => {
    expect((await toPerson("Ben", "One more.", "note", "Olga")).status).toBe(201);
    await database.db
      .update(exchanges)
      .set({ status: "ended" })
      .where(eq(exchanges.id, exchangeId));
    const olga = await readMail("Olga");
    expect(olga.open).toBe(false);
    expect(olga.santa.notes.length).toBeGreaterThan(0);
    expect((await toPerson("Olga", "Too late")).status).toBe(409);
    expect((await toSanta("Olga", "Too late")).status).toBe(409);
  });
});
