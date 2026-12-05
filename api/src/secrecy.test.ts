import { ExchangeDetail, IdeaAnswer } from "@secret-santa/shared";
import { ArkErrors, type } from "arktype";
import { and, eq, ne } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { type Database, openDatabase } from "./db/client";
import { assignments, exchanges, ideas } from "./db/schema";
import { UUID } from "./http/access";
import type { MemoryMailTransport } from "./mail/memory";
import { fillProfile, quietMail, signInUser, type TestApp, testSettings } from "./testing";

/*
 * The secrecy rule of the spec (#4, "What each role may read"), proven on every route of the API.
 *
 * The proof compares two worlds. In both, five people have one drawn exchange with the same
 * profiles, ideas, reveals and gift statuses; only the pairs of the draw differ. For each viewer,
 * their own pair is the same in both worlds, every other pair is different, and so is their own
 * Santa. Each route gets the same requests in both worlds, and the answers must be equal. An answer
 * that differs depends on a pair that the viewer may not know: the assignment of another person,
 * or the Santa of the viewer's ideas. The one exception is the hold-to-view route of the organizer:
 * its answers must differ, because it lists the pairs. That also proves that the comparison sees
 * a pair when an answer holds one.
 *
 * Each idea carries a note of its owner. An answer may hold the notes of the viewer and of the
 * person they buy for, and no others.
 *
 * `cases` holds the requests for every route. The first test compares it with the routes of the
 * app, so a new route fails until it has a case here.
 */

/** The five members. Oriel organizes. The names are rare words, so a search finds no false match. */
const people = ["Oriel", "Annika", "Bertram", "Cosima", "Dorian"] as const;
type Person = (typeof people)[number];
const ORGANIZER = "Oriel";
const invitees = people.filter((person) => person !== ORGANIZER);

/** Who buys for whom: Santa to recipient. */
type Pairs = Record<Person, Person>;

/** The first world. Every viewer compares it with their second world. */
const firstWorld: Pairs = {
  Oriel: "Annika",
  Annika: "Bertram",
  Bertram: "Cosima",
  Cosima: "Dorian",
  Dorian: "Oriel",
};

/**
 * The viewers, each with their second world: their own pair as in the first world, every other
 * pair different. Before the requests, Dorian opens his box and wraps his gift; each viewer marks
 * their own gift bought during their requests. So the two Santas of each viewer did different
 * things, and an answer that told the viewer about their Santa would differ too.
 */
const viewers: { name: Person; role: string; secondWorld: Pairs }[] = [
  {
    name: "Annika",
    role: "a participant",
    secondWorld: {
      Annika: "Bertram",
      Oriel: "Cosima",
      Bertram: "Dorian",
      Cosima: "Oriel",
      Dorian: "Annika",
    },
  },
  {
    name: "Bertram",
    role: "a second participant",
    secondWorld: {
      Bertram: "Cosima",
      Oriel: "Dorian",
      Annika: "Oriel",
      Cosima: "Annika",
      Dorian: "Bertram",
    },
  },
  {
    name: ORGANIZER,
    role: "the organizer",
    secondWorld: {
      Oriel: "Annika",
      Annika: "Dorian",
      Bertram: "Oriel",
      Cosima: "Bertram",
      Dorian: "Cosima",
    },
  },
];

/** The one route whose answers may name the pairs: the hold-to-view list of the organizer. */
const HOLD_TO_VIEW = "GET /api/exchanges/:id/assignments";

const emailOf = (person: Person) => `${person.toLowerCase()}@family.example`;
const titleOf = (person: Person) => `The wish of ${person}`;
const noteOf = (person: Person) => `A note from ${person}`;
const exchangeBody = {
  name: "Family 2026",
  budgetMinor: 5000,
  currency: "EUR",
  partyAt: "2026-12-24T18:00:00+01:00",
};
/** A well-formed id that names no row. */
const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Request = { method: Method; path: string; body?: unknown; cookie?: string };
type Answer = { status: number; location: string | null; body: unknown };
type Send = (request: Request) => Promise<Answer>;
/** One request to a route, made once in each world. A probe that needs a new thing each time makes it first. */
type Probe = (send: Send) => Promise<Answer>;

