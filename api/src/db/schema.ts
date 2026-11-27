import { char, integer, pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** setup: people are invited. drawn: the assignments exist. ended: The Reveal is open. */
export const exchangeStatus = pgEnum("exchange_status", ["setup", "drawn", "ended"]);

/**
 * One gift exchange with its own people, rules, and draw.
 * This is the first table of the v2 data model (plan section 8). The routes come with ticket 05.
 * `budgetMinor` is the budget in minor units of the currency (cents for USD or EUR).
 */
export const exchanges = pgTable("exchanges", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  budgetMinor: integer("budget_minor").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  partyAt: timestamp("party_at", { withTimezone: true }).notNull(),
  drawAt: timestamp("draw_at", { withTimezone: true }),
  status: exchangeStatus().notNull().default("setup"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
