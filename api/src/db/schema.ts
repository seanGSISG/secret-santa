import { sql } from "drizzle-orm";
import {
  boolean,
  char,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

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

/**
 * The person of one sign-in identity, written only by the sign-in library (Better Auth).
 * The display name that other people see is in `profiles`.
 */
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One sign-in session of one person, written only by the sign-in library. */
export const session = pgTable("session", {
  id: text("id").primaryKey(),
  token: text("token").notNull().unique(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One way to sign in to an account of a person. The magic link writes no row here, but the
 * schema of the sign-in library requires the table.
 */
export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

/** One single-use value of the sign-in library: a magic-link token and its expiry. */
export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The profile of one person: the display name, the avatar colour, and the hints for their
 * Santa. The library never writes here.
 */
export const profiles = pgTable(
  "profiles",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    avatarColor: text("avatar_color").notNull(),
    hints: jsonb("hints").$type<string[]>().notNull(),
    pleaseNo: text("please_no").notNull().default(""),
    funFacts: jsonb("fun_facts").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "profiles_avatar_color",
      sql`${table.avatarColor} in ('amber', 'pine', 'rose', 'sky', 'violet')`,
    ),
    check(
      "profiles_array_lengths",
      sql`jsonb_array_length(${table.hints}) between 1 and 3 and jsonb_array_length(${table.funFacts}) between 0 and 5`,
    ),
    // The text limits that hold even with a bug in the code. The jsonb_path_exists cases reject
    // an item that is not a string, or a string outside its length range. (The boolean OR of
    // jsonpath is written `||`.)
    check("profiles_display_name_length", sql`char_length(${table.displayName}) between 1 and 40`),
    check("profiles_please_no_length", sql`char_length(${table.pleaseNo}) <= 160`),
    check(
      "profiles_hints_items",
      sql`not jsonb_path_exists(${table.hints}, '$[*] ? (@.type() != "string" || !(@ like_regex "^.{1,80}$"))')`,
    ),
    check(
      "profiles_fun_facts_items",
      sql`not jsonb_path_exists(${table.funFacts}, '$[*] ? (@.type() != "string" || !(@ like_regex "^.{0,80}$"))')`,
    ),
  ],
);
