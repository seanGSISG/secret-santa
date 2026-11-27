import { sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../db/client";

/** `GET /api/health`: the API and its database answer. The deployment uses it as a health check. */
export function healthRoutes(db: Db) {
  const app = new Hono();

  app.get("/health", async (c) => {
    try {
      await db.execute(sql`select 1`);
      return c.json({ status: "ok", database: "ok" });
    } catch (error) {
      console.error("The database check failed.", error);
      return c.json({ status: "error", database: "unreachable" }, 503);
    }
  });

  return app;
}
