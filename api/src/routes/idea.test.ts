import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { ideas, memberships, user as userTable } from "../db/schema";
import type { LinkPreviewDeps } from "../link-preview/fetch-preview";
import { MemoryMailTransport } from "../mail/memory";
import { fillProfile, signInUser, type TestApp, testSettings } from "../testing";

const json = { "content-type": "application/json" };

/** One idea as the client reads it. */
type Idea = {
  id: string;
  kind: string;
  title: string;
  url: string | null;
  imageUrl: string | null;
  priceText: string | null;
  note: string;
  rank: number;
  topPick: boolean;
  bought: boolean;
  createdAt: string;
};

/** Every address in this file is different: the sign-in limits one address to 5 links. */
let counter = 0;
const address = () => {
  counter += 1;
  return `person${counter}@family.example`;
};

const SHOP_PAGE = [
  '<meta property="og:title" content="Wool socks">',
  '<meta property="og:image" content="https://cdn.example/socks.jpg">',
  '<meta property="og:price:amount" content="12.50">',
  '<meta property="og:price:currency" content="EUR">',
].join("");

describe("the ideas of a wishlist", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: TestApp;
  // The clock of the limits. The tests freeze it and step it; the real time is the default.
  let clock = Date.now();

  let organizer: string;
  let participant: string;
  let pending: string;
  let stranger: string;
  let exchangeId: string;
  let participantMemberId: string;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    // The fakes of the fetch of a link: one public address and one page. No network.
    const linkPreview: LinkPreviewDeps = {
      resolve: async () => [{ address: "203.0.113.10", family: 4 }],
      fetch: async () =>
        new Response(`<html><head>${SHOP_PAGE}</head></html>`, {
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    };
    app = createApp({
      db: database.db,
      mail,
      settings: testSettings,
      now: () => clock,
      linkPreview,
    });

    organizer = await signInUser(app, mail, address());
    await fillProfile(app, organizer, "Mum");
    stranger = await signInUser(app, mail, address());
    await fillProfile(app, stranger, "Carol");
    exchangeId = await createExchange(organizer);
    const participantAddress = address();
    await invite(organizer, exchangeId, [participantAddress]);
    participant = await signInUser(app, mail, participantAddress);
    await fillProfile(app, participant, "Bob");
    await accept(participant, lastToken(participantAddress));

    // A member whose membership carries the person but never accepted. The routes never
    // write this state; the guard must stop such a member anyway.
    const pendingAddress = address();
    await invite(organizer, exchangeId, [pendingAddress]);
    pending = await signInUser(app, mail, pendingAddress);
    await fillProfile(app, pending, "Pending");
    await database.db
      .update(memberships)
      .set({ userId: await userIdOf(pendingAddress) })
      .where(and(eq(memberships.exchangeId, exchangeId), eq(memberships.email, pendingAddress)));

    participantMemberId = (await memberByEmail("Bob")).id;
  });

  afterAll(async () => {
    await database.close();
  });

  /** Creates one exchange as the signed-in organizer. */
  async function createExchange(cookie: string, name = "Family 2026"): Promise<string> {
    const response = await app.request("/api/exchanges", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({
        name,
        budgetMinor: 5000,
        currency: "EUR",
        partyAt: "2099-12-24T18:00:00+01:00",
      }),
    });
    expect(response.status).toBe(201);
    const answer = (await response.json()) as { exchange: { id: string } };
    return answer.exchange.id;
  }

  /** Invites one or more addresses as the organizer. */
  async function invite(cookie: string, id: string, emails = [address()]) {
    const response = await app.request(`/api/exchanges/${id}/invites`, {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ emails }),
    });
    expect(response.status).toBe(200);
  }

  /** Accepts an invite with the token. */
  async function accept(cookie: string, token: string) {
    const response = await app.request("/api/invites/accept", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ token }),
    });
    expect(response.status).toBe(200);
    return (await response.json()) as { exchangeId?: string };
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

  /** The id of the user behind one address. */
  async function userIdOf(email: string): Promise<string> {
    const [row] = await database.db
      .select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.email, email));
    if (!row) throw new Error(`No user with the address ${email}.`);
    return row.id;
  }

  /** The member row of one display name. */
  async function memberByEmail(displayName: string) {
    const response = await app.request(`/api/exchanges/${exchangeId}`, {
      headers: { cookie: organizer },
    });
    expect(response.status).toBe(200);
    const detail = (await response.json()) as {
      members: { id: string; displayName: string | null }[];
    };
    const member = detail.members.find((m) => m.displayName === displayName);
    if (!member) throw new Error(`No member ${displayName}.`);
    return member;
  }

  /** Sends the create request for one idea and gives the raw answer. */
  async function postIdea(cookie: string, id: string, body: unknown): Promise<Response> {
    return app.request(`/api/exchanges/${id}/ideas`, {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify(body),
    });
  }

  /** Adds one idea as the member and gives it. */
  async function addIdea(cookie: string, id: string, body: Record<string, unknown>): Promise<Idea> {
    const response = await postIdea(cookie, id, body);
    expect(response.status, JSON.stringify(body)).toBe(201);
    return ((await response.json()) as { idea: Idea }).idea;
  }

  /** The ideas of the person, by rank. */
  async function mine(cookie: string, id: string) {
    const response = await app.request(`/api/exchanges/${id}/ideas/mine`, { headers: { cookie } });
    expect(response.status).toBe(200);
    return (await response.json()) as { ideas: Idea[]; boughtCount: number };
  }

  describe("the permissions on every route", () => {
    // `other` is an accepted member who does not own the idea: the organizer.
    type Actor = "anonymous" | "stranger" | "pending" | "other" | "member";

    /** One route of the table, with the answer that each actor gets. */
    type RouteCase = {
      route: string;
      build: () => Promise<{ method: string; path: string; body?: unknown }>;
      expected: Partial<Record<Actor, number>>;
    };

    /** Adds one fresh idea as the participant and gives its id. */
    const freshIdea = async () =>
      addIdea(participant, exchangeId, { kind: "text", title: "Fresh idea" });

    const cases: RouteCase[] = [
      {
        route: "POST /api/exchanges/:id/ideas",
        build: async () => ({
          method: "POST",
          path: `/api/exchanges/${exchangeId}/ideas`,
          body: { kind: "text", title: "Permission idea" },
        }),
        expected: { anonymous: 401, stranger: 404, pending: 403, other: 201, member: 201 },
      },
      {
        route: "GET /api/exchanges/:id/ideas/mine",
        build: async () => ({ method: "GET", path: `/api/exchanges/${exchangeId}/ideas/mine` }),
        expected: { anonymous: 401, stranger: 404, pending: 403, other: 200, member: 200 },
      },
      {
        route: "PUT /api/exchanges/:id/ideas/rank",
        build: async () => {
          const list = await mine(participant, exchangeId);
          return {
            method: "PUT",
            path: `/api/exchanges/${exchangeId}/ideas/rank`,
            body: { ids: list.ideas.map((idea) => idea.id).reverse() },
          };
        },
        expected: { anonymous: 401, stranger: 404, pending: 403, member: 200 },
      },
      {
        route: "POST /api/link-preview",
        build: async () => ({
          method: "POST",
          path: "/api/link-preview",
          body: { url: "https://shop.example/socks" },
        }),
        expected: { anonymous: 401, stranger: 200, pending: 200, other: 200, member: 200 },
      },
      {
        route: "PATCH /api/ideas/:id",
        build: async () => ({
          method: "PATCH",
          path: `/api/ideas/${(await freshIdea()).id}`,
          body: { note: "the copper one" },
        }),
        expected: { anonymous: 401, stranger: 404, pending: 403, other: 404, member: 200 },
      },
      {
        route: "DELETE /api/ideas/:id",
        build: async () => ({ method: "DELETE", path: `/api/ideas/${(await freshIdea()).id}` }),
        expected: { anonymous: 401, stranger: 404, pending: 403, other: 404, member: 200 },
      },
    ];

    // One entry per route and per actor, so that a new route without a case fails here.
    const entries = cases.flatMap((routeCase) =>
      (Object.keys(routeCase.expected) as Actor[]).map((actor) => ({
        routeCase,
        actor,
        status: routeCase.expected[actor],
      })),
    );

    it.each(entries.map((entry) => [entry.routeCase.route, entry] as const))(
      "answers %s to the person who asks",
      async (_route, { routeCase, actor, status }) => {
        const cookie =
          actor === "anonymous"
            ? ""
            : actor === "stranger"
              ? stranger
              : actor === "pending"
                ? pending
                : actor === "other"
                  ? organizer
                  : participant;
        const { method, path, body } = await routeCase.build();
        const response = await app.request(path, {
          method,
          headers: body === undefined ? { cookie } : { ...json, cookie },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        expect(response.status).toBe(status);
      },
    );

    it("counts one case for every route of the table", () => {
      expect(cases).toHaveLength(6);
    });
  });

  describe("the owner only", () => {
    it("leaves the idea of another person unchanged on PATCH and DELETE", async () => {
      const idea = await addIdea(participant, exchangeId, { kind: "text", title: "Mine" });

      const patched = await app.request(`/api/ideas/${idea.id}`, {
        method: "PATCH",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ title: "Not yours" }),
      });
      expect(patched.status).toBe(404);

      const removed = await app.request(`/api/ideas/${idea.id}`, {
        method: "DELETE",
        headers: { cookie: organizer },
      });
      expect(removed.status).toBe(404);

      const list = await mine(participant, exchangeId);
      const found = list.ideas.find((one) => one.id === idea.id);
      expect(found?.title).toBe("Mine");
    });

    it("lists no idea of another person in mine", async () => {
      const bob = await addIdea(participant, exchangeId, { kind: "text", title: "Bob writes" });
      await addIdea(organizer, exchangeId, { kind: "text", title: "Mum writes" });

      const list = await mine(participant, exchangeId);
      expect(list.ideas.map((one) => one.id)).toContain(bob.id);
      expect(list.ideas.every((one) => one.title !== "Mum writes")).toBe(true);

      const theirs = await mine(organizer, exchangeId);
      expect(theirs.ideas.every((one) => one.id !== bob.id)).toBe(true);
    });
  });

  describe("the validation of the body", () => {
    it.each([
      ["an idea without a title", { kind: "text" }],
      ["a link idea without an address", { kind: "link", title: "Socks" }],
      [
        "a text idea with an address",
        { kind: "text", title: "Socks", url: "https://shop.example/" },
      ],
      [
        "an address that does not use https",
        { kind: "link", title: "Socks", url: "http://shop.example/" },
      ],
      ["a title of 121 characters", { kind: "text", title: "a".repeat(121) }],
      ["a field that the schema does not name", { kind: "text", title: "Socks", extra: "field" }],
      ["a NUL byte in the title", { kind: "text", title: "So\u0000cks" }],
    ])("refuses %s", async (_name, body) => {
      const response = await postIdea(participant, exchangeId, body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(await response.json()).toHaveProperty("message");
    });
  });

  describe("the life cycle", () => {
    let life: string;
    let lifeId: string;

    beforeAll(async () => {
      lifeId = await createExchange(organizer, "Life cycle");
      const email = address();
      await invite(organizer, lifeId, [email]);
      life = await signInUser(app, mail, email);
      await fillProfile(app, life, "Life");
      await accept(life, lastToken(email));
    });

    it("adds a link idea with the values of the page and a text idea, and lists them by rank", async () => {
      const link = await addIdea(life, lifeId, {
        kind: "link",
        title: "Wool socks",
        url: "https://shop.example/socks",
        imageUrl: "https://cdn.example/socks.jpg",
        priceText: "12.50 EUR",
        note: "size 42",
      });
      expect(link).toMatchObject({
        kind: "link",
        title: "Wool socks",
        url: "https://shop.example/socks",
        imageUrl: "https://cdn.example/socks.jpg",
        priceText: "12.50 EUR",
        note: "size 42",
        rank: 1,
        topPick: false,
        bought: false,
      });

      const text = await addIdea(life, lifeId, { kind: "text", title: "A day trip to the coast" });
      expect(text.rank).toBe(2);

      const list = await mine(life, lifeId);
      expect(list.ideas.map((one) => one.title)).toEqual(["Wool socks", "A day trip to the coast"]);
      expect(list.boughtCount).toBe(0);
    });

    it("answers 400 when a PATCH puts a link on a text idea, and a link idea keeps its link", async () => {
      const list = await mine(life, lifeId);
      const textIdea = list.ideas.find((one) => one.title === "A day trip to the coast");
      if (!textIdea) throw new Error("The text idea is missing.");
      const linkIdea = list.ideas.find((one) => one.kind === "link");
      if (!linkIdea) throw new Error("The link idea is missing.");

      const refused = await app.request(`/api/ideas/${textIdea.id}`, {
        method: "PATCH",
        headers: { ...json, cookie: life },
        body: JSON.stringify({ url: "https://shop.example/something" }),
      });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ message: "A text idea has no link." });

      const picture = await app.request(`/api/ideas/${textIdea.id}`, {
        method: "PATCH",
        headers: { ...json, cookie: life },
        body: JSON.stringify({ imageUrl: "https://cdn.example/coast.jpg" }),
      });
      expect(picture.status).toBe(400);
      expect(await picture.json()).toMatchObject({ message: "A text idea has no picture." });
      expect((await mine(life, lifeId)).ideas.find((one) => one.id === textIdea.id)?.imageUrl).toBe(
        null,
      );

      const allowed = await app.request(`/api/ideas/${linkIdea.id}`, {
        method: "PATCH",
        headers: { ...json, cookie: life },
        body: JSON.stringify({ url: "https://shop.example/other-socks" }),
      });
      expect(allowed.status).toBe(200);
      expect(((await allowed.json()) as { idea: Idea }).idea.url).toBe(
        "https://shop.example/other-socks",
      );
    });

    it("replaces the picture with that of a new link, clears it, and keeps it when the body names no picture", async () => {
      const idea = await addIdea(life, lifeId, {
        kind: "link",
        title: "Scarf",
        url: "https://shop.example/scarf",
        imageUrl: "https://cdn.example/scarf.jpg",
      });
      const patch = async (body: object) => {
        const response = await app.request(`/api/ideas/${idea.id}`, {
          method: "PATCH",
          headers: { ...json, cookie: life },
          body: JSON.stringify(body),
        });
        expect(response.status, JSON.stringify(body)).toBe(200);
        return ((await response.json()) as { idea: Idea }).idea;
      };

      const replaced = await patch({
        url: "https://shop.example/red-scarf",
        imageUrl: "https://cdn.example/red-scarf.jpg",
      });
      expect(replaced.imageUrl).toBe("https://cdn.example/red-scarf.jpg");

      const kept = await patch({ title: "Red scarf" });
      expect(kept).toMatchObject({
        title: "Red scarf",
        url: "https://shop.example/red-scarf",
        imageUrl: "https://cdn.example/red-scarf.jpg",
      });

      const cleared = await patch({ url: "https://shop.example/plain-scarf", imageUrl: null });
      expect(cleared).toMatchObject({ url: "https://shop.example/plain-scarf", imageUrl: null });
    });

    it("changes the fields of the new top pick only, not of the old one", async () => {
      const old = await addIdea(life, lifeId, { kind: "text", title: "Old top", note: "old" });
      const next = await addIdea(life, lifeId, { kind: "text", title: "New top" });
      const patch = (id: string, body: object) =>
        app.request(`/api/ideas/${id}`, {
          method: "PATCH",
          headers: { ...json, cookie: life },
          body: JSON.stringify(body),
        });
      expect((await patch(old.id, { topPick: true })).status).toBe(200);
      expect(
        (await patch(next.id, { topPick: true, title: "Newer top", note: "new" })).status,
      ).toBe(200);

      const list = await mine(life, lifeId);
      expect(list.ideas.find((one) => one.id === old.id)).toMatchObject({
        title: "Old top",
        note: "old",
        topPick: false,
      });
      expect(list.ideas.find((one) => one.id === next.id)).toMatchObject({
        title: "Newer top",
        note: "new",
        topPick: true,
      });
    });

    it("changes the title and the note of an idea", async () => {
      const list = await mine(life, lifeId);
      const idea = list.ideas.find((one) => one.title === "A day trip to the coast");
      if (!idea) throw new Error("The text idea is missing.");

      const response = await app.request(`/api/ideas/${idea.id}`, {
        method: "PATCH",
        headers: { ...json, cookie: life },
        body: JSON.stringify({ title: "A day at the sea", note: "no crowds" }),
      });
      expect(response.status).toBe(200);
      const answer = (await response.json()) as { idea: Idea };
      expect(answer.idea.title).toBe("A day at the sea");
      expect(answer.idea.note).toBe("no crowds");
      expect(answer.idea.rank).toBe(2);
    });

    it("keeps one top pick: the old one stops being the top pick", async () => {
      const first = await addIdea(life, lifeId, { kind: "text", title: "First top" });
      const second = await addIdea(life, lifeId, { kind: "text", title: "Second top" });

      const mark = await app.request(`/api/ideas/${first.id}`, {
        method: "PATCH",
        headers: { ...json, cookie: life },
        body: JSON.stringify({ topPick: true }),
      });
      expect(mark.status).toBe(200);
      expect(((await mark.json()) as { idea: Idea }).idea.topPick).toBe(true);

      const move = await app.request(`/api/ideas/${second.id}`, {
        method: "PATCH",
        headers: { ...json, cookie: life },
        body: JSON.stringify({ topPick: true }),
      });
      expect(move.status).toBe(200);

      const list = await mine(life, lifeId);
      expect(list.ideas.filter((one) => one.topPick).map((one) => one.id)).toEqual([second.id]);
    });

    it("ranks the ideas again and answers them in the new order", async () => {
      const before = await mine(life, lifeId);
      expect(before.ideas.length).toBeGreaterThanOrEqual(4);
      const reversed = [...before.ideas].reverse();

      const response = await app.request(`/api/exchanges/${lifeId}/ideas/rank`, {
        method: "PUT",
        headers: { ...json, cookie: life },
        body: JSON.stringify({ ids: reversed.map((one) => one.id) }),
      });
      expect(response.status).toBe(200);
      const answer = (await response.json()) as { ideas: Idea[] };
      expect(answer.ideas.map((one) => one.id)).toEqual(reversed.map((one) => one.id));
      expect(answer.ideas.map((one) => one.rank)).toEqual(
        before.ideas.map((_one, index) => index + 1),
      );

      const after = await mine(life, lifeId);
      expect(after.ideas.map((one) => one.id)).toEqual(reversed.map((one) => one.id));
    });

    it("refuses a rank list that names an idea of another person, a missing idea, or one idea twice", async () => {
      const list = await mine(life, lifeId);
      const ids = list.ideas.map((one) => one.id);
      const organizerIdea = await addIdea(organizer, exchangeId, {
        kind: "text",
        title: "Foreign",
      });

      const requests: [string, unknown[]][] = [
        ["an idea of another person", [...ids, organizerIdea.id]],
        ["a missing idea", ids.slice(0, -1)],
        ["one idea twice", [...ids, ids[0] ?? ""]],
      ];
      for (const [name, body] of requests) {
        const response = await app.request(`/api/exchanges/${lifeId}/ideas/rank`, {
          method: "PUT",
          headers: { ...json, cookie: life },
          body: JSON.stringify({ ids: body }),
        });
        expect(response.status, name).toBe(400);
      }
    });

    it("removes an idea", async () => {
      const idea = await addIdea(life, lifeId, { kind: "text", title: "Goes away" });
      const response = await app.request(`/api/ideas/${idea.id}`, {
        method: "DELETE",
        headers: { cookie: life },
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });

      const list = await mine(life, lifeId);
      expect(list.ideas.find((one) => one.id === idea.id)).toBeUndefined();
    });
  });

  describe("the rules of the database", () => {
    /** Inserts one idea row directly, with the defaults of a text idea. */
    const insertIdea = (row: Partial<typeof ideas.$inferInsert>) =>
      database.db.insert(ideas).values({
        id: crypto.randomUUID(),
        exchangeId,
        ownerMemberId: participantMemberId,
        kind: "text",
        title: "Direct write",
        rank: 500,
        createdAt: new Date(),
        ...row,
      });

    it("refuses a title of 121 characters", async () => {
      await expect(insertIdea({ title: "a".repeat(121) })).rejects.toThrow();
    });

    it("refuses a text idea with an address", async () => {
      await expect(insertIdea({ url: "https://shop.example/" })).rejects.toThrow();
    });

    it("refuses a link idea without an address", async () => {
      await expect(insertIdea({ kind: "link", title: "No address" })).rejects.toThrow();
    });

    it("refuses two ideas with the same rank for one person", async () => {
      await insertIdea({ rank: 600 });
      await expect(insertIdea({ rank: 600 })).rejects.toThrow();
    });
  });

  describe("the limits of one person", () => {
    it("refuses the thirty-first new idea in one minute and names the wait", async () => {
      const id = await createExchange(organizer, "Ideas limit");
      const email = address();
      await invite(organizer, id, [email]);
      const cookie = await signInUser(app, mail, email);
      await fillProfile(app, cookie, "Quick");
      await accept(cookie, lastToken(email));

      // The clock freezes ten minutes ahead of the real time, so the entries that the
      // earlier tests recorded fall out of the window.
      clock = Date.now() + 10 * 60_000;
      try {
        for (let index = 0; index < 30; index += 1) {
          const response = await postIdea(cookie, id, { kind: "text", title: `Idea ${index}` });
          expect(response.status).toBe(201);
        }
        const refused = await postIdea(cookie, id, { kind: "text", title: "One too many" });
        expect(refused.status).toBe(429);
        expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
        expect(((await refused.json()) as { message: string }).message).toContain("minute");

        clock += 60_001;
        const later = await postIdea(cookie, id, { kind: "text", title: "A minute later" });
        expect(later.status).toBe(201);
      } finally {
        clock = Date.now();
      }
    });

    it("refuses the thirty-first read of a link in one minute", async () => {
      clock = Date.now() + 10 * 60_000;
      try {
        for (let index = 0; index < 30; index += 1) {
          const response = await app.request("/api/link-preview", {
            method: "POST",
            headers: { ...json, cookie: stranger },
            body: JSON.stringify({ url: "https://shop.example/socks" }),
          });
          expect(response.status).toBe(200);
        }
        const refused = await app.request("/api/link-preview", {
          method: "POST",
          headers: { ...json, cookie: stranger },
          body: JSON.stringify({ url: "https://shop.example/socks" }),
        });
        expect(refused.status).toBe(429);
        expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
      } finally {
        clock = Date.now();
      }
    });
  });

  describe("the read of a link through the route", () => {
    it("answers the values of the page and no reason", async () => {
      const response = await app.request("/api/link-preview", {
        method: "POST",
        headers: { ...json, cookie: participant },
        body: JSON.stringify({ url: "https://shop.example/socks" }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        title: "Wool socks",
        imageUrl: "https://cdn.example/socks.jpg",
        priceText: "12.50 EUR",
        reason: null,
      });
    });

    it("answers no values and the reason when the rules stop the fetch: the person can still type a title", async () => {
      const response = await app.request("/api/link-preview", {
        method: "POST",
        headers: { ...json, cookie: participant },
        body: JSON.stringify({ url: "https://printer.local/socks" }),
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        title: null,
        imageUrl: null,
        priceText: null,
        reason: "blocked",
      });
    });
  });

  describe("the mark bought", () => {
    it("shows bought and the count after a direct write of bought_at, with no name", async () => {
      const idea = await addIdea(participant, exchangeId, { kind: "text", title: "Being bought" });
      await database.db.update(ideas).set({ boughtAt: new Date() }).where(eq(ideas.id, idea.id));

      const list = await mine(participant, exchangeId);
      expect(list.ideas.find((one) => one.id === idea.id)?.bought).toBe(true);
      expect(list.boughtCount).toBe(1);
      // No route of this part changes the column: the answer carries no name.
      expect(JSON.stringify(list)).not.toContain("Santa");
    });
  });
});
