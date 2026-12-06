import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../app";
import { openDatabase } from "../db/client";
import { outbox } from "../db/schema";
import { testSettings } from "../testing";
import { OutboxMailTransport } from "./outbox";

const database = await openDatabase({ memory: true });
afterAll(() => database.close());

describe("the outbox transport of a Vercel preview", () => {
  it("keeps the sign-in mail with its link in the outbox table", async () => {
    const app = createApp({
      db: database.db,
      mail: new OutboxMailTransport(database.db),
      settings: testSettings,
    });

    const response = await app.request(
      "/api/auth/link",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "alice@family.example" }),
      },
      { remoteAddress: "192.0.2.1" },
    );

    expect(response.ok).toBe(true);
    const rows = await database.db.select().from(outbox);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.to).toBe("alice@family.example");
    expect(rows[0]?.text).toContain(`${testSettings.appUrl}/api/auth/magic-link/verify?token=`);
  });
});
