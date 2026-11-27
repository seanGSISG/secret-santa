import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Database, openDatabase } from "./client";
import { exchanges } from "./schema";

describe("the local database", () => {
  let database: Database;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
  });

  afterAll(async () => {
    await database.close();
  });

  it("applies the migrations, so that the first table accepts a row", async () => {
    const inserted = await database.db
      .insert(exchanges)
      .values({
        name: "Family Exchange",
        budgetMinor: 3000,
        currency: "USD",
        partyAt: new Date("2026-12-25T17:00:00Z"),
      })
      .returning();

    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      name: "Family Exchange",
      budgetMinor: 3000,
      currency: "USD",
      status: "setup",
      partyAt: new Date("2026-12-25T17:00:00Z"),
    });

    const rows = await database.db
      .select({ name: exchanges.name, partyAt: exchanges.partyAt })
      .from(exchanges);
    expect(rows).toEqual([{ name: "Family Exchange", partyAt: new Date("2026-12-25T17:00:00Z") }]);
  });
});
