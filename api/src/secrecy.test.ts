import { format } from "node:util";
import { ElfMail, ExchangeDetail, ExchangeProgress, IdeaAnswer } from "@secret-santa/shared";
import { ArkErrors, type } from "arktype";
import { and, eq, ne } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "./app";
import { openDatabase } from "./db/client";
import { assignments, exchanges, ideas, memberships, user } from "./db/schema";
import { UUID } from "./http/access";
import { afterResponseSettled } from "./http/after-response";
import { INVITE_ONLY_ANSWER_MS } from "./routes/auth";
import { fillProfile, quietMail, signInUser, testSettings } from "./testing";

/*
 * The secrecy rule of the spec (#4, "What each role may read"), proven on every route of the API.
 *
 * The proof compares two worlds. Each world is its own database, built by the same requests: five
 * people, one exchange, the same profiles and ideas, the draw, and the same steps after it. Only
 * the pairs of the draw differ: the test sets them right after the draw, in place of its random
 * source. For each viewer, their own pair is the same in both worlds, every other pair is
 * different, and so is their own Santa. Each route then gets the same requests in both worlds, and
 * the answers must be equal. An answer that differs depends on a pair that the viewer may not
 * know: the assignment of another person, or the Santa of the viewer's ideas. The one exception is
 * the hold-to-view route of the organizer: its answers must differ, because it lists the pairs.
 * That also proves that the comparison sees a pair when an answer holds one.
 *
 * The ids differ between two databases, so the comparison names each id of the setup by what it
 * is (`<member Annika>`), an id that no setup made by `<new id>`, and each time by `<time>`.
 *
 * Each idea carries a note of its owner. An answer may hold the notes of the viewer and of the
 * person they buy for, and no others.
 *
 * In Elf Mail every pair does the same in every world: the Santa asks and sends a clue, and the
 * person answers, guesses, and reads. So the thread of a viewer with their Santa reads the same
 * in both worlds, though the Santa differs, unless an answer gives the Santa away.
 *
 * The Reveal is the one route that names the Santa of the viewer, after the end of the exchange.
 * Its case below runs before the end; a test of its own reads it after the end.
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
 * pair different. After the draw, in every world, Dorian opens his box and wraps his gift, and the
 * Santa of Oriel marks Oriel's idea bought. So the two Santas of each viewer did different things,
 * and an answer that told the viewer about their Santa would differ too.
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
/** The person who accepts after the draw, for the change that adds a person. */
const LATECOMER = "Latecomer";
const LATE_EMAIL = "latecomer@family.example";
const titleOf = (person: Person) => `The wish of ${person}`;
const noteOf = (person: Person) => `A note from ${person}`;
const exchangeBody = {
  name: "Family 2026",
  budgetMinor: 5000,
  currency: "EUR",
  partyAt: "2099-12-24T18:00:00+01:00",
};
/** A well-formed id that names no row. */
const NO_SUCH_ID = "00000000-0000-4000-8000-000000000000";
/** A draw time a day ahead, the same in every world. */
const LATER = new Date(Date.now() + 86_400_000).toISOString();

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Request = { method: Method; path: string; body?: unknown; cookie?: string };
type Answer = { status: number; location: string | null; body: unknown };
type Send = (request: Request) => Promise<Answer>;
/** One request to a route. A probe that needs a new thing each time makes it first. */
type Probe = (send: Send) => Promise<Answer>;

/** A probe that sends one fixed request. */
const ask =
  (method: Method, path: string, body?: unknown): Probe =>
  (send) =>
    send({ method, path, body });

/**
 * The requests for each route, by its method and path in the app, for one viewer in one world.
 * Requests that name a person or an idea ask about every person: the viewer, the person they buy
 * for, and the Santa of the viewer in each world.
 */
