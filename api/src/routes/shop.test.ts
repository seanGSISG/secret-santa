import {
  ExchangeProgress,
  GiftStatusAnswer,
  IdeaBoughtAnswer,
  PersonIdeasAnswer,
} from "@secret-santa/shared";
import { ArkErrors } from "arktype";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Database, type Db, openDatabase } from "../db/client";
import { assignments, exchanges, ideas } from "../db/schema";
import { MemoryMailTransport } from "../mail/memory";
import { signInUser, type TestApp, testSettings } from "../testing";

const json = { "content-type": "application/json" };

/**
 * A database that runs `before` first when the first UPDATE of `assignments` is awaited. The
 * change lands between the read of a request and its write, as another request would do.
 */
function changeBeforeAssignmentsUpdate(db: Db, before: () => Promise<unknown>): Db {
  let armed = true;
  const wrapped = (value: object): object =>
    new Proxy(value, {
      get(target, prop) {
        const found = Reflect.get(target, prop);
        if (typeof found !== "function") return found;
        if (prop === "then" && armed) {
          armed = false;
          return (
            onFulfilled: (value: unknown) => unknown,
            onRejected: (reason: unknown) => unknown,
          ) => before().then(() => found.call(target, onFulfilled, onRejected), onRejected);
        }
        return (...args: unknown[]) => wrapped(found.apply(target, args) as object);
      },
    });
  return new Proxy(db, {
    get(target, prop) {
      if (prop !== "update") return Reflect.get(target, prop);
      return (table: Parameters<Db["update"]>[0]) => {
        const builder = target.update.call(target, table);
        return table === assignments ? wrapped(builder) : builder;
      };
    },
  });
}

/** Every address in this file is different: the sign-in limits one address to 5 links. */
let counter = 0;
const address = () => {
  counter += 1;
  return `shopper${counter}@family.example`;
};

type PersonProfile = {
  displayName: string;
  avatarColor: "amber" | "pine" | "rose" | "sky" | "violet";
  avatarCharacter?: "rudolph";
  hints: string[];
  pleaseNo: string;
};