/** A probe that sends one fixed request. */
const ask =
  (method: Method, path: string, body?: unknown): Probe =>
  (send) =>
    send({ method, path, body });

/**
 * The requests for each route, by its method and path in the app, for one viewer. Requests that
 * name a person or an idea ask about every person: the viewer, the person they buy for, and the
 * Santa of the viewer in each world.
 */
const cases: Record<string, (me: Person) => Probe[]> = {
  "GET /api/health": () => [ask("GET", "/api/health")],
  "GET /api/me": () => [ask("GET", "/api/me")],
  // The profile of the setup, sent again.
  "PUT /api/me/profile": (me) => [
    ask("PUT", "/api/me/profile", {
      displayName: me,
      avatarColor: "amber",
      hints: ["warm socks"],
      pleaseNo: "no candles",
    }),
  ],
  "POST /api/exchanges": () => [ask("POST", "/api/exchanges", exchangeBody)],
  "GET /api/exchanges": () => [ask("GET", "/api/exchanges")],
  "GET /api/exchanges/:id": () => [ask("GET", at(""))],
  "PATCH /api/exchanges/:id": () => [ask("PATCH", at(""), { name: exchangeBody.name })],
  "POST /api/exchanges/:id/invites": () => [
    ask("POST", at("/invites"), { emails: ["newcomer@family.example"] }),
  ],
  "POST /api/exchanges/:id/members/:memberId/invite": () =>
    people.map((person) => ask("POST", at(`/members/${member(person)}/invite`))),
  "POST /api/exchanges/:id/members/:memberId/invite-link": () =>
    people.map((person) => ask("POST", at(`/members/${member(person)}/invite-link`))),
  "DELETE /api/exchanges/:id/members/:memberId": () =>
    people.map((person) => ask("DELETE", at(`/members/${member(person)}`))),
  "POST /api/exchanges/:id/exclusions": () => [
    ask("POST", at("/exclusions"), { a: member("Annika"), b: member("Bertram") }),
  ],
  "DELETE /api/exchanges/:id/exclusions/:exclusionId": () => [
    ask("DELETE", at(`/exclusions/${NO_SUCH_ID}`)),
  ],
  "GET /api/exchanges/:id/draw-check": () => [ask("GET", at("/draw-check"))],
  "POST /api/invites/accept": () =>
    invitees.map((person) => ask("POST", "/api/invites/accept", { token: tokenOf(person) })),
  // Without the confirmation: Dorian opened his box, so the draw answers 409 and the pairs stay.
  "POST /api/exchanges/:id/draw": () => [ask("POST", at("/draw"), {})],
  [HOLD_TO_VIEW]: () => [ask("GET", at("/assignments"))],
  "GET /api/exchanges/:id/my-assignment": () => [ask("GET", at("/my-assignment"))],
  "POST /api/link-preview": () => [
    ask("POST", "/api/link-preview", { url: "https://shop.example/scarf" }),
  ],
  // The new idea goes again before the second world, so that it gets the same rank there.
  "POST /api/exchanges/:id/ideas": (me) => [
    async (send) => {
      const answer = await send({
        method: "POST",
        path: at("/ideas"),
        body: { kind: "text", title: "A new idea" },
      });
      await removeNewIdeas(me);
      return answer;
    },
  ],
  "GET /api/exchanges/:id/ideas/mine": () => [ask("GET", at("/ideas/mine"))],
  "PUT /api/exchanges/:id/ideas/rank": (me) => [
    ask("PUT", at("/ideas/rank"), { ids: [idea(me)] }),
    ask("PUT", at("/ideas/rank"), { ids: people.map(idea) }),
  ],
  "PATCH /api/ideas/:id": () =>
    people.map((person) => ask("PATCH", `/api/ideas/${idea(person)}`, { title: titleOf(person) })),
  // The ideas of the others stay (the answer is 404); the viewer removes a new idea of their own.
  "DELETE /api/ideas/:id": (me) => [
    ...people
      .filter((person) => person !== me)
      .map((person) => ask("DELETE", `/api/ideas/${idea(person)}`)),
    async (send) => send({ method: "DELETE", path: `/api/ideas/${await newIdea(me)}` }),
  ],
  "POST /api/exchanges/:id/my-assignment/reveal": () => [ask("POST", at("/my-assignment/reveal"))],
  "GET /api/exchanges/:id/progress": () => [ask("GET", at("/progress"))],
  "GET /api/exchanges/:id/person/ideas": () => [ask("GET", at("/person/ideas"))],
  "POST /api/ideas/:id/bought": () =>
    people.map((person) => ask("POST", `/api/ideas/${idea(person)}/bought`)),
  "DELETE /api/ideas/:id/bought": () =>
    people.map((person) => ask("DELETE", `/api/ideas/${idea(person)}/bought`)),
  "PUT /api/exchanges/:id/my-assignment/gift-status": () => [
    ask("PUT", at("/my-assignment/gift-status"), { status: "bought" }),
  ],
  "POST /api/auth/link": (me) => [
    ask("POST", "/api/auth/link", { email: `${me.toLowerCase()}.asks@elsewhere.example` }),
  ],
  "GET /api/auth/magic-link/verify": (me) => [
    async (send) => send({ method: "GET", path: await newSignInLink(me) }),
  ],
  "POST /api/auth/sign-out": (me) => [
    async (send) =>
      send({
        method: "POST",
        path: "/api/auth/sign-out",
        cookie: await signInUser(app, mail, emailOf(me)),
      }),
  ],
};