const cases: Record<string, (me: Person, w: World) => Probe[]> = {
  "GET /api/health": () => [ask("GET", "/api/health")],
  "GET /api/me": () => [ask("GET", "/api/me")],
  // The worlds have no avatar storage: an empty list, and a 404 for each image.
  "GET /api/avatars": () => [ask("GET", "/api/avatars")],
  "GET /api/avatars/:id": () => [ask("GET", "/api/avatars/rudolph")],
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
  "GET /api/exchanges/:id": (_, w) => [ask("GET", w.at(""))],
  // The exchange is drawn, so the new draw time of Draw Night is refused too.
  "PATCH /api/exchanges/:id": (_, w) => [
    ask("PATCH", w.at(""), { name: exchangeBody.name }),
    ask("PATCH", w.at(""), { drawAt: LATER }),
  ],
  "POST /api/exchanges/:id/invites": (_, w) => [
    ask("POST", w.at("/invites"), { emails: ["newcomer@family.example"] }),
  ],
  "POST /api/exchanges/:id/members/:memberId/invite": (_, w) =>
    people.map((person) => ask("POST", w.at(`/members/${w.member(person)}/invite`))),
  "POST /api/exchanges/:id/members/:memberId/invite-link": (_, w) =>
    people.map((person) => ask("POST", w.at(`/members/${w.member(person)}/invite-link`))),
  // Every member of the setup joined, so each answer of the organizer is the 409 of a person
  // whose profile is their own. `secrecy-invited.test.ts` reads the route for an invited person.
  "PATCH /api/exchanges/:id/members/:memberId": (_, w) =>
    people.map((person) =>
      ask("PATCH", w.at(`/members/${w.member(person)}`), {
        displayName: "Renamed",
        avatarColor: "pine",
      }),
    ),
  "POST /api/exchanges/:id/exclusions": (_, w) => [
    ask("POST", w.at("/exclusions"), { a: w.member("Annika"), b: w.member("Bertram") }),
    ask("POST", w.at("/exclusions"), {
      a: w.member("Annika"),
      b: w.member("Bertram"),
      oneWay: true,
    }),
  ],
  "DELETE /api/exchanges/:id/exclusions/:exclusionId": (_, w) => [
    ask("DELETE", w.at(`/exclusions/${NO_SUCH_ID}`)),
  ],
  "GET /api/exchanges/:id/draw-check": (_, w) => [ask("GET", w.at("/draw-check"))],
  // The preview names pairs, as the hold-to-view list does: only the organizer gets one, and
  // only before the first draw. The exchange of the setup is drawn, so every answer here is a
  // refusal that says nothing about the pairs. `draw.test.ts` reads the route before the draw.
  "POST /api/exchanges/:id/draw/preview": (me, w) => [
    ask("POST", w.at("/draw/preview"), {}),
    ask("POST", w.at("/draw/preview"), {
      pins: [{ santa: w.member(me), recipient: w.member(firstWorld[me]) }],
    }),
  ],
  "POST /api/invites/accept": (_, w) =>
    invitees.map((person) => ask("POST", "/api/invites/accept", { token: w.token(person) })),
  // Every invite of the setup was accepted, so each answer is the 404 of a used token.
  "POST /api/invites/preview": (_, w) =>
    invitees.map((person) => ask("POST", "/api/invites/preview", { token: w.token(person) })),
  // Without the confirmation: Dorian opened his box, so the draw answers 409 and the pairs stay.
  // The first draw of a page from before the draw changes nothing either.
  "POST /api/exchanges/:id/draw": (_, w) => [
    ask("POST", w.at("/draw"), {}),
    ask("POST", w.at("/draw"), { first: true }),
  ],
  [HOLD_TO_VIEW]: (_, w) => [ask("GET", w.at("/assignments"))],
  "GET /api/exchanges/:id/my-assignment": (_, w) => [ask("GET", w.at("/my-assignment"))],
  "POST /api/link-preview": () => [
    ask("POST", "/api/link-preview", { url: "https://shop.example/scarf" }),
  ],
  // The new idea goes again, so that the wishlist of the viewer is the one of the setup.
  "POST /api/exchanges/:id/ideas": (me, w) => [
    async (send) => {
      const body = { kind: "text", title: "A new idea" };
      const answer = await send({ method: "POST", path: w.at("/ideas"), body });
      await w.removeNewIdeas(me);
      return answer;
    },
  ],
  "GET /api/exchanges/:id/ideas/mine": (_, w) => [ask("GET", w.at("/ideas/mine"))],
  "PUT /api/exchanges/:id/ideas/rank": (me, w) => [
    ask("PUT", w.at("/ideas/rank"), { ids: [w.idea(me)] }),
    ask("PUT", w.at("/ideas/rank"), { ids: people.map(w.idea) }),
  ],
  "PATCH /api/ideas/:id": (_, w) =>
    people.map((person) =>
      ask("PATCH", `/api/ideas/${w.idea(person)}`, { title: titleOf(person) }),
    ),
  // The ideas of the others stay (the answer is 404); the viewer removes a new idea of their own.
  "DELETE /api/ideas/:id": (me, w) => [
    ...people
      .filter((person) => person !== me)
      .map((person) => ask("DELETE", `/api/ideas/${w.idea(person)}`)),
    async (send) => send({ method: "DELETE", path: `/api/ideas/${await w.newIdea(me)}` }),
  ],
  "POST /api/exchanges/:id/my-assignment/reveal": (_, w) => [
    ask("POST", w.at("/my-assignment/reveal")),
  ],
  "GET /api/exchanges/:id/progress": (_, w) => [ask("GET", w.at("/progress"))],
  "GET /api/exchanges/:id/person/ideas": (_, w) => [ask("GET", w.at("/person/ideas"))],
  // Each write also goes with every person as the one that the screen of the viewer shows:
  // the 409 for another person than their own must not depend on the idea or on a hidden pair.
  "POST /api/ideas/:id/bought": (_, w) => [
    ...people.map((person) => ask("POST", `/api/ideas/${w.idea(person)}/bought`)),
    ...boughtForEveryShownPerson("POST", w),
  ],
  "DELETE /api/ideas/:id/bought": (_, w) => [
    ...people.map((person) => ask("DELETE", `/api/ideas/${w.idea(person)}/bought`)),
    ...boughtForEveryShownPerson("DELETE", w),
  ],
  "GET /api/exchanges/:id/mail": (_, w) => [ask("GET", w.at("/mail"))],
  // A note to every person: only the viewer's own person takes it, and the 409 for any other
  // person must not depend on who that person is.
  "POST /api/exchanges/:id/mail/to-person": (_, w) =>
    people.map((person) =>
      ask("POST", w.at("/mail/to-person"), {
        personMemberId: w.member(person),
        kind: "note",
        text: "One more question",
      }),
    ),
  // An answer that names the clue of every person: only the clue in the viewer's own thread
  // with their Santa takes it, and the 409 for any other clue must not depend on who sent it.
  "POST /api/exchanges/:id/mail/to-santa": (_, w) =>
    people.map((person) =>
      ask("POST", w.at("/mail/to-santa"), { text: "One more answer", replyTo: w.clue(person) }),
    ),
  // Up to the clue of every person, on both threads: only a note of the viewer's own thread
  // marks anything, and the answer is the same either way.
  "POST /api/exchanges/:id/mail/read": (_, w) =>
    people.flatMap((person) => [
      ask("POST", w.at("/mail/read"), { thread: "santa", upTo: w.clue(person) }),
      ask("POST", w.at("/mail/read"), { thread: "person", upTo: w.clue(person) }),
    ]),
  "POST /api/exchanges/:id/mail/seen": (_, w) => [ask("POST", w.at("/mail/seen"))],
  // A guess on the clue to every person: the viewer guessed on their own in the setup, and a
  // clue of another thread is not theirs, whoever sent it (409 both).
  "POST /api/exchanges/:id/mail/guesses": (_, w) => [
    ...people.map((person) =>
      ask("POST", w.at("/mail/guesses"), { clueId: w.clue(person), memberId: w.member("Cosima") }),
    ),
    ask("POST", w.at("/mail/guesses"), { clueId: NO_SUCH_ID, memberId: w.member("Cosima") }),
  ],
  // Before the end The Reveal answers nothing, for every role. The test of The Reveal below
  // reads it after the end, where each answer names the Santa of the viewer.
  "GET /api/exchanges/:id/the-reveal": (_, w) => [ask("GET", w.at("/the-reveal"))],
  "PUT /api/exchanges/:id/my-assignment/gift-status": (_, w) => [
    ask("PUT", w.at("/my-assignment/gift-status"), { status: "bought" }),
    ...people.map((person) =>
      ask("PUT", w.at("/my-assignment/gift-status"), {
        status: "bought",
        recipientMemberId: w.member(person),
      }),
    ),
  ],
  "POST /api/auth/link": (me) => [
    ask("POST", "/api/auth/link", { email: `${me.toLowerCase()}.asks@elsewhere.example` }),
  ],
  "GET /api/auth/magic-link/verify": (me, w) => [
    async (send) => send({ method: "GET", path: await w.newSignInLink(me) }),
  ],
  "POST /api/auth/sign-out": (me, w) => [
    async (send) =>
      send({ method: "POST", path: "/api/auth/sign-out", cookie: await w.signIn(me) }),
  ],
  // The two changes after the draw come last: as the organizer they change the exchange for
  // real, and no other case reads it afterwards (only the test of a new draw at the end). A person who accepted after the draw goes
  // into the draw, then every person leaves. The answers carry no count that depends on the
  // pairs; the mails of the changes are read by the test of the mails below.
  "POST /api/exchanges/:id/members/:memberId/add-to-draw": (_, w) => [
    ...people.map((person) => ask("POST", w.at(`/members/${w.member(person)}/add-to-draw`))),
    async (send) =>
      send({ method: "POST", path: w.at(`/members/${await w.lateMember()}/add-to-draw`) }),
  ],
  "DELETE /api/exchanges/:id/members/:memberId": (_, w) => [
    ask("DELETE", w.at(`/members/${NO_SUCH_ID}`)),
    ...people.map((person) => ask("DELETE", w.at(`/members/${w.member(person)}`))),
  ],
  // The end comes after every other case: as the organizer it ends the exchange for real, and
  // an ended exchange refuses most changes. The answer is the exchange with the moment of the
  // end: no member, no count, no pair. The second request finds the end done.
  "POST /api/exchanges/:id/end": (_, w) => [ask("POST", w.at("/end")), ask("POST", w.at("/end"))],
};