describe("the Santa shopping routes", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: TestApp;

  // Four people: three accepted members (Mum, Bob, Alice) and one stranger (Zoe).
  let mum: string;
  let bob: string;
  let alice: string;
  let stranger: string;

  /** The address behind each cookie. */
  const emails = new Map<string, string>();
  /** The display name behind each cookie. */
  const names = new Map<string, string>();
  /** The organizer cookie of each exchange. */
  const organizers = new Map<string, string>();

  // Shared exchanges for permission checks.
  let drawnId: string;
  let drawnIdeaId: string;
  let setupId: string;
  let endedId: string;
  let setupIdeaId: string;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = new MemoryMailTransport(false);
    app = createApp({ db: database.db, mail, settings: testSettings });

    const signIn = async (profile: PersonProfile) => {
      const email = address();
      const cookie = await signInUser(app, mail, email);
      const response = await app.request("/api/me/profile", {
        method: "PUT",
        headers: { ...json, cookie },
        body: JSON.stringify(profile),
      });
      expect(response.status).toBe(200);
      emails.set(cookie, email);
      names.set(cookie, profile.displayName);
      return cookie;
    };

    mum = await signIn({
      displayName: "Mum",
      avatarColor: "amber",
      hints: ["linen apron", "oolong tea"],
      pleaseNo: "no scented soaps",
    });
    bob = await signIn({
      displayName: "Bob",
      avatarColor: "pine",
      avatarCharacter: "rudolph",
      hints: ["pour-over coffee", "wool socks"],
      pleaseNo: "no mugs",
    });
    alice = await signIn({
      displayName: "Alice",
      avatarColor: "rose",
      hints: ["fountain pens", "botanical prints"],
      pleaseNo: "no candles",
    });
    stranger = await signIn({
      displayName: "Zoe",
      avatarColor: "sky",
      hints: ["vinyl records"],
      pleaseNo: "no sweets",
    });

    drawnId = await createExchange(mum);
    await join(drawnId, bob);
    await join(drawnId, alice);
    drawnIdeaId = await addIdea(bob, drawnId, { kind: "text", title: "Drawn-exchange sweater" });
    await drawNow(drawnId);

    setupId = await createExchange(mum);
    await join(setupId, bob);
    await invite(mum, setupId, String(emails.get(stranger)));
    setupIdeaId = await addIdea(bob, setupId, { kind: "text", title: "Before-draw scarf" });

    endedId = await createExchange(mum);
    await join(endedId, bob);
    await join(endedId, alice);
    await drawNow(endedId);
    await database.db.update(exchanges).set({ status: "ended" }).where(eq(exchanges.id, endedId));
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

  /** Runs the draw on an exchange as its organizer. */
  async function drawNow(exchangeId: string, confirm = false) {
    const cookie = organizers.get(exchangeId);
    if (!cookie) throw new Error("No organizer for this exchange.");
    const response = await app.request(`/api/exchanges/${exchangeId}/draw`, {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify(confirm ? { confirm: true } : {}),
    });
    expect(response.status).toBe(200);
  }

  /** Adds one idea for the signed-in member and returns its id. */
  async function addIdea(
    cookie: string,
    exchangeId: string,
    body: {
      kind: "link" | "text";
      title: string;
      url?: string;
      imageUrl?: string;
      priceText?: string;
      note?: string;
    },
  ): Promise<string> {
    const response = await app.request(`/api/exchanges/${exchangeId}/ideas`, {
      method: "POST",
      headers: { ...json, cookie },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(201);
    const answer = (await response.json()) as { idea: { id: string } };
    return answer.idea.id;
  }

  /** Marks one idea as the owner's top pick. */
  async function markTopPick(cookie: string, ideaId: string) {
    const response = await app.request(`/api/ideas/${ideaId}`, {
      method: "PATCH",
      headers: { ...json, cookie },
      body: JSON.stringify({ topPick: true }),
    });
    expect(response.status).toBe(200);
  }

  /** Maps each recipient display name to the cookie of their Santa in an exchange. */
  async function santaMapOf(exchangeId: string): Promise<Map<string, string>> {
    const cookieByName = new Map<string, string>([
      ["Mum", mum],
      ["Bob", bob],
      ["Alice", alice],
    ]);
    const organizerCookie = organizers.get(exchangeId);
    if (!organizerCookie) throw new Error("No organizer for this exchange.");
    const response = await app.request(`/api/exchanges/${exchangeId}/assignments`, {
      headers: { cookie: organizerCookie },
    });
    expect(response.status).toBe(200);
    const answer = (await response.json()) as {
      assignments: { santa: { displayName: string }; recipient: { displayName: string } }[];
    };
    const byRecipient = new Map<string, string>();
    for (const pair of answer.assignments) {
      const santaCookie = cookieByName.get(pair.santa.displayName);
      if (!santaCookie) throw new Error(`Unknown Santa ${pair.santa.displayName}`);
      byRecipient.set(pair.recipient.displayName, santaCookie);
    }
    return byRecipient;
  }

  /** Reads the progress of an exchange as the signed-in member. */
  async function progressOf(cookie: string, exchangeId: string) {
    const response = await app.request(`/api/exchanges/${exchangeId}/progress`, {
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    const body = await response.json();
    const parsed = ExchangeProgress(body);
    if (parsed instanceof ArkErrors) throw new Error(parsed.summary);
    return parsed;
  }

  // --- 1. Permissions ---

  it("answers 401 when nobody is signed in, on every shopping route", async () => {
    const personIdeas = await app.request(`/api/exchanges/${drawnId}/person/ideas`);
    expect(personIdeas.status).toBe(401);

    const markBought = await app.request(`/api/ideas/${setupIdeaId}/bought`, { method: "POST" });
    expect(markBought.status).toBe(401);

    const unmarkBought = await app.request(`/api/ideas/${setupIdeaId}/bought`, {
      method: "DELETE",
    });
    expect(unmarkBought.status).toBe(401);

    const status = await app.request(`/api/exchanges/${drawnId}/my-assignment/gift-status`, {
      method: "PUT",
      headers: json,
      body: JSON.stringify({ status: "bought" }),
    });
    expect(status.status).toBe(401);
  });

  it("answers 404 to a stranger on every shopping route", async () => {
    const personIdeas = await app.request(`/api/exchanges/${drawnId}/person/ideas`, {
      headers: { cookie: stranger },
    });
    expect(personIdeas.status).toBe(404);

    const markBought = await app.request(`/api/ideas/${drawnIdeaId}/bought`, {
      method: "POST",
      headers: { cookie: stranger },
    });
    expect(markBought.status).toBe(404);

    const unmarkBought = await app.request(`/api/ideas/${drawnIdeaId}/bought`, {
      method: "DELETE",
      headers: { cookie: stranger },
    });
    expect(unmarkBought.status).toBe(404);

    const status = await app.request(`/api/exchanges/${drawnId}/my-assignment/gift-status`, {
      method: "PUT",
      headers: { ...json, cookie: stranger },
      body: JSON.stringify({ status: "bought" }),
    });
    expect(status.status).toBe(404);
  });

  it("answers 404 when the path parameter is not a uuid, on every shopping route", async () => {
    const personIdeas = await app.request("/api/exchanges/not-a-uuid/person/ideas", {
      headers: { cookie: bob },
    });
    expect(personIdeas.status).toBe(404);

    const markBought = await app.request("/api/ideas/not-a-uuid/bought", {
      method: "POST",
      headers: { cookie: bob },
    });
    expect(markBought.status).toBe(404);

    const unmarkBought = await app.request("/api/ideas/not-a-uuid/bought", {
      method: "DELETE",
      headers: { cookie: bob },
    });
    expect(unmarkBought.status).toBe(404);

    const status = await app.request("/api/exchanges/not-a-uuid/my-assignment/gift-status", {
      method: "PUT",
      headers: { ...json, cookie: bob },
      body: JSON.stringify({ status: "bought" }),
    });
    expect(status.status).toBe(404);
  });

  it("answers 409 before the draw on person/ideas and gift-status, and 404 on bought", async () => {
    const personIdeas = await app.request(`/api/exchanges/${setupId}/person/ideas`, {
      headers: { cookie: bob },
    });
    expect(personIdeas.status).toBe(409);
    expect(await personIdeas.json()).toEqual({ message: "The draw has not happened yet." });

    const status = await app.request(`/api/exchanges/${setupId}/my-assignment/gift-status`, {
      method: "PUT",
      headers: { ...json, cookie: bob },
      body: JSON.stringify({ status: "bought" }),
    });
    expect(status.status).toBe(409);
    expect(await status.json()).toEqual({ message: "The draw has not happened yet." });

    const mark = await app.request(`/api/ideas/${setupIdeaId}/bought`, {
      method: "POST",
      headers: { cookie: mum },
    });
    expect(mark.status).toBe(404);
  });

  it("answers 409 when a member has no assignment in the current draw", async () => {
    const exchangeId = await createExchange(mum);
    await join(exchangeId, bob);
    await drawNow(exchangeId);
    // Zoe comes after the draw ran, so she is a member with no assignment in the current draw.
    await invite(mum, exchangeId, String(emails.get(stranger)));
    const accept = await app.request("/api/invites/accept", {
      method: "POST",
      headers: { ...json, cookie: stranger },
      body: JSON.stringify({ token: lastToken(String(emails.get(stranger))) }),
    });
    expect(accept.status).toBe(200);

    const personIdeas = await app.request(`/api/exchanges/${exchangeId}/person/ideas`, {
      headers: { cookie: stranger },
    });
    expect(personIdeas.status).toBe(409);
    expect(await personIdeas.json()).toEqual({ message: "The draw has not happened yet." });

    const status = await app.request(`/api/exchanges/${exchangeId}/my-assignment/gift-status`, {
      method: "PUT",
      headers: { ...json, cookie: stranger },
      body: JSON.stringify({ status: "bought" }),
    });
    expect(status.status).toBe(409);
    expect(await status.json()).toEqual({ message: "The draw has not happened yet." });
  });

  it("answers 400 when the gift-status body is invalid or has extra keys", async () => {
    for (const payload of [
      { status: "idea" },
      { status: "shipped" },
      {},
      { status: "bought", extra: true },
    ]) {
      const response = await app.request(`/api/exchanges/${drawnId}/my-assignment/gift-status`, {
        method: "PUT",
        headers: { ...json, cookie: bob },
        body: JSON.stringify(payload),
      });
      expect(response.status).toBe(400);
    }
  });

  // --- 2. The Santa's view ---

  it("shows each Santa only their own person's ideas by rank with the top pick first, plus hints and pleaseNo", async () => {
    const exchangeId = await createExchange(mum);
    await join(exchangeId, bob);
    await join(exchangeId, alice);

    // Every member adds distinct ideas so any leak is obvious.
    await addIdea(mum, exchangeId, { kind: "text", title: "Mum idea 1", note: "size M" });
    await addIdea(bob, exchangeId, {
      kind: "link",
      title: "Bob kettle",
      url: "https://shop.example/kettle",
      imageUrl: "https://shop.example/kettle.jpg",
      priceText: "€45",
      note: "matte black",
    });
    await addIdea(bob, exchangeId, { kind: "text", title: "Bob grinder", note: "hand crank" });
    const bobTopId = await addIdea(bob, exchangeId, {
      kind: "text",
      title: "Bob espresso cups",
      note: "set of two",
    });
    await markTopPick(bob, bobTopId);

    await addIdea(alice, exchangeId, { kind: "text", title: "Alice notebook", note: "dot grid" });
    const aliceTopId = await addIdea(alice, exchangeId, {
      kind: "text",
      title: "Alice fountain pen",
      note: "fine nib",
    });
    await markTopPick(alice, aliceTopId);

    await drawNow(exchangeId);
    const santaByRecipient = await santaMapOf(exchangeId);
    const bobsSanta = santaByRecipient.get("Bob");
    const alicesSanta = santaByRecipient.get("Alice");
    if (!bobsSanta || !alicesSanta) throw new Error("Missing Santa in draw.");

    // Bob's Santa sees Bob's profile and ideas with Bob's rank-3 top pick first.
    const bobView = await app.request(`/api/exchanges/${exchangeId}/person/ideas`, {
      headers: { cookie: bobsSanta },
    });
    expect(bobView.status).toBe(200);
    const bobRaw = await bobView.json();
    const bobParsed = PersonIdeasAnswer(bobRaw);
    expect(bobParsed instanceof ArkErrors).toBe(false);
    if (bobParsed instanceof ArkErrors) throw new Error(bobParsed.summary);

    expect("topPickFirst" in (bobRaw as Record<string, unknown>)).toBe(false);
    expect(bobParsed.person.displayName).toBe("Bob");
    expect(bobParsed.person.avatarColor).toBe("pine");
    expect(bobParsed.person.avatarCharacter).toBe("rudolph");
    expect(bobParsed.person.hints).toEqual(["pour-over coffee", "wool socks"]);
    expect(bobParsed.person.pleaseNo).toBe("no mugs");
    expect(bobParsed.ideas.map((idea) => idea.title)).toEqual([
      "Bob espresso cups",
      "Bob kettle",
      "Bob grinder",
    ]);
    expect(bobParsed.ideas[0]?.topPick).toBe(true);
    expect(bobParsed.ideas[0]?.rank).toBe(3);
    expect(bobParsed.ideas[1]?.rank).toBe(1);
    expect(bobParsed.ideas[1]?.url).toBe("https://shop.example/kettle");
    expect(bobParsed.ideas[1]?.imageUrl).toBe("https://shop.example/kettle.jpg");
    expect(bobParsed.ideas[1]?.priceText).toBe("€45");
    expect(bobParsed.ideas[1]?.note).toBe("matte black");
    expect(bobParsed.ideas[2]?.rank).toBe(2);
    // `boughtAt` stays private to the API.
    for (const idea of (bobRaw as { ideas: Record<string, unknown>[] }).ideas) {
      expect(idea.bought).toBe(false);
      expect("boughtAt" in idea).toBe(false);
    }

    // Bob's Santa sees none of their own ideas and none of Alice's or Mum's.
    const bobJson = JSON.stringify(bobRaw);
    expect(bobJson).not.toContain("Alice notebook");
    expect(bobJson).not.toContain("Alice fountain pen");
    expect(bobJson).not.toContain("Mum idea 1");

    // Alice's Santa sees only Alice's ideas with Alice's top pick first.
    const aliceView = await app.request(`/api/exchanges/${exchangeId}/person/ideas`, {
      headers: { cookie: alicesSanta },
    });
    expect(aliceView.status).toBe(200);
    const aliceParsed = PersonIdeasAnswer(await aliceView.json());
    expect(aliceParsed instanceof ArkErrors).toBe(false);
    if (aliceParsed instanceof ArkErrors) throw new Error(aliceParsed.summary);

    expect(aliceParsed.person.displayName).toBe("Alice");
    expect(aliceParsed.person.hints).toEqual(["fountain pens", "botanical prints"]);
    expect(aliceParsed.person.pleaseNo).toBe("no candles");
    expect(aliceParsed.ideas.map((idea) => idea.title)).toEqual([
      "Alice fountain pen",
      "Alice notebook",
    ]);
  });

  // --- 3. Bought ---

  it("lets only the owner's Santa mark and unmark an idea as bought, idempotently, and hides the Santa from the owner", async () => {
    const exchangeId = await createExchange(mum);
    await join(exchangeId, bob);
    await join(exchangeId, alice);

    const targetIdeaId = await addIdea(bob, exchangeId, {
      kind: "text",
      title: "Hand-knit beanie",
      note: "navy blue",
    });
    await addIdea(bob, exchangeId, { kind: "text", title: "Camp mug" });
    await drawNow(exchangeId);

    const santaByRecipient = await santaMapOf(exchangeId);
    const bobsSanta = santaByRecipient.get("Bob");
    if (!bobsSanta) throw new Error("Missing Bob's Santa.");
    // The third member is neither Bob (the owner) nor Bob's Santa.
    const otherMember = bobsSanta === mum ? alice : mum;

    // Missing idea UUID: 404.
    const missingId = "00000000-0000-4000-8000-000000000000";
    expect(
      (
        await app.request(`/api/ideas/${missingId}/bought`, {
          method: "POST",
          headers: { cookie: bobsSanta },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await app.request(`/api/ideas/${missingId}/bought`, {
          method: "DELETE",
          headers: { cookie: bobsSanta },
        })
      ).status,
    ).toBe(404);

    // The owner gets 404 on both routes (cannot learn that the route exists for their idea).
    expect(
      (
        await app.request(`/api/ideas/${targetIdeaId}/bought`, {
          method: "POST",
          headers: { cookie: bob },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await app.request(`/api/ideas/${targetIdeaId}/bought`, {
          method: "DELETE",
          headers: { cookie: bob },
        })
      ).status,
    ).toBe(404);

    // Another member of the exchange also gets 404 on both routes.
    expect(
      (
        await app.request(`/api/ideas/${targetIdeaId}/bought`, {
          method: "POST",
          headers: { cookie: otherMember },
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await app.request(`/api/ideas/${targetIdeaId}/bought`, {
          method: "DELETE",
          headers: { cookie: otherMember },
        })
      ).status,
    ).toBe(404);

    // Bob's Santa marks the idea as bought.
    const firstMark = await app.request(`/api/ideas/${targetIdeaId}/bought`, {
      method: "POST",
      headers: { cookie: bobsSanta },
    });
    expect(firstMark.status).toBe(200);
    const firstParsed = IdeaBoughtAnswer(await firstMark.json());
    expect(firstParsed).toEqual({ ok: true, bought: true });

    const [afterFirst] = await database.db
      .select({ boughtAt: ideas.boughtAt })
      .from(ideas)
      .where(eq(ideas.id, targetIdeaId));
    expect(afterFirst?.boughtAt).not.toBeNull();
    const firstTimestamp = afterFirst?.boughtAt?.toISOString();

    // A second mark is 200 and leaves `bought_at` unchanged (idempotent).
    await new Promise((resolve) => setTimeout(resolve, 5));
    const secondMark = await app.request(`/api/ideas/${targetIdeaId}/bought`, {
      method: "POST",
      headers: { cookie: bobsSanta },
    });
    expect(secondMark.status).toBe(200);
    expect(await secondMark.json()).toEqual({ ok: true, bought: true });
    const [afterSecond] = await database.db
      .select({ boughtAt: ideas.boughtAt })
      .from(ideas)
      .where(eq(ideas.id, targetIdeaId));
    expect(afterSecond?.boughtAt?.toISOString()).toBe(firstTimestamp);

    // Owner's `ideas/mine` shows `bought: true` and `boughtCount: 1`, with no Santa identity.
    const mine = await app.request(`/api/exchanges/${exchangeId}/ideas/mine`, {
      headers: { cookie: bob },
    });
    expect(mine.status).toBe(200);
    const mineBody = (await mine.json()) as {
      ideas: { id: string; bought: boolean }[];
      boughtCount: number;
    };
    expect(mineBody.boughtCount).toBe(1);
    expect(mineBody.ideas.find((idea) => idea.id === targetIdeaId)?.bought).toBe(true);
    expect(mineBody.ideas.find((idea) => idea.id !== targetIdeaId)?.bought).toBe(false);
    const mineText = JSON.stringify(mineBody);
    const santaName = names.get(bobsSanta) ?? "";
    const santaEmail = emails.get(bobsSanta) ?? "";
    expect(mineText).not.toContain(santaName);
    expect(mineText).not.toContain(santaEmail);
    expect(mineText).not.toContain("boughtAt");

    // Santa's `person/ideas` shows `bought: true` for the marked idea and omits `boughtAt`.
    const personRes = await app.request(`/api/exchanges/${exchangeId}/person/ideas`, {
      headers: { cookie: bobsSanta },
    });
    expect(personRes.status).toBe(200);
    const personRaw = (await personRes.json()) as {
      ideas: Record<string, unknown>[];
    };
    const personParsed = PersonIdeasAnswer(personRaw);
    if (personParsed instanceof ArkErrors) throw new Error(personParsed.summary);
    expect(personParsed.ideas.find((idea) => idea.id === targetIdeaId)?.bought).toBe(true);
    expect(personParsed.ideas.find((idea) => idea.id !== targetIdeaId)?.bought).toBe(false);
    for (const idea of personRaw.ideas) {
      expect("boughtAt" in idea).toBe(false);
    }

    // The owner still gets 404 trying to unmark it, and it stays bought.
    expect(
      (
        await app.request(`/api/ideas/${targetIdeaId}/bought`, {
          method: "DELETE",
          headers: { cookie: bob },
        })
      ).status,
    ).toBe(404);

    // Bob's Santa unmarks the idea; calling DELETE again is idempotent.
    const unmark = await app.request(`/api/ideas/${targetIdeaId}/bought`, {
      method: "DELETE",
      headers: { cookie: bobsSanta },
    });
    expect(unmark.status).toBe(200);
    expect(await unmark.json()).toEqual({ ok: true, bought: false });

    const unmarkAgain = await app.request(`/api/ideas/${targetIdeaId}/bought`, {
      method: "DELETE",
      headers: { cookie: bobsSanta },
    });
    expect(unmarkAgain.status).toBe(200);
    expect(await unmarkAgain.json()).toEqual({ ok: true, bought: false });

    const [afterUnmark] = await database.db
      .select({ boughtAt: ideas.boughtAt })
      .from(ideas)
      .where(eq(ideas.id, targetIdeaId));
    expect(afterUnmark?.boughtAt).toBeNull();
  });

  // --- 4. The gift status ---

  it("moves gift status forward only, is idempotent on the same status, and updates progress counts", async () => {
    const exchangeId = await createExchange(mum);
    await join(exchangeId, bob);
    await join(exchangeId, alice);
    await drawNow(exchangeId);

    const setStatus = (cookie: string, status: "bought" | "wrapped") =>
      app.request(`/api/exchanges/${exchangeId}/my-assignment/gift-status`, {
        method: "PUT",
        headers: { ...json, cookie },
        body: JSON.stringify({ status }),
      });

    expect(await progressOf(mum, exchangeId)).toEqual({
      members: 3,
      invited: 0,
      inDraw: 3,
      opened: 0,
      giftsBought: 0,
      giftsWrapped: 0,
      wishlistsStarted: 0,
      ideasBought: 0,
    });

    // Forward: idea -> bought.
    const toBought = await setStatus(bob, "bought");
    expect(toBought.status).toBe(200);
    expect(GiftStatusAnswer(await toBought.json())).toEqual({ giftStatus: "bought" });
    expect(await progressOf(mum, exchangeId)).toMatchObject({ giftsBought: 1, giftsWrapped: 0 });

    // Same status again: bought -> bought is 200.
    const stayBought = await setStatus(bob, "bought");
    expect(stayBought.status).toBe(200);
    expect(await stayBought.json()).toEqual({ giftStatus: "bought" });

    // Forward: bought -> wrapped.
    const toWrapped = await setStatus(bob, "wrapped");
    expect(toWrapped.status).toBe(200);
    expect(await toWrapped.json()).toEqual({ giftStatus: "wrapped" });
    // A wrapped gift still counts as bought.
    expect(await progressOf(mum, exchangeId)).toMatchObject({ giftsBought: 1, giftsWrapped: 1 });

    // Same status again: wrapped -> wrapped is 200.
    const stayWrapped = await setStatus(bob, "wrapped");
    expect(stayWrapped.status).toBe(200);
    expect(await stayWrapped.json()).toEqual({ giftStatus: "wrapped" });

    // Backward move: wrapped -> bought is 409 with the message, and changes nothing.
    const backward = await setStatus(bob, "bought");
    expect(backward.status).toBe(409);
    expect(await backward.json()).toEqual({ message: "The gift status only moves forward." });
    expect(await progressOf(mum, exchangeId)).toMatchObject({ giftsBought: 1, giftsWrapped: 1 });

    // Direct forward move: idea -> wrapped works for another Santa without affecting Bob.
    const aliceWrapped = await setStatus(alice, "wrapped");
    expect(aliceWrapped.status).toBe(200);
    expect(await aliceWrapped.json()).toEqual({ giftStatus: "wrapped" });
    expect(await progressOf(mum, exchangeId)).toMatchObject({ giftsBought: 2, giftsWrapped: 2 });

    // Ended exchange refuses a status change with 409.
    const onEnded = await app.request(`/api/exchanges/${endedId}/my-assignment/gift-status`, {
      method: "PUT",
      headers: { ...json, cookie: bob },
      body: JSON.stringify({ status: "bought" }),
    });
    expect(onEnded.status).toBe(409);
    expect(await onEnded.json()).toEqual({ message: "This exchange ended." });
  });

  // --- 5. The new progress counts ---

  it("counts wishlistsStarted and ideasBought accurately, and zeros before any ideas or draw", async () => {
    const exchangeId = await createExchange(mum);
    await join(exchangeId, bob);
    await join(exchangeId, alice);

    // Before the draw and before any ideas: both new counts are 0.
    expect(await progressOf(mum, exchangeId)).toEqual({
      members: 3,
      invited: 0,
      inDraw: 0,
      opened: 0,
      giftsBought: 0,
      giftsWrapped: 0,
      wishlistsStarted: 0,
      ideasBought: 0,
    });

    // Two members add ideas (Bob adds two, Alice adds one); Mum adds none -> wishlistsStarted is 2.
    const bobIdea1 = await addIdea(bob, exchangeId, { kind: "text", title: "Wool throw" });
    const bobIdea2 = await addIdea(bob, exchangeId, { kind: "text", title: "Tea tin" });
    const aliceIdea = await addIdea(alice, exchangeId, { kind: "text", title: "Desk lamp" });
    await drawNow(exchangeId);

    const beforeBuying = await progressOf(mum, exchangeId);
    expect(beforeBuying).toEqual({
      members: 3,
      invited: 0,
      inDraw: 3,
      opened: 0,
      giftsBought: 0,
      giftsWrapped: 0,
      wishlistsStarted: 2,
      ideasBought: 0,
    });
    // Participant sees the exact same counts as the organizer.
    expect(await progressOf(bob, exchangeId)).toEqual(beforeBuying);

    const santaByRecipient = await santaMapOf(exchangeId);
    const bobsSanta = santaByRecipient.get("Bob");
    const alicesSanta = santaByRecipient.get("Alice");
    if (!bobsSanta || !alicesSanta) throw new Error("Missing Santa in draw.");

    await app.request(`/api/ideas/${bobIdea1}/bought`, {
      method: "POST",
      headers: { cookie: bobsSanta },
    });
    await app.request(`/api/ideas/${bobIdea2}/bought`, {
      method: "POST",
      headers: { cookie: bobsSanta },
    });
    await app.request(`/api/ideas/${aliceIdea}/bought`, {
      method: "POST",
      headers: { cookie: alicesSanta },
    });
    expect(await progressOf(mum, exchangeId)).toMatchObject({
      wishlistsStarted: 2,
      ideasBought: 3,
    });

    await app.request(`/api/ideas/${bobIdea2}/bought`, {
      method: "DELETE",
      headers: { cookie: bobsSanta },
    });
    expect(await progressOf(bob, exchangeId)).toMatchObject({
      wishlistsStarted: 2,
      ideasBought: 2,
    });
  });

  // --- 6. Secrecy ---

  it("leaks no Santa identity, no other person's ideas, and no person name in responses or logs", async () => {
    const exchangeId = await createExchange(mum);
    await join(exchangeId, bob);
    await join(exchangeId, alice);

    const mumIdea = await addIdea(mum, exchangeId, { kind: "text", title: "Cashmere scarf" });
    const bobIdea = await addIdea(bob, exchangeId, { kind: "text", title: "Hardcover atlas" });
    const aliceIdea = await addIdea(alice, exchangeId, { kind: "text", title: "Ceramic teapot" });
    await drawNow(exchangeId);

    const santaByRecipient = await santaMapOf(exchangeId);
    const bobsSanta = santaByRecipient.get("Bob");
    if (!bobsSanta) throw new Error("Missing Bob's Santa.");
    const bobsSantaName = names.get(bobsSanta) ?? "";

    const lines: string[] = [];
    const push = (...args: unknown[]) => lines.push(args.map(String).join(" "));
    const log = vi.spyOn(console, "log").mockImplementation(push);
    const error = vi.spyOn(console, "error").mockImplementation(push);
    let boughtBody: unknown;
    let statusBody: unknown;
    let personIdeasBody: unknown;
    let ownerMineBody: unknown;
    let progressBody: unknown;
    try {
      const boughtRes = await app.request(`/api/ideas/${bobIdea}/bought`, {
        method: "POST",
        headers: { cookie: bobsSanta },
      });
      expect(boughtRes.status).toBe(200);
      boughtBody = await boughtRes.json();

      const statusRes = await app.request(
        `/api/exchanges/${exchangeId}/my-assignment/gift-status`,
        {
          method: "PUT",
          headers: { ...json, cookie: bobsSanta },
          body: JSON.stringify({ status: "bought" }),
        },
      );
      expect(statusRes.status).toBe(200);
      statusBody = await statusRes.json();

      const personRes = await app.request(`/api/exchanges/${exchangeId}/person/ideas`, {
        headers: { cookie: bobsSanta },
      });
      expect(personRes.status).toBe(200);
      personIdeasBody = await personRes.json();

      const mineRes = await app.request(`/api/exchanges/${exchangeId}/ideas/mine`, {
        headers: { cookie: bob },
      });
      expect(mineRes.status).toBe(200);
      ownerMineBody = await mineRes.json();

      progressBody = await progressOf(mum, exchangeId);
    } finally {
      log.mockRestore();
      error.mockRestore();
    }

    // No name or email in the non-person responses (bought, gift-status, owner's ideas/mine, progress).
    const namelessText = [boughtBody, statusBody, ownerMineBody, progressBody]
      .map((item) => JSON.stringify(item))
      .join("\n");
    for (const name of ["Mum", "Bob", "Alice", "Zoe"]) {
      expect(namelessText).not.toContain(name);
      expect(
        lines.some((line) => line.includes(name)),
        `log leaked ${name}`,
      ).toBe(false);
    }
    for (const email of emails.values()) {
      expect(namelessText).not.toContain(email);
      expect(JSON.stringify(personIdeasBody)).not.toContain(email);
      expect(
        lines.some((line) => line.includes(email)),
        `log leaked ${email}`,
      ).toBe(false);
    }

    // Bob's Santa's person/ideas contains Bob's idea only — never Mum's or Alice's ideas or names.
    const personText = JSON.stringify(personIdeasBody);
    expect(personText).toContain("Hardcover atlas");
    expect(personText).not.toContain("Cashmere scarf");
    expect(personText).not.toContain("Ceramic teapot");
    expect(personText).not.toContain(mumIdea);
    expect(personText).not.toContain(aliceIdea);
    expect(personText).not.toContain(bobsSantaName);
  });

  // --- 7. Concurrent draw / end races ---

  it("answers 409 and mutates no row when a redraw lands between the read and the gift-status write", async () => {
    const exchangeId = await createExchange(mum);
    await join(exchangeId, bob);
    await join(exchangeId, alice);
    await drawNow(exchangeId);

    const [before] = await database.db
      .select({ drawId: exchanges.currentDrawId })
      .from(exchanges)
      .where(eq(exchanges.id, exchangeId));
    const firstDrawId = before?.drawId;
    if (!firstDrawId) throw new Error("Missing first draw.");

    const racing = createApp({
      db: changeBeforeAssignmentsUpdate(database.db, async () => {
        await drawNow(exchangeId);
      }),
      mail,
      settings: testSettings,
    });

    const response = await racing.request(
      `/api/exchanges/${exchangeId}/my-assignment/gift-status`,
      {
        method: "PUT",
        headers: { ...json, cookie: bob },
        body: JSON.stringify({ status: "bought" }),
      },
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: "The exchange changed. Ask for the page again.",
    });

    const [after] = await database.db
      .select({ drawId: exchanges.currentDrawId })
      .from(exchanges)
      .where(eq(exchanges.id, exchangeId));
    const secondDrawId = after?.drawId;
    if (!secondDrawId || secondDrawId === firstDrawId) throw new Error("Missing second draw.");

    const firstRows = await database.db
      .select({ giftStatus: assignments.giftStatus })
      .from(assignments)
      .where(eq(assignments.drawId, firstDrawId));
    expect(firstRows.every((row) => row.giftStatus === "idea")).toBe(true);

    const secondRows = await database.db
      .select({ giftStatus: assignments.giftStatus })
      .from(assignments)
      .where(eq(assignments.drawId, secondDrawId));
    expect(secondRows.every((row) => row.giftStatus === "idea")).toBe(true);
  });

  it("answers 409 and mutates no row when the exchange ends between the read and the gift-status write", async () => {
    const exchangeId = await createExchange(mum);
    await join(exchangeId, bob);
    await join(exchangeId, alice);
    await drawNow(exchangeId);

    const [before] = await database.db
      .select({ drawId: exchanges.currentDrawId })
      .from(exchanges)
      .where(eq(exchanges.id, exchangeId));
    const drawId = before?.drawId;
    if (!drawId) throw new Error("Missing draw.");

    const racing = createApp({
      db: changeBeforeAssignmentsUpdate(database.db, async () => {
        await database.db
          .update(exchanges)
          .set({ status: "ended" })
          .where(eq(exchanges.id, exchangeId));
      }),
      mail,
      settings: testSettings,
    });

    const response = await racing.request(
      `/api/exchanges/${exchangeId}/my-assignment/gift-status`,
      {
        method: "PUT",
        headers: { ...json, cookie: bob },
        body: JSON.stringify({ status: "bought" }),
      },
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: "The exchange changed. Ask for the page again.",
    });

    const rows = await database.db
      .select({ giftStatus: assignments.giftStatus })
      .from(assignments)
      .where(and(eq(assignments.drawId, drawId), eq(assignments.giftStatus, "bought")));
    expect(rows).toEqual([]);
  });
});
