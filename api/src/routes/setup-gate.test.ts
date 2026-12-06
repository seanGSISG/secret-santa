import { ExchangeDetail } from "@secret-santa/shared";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../app";
import { type Database, openDatabase } from "../db/client";
import { exchanges, exclusions, memberships } from "../db/schema";
import type { ExchangeRow } from "../http/access";
import type { MemoryMailTransport } from "../mail/memory";
import { fillProfile, quietMail, signInUser, type TestApp, testSettings } from "../testing";

/**
 * With `stale.on`, every route reads the exchange as it was before its draw: the state of a
 * route whose read came just before a draw of another request (Draw Night draws on any read).
 */
const stale = vi.hoisted(() => ({ on: false }));
vi.mock("../http/access", async (importOriginal) => {
  const original = await importOriginal<typeof import("../http/access")>();
  return {
    ...original,
    memberAccess: async (...args: Parameters<typeof original.memberAccess>) => {
      const access = await original.memberAccess(...args);
      if (!stale.on || access instanceof Response) return access;
      const before: ExchangeRow = { ...access.exchange, status: "setup", currentDrawId: null };
      return { ...access, exchange: before };
    },
  };
});

const json = { "content-type": "application/json" };

describe("the writes before the draw", () => {
  let database: Database;
  let mail: MemoryMailTransport;
  let app: TestApp;
  let exchangeId: string;
  const cookies = new Map<string, string>();
  const ids = new Map<string, string>();

  const cookieOf = (name: string) => cookies.get(name) ?? "";
  const idOf = (name: string) => ids.get(name) ?? "";
  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api/exchanges/${exchangeId}${path}`, {
      method,
      headers: { ...json, cookie: cookieOf("Mum") },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
    mail = quietMail();
    app = createApp({ db: database.db, mail, settings: testSettings });
    for (const name of ["Mum", "Bob", "Alice", "Carol"]) {
      const cookie = await signInUser(app, mail, `${name.toLowerCase()}@gate.example`);
      await fillProfile(app, cookie, name);
      cookies.set(name, cookie);
    }
    const created = await app.request("/api/exchanges", {
      method: "POST",
      headers: { ...json, cookie: cookieOf("Mum") },
      body: JSON.stringify({
        name: "Gate",
        budgetMinor: 5000,
        currency: "EUR",
        partyAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      }),
    });
    exchangeId = ExchangeDetail.pick("exchange").assert(await created.json()).exchange.id;
    const invitees = ["Bob", "Alice", "Carol"];
    await send("POST", "/invites", {
      emails: invitees.map((name) => `${name.toLowerCase()}@gate.example`),
    });
    for (const name of invitees) {
      const token = mail.outbox
        .filter((one) => one.to === `${name.toLowerCase()}@gate.example`)
        .at(-1)
        ?.text.split("token=")[1]
        ?.split("\n")[0];
      const accepted = await app.request("/api/invites/accept", {
        method: "POST",
        headers: { ...json, cookie: cookieOf(name) },
        body: JSON.stringify({ token }),
      });
      expect(accepted.status).toBe(200);
    }
    const detail = ExchangeDetail.assert(await (await send("GET", "")).json());
    for (const member of detail.members) ids.set(member.displayName ?? "", member.id);
    expect((await send("POST", "/exclusions", { a: idOf("Bob"), b: idOf("Alice") })).status).toBe(
      201,
    );
    expect((await send("POST", "/draw", {})).status).toBe(200);
  });

  afterAll(async () => {
    stale.on = false;
    await database.close();
  });

  it("changes nothing when a draw came between the read of the route and its write", async () => {
    const [pair] = await database.db
      .select()
      .from(exclusions)
      .where(eq(exclusions.exchangeId, exchangeId));
    stale.on = true;
    try {
      const added = await send("POST", "/exclusions", { a: idOf("Bob"), b: idOf("Carol") });
      expect(added.status).toBe(409);
      const removedPair = await send("DELETE", `/exclusions/${pair?.id}`);
      expect(removedPair.status).toBe(409);
      const removedMember = await send("DELETE", `/members/${idOf("Carol")}`);
      expect(removedMember.status).toBe(409);
      const renamed = await send("PATCH", "", { name: "Renamed" });
      expect(renamed.status).toBe(409);
    } finally {
      stale.on = false;
    }

    const pairs = await database.db
      .select()
      .from(exclusions)
      .where(eq(exclusions.exchangeId, exchangeId));
    expect(pairs.map((row) => row.id)).toEqual([pair?.id]);
    const carol = await database.db
      .select()
      .from(memberships)
      .where(and(eq(memberships.exchangeId, exchangeId), eq(memberships.id, idOf("Carol"))));
    expect(carol).toHaveLength(1);
    const [row] = await database.db.select().from(exchanges).where(eq(exchanges.id, exchangeId));
    expect(row?.name).toBe("Gate");
  });
});
