import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Database, openDatabase } from "./client";
import { profiles, user } from "./schema";

describe("the limits of the profiles table", () => {
  let database: Database;

  beforeAll(async () => {
    database = await openDatabase({ memory: true });
  });

  afterAll(async () => {
    await database.close();
  });

  /**
   * Tries one insert of a profile and returns the text of the refusal: the message of the
   * database sits on the cause of the error, under the wrapper of Drizzle.
   */
  const refusalOf = async (values: { displayName: string; hints: string[] }): Promise<string> => {
    const id = crypto.randomUUID();
    await database.db.insert(user).values({ id, name: "Test", email: `${id}@family.example` });
    try {
      await database.db
        .insert(profiles)
        .values({ userId: id, avatarColor: "amber", pleaseNo: "", funFacts: [], ...values });
    } catch (error) {
      return error instanceof Error ? `${error.message} ${String(error.cause)}` : String(error);
    }
    throw new Error("The database accepted the row.");
  };

  it.each([
    [
      "a display name of 41 characters",
      { displayName: "a".repeat(41), hints: ["x"] },
      "profiles_display_name_length",
    ],
    [
      "a hint of 81 characters",
      { displayName: "Alice", hints: ["x".repeat(81)] },
      "profiles_hints_items",
    ],
    [
      "a number in hints",
      {
        displayName: "Alice",
        // The type of the column says `string[]`; the database must also refuse what a broken
        // writer puts in, so this test builds the array outside the types.
        hints: JSON.parse('["tea", 5]'),
      },
      "profiles_hints_items",
    ],
  ])("refuses a row with %s", async (_case, values, constraint) => {
    await expect(refusalOf(values)).resolves.toContain(constraint);
  });
});