/** A bought mark on the idea of every person, with every person as the one that the screen shows. */
function boughtForEveryShownPerson(method: "POST" | "DELETE", w: World): Probe[] {
  return people.flatMap((owner) =>
    people.map((shown) =>
      ask(method, `/api/ideas/${w.idea(owner)}/bought?recipient=${w.member(shown)}`),
    ),
  );
}

/** Reads a body with a schema of the shared part, or throws with the summary of the errors. */
function parse<T>(schema: (data: unknown) => T | ArkErrors, body: unknown): T {
  const parsed = schema(body);
  if (parsed instanceof ArkErrors) throw new Error(parsed.summary);
  return parsed;
}

function of<T>(map: Map<Person, T>, person: Person): T {
  const value = map.get(person);
  if (value === undefined) throw new Error(`The setup has nothing for ${person}.`);
  return value;
}

function personNamed(name: string | null | undefined): Person {
  const person = people.find((one) => one === name);
  if (!person) throw new Error(`${name} is not a member of the setup.`);
  return person;
}

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

type World = Awaited<ReturnType<typeof buildWorld>>;

/**
 * Builds one world: its own database and app, the five people with their profiles, the exchange,
 * one idea of each person, the draw with `pairs`, and the same steps after the draw. Every world
 * gets the same requests in the same order; only the pairs differ.
 */