let database: Database;
let mail: MemoryMailTransport;
let app: TestApp;
let exchangeId: string;
let drawId: string;
const cookies = new Map<Person, string>();
const memberIds = new Map<Person, string>();
const ideaIds = new Map<Person, string>();
const tokens = new Map<Person, string>();
/** The ids of the setup. Any other id in an answer is new: the request made it. */
let known = new Set<string>();
/** The end of the setup. A later time in an answer is new: the request made it. */
let probesStart = 0;
/** The length of the outbox before the draw. */
let atDraw = 0;
/** Every line that the server wrote to the console during the run. */
const logLines: string[] = [];
/** The pairs in the database now. */
let currentWorld: Pairs | undefined;

function of<T>(map: Map<Person, T>, person: Person): T {
  const value = map.get(person);
  if (value === undefined) throw new Error(`The setup has nothing for ${person}.`);
  return value;
}
const member = (person: Person) => of(memberIds, person);
const idea = (person: Person) => of(ideaIds, person);
const tokenOf = (person: Person) => of(tokens, person);
const at = (path: string) => `/api/exchanges/${exchangeId}${path}`;

function personNamed(name: string | null | undefined): Person {
  const person = people.find((one) => one === name);
  if (!person) throw new Error(`${name} is not a member of the setup.`);
  return person;
}

function personOfMember(memberId: string): Person {
  const person = people.find((one) => memberIds.get(one) === memberId);
  if (!person) throw new Error(`The member ${memberId} is not in the setup.`);
  return person;
}

/** Reads a body with a schema of the shared part, or throws with the summary of the errors. */
function parse<T>(schema: (data: unknown) => T | ArkErrors, body: unknown): T {
  const parsed = schema(body);
  if (parsed instanceof ArkErrors) throw new Error(parsed.summary);
  return parsed;
}

/** Sends one request as the viewer, or with the cookie that the request names. */
async function send(viewer: Person, request: Request): Promise<Answer> {
  const response = await app.request(
    request.path,
    {
      method: request.method,
      headers: {
        "content-type": "application/json",
        cookie: request.cookie ?? of(cookies, viewer),
      },
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
    },
    // The limiter of the sign-in link reads the address of the connection.
    { remoteAddress: "198.51.100.20" },
  );
  // A redirect of the sign-in library says JSON and has no body.
  const text = await response.text();
  const body: unknown =
    response.headers.get("content-type")?.includes("json") && text ? JSON.parse(text) : text;
  return { status: response.status, location: response.headers.get("location"), body };
}

