import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  char,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

/** setup: people are invited. drawn: the assignments exist. ended: The Reveal is open. */
export const exchangeStatus = pgEnum("exchange_status", ["setup", "drawn", "ended"]);

/** organizer: the person who created the exchange. participant: everybody else. */
export const membershipRole = pgEnum("membership_role", ["organizer", "participant"]);

/** Where the gift of one Santa stands: an idea, bought, or wrapped. */
export const giftStatus = pgEnum("gift_status", ["idea", "bought", "wrapped"]);

/** link: the idea comes from a shop page. text: the person wrote it. */
export const ideaKind = pgEnum("idea_kind", ["link", "text"]);

/** note: a message of an Elf Mail thread. clue: a numbered fact that a Santa gives about themselves. */
export const noteKind = pgEnum("note_kind", ["note", "clue"]);

/**
 * One gift exchange with its own people, rules, and draw.
 * This is the first table of the v2 data model (plan section 8). The routes come with ticket 05.
 * `budgetMinor` is the budget in minor units of the currency (cents for USD or EUR).
 * `organizerId` is the person who created the exchange; they also have the organizer membership.
 * `currentDrawId` names the draw that every read of the assignments uses; it is null before
 * the first draw. A new draw is a new row in `draws`, never a change of the old rows.
 * `drawRevision` counts the changes of the pairs after the draw (a person removed or added,
 * ticket 10); the removal of a member outside the draw changes no pair and keeps it.
 * The one statement of such a change compares the number that the route read and raises it,
 * so two changes never build on the same assignments. A new draw sets it back to 0, so a
 * number above 0 says that the current draw changed after it was made.
 * `drawAt` is the time of Draw Night: the first read of a member at or after it draws (ticket 13).
 * A draw by hand removes it, so a drawn exchange with a `drawAt` was drawn at that time.
 * `mailRestartedAt` is the last time that Elf Mail started fresh. A trigger of migration
 * `elf_mail` sets it, and empties every thread of the exchange, in the statement that changes
 * the current draw or its revision: a new draw or any change after the draw restarts Elf Mail
 * for everyone at once, so no thread tells its reader whose Santa changed.
 * `endedAt` is the moment of the end; it is null until the status is `ended`.
 */
