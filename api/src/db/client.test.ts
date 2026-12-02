import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Database, openDatabase } from "./client";
import { exchanges, user } from "./schema";

describe("the local database", () => {
  let database: Database;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
  });

  afterAll(async () => {
    await database.close();
  });

  it("applies the migrations, so that the tables accept their rows", async () => {
    const [owner] = await database.db
      .insert(user)
      .values({ id: "owner-of-the-exchange", name: "Owner", email: "owner@family.example" })
      .returning({ id: user.id });
    if (!owner) throw new Error("The user row was not written.");
    expect(owner.id).toBe("owner-of-the-exchange");

    const inserted = await database.db
      .insert(exchanges)
      .values({
        name: "Family Exchange",
        budgetMinor: 3000,
        currency: "USD",
        partyAt: new Date("2026-12-25T17:00:00Z"),
        organizerId: owner.id,
      })
      .returning();

    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      name: "Family Exchange",
      budgetMinor: 3000,
      currency: "USD",
      status: "setup",
      partyAt: new Date("2026-12-25T17:00:00Z"),
      organizerId: "owner-of-the-exchange",
    });

    const rows = await database.db
      .select({ name: exchanges.name, partyAt: exchanges.partyAt })
      .from(exchanges);
    expect(rows).toEqual([{ name: "Family Exchange", partyAt: new Date("2026-12-25T17:00:00Z") }]);
  });
});