/** Sends one request of the setup and returns its body; any status but 2xx stops the setup. */
async function setUp(person: Person, method: Method, path: string, body?: unknown) {
  const answer = await send(person, { method, path, body });
  if (answer.status >= 300) {
    throw new Error(`${method} ${path} answered ${answer.status}: ${JSON.stringify(answer.body)}`);
  }
  return answer.body;
}

/**
 * Makes `pairs` the pairs of the draw, as a draw with another random outcome would. Each Santa
 * keeps their own reveal and gift status: only the recipients move.
 */
async function usePairs(pairs: Pairs) {
  if (currentWorld === pairs) return;
  const db = database.db;
  const rows = await db.select().from(assignments).where(eq(assignments.drawId, drawId));
  await db.delete(assignments).where(eq(assignments.drawId, drawId));
  await db.insert(assignments).values(
    rows.map((row) => ({
      ...row,
      recipientMemberId: member(pairs[personOfMember(row.santaMemberId)]),
    })),
  );
  currentWorld = pairs;
}

/** Adds a new idea of the person and returns its id. */
async function newIdea(person: Person): Promise<string> {
  const body = await setUp(person, "POST", at("/ideas"), { kind: "text", title: "To remove" });
  return parse(IdeaAnswer, body).idea.id;
}

/** Removes the ideas of the person that the setup did not make. */
async function removeNewIdeas(person: Person) {
  await database.db
    .delete(ideas)
    .where(and(eq(ideas.ownerMemberId, member(person)), ne(ideas.id, idea(person))));
}

/** Asks for a sign-in link for the person and returns it, without opening it. */
async function newSignInLink(person: Person): Promise<string> {
  await setUp(person, "POST", "/api/auth/link", { email: emailOf(person) });
  const link = mail.outbox
    .filter((sent) => sent.to === emailOf(person))
    .at(-1)
    ?.text.split("\n")
    .find((line) => line.startsWith("http"));
  if (!link) throw new Error(`No sign-in link for ${person}.`);
  return link;
}

/** The token of the last invite mail to one address. */
function lastInviteToken(email: string): string {
  const link = mail.outbox
    .filter((sent) => sent.to === email && sent.text.includes("/join?token="))
    .at(-1)
    ?.text.split("\n")
    .find((line) => line.includes("/join?token="));
  const token = link?.split("token=")[1];
  if (!token) throw new Error(`No invite token in the mails to ${email}.`);
  return token;
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * The answer with what the request itself made (a new id, a time after the setup) replaced by a
 * placeholder, so that the answers of the two worlds compare. Every id and time of the setup stays.
 */
function mask(value: unknown): unknown {
  if (typeof value === "string") {
    if (UUID.test(value) && !known.has(value)) return "<new id>";
    const time = ISO_TIME.test(value) ? Date.parse(value) : Number.NaN;
    if (time >= probesStart && time <= Date.now()) return "<new time>";
    return value;
  }
  if (Array.isArray(value)) return value.map(mask);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mask(item)]));
  }
  return value;
}