export const exchanges = pgTable("exchanges", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  budgetMinor: integer("budget_minor").notNull(),
  currency: char("currency", { length: 3 }).notNull(),
  partyAt: timestamp("party_at", { withTimezone: true }).notNull(),
  drawAt: timestamp("draw_at", { withTimezone: true }),
  status: exchangeStatus().notNull().default("setup"),
  endedAt: timestamp("ended_at", { withTimezone: true }),
  organizerId: text("organizer_id")
    .notNull()
    .references(() => user.id),
  currentDrawId: uuid("current_draw_id").references((): AnyPgColumn => draws.id),
  drawRevision: integer("draw_revision").notNull().default(0),
  mailRestartedAt: timestamp("mail_restarted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One run of the draw of one exchange. The id comes from the app, so that the one
 * statement of the draw route can name it before it runs. `mailsFailed` counts the "match is
 * ready" mails of a scheduled draw that did not send, for the organizer, once they are all sent;
 * it is null while they go out, and for a draw by hand, whose answer gives the count.
 */
export const draws = pgTable("draws", {
  id: uuid("id").primaryKey(),
  exchangeId: uuid("exchange_id")
    .notNull()
    .references(() => exchanges.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  mailsFailed: integer("mails_failed"),
});

/**
 * One assignment of the current or a past draw: `santaMemberId` buys for
 * `recipientMemberId`. The primary key keeps one recipient per Santa, the unique
 * constraint keeps one Santa per recipient, and the check keeps a Santa from
 * buying for themselves. A trigger of the migration keeps a pair that a rule of
 * the exchange forbids from ever being an assignment. `revealedAt` is null until the
 * Santa opens the box (ticket 08). A change after the draw gives the Santa a new
 * row, so it is null again and the Santa sees the reveal again (ticket 10).
 * `openedAt` keeps the first reveal of the Santa from the row that such a change
 * replaced; only the change writes it. A Santa has opened a box of the draw when
 * one of the two is set. Every read of "who opened" and of the count of opened
 * matches asks that, so that neither can tell whose person changed.
 * The unique pair (draw, Santa, recipient) is the key that
 * the Elf Mail notes name.
 */
export const assignments = pgTable(
  "assignments",
  {
    drawId: uuid("draw_id")
      .notNull()
      .references(() => draws.id, { onDelete: "cascade" }),
    santaMemberId: uuid("santa_member_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    recipientMemberId: uuid("recipient_member_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    revealedAt: timestamp("revealed_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    giftStatus: giftStatus("gift_status").notNull().default("idea"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.drawId, table.santaMemberId] }),
    unique("assignments_one_recipient").on(table.drawId, table.recipientMemberId),
    unique("assignments_pair").on(table.drawId, table.santaMemberId, table.recipientMemberId),
    check("assignments_not_self", sql`${table.santaMemberId} <> ${table.recipientMemberId}`),
  ],
);

/**
 * One Elf Mail note in the thread of one pair of a draw (ticket 12): the Santa writes as "Your
 * Secret Santa", and the person answers. The foreign key names the whole pair, so a note
 * exists only in the thread of a real pair, a thread never moves to another person (the key
 * blocks a change of the recipient in place). A new draw and every change after the draw
 * empty all threads of the exchange (see `exchanges.mailRestartedAt`), guesses included.
 * `fromSanta` says who wrote the note. Only the Santa sends a clue; the person records one
 * guess per clue (`guessMemberId`), which only the person reads before The Reveal. `readAt`
 * is when the other side read the note.
 */
export const notes = pgTable(
  "notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    drawId: uuid("draw_id").notNull(),
    santaMemberId: uuid("santa_member_id").notNull(),
    recipientMemberId: uuid("recipient_member_id").notNull(),
    fromSanta: boolean("from_santa").notNull(),
    kind: noteKind().notNull().default("note"),
    body: text("body").notNull(),
    // No foreign key: a guess stays final, and stays a guess, when the member it names leaves.
    // The route checks the member when the person guesses.
    guessMemberId: uuid("guess_member_id"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "notes_pair_fk",
      columns: [table.drawId, table.santaMemberId, table.recipientMemberId],
      foreignColumns: [
        assignments.drawId,
        assignments.santaMemberId,
        assignments.recipientMemberId,
      ],
    }).onDelete("cascade"),
    index("notes_pair_idx").on(
      table.drawId,
      table.santaMemberId,
      table.recipientMemberId,
      table.createdAt,
    ),
    check("notes_body_length", sql`char_length(${table.body}) between 1 and 500`),
    check("notes_clue_from_santa", sql`${table.kind} = 'note' or ${table.fromSanta}`),
    check("notes_guess_on_clue", sql`${table.guessMemberId} is null or ${table.kind} = 'clue'`),
  ],
);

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
 * One person of one exchange. `email` is the invited address; `userId` stays null until the
 * person accepts (the organizer row gets it at once). The invite lives here too: the hash of
 * the token and its expiry, both null when no invite is active, so an invite is one upsert
 * and a resend is one update. `mailSeenAt` is when the member last saw the notice that Elf Mail
 * started fresh (`exchanges.mailRestartedAt`). `displayName`, `avatarColor` and `avatarCharacter`
 * are the name, the avatar colour and the character avatar that the organizer gives an invited
 * person, so that the person is in the draw before they join. The profile of the person replaces
 * them when they accept; every read of a name takes the profile first (`shownAs`).
 * `avatarCharacter` has no check: see `profiles`.
 */
export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    exchangeId: uuid("exchange_id")
      .notNull()
      .references(() => exchanges.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    role: membershipRole().notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    inviteTokenHash: text("invite_token_hash"),
    inviteExpiresAt: timestamp("invite_expires_at", { withTimezone: true }),
    mailSeenAt: timestamp("mail_seen_at", { withTimezone: true }),
    displayName: text("display_name"),
    avatarColor: text("avatar_color"),
    avatarCharacter: text("avatar_character"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique("memberships_exchange_email_unique").on(table.exchangeId, table.email),
    check(
      "memberships_display_name_length",
      sql`${table.displayName} is null or char_length(${table.displayName}) between 1 and 40`,
    ),
    check(
      "memberships_avatar_color",
      sql`${table.avatarColor} is null or ${table.avatarColor} in ('amber', 'pine', 'rose', 'sky', 'violet')`,
    ),
    check(
      "memberships_invite_columns",
      sql`(${table.inviteTokenHash} is null and ${table.inviteExpiresAt} is null) or (${table.inviteTokenHash} is not null and ${table.inviteExpiresAt} is not null)`,
    ),
  ],
);

/**
 * One rule of the draw between two members. Without `oneWay` the two must not draw each other,
 * and the pair is unordered: the check keeps the first id below the second, so a pair exists
 * once. With `oneWay`, `memberAId` is a Santa who must not draw `memberBId` (their person of
 * last year), and `memberBId` may still draw `memberAId`. A removed member takes the rules
 * that name them (both references cascade). The trigger of the assignments reads the rules
 * with their direction (migration `one_way_rules`).
 */
export const exclusions = pgTable(
  "exclusions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    exchangeId: uuid("exchange_id")
      .notNull()
      .references(() => exchanges.id, { onDelete: "cascade" }),
    memberAId: uuid("member_a_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    memberBId: uuid("member_b_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    oneWay: boolean("one_way").notNull().default(false),
  },
  (table) => [
    unique("exclusions_pair_unique").on(table.exchangeId, table.memberAId, table.memberBId),
    check("exclusions_ordered", sql`${table.oneWay} or ${table.memberAId} < ${table.memberBId}`),
    check("exclusions_not_self", sql`${table.memberAId} <> ${table.memberBId}`),
  ],
);

/**
 * One idea of the wishlist of one member. A link idea carries the address of the shop
 * page and what the app read from it (title, image, price); a text idea carries a title
 * that the person typed. `rank` orders the ideas of one person (1 is the first), and
 * `topPick` marks the one they want most. `boughtAt` is set by the Santa (ticket 09);
 * this part only writes the column on create.
 */
export const ideas = pgTable(
  "ideas",
  {
    id: uuid("id").primaryKey(),
    exchangeId: uuid("exchange_id")
      .notNull()
      .references(() => exchanges.id, { onDelete: "cascade" }),
    ownerMemberId: uuid("owner_member_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "cascade" }),
    kind: ideaKind().notNull(),
    url: text("url"),
    title: text("title").notNull(),
    imageUrl: text("image_url"),
    priceText: text("price_text"),
    note: text("note").notNull().default(""),
    rank: integer("rank").notNull(),
    topPick: boolean("top_pick").notNull().default(false),
    boughtAt: timestamp("bought_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // DEFERRABLE INITIALLY DEFERRED is written by hand into migration 0006 (drizzle-kit
    // cannot express it): the one statement that ranks the ideas again moves rows through
    // each other's ranks, and the check runs at the end of the statement.
    unique("ideas_owner_rank_unique").on(table.ownerMemberId, table.rank),
    check(
      "ideas_kind_has_url",
      sql`(${table.kind} = 'link' and ${table.url} is not null) or (${table.kind} = 'text' and ${table.url} is null)`,
    ),
    check("ideas_title_length", sql`char_length(${table.title}) between 1 and 120`),
    check("ideas_note_length", sql`char_length(${table.note}) <= 200`),
  ],
);

/**
 * The profile of one person: the display name, the avatar colour, the character avatar (an id of
 * `CHARACTER_AVATARS`, or null for none), and the hints for their Santa. `avatarCharacter` has
 * no check, so that a new character needs no migration: the API checks the id on a write, and a
 * read answers null for an id that it does not know (`characterOf`). The library never writes
 * here.
 */
export const profiles = pgTable(
  "profiles",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    avatarColor: text("avatar_color").notNull(),
    avatarCharacter: text("avatar_character"),
    hints: jsonb("hints").$type<string[]>().notNull(),
    pleaseNo: text("please_no").notNull().default(""),
    funFacts: jsonb("fun_facts").$type<string[]>().notNull().default([]),
    /**
     * The language of the app of this person (`en`, `de`): the API stores the `Accept-Language`
     * of their own requests to `/api/me`. The mails to this person are in it, never in the
     * language of the member whose action sent them, which could tell who their Santa is.
     * Null until the person opens the app; the mails are then in English.
     */
    locale: text("locale"),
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

/**
 * The mail of the browser journey (`MAIL_TRANSPORT=outbox`): each row is one mail that the API
 * sent, kept instead of delivered. The journey reads its links from here. A real deployment
 * cannot use this transport (see `readEnv`), so its table stays empty.
 */
export const outbox = pgTable("outbox", {
  id: uuid("id").defaultRandom().primaryKey(),
  to: text("to").notNull(),
  subject: text("subject").notNull(),
  text: text("text").notNull(),
  html: text("html").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
});
