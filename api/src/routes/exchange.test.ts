import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { exchanges, memberships } from "../db/schema";
import { MemoryMailTransport } from "../mail/memory";
import { fillProfile, signInUser, type TestApp, testSettings } from "../testing";

const json = { "content-type": "application/json" };
/** The name and the avatar colour that the organizer of a test gives an invited person. */
const NAMED = { displayName: "Named", avatarColor: "rose" };

/** One exchange as the organizer reads it. */
type Detail = {
  exchange: {
    id: string;
    name: string;
    budgetMinor: number;
    currency: string;
    partyAt: string;
    drawAt: string | null;
    endedAt: string | null;
    status: string;
  };
  you: { memberId: string; role: string; accepted: boolean };
  members: {
    id: string;
    accepted: boolean;
    invitedAt?: string;
    email: string | null;
    displayName: string | null;
    avatarCharacter: string | null;
    hints: string[] | null;
  }[];
  exclusions?: { id: string; a: string; b: string; oneWay?: boolean }[];
  drawCheck?: {
    ok: boolean;
    accepted: number;
    invited: number;
    reason?: string;
    message?: string;
    blocking?: string[];
  };
};

/** Every address in this file is different: the sign-in limits one address to 5 links. */
let counter = 0;
const address = () => {
  counter += 1;
  return `person${counter}@family.example`;
};