async function buildWorld(pairs: Pairs) {
  const database = await openDatabase({ memory: true });
  const mail = quietMail();
  const app = createApp({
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
  const cookies = new Map<Person, string>();
  const members = new Map<Person, string>();
  const ideaIds = new Map<Person, string>();
  /** The clue that each person got from their Santa. */
  const clueIds = new Map<Person, string>();
  const tokens = new Map<Person, string>();
  /** Each id of the setup, with what it names: the same label in every world. */
  const labels = new Map<string, string>();
  let exchangeId = "";

  const member = (person: Person) => of(members, person);
  const idea = (person: Person) => of(ideaIds, person);
  const at = (path: string) => `/api/exchanges/${exchangeId}${path}`;

  /** Sends one request as the viewer, or with the cookie that the request names. */
  const send = async (viewer: Person, request: Request): Promise<Answer> => {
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
  };

  /** Sends one request of the setup and returns its body; any status but 2xx stops the setup. */
  const setUp = async (person: Person, method: Method, path: string, body?: unknown) => {
    const answer = await send(person, { method, path, body });
    if (answer.status >= 300) {
      throw new Error(
        `${method} ${path} answered ${answer.status}: ${JSON.stringify(answer.body)}`,
      );
    }
    return answer.body;
  };

  /** Signs the person in (the sign-in allows 5 links per address in 15 minutes). */
  const signIn = (person: Person) => signInUser(app, mail, emailOf(person));

  for (const person of people) {
    const cookie = await signIn(person);
    await fillProfile(app, cookie, person);
    cookies.set(person, cookie);
    const me = parse(type({ user: { id: "string" } }), await setUp(person, "GET", "/api/me"));
    labels.set(me.user.id, `<user ${person}>`);
  }
  const created = await setUp(ORGANIZER, "POST", "/api/exchanges", exchangeBody);
  exchangeId = parse(type({ exchange: { id: "string" } }), created).exchange.id;
  labels.set(exchangeId, "<exchange>");
  await setUp(ORGANIZER, "POST", at("/invites"), { emails: invitees.map(emailOf) });
  for (const person of invitees) {
    const link = mail.outbox
      .filter((sent) => sent.to === emailOf(person))
      .at(-1)
      ?.text.split("\n")
      .find((line) => line.includes("/join?token="));
    const token = link?.split("token=")[1];
    if (!token) throw new Error(`No invite token in the mails to ${person}.`);
    tokens.set(person, token);
    await setUp(person, "POST", "/api/invites/accept", { token });
  }
  for (const person of people) {
    const body = { kind: "text", title: titleOf(person), note: noteOf(person) };
    const answer = parse(IdeaAnswer, await setUp(person, "POST", at("/ideas"), body));
    ideaIds.set(person, answer.idea.id);
    labels.set(answer.idea.id, `<idea of ${person}>`);
  }
  const detail = parse(ExchangeDetail, await setUp(ORGANIZER, "GET", at("")));
  for (const row of detail.members) {
    const person = personNamed(row.displayName);
    members.set(person, row.id);
    labels.set(row.id, `<member ${person}>`);
  }
  let lateMemberId: string | undefined;

  const atDraw = mail.outbox.length;
  const drawAnswer = await setUp(ORGANIZER, "POST", at("/draw"), {});
  // The pairs of this world replace the random ones, before anything reads them. Each Santa keeps
  // their own row: only the recipient changes.
  const [drawn] = await database.db
    .select({ drawId: exchanges.currentDrawId })
    .from(exchanges)
    .where(eq(exchanges.id, exchangeId));
  const drawId = drawn?.drawId;
  if (!drawId) throw new Error("The draw saved nothing.");
  labels.set(drawId, "<draw>");
  await database.db.delete(assignments).where(eq(assignments.drawId, drawId));
  await database.db.insert(assignments).values(
    people.map((santa) => ({
      drawId,
      santaMemberId: member(santa),
      recipientMemberId: member(pairs[santa]),
    })),
  );

  await setUp("Dorian", "POST", at("/my-assignment/reveal"));
  await setUp("Dorian", "PUT", at("/my-assignment/gift-status"), { status: "wrapped" });
  const santaOfOrganizer = people.find((santa) => pairs[santa] === ORGANIZER);
  if (!santaOfOrganizer) throw new Error("Nobody buys for the organizer.");
  await setUp(santaOfOrganizer, "POST", `/api/ideas/${idea(ORGANIZER)}/bought`);

  // Elf Mail, the same for every pair. Everyone guesses Dorian (Dorian guesses Oriel): the guess
  // is right in one world of each viewer and wrong in the other, so an answer that judged it
  // before The Reveal would differ.
  for (const santa of people) {
    const personMemberId = member(pairs[santa]);
    const path = at("/mail/to-person");
    await setUp(santa, "POST", path, { personMemberId, kind: "note", text: "A question" });
    await setUp(santa, "POST", path, { personMemberId, kind: "clue", text: "A clue" });
  }
  for (const person of people) {
    const mail = parse(ElfMail, await setUp(person, "GET", at("/mail")));
    const clueId = mail.santa.notes.find((note) => note.clue !== null)?.id;
    if (!clueId) throw new Error(`No clue for ${person}.`);
    await setUp(person, "POST", at("/mail/to-santa"), { text: "An answer", replyTo: clueId });
    clueIds.set(person, clueId);
    labels.set(clueId, `<clue to ${person}>`);
    const memberId = member(person === "Dorian" ? "Oriel" : "Dorian");
    await setUp(person, "POST", at("/mail/guesses"), { clueId, memberId });
    await setUp(person, "POST", at("/mail/read"), { thread: "santa", upTo: clueId });
  }

  return {
    database,
    mail,
    app,
    atDraw,
    drawAnswer,
    member,
    idea,
    at,
    send,
    signIn,
    token: (person: Person) => of(tokens, person),
    clue: (person: Person) => of(clueIds, person),

    /**
     * Makes the person who accepts after the draw, one time, and returns their member id: the
     * organizer invites them, and they sign in, fill their profile, and accept.
     */
    lateMember: async (): Promise<string> => {
      if (lateMemberId !== undefined) return lateMemberId;
      await setUp(ORGANIZER, "POST", at("/invites"), { emails: [LATE_EMAIL] });
      const token = mail.outbox
        .filter((sent) => sent.to === LATE_EMAIL)
        .at(-1)
        ?.text.split("token=")[1]
        ?.split("\n")[0];
      const cookie = await signInUser(app, mail, LATE_EMAIL);
      await fillProfile(app, cookie, LATECOMER);
      const path = "/api/invites/accept";
      const accepted = await send(ORGANIZER, { method: "POST", path, body: { token }, cookie });
      if (accepted.status !== 200) throw new Error("The late person did not accept.");
      const now = parse(ExchangeDetail, await setUp(ORGANIZER, "GET", at("")));
      lateMemberId = now.members.find((row) => row.displayName === LATECOMER)?.id;
      if (lateMemberId === undefined) throw new Error("The late person is no member.");
      labels.set(lateMemberId, `<member ${LATECOMER}>`);
      return lateMemberId;
    },

    /**
     * Each Santa of the current draw writes one note to their person, in the order of `people`:
     * the same step in every world.
     */
    writeToEveryPerson: async () => {
      const [state] = await database.db
        .select({ drawId: exchanges.currentDrawId })
        .from(exchanges)
        .where(eq(exchanges.id, exchangeId));
      const rows = await database.db
        .select()
        .from(assignments)
        .where(eq(assignments.drawId, state?.drawId ?? NO_SUCH_ID));
      for (const santa of people) {
        const row = rows.find((one) => one.santaMemberId === members.get(santa));
        if (!row) continue;
        const body = {
          personMemberId: row.recipientMemberId,
          kind: "note",
          text: "A new question",
        };
        await setUp(santa, "POST", at("/mail/to-person"), body);
      }
    },

    /** Adds a new idea of the person and returns its id. */
    newIdea: async (person: Person): Promise<string> => {
      const body = { kind: "text", title: "To remove" };
      return parse(IdeaAnswer, await setUp(person, "POST", at("/ideas"), body)).idea.id;
    },

    /** Removes the ideas of the person that the setup did not make. */
    removeNewIdeas: async (person: Person) => {
      await database.db
        .delete(ideas)
        .where(and(eq(ideas.ownerMemberId, member(person)), ne(ideas.id, idea(person))));
    },

    /** Asks for a sign-in link for the person and returns it, without opening it. */
    newSignInLink: async (person: Person): Promise<string> => {
      await setUp(person, "POST", "/api/auth/link", { email: emailOf(person) });
      const link = mail.outbox
        .filter((sent) => sent.to === emailOf(person))
        .at(-1)
        ?.text.split("\n")
        .find((line) => line.startsWith("http"));
      if (!link) throw new Error(`No sign-in link for ${person}.`);
      return link;
    },

    /**
     * The answer in terms that two worlds share: each id of the setup becomes what it names
     * (`<member Annika>`), any other id becomes `<new id>`, and each time becomes `<time>`.
     */
    normalize: function normalize(value: unknown): unknown {
      if (typeof value === "string") {
        const label = labels.get(value);
        if (label) return label;
        if (UUID.test(value)) return "<new id>";
        if (ISO_TIME.test(value)) return "<time>";
        return value;
      }
      if (Array.isArray(value)) return value.map(normalize);
      if (value !== null && typeof value === "object") {
        return Object.fromEntries(
          Object.entries(value).map(([key, item]) => [key, normalize(item)]),
        );
      }
      return value;
    },
  };
}

describe("the secrecy rule", () => {
  /** The two worlds of each viewer: the first world, and their second world. */
  const worlds = new Map<Person, [World, World]>();
  /** Every line that the server wrote to the console during the run. */
  const logLines: string[] = [];

  beforeAll(async () => {
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logLines.push(format(...args));
      });
    }
    for (const viewer of viewers) {
      worlds.set(viewer.name, [await buildWorld(firstWorld), await buildWorld(viewer.secondWorld)]);
    }
  }, 60_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    for (const world of [...worlds.values()].flat()) await world.database.close();
  });

  const allWorlds = () => [...worlds.values()].flat();

  it("has a case for every route of the API, and no case for a route that does not exist", () => {
    const [world] = allWorlds();
    // `app.use` registers a middleware with the method ALL; each route of the API names its method.
    const routes = new Set(
      world?.app.routes
        .filter((route) => route.method !== "ALL")
        .map((route) => `${route.method} ${route.path}`),
    );
    expect(Object.keys(cases).sort()).toEqual([...routes].sort());
  });

  it("answers the draw of the organizer with counts only", () => {
    for (const world of allWorlds()) {
      expect(world.drawAnswer).toEqual({ ok: true, members: people.length, mailsFailed: 0 });
    }
  });

  describe.each(viewers)("as $name, $role", (viewer) => {
    const recipient = firstWorld[viewer.name];
    const mayNamePairs = (route: string) => route === HOLD_TO_VIEW && viewer.name === ORGANIZER;

    it.each(Object.entries(cases))("%s", async (route, probesFor) => {
      const pair = worlds.get(viewer.name);
      if (!pair) throw new Error(`No worlds for ${viewer.name}.`);
      const [first, second] = pair;
      const inSecondWorld = probesFor(viewer.name, second);

      for (const [index, probe] of probesFor(viewer.name, first).entries()) {
        const probeInSecond = inSecondWorld[index];
        if (!probeInSecond) throw new Error("The two worlds have different requests.");
        const inFirst = await probe((request) => first.send(viewer.name, request));
        const inSecond = await probeInSecond((request) => second.send(viewer.name, request));

        for (const answer of [inFirst, inSecond]) {
          expect(answer.status, "a server error").toBeLessThan(500);
          const text = JSON.stringify(answer);
          for (const person of people) {
            if (person === viewer.name || person === recipient) continue;
            expect(text, `the note of ${person}`).not.toContain(noteOf(person));
          }
        }
        if (mayNamePairs(route)) {
          expect([inFirst.status, inSecond.status]).toEqual([200, 200]);
          expect(second.normalize(inSecond)).not.toEqual(first.normalize(inFirst));
        } else {
          expect(second.normalize(inSecond), "an answer that depends on the pairs").toEqual(
            first.normalize(inFirst),
          );
        }
      }
    });
  });

  it("tells the organizer who opened and who has a wishlist, and a participant neither", async () => {
    // The world of a participant: no case of the organizer changed it. Dorian opened his box in
    // the setup and Annika opens hers here, every person has one idea, and one person accepted
    // after the draw. The statuses name one member each, never a second one.
    const [world] = allWorlds();
    if (!world) throw new Error("No world.");
    const late = await world.lateMember();
    const path = world.at("/my-assignment/reveal");
    expect((await world.send("Annika", { method: "POST", path })).status).toBe(200);
    const read = async (viewer: Person) =>
      parse(ExchangeDetail, (await world.send(viewer, { method: "GET", path: world.at("") })).body);

    const statuses = (await read(ORGANIZER)).members.map((member) => ({
      id: member.id,
      inDraw: member.inDraw,
      wishlistStarted: member.wishlistStarted,
      opened: member.opened,
    }));
    expect(statuses).toHaveLength(people.length + 1);
    for (const person of people) {
      expect(statuses).toContainEqual({
        id: world.member(person),
        inDraw: true,
        wishlistStarted: true,
        opened: person === "Dorian" || person === "Annika",
      });
    }
    expect(statuses).toContainEqual({
      id: late,
      inDraw: false,
      wishlistStarted: false,
      opened: false,
    });

    for (const member of (await read("Annika")).members) {
      expect(Object.keys(member).sort()).toEqual(
        [
          "accepted",
          "avatarCharacter",
          "avatarColor",
          "displayName",
          "email",
          "hints",
          "id",
          "pleaseNo",
        ].sort(),
      );
    }
  });

  it("sends no mail from the draw on that names a member other than its addressee", async () => {
    // The mails of new notes go after the answers.
    await afterResponseSettled();
    for (const world of allWorlds()) {
      const sent = world.mail.outbox.slice(world.atDraw);
      // The draw sends one mail to each of the five. A person who joins the draw later gets
      // the same mail, so the count is over the five.
      const ready = sent.filter(
        (one) => one.subject === "Your match is ready" && one.to !== LATE_EMAIL,
      );
      expect(ready).toHaveLength(people.length);
      for (const one of sent) {
        const text = `${one.subject}\n${one.text}\n${one.html}`;
        const isInvite = one.subject === `You are invited to ${exchangeBody.name}`;
        for (const person of people) {
          if (emailOf(person) === one.to) continue;
          // An invite after the draw says who invites: the organizer, whom everyone knows.
          if (isInvite && person === ORGANIZER) continue;
          expect(text, one.subject).not.toContain(person);
          expect(text, one.subject).not.toContain(emailOf(person));
          expect(text, one.subject).not.toContain(world.member(person));
        }
      }
    }
  });

  it("reads the mails of the changes after the draw in that test", () => {
    // In the two worlds of the organizer, one person joined the draw and four left it: each
    // change sent one "Your match changed" mail. So the changes ran, and their mails were read.
    const changed = allWorlds().flatMap((world) =>
      world.mail.outbox.filter((one) => one.subject === "Your match changed"),
    );
    expect(changed).toHaveLength(2 * 5);
  });

  it("sends every Santa the same match mail, in every world", () => {
    // The pairs differ between the Santas and between the worlds. A mail that is equal for all
    // of them cannot say who the match is: not in its words, and not in the address of a
    // picture or of a link.
    for (const subject of ["Your match is ready", "Your match changed"]) {
      const sent = allWorlds().flatMap((world) =>
        world.mail.outbox.filter((one) => one.subject === subject),
      );
      expect(sent.length, subject).toBeGreaterThan(1);
      expect(new Set(sent.map((one) => `${one.text}\n${one.html}`)).size, subject).toBe(1);
    }
  });

  it("previews an open invite without a session with the exchange name and organizer name only", async () => {
    const [world] = allWorlds();
    if (!world) throw new Error("No world.");
    const email = "preview@family.example";
    const invited = await world.send(ORGANIZER, {
      method: "POST",
      path: world.at("/invites"),
      body: { emails: [email] },
    });
    expect(invited.status).toBe(200);
    const token = world.mail.outbox
      .filter((sent) => sent.to === email)
      .at(-1)
      ?.text.split("token=")[1]
      ?.split("\n")[0];
    const preview = (body: unknown) =>
      world.send(ORGANIZER, { method: "POST", path: "/api/invites/preview", body, cookie: "" });

    expect(await preview({ token })).toEqual({
      status: 200,
      location: null,
      body: { exchangeName: exchangeBody.name, organizerName: ORGANIZER },
    });
    expect((await preview({ token: world.token("Annika") })).status).toBe(404);
    await world.database.db
      .update(memberships)
      .set({ inviteExpiresAt: new Date(Date.now() - 1000) })
      .where(eq(memberships.email, email));
    expect((await preview({ token })).status).toBe(404);
    expect((await preview({ token: "x".repeat(43) })).status).toBe(404);
    // The invite was in one world only: it leaves, so the two worlds count the same invites.
    await world.database.db.delete(memberships).where(eq(memberships.email, email));
  });

  it("makes the scheduled draw on the read of a participant with counts only, mails that name nobody else, and a log line without names", async () => {
    const [world] = allWorlds();
    if (!world) throw new Error("No world.");
    const name = "Draw Night 2026";
    const send = (person: Person, method: Method, path: string, body?: unknown) =>
      world.send(person, { method, path, body });

    const created = await send(ORGANIZER, "POST", "/api/exchanges", { ...exchangeBody, name });
    const nightId = parse(type({ exchange: { id: "string" } }), created.body).exchange.id;
    await send(ORGANIZER, "POST", `/api/exchanges/${nightId}/invites`, {
      emails: invitees.map(emailOf),
    });
    for (const person of invitees) {
      const token = world.mail.outbox
        .filter(
          (sent) => sent.to === emailOf(person) && sent.subject === `You are invited to ${name}`,
        )
        .at(-1)
        ?.text.split("token=")[1]
        ?.split("\n")[0];
      const accepted = await send(person, "POST", "/api/invites/accept", { token });
      expect(accepted.status).toBe(200);
    }
    // Draw Night began a minute ago, after everybody accepted.
    await world.database.db
      .update(memberships)
      .set({ acceptedAt: new Date(Date.now() - 3_600_000) })
      .where(eq(memberships.exchangeId, nightId));
    await world.database.db
      .update(exchanges)
      .set({ drawAt: new Date(Date.now() - 60_000) })
      .where(eq(exchanges.id, nightId));

    const atNight = world.mail.outbox.length;
    const tally = await send("Annika", "GET", `/api/exchanges/${nightId}/progress`);
    expect(tally).toEqual({
      status: 200,
      location: null,
      body: {
        members: people.length,
        invited: 0,
        inDraw: people.length,
        opened: 0,
        giftsBought: 0,
        giftsWrapped: 0,
        wishlistsStarted: 0,
        ideasBought: 0,
      },
    });

    await afterResponseSettled();
    const sent = world.mail.outbox.slice(atNight);
    expect(sent.map((one) => one.to).sort()).toEqual(people.map(emailOf).sort());
    const nightMembers = parse(
      ExchangeDetail,
      (await send(ORGANIZER, "GET", `/api/exchanges/${nightId}`)).body,
    ).members.map((member) => member.id);
    for (const one of sent) {
      expect(one.subject).toBe("Your match is ready");
      const text = `${one.subject}\n${one.text}\n${one.html}`;
      for (const person of people) {
        if (emailOf(person) === one.to) continue;
        expect(text).not.toContain(person);
        expect(text).not.toContain(emailOf(person));
      }
      for (const id of nightMembers) expect(text).not.toContain(id);
    }
    expect(logLines).toContain(
      `scheduled draw completed for exchange ${nightId} with ${people.length} members`,
    );
  });

  it("answers a sign-in link of a stranger exactly as one of a member in the invite-only mode", async () => {
    const [world] = allWorlds();
    if (!world) throw new Error("No world.");
    const mail = quietMail();
    const app = createApp({
      db: world.database.db,
      mail,
      settings: { ...testSettings, organizerEmails: [emailOf(ORGANIZER)] },
    });
    const stranger = "stranger@nowhere.example";
    const ask = async (email: string, remoteAddress: string) => {
      const started = performance.now();
      const response = await app.request(
        "/api/auth/link",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email }),
        },
        { remoteAddress },
      );
      return {
        ms: performance.now() - started,
        answer: {
          status: response.status,
          headers: [...response.headers.entries()],
          body: await response.text(),
        },
      };
    };

    const [member, other] = await Promise.all([
      ask(emailOf("Annika"), "192.0.2.201"),
      ask(stranger, "192.0.2.202"),
    ]);

    expect(other.answer).toEqual(member.answer);
    // The stranger's answer is not faster: both wait for the same answer time.
    for (const { ms } of [member, other]) {
      expect(ms).toBeGreaterThanOrEqual(INVITE_ONLY_ANSWER_MS - 5);
    }
    expect(Math.abs(member.ms - other.ms)).toBeLessThan(1000);
    expect(mail.outbox.map((sent) => sent.to)).toEqual([emailOf("Annika")]);
    expect(await world.database.db.select().from(user).where(eq(user.email, stranger))).toEqual([]);
  });

  it("writes no line to the server log that names a member", () => {
    // Each draw writes one line, so the capture works.
    const drawLines = logLines.filter((line) => line.startsWith("draw completed for exchange"));
    expect(drawLines).toHaveLength(allWorlds().length);
    const memberIds = allWorlds().flatMap((world) => people.map(world.member));
    for (const line of logLines) {
      for (const person of people) {
        expect(line).not.toContain(person);
        expect(line).not.toContain(emailOf(person));
      }
      for (const id of memberIds) expect(line).not.toContain(id);
    }
  });

  // Runs last, after the cases and the log test: a confirmed new draw changes the worlds for
  // real. First the Santa of the viewer in the first world marks the idea of their person, so
  // the viewer's own ideas differ between the worlds before the draw (the check can fail).
  // After the draw, the counts and the viewer's own ideas must not show what any old pair did
  // (ticket 19). Participants only: the changes after the draw took the members out of the
  // organizer's worlds.
  it("answers the same counts and the same own ideas after a confirmed new draw", async () => {
    for (const viewer of viewers.filter((one) => one.name !== ORGANIZER)) {
      const pair = worlds.get(viewer.name);
      if (!pair) throw new Error(`No worlds for ${viewer.name}.`);
      const santa = personNamed(people.find((one) => firstWorld[one] === viewer.name));
      const readsOf = async (world: World) => {
        const progress = await world.send(viewer.name, {
          method: "GET",
          path: world.at("/progress"),
        });
        const mine = await world.send(viewer.name, {
          method: "GET",
          path: world.at("/ideas/mine"),
        });
        return world.normalize([progress, mine]);
      };
      const before = [];
      const after = [];
      for (const [index, world] of pair.entries()) {
        const person = (index === 0 ? firstWorld : viewer.secondWorld)[santa];
        const marked = await world.send(santa, {
          method: "POST",
          path: `/api/ideas/${world.idea(person)}/bought`,
        });
        expect(marked.status).toBe(200);
        before.push(await readsOf(world));
        const drawn = await world.send(ORGANIZER, {
          method: "POST",
          path: world.at("/draw"),
          body: { confirm: true },
        });
        expect(drawn.status).toBe(200);
        after.push(await readsOf(world));
      }
      expect(before[1], viewer.name).not.toEqual(before[0]);
      expect(after[1], viewer.name).toEqual(after[0]);
      expect(after[0], viewer.name).toMatchObject([
        { status: 200, body: { opened: 0, giftsBought: 0, giftsWrapped: 0, ideasBought: 0 } },
        { status: 200, body: { boughtCount: 0 } },
      ]);
    }
  });

  // A change after the draw empties the threads of everyone, not only of the changed pairs, so
  // no thread tells whose Santa changed. Fresh worlds: the cases above took the members of the
  // organizer's worlds, and the test above drew again.
  it.each(viewers)(
    "restarts Elf Mail for everyone after a change, so $name reads the same in both worlds",
    async (viewer) => {
      const pair = [await buildWorld(firstWorld), await buildWorld(viewer.secondWorld)];
      try {
        const asOrganizer = (world: World, method: Method, path: string) =>
          world.send(ORGANIZER, { method, path: world.at(path) });
        /** The Elf Mail of the viewer, and whether their own pair is the same in both worlds. */
        const read = async () => {
          const reads = await Promise.all(
            pair.map(async (world) => {
              const mail = await world.send(viewer.name, {
                method: "GET",
                path: world.at("/mail"),
              });
              const own = await world.send(viewer.name, {
                method: "GET",
                path: world.at("/my-assignment"),
              });
              return { mail: world.normalize(mail), own: world.normalize(own) };
            }),
          );
          const [first, second] = reads;
          if (!first || !second) throw new Error("Two worlds, two reads.");
          return { first, second };
        };

        // Dorian leaves. He is the Santa of each viewer in one of their worlds, and never the
        // person of a viewer, so the viewer's own pair stays.
        for (const world of pair) {
          const removed = await asOrganizer(world, "DELETE", `/members/${world.member("Dorian")}`);
          expect(removed.status).toBe(200);
        }
        const afterRemoval = await read();
        expect(afterRemoval.second.own).toEqual(afterRemoval.first.own);
        expect(afterRemoval.second.mail, "after a removal").toEqual(afterRemoval.first.mail);
        expect(afterRemoval.first.mail).toMatchObject({ status: 200, body: { restarted: true } });

        // Everyone writes again, then a latecomer joins the draw at a random place. When that
        // place is the viewer's own pair in one world, their own new person differs, which is
        // theirs to know; their thread with their Santa must still read the same.
        for (const world of pair) {
          await world.writeToEveryPerson();
          const late = await world.lateMember();
          expect((await asOrganizer(world, "POST", `/members/${late}/add-to-draw`)).status).toBe(
            200,
          );
        }
        const afterAdd = await read();
        const santaPart = (answer: unknown) => {
          const { body } = parse(
            type({ body: { restarted: "boolean", santa: "unknown" } }),
            answer,
          );
          return { restarted: body.restarted, santa: body.santa };
        };
        expect(santaPart(afterAdd.second.mail), "after an add").toEqual(
          santaPart(afterAdd.first.mail),
        );
        if (JSON.stringify(afterAdd.first.own) === JSON.stringify(afterAdd.second.own)) {
          expect(afterAdd.second.mail, "after an add").toEqual(afterAdd.first.mail);
        }
      } finally {
        for (const world of pair) await world.database.close();
      }
    },
    60_000,
  );
  it("keeps who opened when a person leaves or joins the draw afterwards", async () => {
    // A change after the draw gives one Santa a new person and shows them the reveal again.
    // "Who opened" must not move with it: the organizer reads that status of each person, so a
    // status that fell back would name the Santa of the person who left, or the Santa who got
    // the person who joined. That is a pair.
    //
    // Two worlds of the organizer, built for this test: the tests above changed the others.
    // Everybody opens their box. Then Bertram leaves: his Santa is Annika in the first world
    // and Cosima in the second, so the two worlds give the new person to different Santas.
    // Then the late person joins, with a Santa picked at random. After each change the
    // organizer must read the same in both worlds.
    const organizer = viewers.find((viewer) => viewer.name === ORGANIZER);
    if (!organizer) throw new Error("No worlds for the organizer.");
    const first = await buildWorld(firstWorld);
    const second = await buildWorld(organizer.secondWorld);
    const pair = [first, second];

    /**
     * What the organizer reads of the people: the detail, and the counts of the group. The two
     * gift counts are left out. The gift of a Santa starts again with their new person (ticket
     * 10), so those counts fall when that Santa had bought. They name nobody.
     */
    const read = async (world: World) => {
      const detail = await world.send(ORGANIZER, { method: "GET", path: world.at("") });
      const progress = await world.send(ORGANIZER, { method: "GET", path: world.at("/progress") });
      const counts = parse(ExchangeProgress, progress.body);
      const opened = parse(ExchangeDetail, detail.body)
        .members.filter((member) => member.opened === true)
        .map((member) => member.displayName);
      return {
        opened: opened.sort(),
        count: counts.opened,
        view: world.normalize({
          detail: detail.body,
          members: counts.members,
          opened: counts.opened,
          wishlistsStarted: counts.wishlistsStarted,
          ideasBought: counts.ideasBought,
        }),
      };
    };
    const change = async (world: World, method: Method, path: string) => {
      const answer = await world.send(ORGANIZER, { method, path: world.at(path) });
      expect(answer, `${method} ${path}`).toMatchObject({ status: 200 });
    };

    for (const world of pair) {
      for (const person of people) {
        const path = world.at("/my-assignment/reveal");
        expect((await world.send(person, { method: "POST", path })).status).toBe(200);
      }
    }

    for (const world of pair) await change(world, "DELETE", `/members/${world.member("Bertram")}`);
    const stayed = people.filter((person) => person !== "Bertram").sort();
    const afterRemoval = [await read(first), await read(second)];
    expect(afterRemoval.map((one) => one.opened)).toEqual([stayed, stayed]);
    expect(afterRemoval.map((one) => one.count)).toEqual([stayed.length, stayed.length]);
    expect(afterRemoval[1]?.view, "a read that depends on the pairs").toEqual(
      afterRemoval[0]?.view,
    );

    for (const world of pair) {
      await change(world, "POST", `/members/${await world.lateMember()}/add-to-draw`);
    }
    const afterAdd = [await read(first), await read(second)];
    // The late person is in the draw now, and has not opened a box.
    expect(afterAdd.map((one) => one.opened)).toEqual([stayed, stayed]);
    expect(afterAdd.map((one) => one.count)).toEqual([stayed.length, stayed.length]);
    expect(afterAdd[1]?.view, "a read that depends on the pairs").toEqual(afterAdd[0]?.view);
    expect(afterAdd[0]?.view).not.toEqual(afterRemoval[0]?.view);

    for (const world of pair) await world.database.close();
  }, 30_000);

  // The Reveal names a Santa, so its answers differ between two worlds by design. The proof is
  // exact instead: before the end every person reads 404; after it each person reads exactly
  // their own Santa, their own person, and the notes of their own two threads, and nothing
  // else. Two fresh worlds, where every pair but Annika's differs.
  it("shows each person only their own Santa and their own threads at The Reveal", async () => {
    const annika = viewers.find((viewer) => viewer.name === "Annika");
    if (!annika) throw new Error("No worlds for Annika.");
    for (const pairs of [firstWorld, annika.secondWorld]) {
      const world = await buildWorld(pairs);
      try {
        const read = (person: Person) =>
          world.send(person, { method: "GET", path: world.at("/the-reveal") });
        for (const person of people) {
          expect((await read(person)).status, `${person} before the end`).toBe(404);
        }
        const ended = await world.send(ORGANIZER, { method: "POST", path: world.at("/end") });
        expect(ended.status).toBe(200);

        const santaOf = (person: Person) =>
          personNamed(people.find((one) => pairs[one] === person));
        // In the setup everyone guesses Dorian, and Dorian guesses Oriel.
        const guessOf = (person: Person): Person => (person === "Dorian" ? "Oriel" : "Dorian");
        const named = (person: Person) => ({
          memberId: world.member(person),
          displayName: person,
          avatarColor: "amber",
          avatarCharacter: null,
        });
        const note = (mine: boolean, text: string, clue: unknown = null) => ({
          id: expect.any(String),
          mine,
          text,
          sentAt: expect.stringMatching(ISO_TIME),
          clue,
        });
        const guess = (guesser: Person, santa: Person) => ({
          number: 1,
          guess: { member: named(guessOf(guesser)), right: guessOf(guesser) === santa },
        });
        for (const person of people) {
          const santa = santaOf(person);
          const recipient = pairs[person];
          expect(await read(person), person).toEqual({
            status: 200,
            location: null,
            body: {
              endedAt: expect.stringMatching(ISO_TIME),
              santa: {
                member: named(santa),
                notes: [
                  note(false, "A question"),
                  note(false, "A clue", guess(person, santa)),
                  note(true, "An answer"),
                ],
              },
              person: {
                member: named(recipient),
                notes: [
                  note(true, "A question"),
                  note(true, "A clue", guess(recipient, person)),
                  note(false, "An answer"),
                ],
              },
            },
          });
        }
      } finally {
        await world.database.close();
      }
    }
  }, 30_000);
});