describe("the secrecy rule", () => {
  beforeAll(async () => {
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logLines.push(args.map(String).join(" "));
      });
    }
    database = await openDatabase({ memory: true });
    mail = quietMail();
    app = createApp({
      db: database.db,
      mail,
      settings: testSettings,
      // One public address and one shop page: no network.
      linkPreview: {
        resolve: async () => [{ address: "203.0.113.10", family: 4 }],
        fetch: async () =>
          new Response("<html><head><title>A warm scarf</title></head></html>", {
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
      },
    });

    // The sign-in allows 5 links per address in 15 minutes. Each person uses one here; each viewer
    // uses two more for the verify route and two for the sign-out route.
    for (const person of people) {
      const cookie = await signInUser(app, mail, emailOf(person));
      await fillProfile(app, cookie, person);
      cookies.set(person, cookie);
    }
    const created = await setUp(ORGANIZER, "POST", "/api/exchanges", exchangeBody);
    exchangeId = parse(type({ exchange: { id: "string" } }), created).exchange.id;
    await setUp(ORGANIZER, "POST", at("/invites"), { emails: invitees.map(emailOf) });
    for (const person of invitees) {
      tokens.set(person, lastInviteToken(emailOf(person)));
      await setUp(person, "POST", "/api/invites/accept", { token: tokenOf(person) });
    }
    for (const person of people) {
      const body = { kind: "text", title: titleOf(person), note: noteOf(person) };
      const answer = await setUp(person, "POST", at("/ideas"), body);
      ideaIds.set(person, parse(IdeaAnswer, answer).idea.id);
    }
    const detail = parse(ExchangeDetail, await setUp(ORGANIZER, "GET", at("")));
    for (const row of detail.members) memberIds.set(personNamed(row.displayName), row.id);

    atDraw = mail.outbox.length;
    await setUp(ORGANIZER, "POST", at("/draw"), {});
    const [exchange] = await database.db
      .select({ currentDrawId: exchanges.currentDrawId })
      .from(exchanges)
      .where(eq(exchanges.id, exchangeId));
    if (!exchange?.currentDrawId) throw new Error("The draw saved nothing.");
    drawId = exchange.currentDrawId;
    await usePairs(firstWorld);

    // Dorian opens his box, wraps his gift, and marks the idea of Oriel, his person in the first
    // world. The mark stays on the idea in both worlds, as it would after any draw.
    await setUp("Dorian", "POST", at("/my-assignment/reveal"));
    await setUp("Dorian", "PUT", at("/my-assignment/gift-status"), { status: "wrapped" });
    await setUp("Dorian", "POST", `/api/ideas/${idea(ORGANIZER)}/bought`);

    known = new Set([exchangeId, ...memberIds.values(), ...ideaIds.values()]);
    probesStart = Date.now();
  }, 30_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await database.close();
  });

  it("has a case for every route of the API, and no case for a route that does not exist", () => {
    // `app.use` registers a middleware with the method ALL; each route of the API names its method.
    const routes = new Set(
      app.routes
        .filter((route) => route.method !== "ALL")
        .map((route) => `${route.method} ${route.path}`),
    );
    expect(Object.keys(cases).sort()).toEqual([...routes].sort());
  });

  describe.each(viewers)("as $name, $role", (viewer) => {
    const recipient = firstWorld[viewer.name];
    const mayNamePairs = (route: string) => route === HOLD_TO_VIEW && viewer.name === ORGANIZER;

    it.each(Object.entries(cases))("%s", async (route, probesFor) => {
      for (const probe of probesFor(viewer.name)) {
        const asViewer: Send = (request) => send(viewer.name, request);
        await usePairs(firstWorld);
        const inFirst = await probe(asViewer);
        await usePairs(viewer.secondWorld);
        const inSecond = await probe(asViewer);

        for (const answer of [inFirst, inSecond]) {
          const text = JSON.stringify(answer);
          for (const person of people) {
            if (person === viewer.name || person === recipient) continue;
            expect(text, `the note of ${person}`).not.toContain(noteOf(person));
          }
        }
        if (mayNamePairs(route)) {
          expect(inFirst.status).toBe(200);
          expect(mask(inSecond)).not.toEqual(mask(inFirst));
        } else {
          expect(mask(inSecond), "an answer that depends on the pairs").toEqual(mask(inFirst));
        }
      }
    });
  });

  it("sends no mail from the draw on that names a member other than its addressee", () => {
    const sent = mail.outbox.slice(atDraw);
    expect(sent.filter((one) => one.subject === "Your match is ready")).toHaveLength(people.length);
    for (const one of sent) {
      const text = `${one.subject}\n${one.text}\n${one.html}`;
      for (const person of people) {
        if (emailOf(person) === one.to) continue;
        expect(text, one.subject).not.toContain(person);
        expect(text, one.subject).not.toContain(emailOf(person));
      }
    }
  });

  it("writes no line to the server log that names a member", () => {
    // The draw writes one line, so the capture works.
    expect(logLines.some((line) => line.startsWith("draw completed for exchange"))).toBe(true);
    for (const line of logLines) {
      for (const person of people) {
        expect(line).not.toContain(person);
        expect(line).not.toContain(emailOf(person));
        expect(line).not.toContain(member(person));
      }
    }
  });
});