describe("the exchange", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: TestApp;

  // The people of the permission table.
  let organizer: string;
  let participant: string;
  let stranger: string;
  let exchangeId: string;
  let participantMemberId: string;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    app = createApp({ db: database.db, mail, settings: testSettings });

    organizer = await signInUser(app, mail, address());
    await fillProfile(app, organizer, "Mum");
    stranger = await signInUser(app, mail, address());
    await fillProfile(app, stranger, "Carol");

    exchangeId = await createExchange(organizer);
    const participantAddress = address();
    await invite(organizer, exchangeId, [participantAddress]);
    participant = await signInUser(app, mail, participantAddress);
    await fillProfile(app, participant, "Bob");
    const joined = await accept(participant, lastToken(participantAddress));
    expect(joined.answer.exchangeId).toBe(exchangeId);

    const detail = await detailOf(organizer, exchangeId);
    participantMemberId =
      detail.members.find((m) => m.email !== null && m.displayName === "Bob")?.id ?? "";
    expect(participantMemberId).not.toBe("");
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
    return (await response.json()) as {
      invited: { email: string }[];
      alreadyMembers: { email: string }[];
    };
  }

  /** Runs the complete join flow for one invited address and returns its cookie. */
  async function joinInvited(id: string, displayName: string): Promise<string> {
    const email = address();
    await invite(organizer, id, [email]);
    const cookie = await signInUser(app, mail, email);
    await fillProfile(app, cookie, displayName);
    const joined = await accept(cookie, lastToken(email));
    expect(joined.answer.exchangeId).toBe(id);
    return cookie;
  }

  /** Accepts an invite with the token. */
  async function accept(cookie: string, token: string) {
    const response = await app.request("/api/invites/accept", {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify({ token }),
    });
    const answer = (await response.json()) as { exchangeId?: string; message?: string };
    return { status: response.status, answer };
  }

  /** The detail of an exchange. */
  async function detailOf(cookie: string, id: string): Promise<Detail> {
    const response = await app.request(`/api/exchanges/${id}`, { headers: { cookie } });
    expect(response.status).toBe(200);
    return (await response.json()) as Detail;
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

  /** The member row of one address, from the organizer view. */
  async function memberByEmail(id: string, email: string) {
    const detail = await detailOf(organizer, id);
    const member = detail.members.find((m) => m.email === email);
    if (!member) throw new Error(`No member with the address ${email}.`);
    return member;
  }

  /** Adds one rule of the draw, as the organizer. */
  async function addRule(id: string, body: { a: string; b: string; oneWay?: boolean }) {
    return app.request(`/api/exchanges/${id}/exclusions`, {
      method: "POST",
      headers: { ...json, cookie: organizer },
      body: JSON.stringify(body),
    });
  }

  /** Gives an invited person a name and an avatar colour, as the organizer. */
  async function nameInvited(id: string, memberId: string, body: unknown = NAMED) {
    return app.request(`/api/exchanges/${id}/members/${memberId}`, {
      method: "PATCH",
      headers: { ...json, cookie: organizer },
      body: JSON.stringify(body),
    });
  }

  describe("the permissions on every route", () => {
    type Actor = "anonymous" | "stranger" | "participant" | "organizer";

    /** One route of the table, with the answer that each actor gets. */
    type RouteCase = {
      route: string;
      build: () => Promise<{ method: string; path: string; body?: unknown }>;
      expected: Partial<Record<Actor, number>>;
    };

    /** Invites one fresh address and gives its member id. */
    const freshMember = async () => {
      const email = address();
      await invite(organizer, exchangeId, [email]);
      return memberByEmail(exchangeId, email);
    };

    const cases: RouteCase[] = [
      {
        route: "POST /api/exchanges",
        build: async () => ({
          method: "POST",
          path: "/api/exchanges",
          body: {
            name: "Another family",
            budgetMinor: 2000,
            currency: "USD",
            partyAt: "2099-12-24T18:00:00Z",
          },
        }),
        expected: { anonymous: 401, stranger: 201, participant: 201, organizer: 201 },
      },
      {
        route: "GET /api/exchanges",
        build: async () => ({ method: "GET", path: "/api/exchanges" }),
        expected: { anonymous: 401, stranger: 200, participant: 200, organizer: 200 },
      },
      {
        route: "GET /api/exchanges/:id",
        build: async () => ({ method: "GET", path: `/api/exchanges/${exchangeId}` }),
        expected: { anonymous: 401, stranger: 404, participant: 200, organizer: 200 },
      },
      {
        route: "PATCH /api/exchanges/:id",
        build: async () => ({
          method: "PATCH",
          path: `/api/exchanges/${exchangeId}`,
          body: { name: "Renamed" },
        }),
        expected: { anonymous: 401, stranger: 404, participant: 403, organizer: 200 },
      },
      {
        route: "POST /api/exchanges/:id/invites",
        build: async () => ({
          method: "POST",
          path: `/api/exchanges/${exchangeId}/invites`,
          body: { emails: [address()] },
        }),
        expected: { anonymous: 401, stranger: 404, participant: 403, organizer: 200 },
      },
      {
        route: "POST /api/exchanges/:id/members/:memberId/invite",
        build: async () => {
          const member = await freshMember();
          return {
            method: "POST",
            path: `/api/exchanges/${exchangeId}/members/${member.id}/invite`,
          };
        },
        expected: { anonymous: 401, stranger: 404, participant: 403, organizer: 200 },
      },
      {
        route: "POST /api/exchanges/:id/members/:memberId/invite-link",
        build: async () => {
          const member = await freshMember();
          return {
            method: "POST",
            path: `/api/exchanges/${exchangeId}/members/${member.id}/invite-link`,
          };
        },
        expected: { anonymous: 401, stranger: 404, participant: 403, organizer: 200 },
      },
      {
        route: "PATCH /api/exchanges/:id/members/:memberId",
        build: async () => {
          const member = await freshMember();
          return {
            method: "PATCH",
            path: `/api/exchanges/${exchangeId}/members/${member.id}`,
            body: { displayName: "Fresh", avatarColor: "pine" },
          };
        },
        expected: { anonymous: 401, stranger: 404, participant: 403, organizer: 200 },
      },
      {
        route: "DELETE /api/exchanges/:id/members/:memberId",
        build: async () => {
          const member = await freshMember();
          return {
            method: "DELETE",
            path: `/api/exchanges/${exchangeId}/members/${member.id}`,
          };
        },
        expected: { anonymous: 401, stranger: 404, participant: 403, organizer: 200 },
      },
      {
        route: "POST /api/exchanges/:id/exclusions",
        build: async () => {
          const member = await freshMember();
          return {
            method: "POST",
            path: `/api/exchanges/${exchangeId}/exclusions`,
            body: { a: participantMemberId, b: member.id },
          };
        },
        expected: { anonymous: 401, stranger: 404, participant: 403, organizer: 201 },
      },
      {
        route: "DELETE /api/exchanges/:id/exclusions/:exclusionId",
        build: async () => {
          const member = await freshMember();
          const response = await app.request(`/api/exchanges/${exchangeId}/exclusions`, {
            method: "POST",
            headers: { ...json, cookie: organizer },
            body: JSON.stringify({ a: participantMemberId, b: member.id }),
          });
          const answer = (await response.json()) as { exclusion: { id: string } };
          return {
            method: "DELETE",
            path: `/api/exchanges/${exchangeId}/exclusions/${answer.exclusion.id}`,
          };
        },
        expected: { anonymous: 401, stranger: 404, participant: 403, organizer: 200 },
      },
      {
        route: "GET /api/exchanges/:id/draw-check",
        build: async () => ({ method: "GET", path: `/api/exchanges/${exchangeId}/draw-check` }),
        expected: { anonymous: 401, stranger: 404, participant: 403, organizer: 200 },
      },
      {
        route: "POST /api/invites/accept",
        build: async () => {
          const email = address();
          await invite(organizer, exchangeId, [email]);
          return { method: "POST", path: "/api/invites/accept", body: { token: lastToken(email) } };
        },
        expected: { anonymous: 401, stranger: 403 },
      },
      {
        // The exchange of the table has no draw, so the organizer gets the 409 of that state.
        route: "POST /api/exchanges/:id/end",
        build: async () => ({ method: "POST", path: `/api/exchanges/${exchangeId}/end` }),
        expected: { anonymous: 401, stranger: 404, participant: 403, organizer: 409 },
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
              : actor === "participant"
                ? participant
                : organizer;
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
      expect(cases).toHaveLength(14);
    });
  });

  describe("the life cycle", () => {
    it("answers 403 with a clear message when the person has no profile", async () => {
      const cookie = await signInUser(app, mail, address());
      const response = await app.request("/api/exchanges", {
        method: "POST",
        headers: { ...json, cookie },
        body: JSON.stringify({
          name: "No profile",
          budgetMinor: 1000,
          currency: "EUR",
          partyAt: "2099-12-24T18:00:00Z",
        }),
      });

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ message: "Fill your profile first." });
    });

    it("creates the exchange with the organizer as an accepted member", async () => {
      const response = await app.request("/api/exchanges", {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({
          name: "Christmas 2026",
          budgetMinor: 4000,
          currency: "EUR",
          partyAt: "2099-12-24T18:00:00+01:00",
        }),
      });

      expect(response.status).toBe(201);
      const answer = (await response.json()) as { exchange: Detail["exchange"] };
      expect(answer).toMatchObject({
        exchange: {
          id: expect.any(String),
          name: "Christmas 2026",
          budgetMinor: 4000,
          currency: "EUR",
          partyAt: "2099-12-24T17:00:00.000Z",
          drawAt: null,
          endedAt: null,
          status: "setup",
        },
      });

      const created = answer.exchange.id;
      const detail = await detailOf(organizer, created);
      expect(detail.you).toEqual({
        memberId: expect.any(String),
        role: "organizer",
        accepted: true,
      });
      expect(detail.members).toHaveLength(1);
      // The statuses of a new exchange: the organizer is in from the start, with no draw yet.
      expect(detail.members[0]).toMatchObject({
        accepted: true,
        displayName: "Mum",
        inDraw: false,
        wishlistStarted: false,
        opened: false,
      });
      const invitedAt = Date.parse(detail.members[0]?.invitedAt ?? "");
      expect(Math.abs(Date.now() - invitedAt)).toBeLessThan(60_000);
    });

    it("lists the exchanges of the person and the invites that wait for their address", async () => {
      const invitedAddress = address();
      const id = await createExchange(organizer, "Listed");
      await invite(organizer, id, [invitedAddress]);

      const mine = await app.request("/api/exchanges", { headers: { cookie: organizer } });
      expect(mine.status).toBe(200);
      const list = (await mine.json()) as {
        exchanges: { id: string; name: string; role: string; status: string }[];
        invitations: unknown[];
      };
      expect(list.invitations).toEqual([]);
      const exchange = list.exchanges.find((row) => row.id === id);
      expect(exchange).toMatchObject({ name: "Listed", role: "organizer", status: "setup" });

      // The invited address sees the invite, with the name of the organizer.
      const invitedCookie = await signInUser(app, mail, invitedAddress);
      await fillProfile(app, invitedCookie, "Late");
      const theirs = await app.request("/api/exchanges", { headers: { cookie: invitedCookie } });
      const theirList = (await theirs.json()) as {
        exchanges: { id: string }[];
        invitations: unknown[];
      };
      expect(theirList.exchanges.map((row) => row.id)).not.toContain(id);
      const invitation = { exchangeId: id, name: "Listed", organizerName: "Mum" };
      expect(theirList.invitations).toEqual([
        { ...invitation, displayName: null, avatarColor: null, avatarCharacter: null },
      ]);

      // The name, the colour and the character that the organizer gave them come with the
      // invite: the first profile of the person starts with them.
      const member = await memberByEmail(id, invitedAddress);
      const given = { ...NAMED, avatarCharacter: "hermey" };
      expect((await nameInvited(id, member.id, given)).status).toBe(200);
      const named = await app.request("/api/exchanges", { headers: { cookie: invitedCookie } });
      expect(((await named.json()) as { invitations: unknown[] }).invitations).toEqual([
        { ...invitation, ...given },
      ]);
    });

    it("lists no invitation whose token expired", async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: Date.now() });
      try {
        const invitedAddress = address();
        const id = await createExchange(organizer, "Expired");
        await invite(organizer, id, [invitedAddress]);
        const invitedCookie = await signInUser(app, mail, invitedAddress);
        await fillProfile(app, invitedCookie, "TooLate");
        // The invite lives 30 days; 31 days later its token is gone.
        vi.setSystemTime(new Date(Date.now() + 31 * 24 * 60 * 60 * 1000));

        const theirs = await app.request("/api/exchanges", { headers: { cookie: invitedCookie } });
        const theirList = (await theirs.json()) as { invitations: { exchangeId: string }[] };
        expect(theirList.invitations).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("changes the name, the budget, and the party date, and sets and removes the draw time", async () => {
      const id = await createExchange(organizer, "Before");
      const partyAt = new Date(Date.now() + 30 * 86_400_000);
      partyAt.setUTCSeconds(0, 0);
      const drawAt = new Date(partyAt.getTime() - 5 * 86_400_000);

      const patched = await app.request(`/api/exchanges/${id}`, {
        method: "PATCH",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({
          name: "After",
          budgetMinor: 6000,
          partyAt: partyAt.toISOString(),
          drawAt: drawAt.toISOString(),
        }),
      });
      expect(patched.status).toBe(200);
      const answer = (await patched.json()) as { exchange: Detail["exchange"] };
      expect(answer.exchange).toMatchObject({
        name: "After",
        budgetMinor: 6000,
        partyAt: partyAt.toISOString(),
        drawAt: drawAt.toISOString(),
      });

      const removed = await app.request(`/api/exchanges/${id}`, {
        method: "PATCH",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ drawAt: null }),
      });
      expect(removed.status).toBe(200);
      const after = (await removed.json()) as { exchange: Detail["exchange"] };
      expect(after.exchange.drawAt).toBeNull();
    });

    it("refuses a draw time that passed or that is not before the party", async () => {
      const id = await createExchange(organizer, "Times");
      const partyAt = new Date(Date.now() + 30 * 86_400_000);
      const patch = (body: unknown) =>
        app.request(`/api/exchanges/${id}`, {
          method: "PATCH",
          headers: { ...json, cookie: organizer },
          body: JSON.stringify(body),
        });
      expect((await patch({ partyAt: partyAt.toISOString() })).status).toBe(200);

      const past = await patch({ drawAt: new Date(Date.now() - 60_000).toISOString() });
      expect(past.status).toBe(400);
      expect(await past.json()).toEqual({ message: "Choose a draw time in the future." });

      const late = await patch({ drawAt: new Date(partyAt.getTime() + 60_000).toISOString() });
      expect(late.status).toBe(400);
      expect(await late.json()).toEqual({ message: "Choose a draw time before the party." });

      // A party moved before the draw time is refused too.
      const drawAt = new Date(partyAt.getTime() - 86_400_000);
      expect((await patch({ drawAt: drawAt.toISOString() })).status).toBe(200);
      const party = await patch({ partyAt: new Date(drawAt.getTime() - 60_000).toISOString() });
      expect(party.status).toBe(400);
    });

    it("answers 400 when the PATCH body is empty, and one field still changes the exchange", async () => {
      const id = await createExchange(organizer, "Empty");

      const empty = await app.request(`/api/exchanges/${id}`, {
        method: "PATCH",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({}),
      });
      expect(empty.status).toBe(400);
      expect(await empty.json()).toEqual({ message: "Send at least one field to change." });

      const named = await app.request(`/api/exchanges/${id}`, {
        method: "PATCH",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ name: "New" }),
      });
      expect(named.status).toBe(200);
      const answer = (await named.json()) as { exchange: Detail["exchange"] };
      expect(answer.exchange.name).toBe("New");
    });
  });

  describe("the invites", () => {
    it("sends one personal mail with one link to each new address", async () => {
      const id = await createExchange(organizer, "Invited");
      const first = address();
      const second = address();
      const before = mail.outbox.length;

      const answer = await invite(organizer, id, [first, second]);

      expect(answer.invited.map((row) => row.email)).toEqual([first, second]);
      expect(answer.alreadyMembers).toEqual([]);
      expect(mail.outbox).toHaveLength(before + 2);

      const links: string[] = [];
      for (const email of [first, second]) {
        const sent = mail.outbox.find((m) => m.to === email);
        expect(sent?.subject).toBe("You are invited to Invited");
        expect(sent?.text).toContain("Mum");
        expect(sent?.text).toContain("Invited");
        expect(sent?.html).toContain('<a href="http://localhost:5173/join?token=');
        expect(sent?.html).toContain("Sign in with the address of this mail to join.");
        const link = sent?.text.split("\n").find((line) => line.includes("/join?token="));
        expect(link).toBeDefined();
        if (link) links.push(link);
      }
      expect(new Set(links).size).toBe(2);
    });

    it("shows the budget in the mail, and the party in the time zone of the request", async () => {
      const id = await createExchange(organizer, "Zoned");
      const withZone = address();
      const withoutZone = address();

      // The party is at 18:00 in Berlin: 12 pm in New York.
      const response = await app.request(`/api/exchanges/${id}/invites`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ emails: [withZone], timeZone: "America/New_York" }),
      });
      expect(response.status).toBe(200);
      await invite(organizer, id, [withoutZone]);

      const zoned = mail.outbox.find((m) => m.to === withZone);
      expect(zoned?.text).toContain("Budget: €50\nParty: Dec 24, 12 pm EST\n");
      expect(zoned?.html).toContain(">Dec 24, 12 pm EST</strong>");
      // The API stores no zone: without one, the mail leaves the party out.
      const plain = mail.outbox.find((m) => m.to === withoutZone);
      expect(plain?.text).toContain("Budget: €50\n");
      expect(`${plain?.text}\n${plain?.html}`).not.toContain("Party");
    });

    it("sends the invite without the party when it does not know the time zone", async () => {
      const id = await createExchange(organizer, "No zone");
      const email = address();

      // A browser sends `Etc/Unknown` when it cannot tell its zone. That must not stop an invite.
      const response = await app.request(`/api/exchanges/${id}/invites`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ emails: [email], timeZone: "Etc/Unknown" }),
      });

      expect(response.status).toBe(200);
      const sent = mail.outbox.find((m) => m.to === email);
      expect(sent?.text).toContain("Budget: €50\n");
      expect(`${sent?.text}\n${sent?.html}`).not.toContain("Party");
    });

    it("reports an address that is a member already and sends no second mail", async () => {
      const id = await createExchange(organizer, "Twice");
      const email = address();
      await invite(organizer, id, [email]);
      const before = mail.outbox.length;

      const answer = await invite(organizer, id, [email]);

      expect(answer.invited).toEqual([]);
      expect(answer.alreadyMembers.map((row) => row.email)).toEqual([email]);
      expect(mail.outbox).toHaveLength(before);
    });

    it("answers 400 when the request has 51 addresses", async () => {
      const id = await createExchange(organizer, "Many");
      const response = await app.request(`/api/exchanges/${id}/invites`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ emails: Array.from({ length: 51 }, () => address()) }),
      });
      expect(response.status).toBe(400);
    });

    it("answers 409 when the exchange has 100 members already", async () => {
      const id = await createExchange(organizer, "Full");
      const first = Array.from({ length: 50 }, () => address());
      const second = Array.from({ length: 49 }, () => address());
      await invite(organizer, id, first);
      await invite(organizer, id, second);
      const detail = await detailOf(organizer, id);
      expect(detail.members).toHaveLength(100);

      const response = await app.request(`/api/exchanges/${id}/invites`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ emails: [address()] }),
      });
      expect(response.status).toBe(409);
      const answer: unknown = await response.json();
      expect(answer).toMatchObject({ message: expect.stringContaining("100") });
    });

    it("resends an invite: the new mail works and the old token stops working", async () => {
      const id = await createExchange(organizer, "Resend");
      const email = address();
      await invite(organizer, id, [email]);
      const oldToken = lastToken(email);

      const response = await app.request(
        `/api/exchanges/${id}/members/${(await memberByEmail(id, email)).id}/invite`,
        {
          method: "POST",
          headers: { cookie: organizer },
        },
      );
      expect(response.status).toBe(200);

      const cookie = await signInUser(app, mail, email);
      await fillProfile(app, cookie, "Resent");
      expect((await accept(cookie, oldToken)).status).toBe(404);
      expect((await accept(cookie, lastToken(email))).status).toBe(200);
    });

    it("resends an invite with the party in the time zone of the request", async () => {
      const id = await createExchange(organizer, "Resend zone");
      const email = address();
      await invite(organizer, id, [email]);

      const response = await app.request(
        `/api/exchanges/${id}/members/${(await memberByEmail(id, email)).id}/invite`,
        {
          method: "POST",
          headers: { ...json, cookie: organizer },
          body: JSON.stringify({ timeZone: "Europe/Berlin" }),
        },
      );

      expect(response.status).toBe(200);
      expect(mail.outbox.findLast((m) => m.to === email)?.text).toContain(
        "Party: Dec 24, 6 pm GMT+1\n",
      );
    });

    it("copies an invite link: the raw token is in the answer once and the old token stops working", async () => {
      const id = await createExchange(organizer, "Link");
      const email = address();
      await invite(organizer, id, [email]);
      const oldToken = lastToken(email);

      const response = await app.request(
        `/api/exchanges/${id}/members/${(await memberByEmail(id, email)).id}/invite-link`,
        { method: "POST", headers: { cookie: organizer } },
      );
      expect(response.status).toBe(200);
      const answer = (await response.json()) as { url: string };
      expect(answer.url).toMatch(/^http:\/\/localhost:5173\/join\?token=[A-Za-z0-9_-]{43}$/);
      const rawToken = answer.url.split("token=")[1];
      if (!rawToken) throw new Error("The link has no token.");

      const cookie = await signInUser(app, mail, email);
      await fillProfile(app, cookie, "Linked");
      expect((await accept(cookie, oldToken)).status).toBe(404);
      expect((await accept(cookie, rawToken)).status).toBe(200);
    });

    it("answers 409 when the resend hits a person who accepted already", async () => {
      await joinInvited(exchangeId, "Accepted");
      const detail = await detailOf(organizer, exchangeId);
      const accepted = detail.members.find((m) => m.displayName === "Accepted");
      if (!accepted) throw new Error("The accepted member is missing.");

      const response = await app.request(
        `/api/exchanges/${exchangeId}/members/${accepted.id}/invite`,
        { method: "POST", headers: { cookie: organizer } },
      );
      expect(response.status).toBe(409);
    });

    it("answers 409 when the invite-link hits a person who accepted already", async () => {
      await joinInvited(exchangeId, "AcceptedLink");
      const detail = await detailOf(organizer, exchangeId);
      const accepted = detail.members.find((m) => m.displayName === "AcceptedLink");
      if (!accepted) throw new Error("The accepted member is missing.");

      const response = await app.request(
        `/api/exchanges/${exchangeId}/members/${accepted.id}/invite-link`,
        { method: "POST", headers: { cookie: organizer } },
      );
      expect(response.status).toBe(409);
    });
  });

  describe("the name of an invited person", () => {
    it("gives an invited person a name and an avatar colour that the organizer reads", async () => {
      const id = await createExchange(organizer, "Named");
      const email = address();
      await invite(organizer, id, [email]);
      const invited = await memberByEmail(id, email);
      expect(invited).toMatchObject({ accepted: false, displayName: null, avatarColor: null });

      const response = await nameInvited(id, invited.id);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      expect(await memberByEmail(id, email)).toMatchObject({ accepted: false, ...NAMED });
    });

    it("gives an invited person a character avatar, keeps it when a body does not name it, and removes it with null", async () => {
      const id = await createExchange(organizer, "Named with a character");
      const email = address();
      await invite(organizer, id, [email]);
      const invited = await memberByEmail(id, email);
      expect(invited.avatarCharacter).toBeNull();

      const given = { ...NAMED, avatarCharacter: "clarice" };
      expect((await nameInvited(id, invited.id, given)).status).toBe(200);
      expect(await memberByEmail(id, email)).toMatchObject(given);

      // A body without the field (a page from before the characters) changes the rest only.
      expect((await nameInvited(id, invited.id, { ...NAMED, displayName: "Renamed" })).status).toBe(
        200,
      );
      expect(await memberByEmail(id, email)).toMatchObject({
        displayName: "Renamed",
        avatarCharacter: "clarice",
      });

      // An id that the code does not know (the column has no check) reads as no character.
      await database.db
        .update(memberships)
        .set({ avatarCharacter: "abominable-snowman" })
        .where(eq(memberships.id, invited.id));
      expect((await memberByEmail(id, email)).avatarCharacter).toBeNull();

      expect((await nameInvited(id, invited.id, given)).status).toBe(200);
      expect((await nameInvited(id, invited.id, { ...NAMED, avatarCharacter: null })).status).toBe(
        200,
      );
      expect((await memberByEmail(id, email)).avatarCharacter).toBeNull();
    });

    it("shows the character of the profile once the person joined, also when the profile has none", async () => {
      const id = await createExchange(organizer, "Named, then joined");
      const email = address();
      await invite(organizer, id, [email]);
      const invited = await memberByEmail(id, email);
      const given = { ...NAMED, avatarCharacter: "clarice" };
      expect((await nameInvited(id, invited.id, given)).status).toBe(200);

      // The person joins with a profile without a character: the one of the organizer is gone.
      const cookie = await signInUser(app, mail, email);
      await fillProfile(app, cookie, "Their own name");
      expect((await accept(cookie, lastToken(email))).status).toBe(200);
      expect((await memberByEmail(id, email)).avatarCharacter).toBeNull();

      // Their own character shows to the organizer and to the other members.
      const saved = await app.request("/api/me/profile", {
        method: "PUT",
        headers: { ...json, cookie },
        body: JSON.stringify({
          displayName: "Their own name",
          avatarColor: "amber",
          avatarCharacter: "sam",
          hints: ["warm socks"],
          pleaseNo: "",
        }),
      });
      expect(saved.status).toBe(200);
      expect((await memberByEmail(id, email)).avatarCharacter).toBe("sam");
      const theirs = await detailOf(cookie, id);
      expect(theirs.members.map((member) => member.avatarCharacter).sort()).toEqual([null, "sam"]);
    });

    it("answers 400 to a name or a colour that the schema refuses, and 404 to an unknown member", async () => {
      const id = await createExchange(organizer, "Named wrong");
      const email = address();
      await invite(organizer, id, [email]);
      const invited = await memberByEmail(id, email);
      for (const body of [
        { displayName: "", avatarColor: "rose" },
        { displayName: "x".repeat(41), avatarColor: "rose" },
        { displayName: "Named", avatarColor: "gold" },
        { ...NAMED, avatarCharacter: "grinch" },
        { displayName: "Named" },
        { ...NAMED, email: "other@family.example" },
      ]) {
        expect((await nameInvited(id, invited.id, body)).status, JSON.stringify(body)).toBe(400);
      }
      const unknown = "00000000-0000-4000-8000-000000000000";
      expect((await nameInvited(id, unknown)).status).toBe(404);
      expect(await memberByEmail(id, email)).toMatchObject({ displayName: null });
    });

    it("refuses a person who joined: their profile is theirs, and it replaces the name of the organizer", async () => {
      const id = await createExchange(organizer, "Named joined");
      const email = address();
      await invite(organizer, id, [email]);
      const invited = await memberByEmail(id, email);
      expect((await nameInvited(id, invited.id)).status).toBe(200);
      const cookie = await signInUser(app, mail, email);
      await fillProfile(app, cookie, "Their own name");
      expect((await accept(cookie, lastToken(email))).status).toBe(200);

      const response = await nameInvited(id, invited.id, {
        displayName: "Again",
        avatarColor: "sky",
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        message: "This person joined. Only they can change their name and avatar.",
      });
      expect(await memberByEmail(id, email)).toMatchObject({
        accepted: true,
        displayName: "Their own name",
        avatarColor: "amber",
      });
      // The organizer too is a person who joined.
      const self = (await detailOf(organizer, id)).you.memberId;
      expect((await nameInvited(id, self)).status).toBe(409);
    });
  });

  describe("the removal of a member", () => {
    it("removes the member and the exclusions that name them", async () => {
      const id = await createExchange(organizer, "Gone");
      const kept = await joinInvited(id, "Kept");
      const gone = await joinInvited(id, "Gone");
      const detailBefore = await detailOf(organizer, id);
      const keptMember = detailBefore.members.find((m) => m.displayName === "Kept");
      const goneMember = detailBefore.members.find((m) => m.displayName === "Gone");
      if (!keptMember || !goneMember) throw new Error("The members are missing.");

      const added = await app.request(`/api/exchanges/${id}/exclusions`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ a: keptMember.id, b: goneMember.id }),
      });
      expect(added.status).toBe(201);

      const removed = await app.request(`/api/exchanges/${id}/members/${goneMember.id}`, {
        method: "DELETE",
        headers: { cookie: organizer },
      });
      expect(removed.status).toBe(200);
      expect(await removed.json()).toEqual({ ok: true, mailFailed: false });

      const detail = await detailOf(organizer, id);
      expect(detail.members.find((m) => m.id === goneMember.id)).toBeUndefined();
      expect(detail.exclusions).toEqual([]);

      // The removed person is no longer a member; the others still are.
      const answer = await app.request(`/api/exchanges/${id}`, { headers: { cookie: gone } });
      expect(answer.status).toBe(404);
      const keptView = await app.request(`/api/exchanges/${id}`, { headers: { cookie: kept } });
      expect(keptView.status).toBe(200);
    });
  });

  describe("the exclusions", () => {
    it("answers 400 when the body has a field that the schema does not name", async () => {
      const detail = await detailOf(organizer, exchangeId);
      const organizerMember = detail.members.find((m) => m.displayName === "Mum");
      if (!organizerMember) throw new Error("The organizer membership is missing.");

      const response = await app.request(`/api/exchanges/${exchangeId}/exclusions`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ a: organizerMember.id, b: participantMemberId, extra: "field" }),
      });
      expect(response.status).toBe(400);
    });

    it("adds a pair, refuses a person who is not a member, and keeps one row per pair", async () => {
      const id = await createExchange(organizer, "Pairs");
      await joinInvited(id, "First");
      await joinInvited(id, "Second");
      const firstMember = (await detailOf(organizer, id)).members.find(
        (m) => m.displayName === "First",
      );
      const secondMember = (await detailOf(organizer, id)).members.find(
        (m) => m.displayName === "Second",
      );
      if (!firstMember || !secondMember) throw new Error("The members are missing.");

      const added = await app.request(`/api/exchanges/${id}/exclusions`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ a: firstMember.id, b: secondMember.id }),
      });
      expect(added.status).toBe(201);
      const pair = ((await added.json()) as { exclusion: { id: string; a: string; b: string } })
        .exclusion;
      // The pair is unordered: the table keeps the smaller id first.
      const [lowId, highId] = [firstMember.id, secondMember.id].sort();
      expect(pair).toMatchObject({ a: lowId, b: highId });

      const outsider = crypto.randomUUID();
      const notAMember = await app.request(`/api/exchanges/${id}/exclusions`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ a: firstMember.id, b: outsider }),
      });
      expect(notAMember.status).toBe(400);

      const again = await app.request(`/api/exchanges/${id}/exclusions`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ a: firstMember.id, b: secondMember.id }),
      });
      expect(again.status).toBe(200);

      const reverse = await app.request(`/api/exchanges/${id}/exclusions`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ a: secondMember.id, b: firstMember.id }),
      });
      expect(reverse.status).toBe(200);
      const reversePair = ((await reverse.json()) as { exclusion: { id: string } }).exclusion;
      expect(reversePair.id).toBe(pair.id);

      const detail = await detailOf(organizer, id);
      expect(detail.exclusions).toHaveLength(1);

      const removed = await app.request(`/api/exchanges/${id}/exclusions/${pair.id}`, {
        method: "DELETE",
        headers: { cookie: organizer },
      });
      expect(removed.status).toBe(200);
      expect(await detailOf(organizer, id)).toMatchObject({ exclusions: [] });
    });

    it("adds a one-way rule with its Santa first, each direction on its own, and refuses a rule that another kind covers", async () => {
      const id = await createExchange(organizer, "One way");
      await joinInvited(id, "Grandpa");
      await joinInvited(id, "Ryan");
      const detail = await detailOf(organizer, id);
      const byName = (name: string) =>
        String(detail.members.find((m) => m.displayName === name)?.id);
      const [grandpa, ryan, mum] = [byName("Grandpa"), byName("Ryan"), byName("Mum")];
      const ruleOf = async (response: Response) =>
        ((await response.json()) as { exclusion: { id: string } }).exclusion;

      // Grandpa had Ryan last year. The Santa stays first, whatever the order of the ids.
      const added = await addRule(id, { a: grandpa, b: ryan, oneWay: true });
      expect(added.status).toBe(201);
      const rule = await ruleOf(added);
      expect(rule).toMatchObject({ a: grandpa, b: ryan, oneWay: true });
      // The same rule again answers the rule that exists.
      const again = await addRule(id, { a: grandpa, b: ryan, oneWay: true });
      expect(again.status).toBe(200);
      expect((await ruleOf(again)).id).toBe(rule.id);
      // The other direction is another rule: they had each other last year.
      const back = await addRule(id, { a: ryan, b: grandpa, oneWay: true });
      expect(back.status).toBe(201);
      expect(await ruleOf(back)).toMatchObject({ a: ryan, b: grandpa, oneWay: true });
      expect((await detailOf(organizer, id)).exclusions).toHaveLength(2);

      // "Never each other" on top of a one-way rule: the organizer removes the one-way rule first.
      const both = await addRule(id, { a: grandpa, b: ryan });
      expect(both.status).toBe(409);
      expect(await both.json()).toEqual({
        message:
          'A one-way rule between these two exists. Remove it first, then add "Never each other".',
      });
      // A two-way pair covers a one-way rule of the same two people, in each direction.
      expect((await addRule(id, { a: mum, b: ryan })).status).toBe(201);
      for (const body of [
        { a: mum, b: ryan, oneWay: true },
        { a: ryan, b: mum, oneWay: true },
      ]) {
        const covered = await addRule(id, body);
        expect(covered.status).toBe(409);
        expect(await covered.json()).toEqual({
          message: "These two never draw each other already. That rule covers this one.",
        });
      }
      expect((await detailOf(organizer, id)).exclusions).toHaveLength(3);
    });
  });

  describe("the draw check", () => {
    it("says ok with the counts when the draw is possible", async () => {
      const id = await createExchange(organizer, "Check");
      await joinInvited(id, "One");
      await joinInvited(id, "Two");

      const response = await app.request(`/api/exchanges/${id}/draw-check`, {
        headers: { cookie: organizer },
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, accepted: 3, invited: 0 });
    });

    it("asks for a second person when the organizer is alone", async () => {
      const id = await createExchange(organizer, "Alone");

      const response = await app.request(`/api/exchanges/${id}/draw-check`, {
        headers: { cookie: organizer },
      });
      const answer = (await response.json()) as Detail["drawCheck"];
      expect(answer?.ok).toBe(false);
      expect(answer?.reason).toBe("too-few");
      expect(answer?.message).toBe("A draw needs at least two people. Invite a person first.");
    });

    it("counts an invited person with a name in, and names the invited people without one", async () => {
      const id = await createExchange(organizer, "Invited");
      const [first, second] = [address(), address()];
      await invite(organizer, id, [first, second]);
      const check = async () => {
        const response = await app.request(`/api/exchanges/${id}/draw-check`, {
          headers: { cookie: organizer },
        });
        return (await response.json()) as Detail["drawCheck"];
      };

      expect(await check()).toEqual({
        ok: false,
        accepted: 1,
        invited: 2,
        reason: "unnamed",
        message: `Give these people a name before the draw: ${first}, ${second}.`,
      });
      expect((await nameInvited(id, (await memberByEmail(id, first)).id)).status).toBe(200);
      expect((await check())?.message).toBe(`Give this person a name before the draw: ${second}.`);
      expect((await nameInvited(id, (await memberByEmail(id, second)).id)).status).toBe(200);
      expect(await check()).toEqual({ ok: true, accepted: 1, invited: 2 });
    });

    it("names the person who is excluded with everyone else, never their id", async () => {
      const id = await createExchange(organizer, "Blocked");
      await joinInvited(id, "Blocker");
      await joinInvited(id, "Friend One");
      await joinInvited(id, "Friend Two");
      const detail = await detailOf(organizer, id);
      const byName = (name: string) => {
        const member = detail.members.find((m) => m.displayName === name);
        if (!member) throw new Error(`No member ${name}.`);
        return member.id;
      };

      const blocked = byName("Blocker");
      // The person is excluded with all three others, the organizer included.
      for (const name of ["Mum", "Friend One", "Friend Two"]) {
        const response = await app.request(`/api/exchanges/${id}/exclusions`, {
          method: "POST",
          headers: { ...json, cookie: organizer },
          body: JSON.stringify({ a: blocked, b: byName(name) }),
        });
        expect(response.status).toBe(201);
      }

      const check = (await (
        await app.request(`/api/exchanges/${id}/draw-check`, { headers: { cookie: organizer } })
      ).json()) as Detail["drawCheck"];
      expect(check?.ok).toBe(false);
      expect(check?.reason).toBe("no-recipient");
      expect(check?.message).toContain("These people have nobody to give to");
      expect(check?.message).toContain("Blocker");
      expect(check?.message).not.toContain(blocked);

      // The rules to remove are the ones that take a person away from Blocker, by id: not a rule
      // between two other people.
      const outgoing = (await detailOf(organizer, id)).exclusions ?? [];
      expect(outgoing).toHaveLength(3);
      const other = await addRule(id, {
        a: byName("Friend One"),
        b: byName("Friend Two"),
        oneWay: true,
      });
      expect(other.status).toBe(201);
      const again = (await detailOf(organizer, id)).drawCheck;
      expect(again?.reason).toBe("no-recipient");
      expect([...(again?.blocking ?? [])].sort()).toEqual(outgoing.map((rule) => rule.id).sort());
    });

    it("names the pairs that together make the draw impossible, never their ids", async () => {
      const id = await createExchange(organizer, "Triangle");
      await joinInvited(id, "Alpha");
      await joinInvited(id, "Bravo");
      await joinInvited(id, "Charlie");
      await joinInvited(id, "Delta");
      const detail = await detailOf(organizer, id);
      const byName = (name: string) => {
        const member = detail.members.find((m) => m.displayName === name);
        if (!member) throw new Error(`No member ${name}.`);
        return member.id;
      };
      for (const [a, b] of [
        ["Alpha", "Bravo"],
        ["Alpha", "Charlie"],
        ["Bravo", "Charlie"],
      ] as const) {
        const response = await app.request(`/api/exchanges/${id}/exclusions`, {
          method: "POST",
          headers: { ...json, cookie: organizer },
          body: JSON.stringify({ a: byName(a), b: byName(b) }),
        });
        expect(response.status).toBe(201);
      }

      const check = (await (
        await app.request(`/api/exchanges/${id}/draw-check`, { headers: { cookie: organizer } })
      ).json()) as Detail["drawCheck"];
      expect(check?.ok).toBe(false);
      expect(check?.reason).toBe("exclusions");
      expect(check?.message).toContain("The rules make a draw impossible.");
      for (const [a, b] of [
        ["Alpha", "Bravo"],
        ["Alpha", "Charlie"],
        ["Bravo", "Charlie"],
      ] as const) {
        expect(check?.message).toContain(`${a} and ${b}`);
      }
      for (const name of ["Alpha", "Bravo", "Charlie", "Delta"]) {
        expect(check?.message).not.toContain(byName(name));
      }
      // The ids of the three rules come with the message, for the buttons of the screen.
      const rules = (await detailOf(organizer, id)).exclusions ?? [];
      expect([...(check?.blocking ?? [])].sort()).toEqual(rules.map((rule) => rule.id).sort());
    });

    it("names a one-way rule with its direction", async () => {
      const id = await createExchange(organizer, "Last year");
      await joinInvited(id, "Grandpa");
      await joinInvited(id, "Ryan");
      const detail = await detailOf(organizer, id);
      const byName = (name: string) =>
        String(detail.members.find((m) => m.displayName === name)?.id);
      // Nobody may give to Ryan: each of the two rules alone leaves him a Santa.
      const ids: string[] = [];
      for (const santa of ["Grandpa", "Mum"]) {
        const response = await addRule(id, { a: byName(santa), b: byName("Ryan"), oneWay: true });
        expect(response.status).toBe(201);
        ids.push(((await response.json()) as { exclusion: { id: string } }).exclusion.id);
      }

      const check = (await detailOf(organizer, id)).drawCheck;
      expect(check).toMatchObject({ ok: false, reason: "exclusions" });
      expect(check?.message).toContain("Remove at least one of these rules:");
      expect(check?.message).toContain("Grandpa can't draw Ryan");
      expect(check?.message).toContain("Mum can't draw Ryan");
      expect([...(check?.blocking ?? [])].sort()).toEqual([...ids].sort());
    });
  });

  describe("the privacy of a participant", () => {
    it("answers with no exclusions and no address of another person", async () => {
      const other = address();
      const id = await createExchange(organizer, "Private");
      await invite(organizer, id, [other]);
      const otherMember = await memberByEmail(id, other);
      const viewer = await joinInvited(id, "Viewer");
      const organizerMember = (await detailOf(organizer, id)).members.find(
        (m) => m.displayName === "Mum",
      );
      if (!organizerMember) throw new Error("The organizer membership is missing.");

      const added = await app.request(`/api/exchanges/${id}/exclusions`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ a: organizerMember.id, b: otherMember.id }),
      });
      expect(added.status).toBe(201);

      const view = await detailOf(viewer, id);
      expect("exclusions" in view).toBe(false);
      expect("drawCheck" in view).toBe(false);
      const raw = JSON.stringify(view);
      expect(raw).not.toContain(other);
      for (const one of view.members) {
        expect(one.email).toBeNull();
        expect("invitedAt" in one).toBe(false);
      }
    });
  });

  describe("the end", () => {
    const end = (cookie: string, id: string) =>
      app.request(`/api/exchanges/${id}/end`, { method: "POST", headers: { cookie } });

    it("ends a drawn exchange one time, and nothing takes the end back", async () => {
      const id = await createExchange(organizer, "To end");
      const guest = await joinInvited(id, "Guest");
      // One person never accepts: the invite of this person is open at the end.
      const waiting = address();
      await invite(organizer, id, [waiting]);
      const waitingMember = await memberByEmail(id, waiting);
      expect((await nameInvited(id, waitingMember.id)).status).toBe(200);

      const early = await end(organizer, id);
      expect(early.status).toBe(409);
      expect(await early.json()).toEqual({ message: "The draw has not happened yet." });

      const draw = await app.request(`/api/exchanges/${id}/draw`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: "{}",
      });
      expect(draw.status).toBe(200);
      expect((await detailOf(organizer, id)).exchange).toMatchObject({
        status: "drawn",
        endedAt: null,
      });

      const before = Date.now();
      const ended = await end(organizer, id);
      expect(ended.status).toBe(200);
      const { exchange } = (await ended.json()) as Pick<Detail, "exchange">;
      expect(exchange).toMatchObject({ id, name: "To end", status: "ended" });
      const endedAt = Date.parse(exchange.endedAt ?? "");
      expect(endedAt).toBeGreaterThanOrEqual(before);
      expect(endedAt).toBeLessThanOrEqual(Date.now());

      // A second request answers the same end: the moment does not move.
      const again = await end(organizer, id);
      expect(again.status).toBe(200);
      expect(await again.json()).toEqual({ exchange });

      // Every member reads the end, and the ended exchange refuses a new draw.
      expect((await detailOf(guest, id)).exchange).toEqual(exchange);
      const redraw = await app.request(`/api/exchanges/${id}/draw`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ confirm: true }),
      });
      expect(redraw.status).toBe(409);
      expect((await detailOf(organizer, id)).exchange).toEqual(exchange);

      // No invite goes out after the end: no new mail, and no new link.
      const sentBefore = mail.outbox.length;
      for (const route of ["invite", "invite-link"]) {
        const late = await app.request(
          `/api/exchanges/${id}/members/${waitingMember.id}/${route}`,
          { method: "POST", headers: { ...json, cookie: organizer }, body: "{}" },
        );
        expect(late.status, route).toBe(409);
        expect(await late.json(), route).toEqual({ message: "This exchange ended." });
      }
      expect(mail.outbox).toHaveLength(sentBefore);

      // And nobody joins after the end: the open invite of before the end is refused.
      const late = await signInUser(app, mail, waiting);
      await fillProfile(app, late, "Late");
      expect(await accept(late, lastToken(waiting))).toEqual({
        status: 409,
        answer: { message: "This exchange ended." },
      });
      expect((await memberByEmail(id, waiting)).accepted).toBe(false);
    });
  });

  describe("after the draw", () => {
    // The invite and the removal stay open after the draw: `after-draw.test.ts` covers them.
    it("answers 409 on the routes that change the rules of the exchange", async () => {
      const id = await createExchange(organizer, "Drawn");
      const member = await freshInvitedMember(id);
      const mumId = await participantMemberIdOf(id, "Mum");
      const exclusionId = await addExclusion(id, mumId, member.id);

      await database.db.update(exchanges).set({ status: "drawn" }).where(eq(exchanges.id, id));

      const requests: [string, RequestInit][] = [
        [`/api/exchanges/${id}`, { method: "PATCH", body: JSON.stringify({ name: "No" }) }],
        [
          `/api/exchanges/${id}/exclusions`,
          { method: "POST", body: JSON.stringify({ a: mumId, b: member.id }) },
        ],
        [`/api/exchanges/${id}/exclusions/${exclusionId}`, { method: "DELETE" }],
      ];
      for (const [path, init] of requests) {
        const response = await app.request(path, {
          ...init,
          headers: { ...json, cookie: organizer },
        });
        expect(response.status, path).toBe(409);
      }

      // Reading stays open, for the organizer and for a participant.
      const read = await app.request(`/api/exchanges/${id}`, { headers: { cookie: organizer } });
      expect(read.status).toBe(200);
    });

    /** Invites one fresh address and gives its member id. */
    async function freshInvitedMember(id: string) {
      const email = address();
      await invite(organizer, id, [email]);
      return memberByEmail(id, email);
    }

    /** The member id of one display name in one exchange. */
    async function participantMemberIdOf(id: string, name: string): Promise<string> {
      const detail = await detailOf(organizer, id);
      const found = detail.members.find((m) => m.displayName === name);
      if (!found) throw new Error(`No member ${name}.`);
      return found.id;
    }

    /** Adds one exclusion pair and gives its id. */
    async function addExclusion(id: string, a: string, b: string): Promise<string> {
      const response = await app.request(`/api/exchanges/${id}/exclusions`, {
        method: "POST",
        headers: { ...json, cookie: organizer },
        body: JSON.stringify({ a, b }),
      });
      expect(response.status).toBe(201);
      const answer = (await response.json()) as { exclusion: { id: string } };
      return answer.exclusion.id;
    }
  });
});
