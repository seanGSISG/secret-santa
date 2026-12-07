import { END_AFTER_PARTY_MS } from "@secret-santa/shared";
import { and, eq, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Context } from "hono";
import type { Auth } from "../auth/auth";
import type { Db } from "../db/client";
import { exchanges, exclusions, memberships, profiles } from "../db/schema";
import { canDraw } from "../draw/assignment";
import { currentUser } from "./session";

export const NOT_SIGNED_IN = "Ask for a sign-in link first.";
export const NO_EXCHANGE = "There is no exchange at this address.";

/** A uuid in the canonical lower-case form: a path part that is not one names nothing. */
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type ExchangeRow = typeof exchanges.$inferSelect;
export type MembershipRow = typeof memberships.$inferSelect;

/**
 * The exchange and the membership of the person who asks, or the answer that stops them. The
 * exchange is as it is after `endIfDue`, so every route of a member sees the end on its own.
 */
export async function memberAccess(
  deps: { db: Db; auth: Auth },
  c: Context,
): Promise<{ exchange: ExchangeRow; membership: MembershipRow } | Response> {
  const user = await currentUser(deps.auth, c.req.raw.headers);
  if (!user) return c.json({ message: NOT_SIGNED_IN }, 401);
  const id = c.req.param("id");
  if (id === undefined || !UUID.test(id)) return c.json({ message: NO_EXCHANGE }, 404);

  const [row] = await deps.db
    .select({ exchange: exchanges, membership: memberships })
    .from(exchanges)
    .leftJoin(
      memberships,
      and(eq(memberships.exchangeId, exchanges.id), eq(memberships.userId, user.id)),
    )
    .where(eq(exchanges.id, id));
  if (!row?.membership) return c.json({ message: NO_EXCHANGE }, 404);
  return { exchange: await endIfDue(deps.db, row.exchange), membership: row.membership };
}

/**
 * The end of an exchange on its own, without a timer or a background job: the first read of a
 * member 24 hours or more after the party ends a drawn exchange, as the end by the organizer
 * does, and opens The Reveal. Call it with the row that the route read; after an end it returns
 * the row read again, with every change that came after the first read (a change of the draw, an
 * end by the organizer). The update ends only a drawn exchange, so two reads at the same time end it
 * once, and an end by the organizer that came first keeps its moment. The moment of this end is
 * 24 hours after the party, whenever the first read comes.
 */
export async function endIfDue<
  Row extends Pick<ExchangeRow, "id" | "status" | "partyAt" | "endedAt">,
>(db: Db, row: Row): Promise<Row> {
  const due = row.partyAt.getTime() + END_AFTER_PARTY_MS;
  if (row.status !== "drawn" || due > Date.now()) return row;
  await db
    .update(exchanges)
    .set({ status: "ended", endedAt: new Date(due) })
    .where(and(eq(exchanges.id, row.id), eq(exchanges.status, "drawn")));
  const [now] = await db.select().from(exchanges).where(eq(exchanges.id, row.id));
  return now ? { ...row, ...now } : row;
}

/**
 * Says whether the party has started at the moment `now` (by default the clock of the app). From
 * then on nothing draws, so no draw comes close to the end on its own and opens The Reveal at once.
 */
export function partyStarted(partyAt: Date, now: number = Date.now()): boolean {
  return partyAt.getTime() <= now;
}

/** The membership of one member of one exchange, or undefined. */
export async function memberOf(
  db: Db,
  exchangeId: string,
  memberId: string | undefined,
): Promise<MembershipRow | undefined> {
  if (memberId === undefined || !UUID.test(memberId)) return undefined;
  const [row] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, memberId), eq(memberships.exchangeId, exchangeId)));
  return row;
}

/** Says whether the person has a profile. */
export async function hasProfile(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return row !== undefined;
}

/** The columns of a name: `profiles`, `memberships`, or an alias of one of them. */
type NameColumns = {
  displayName: AnyPgColumn;
  avatarColor: AnyPgColumn;
  avatarCharacter: AnyPgColumn;
};

/**
 * The name, the avatar colour and the character avatar of a member as other people read them:
 * those of the profile once the person joined, else the ones that the organizer gave the invited
 * person. The name and the colour are null for an invited person whom the organizer has not
 * named. The character of a profile wins also when it is null: a person who joined and chose no
 * character shows none, whatever the organizer gave them. The id is the stored text: pass it
 * through `characterOf` before it leaves in an answer. `profile` and `member` are the tables (or
 * their aliases) of the select that takes the fields.
 *
 * @example
 * db.select({ id: memberships.id, ...shownAs(profiles, memberships) })
 */
export function shownAs(profile: NameColumns, member: NameColumns) {
  return {
    displayName: sql<string | null>`coalesce(${profile.displayName}, ${member.displayName})`,
    avatarColor: sql<string | null>`coalesce(${profile.avatarColor}, ${member.avatarColor})`,
    // A profile always has a name, so the name tells whether the person has a profile.
    avatarCharacter: sql<
      string | null
    >`case when ${profile.displayName} is null then ${member.avatarCharacter} else ${profile.avatarCharacter} end`,
  };
}

/** The name of a member with no name to show: only a fallback that keeps a type total. */
export const NO_NAME = "A member";

/**
 * Every membership of the exchange, with the name, the avatar colour and the character avatar
 * that other people read (`shownAs`), and the hints of the profile when the person has one.
 */
export async function readMembers(db: Db, exchangeId: string) {
  return db
    .select({
      id: memberships.id,
      email: memberships.email,
      acceptedAt: memberships.acceptedAt,
      invitedAt: memberships.createdAt,
      ...shownAs(profiles, memberships),
      hints: profiles.hints,
      pleaseNo: profiles.pleaseNo,
    })
    .from(memberships)
    .leftJoin(profiles, eq(profiles.userId, memberships.userId))
    .where(eq(memberships.exchangeId, exchangeId));
}

/** One rule of the draw as the routes read it: `a` and `b` are member ids (see `exclusions`). */
export type Rule = { id: string; a: string; b: string; oneWay: boolean };

/** Every rule of the exchange: the two-way exclusion pairs and the one-way rules. */
export async function readExclusions(db: Db, exchangeId: string): Promise<Rule[]> {
  const rows = await db.select().from(exclusions).where(eq(exclusions.exchangeId, exchangeId));
  return rows.map((row) => ({
    id: row.id,
    a: row.memberAId,
    b: row.memberBId,
    oneWay: row.oneWay,
  }));
}

/**
 * The answer of `drawCheckOf`: the draw is possible, or why it is not, in words for the
 * organizer. `blocking` holds the ids of the rules that stand in the way, when rules do.
 */
type DrawCheckResult = { accepted: number; invited: number } & (
  | { ok: true }
  | { ok: false; reason: string; message: string; blocking?: string[] }
);

/** One member as the draw check reads them. */
type DrawMember = {
  id: string;
  email: string;
  acceptedAt: Date | null;
  displayName: string | null;
};

/**
 * The invited people whom the organizer has not named yet. Everyone is in the draw, joined or
 * invited, and a Santa must read a name: a person without one blocks the draw.
 */
export function unnamedOf<Row extends DrawMember>(rows: readonly Row[]): Row[] {
  return rows.filter((row) => row.acceptedAt === null && row.displayName === null);
}

/**
 * The draw check for the organizer: every member has a name, and `canDraw` on all the members,
 * joined or invited, and the rules between them. One message names people, never ids, and a
 * one-way rule with its direction ("Grandpa can't draw Ryan"). `blocking` names the rules to
 * remove by id. `accepted` and `invited` count the members who joined and who did not.
 */
export function drawCheckOf(rows: readonly DrawMember[], rules: readonly Rule[]): DrawCheckResult {
  const accepted = rows.filter((row) => row.acceptedAt !== null).length;
  const counts = { accepted, invited: rows.length - accepted };
  const nameOf = new Map(rows.map((row) => [row.id, row.displayName ?? row.email]));
  const name = (id: string) => nameOf.get(id) ?? NO_NAME;

  // With one member the draw needs a second person first; a name comes after that.
  const unnamed = rows.length < 2 ? [] : unnamedOf(rows);
  if (unnamed.length > 0) {
    const names = unnamed.map((row) => row.email).join(", ");
    const message = `Give ${unnamed.length === 1 ? "this person" : "these people"} a name before the draw: ${names}.`;
    return { ok: false, ...counts, reason: "unnamed", message };
  }

  const between = rules.filter((rule) => nameOf.has(rule.a) && nameOf.has(rule.b));
  const result = canDraw(
    rows.map((row) => row.id),
    between,
  );
  if (result.ok) return { ok: true, ...counts };

  const reason = result.reason;
  if (reason.kind === "too-few") {
    const message = "A draw needs at least two people. Invite a person first.";
    return { ok: false, ...counts, reason: reason.kind, message };
  }
  if (reason.kind === "no-recipient") {
    // The rules that take a person away from one of these Santas.
    const stuck = new Set(reason.members);
    const blocking = between.filter(
      (rule) => stuck.has(rule.a) || (!rule.oneWay && stuck.has(rule.b)),
    );
    const names = reason.members.map(name).join(", ");
    const message = `These people have nobody to give to, because the rules take everyone else away from them: ${names}.`;
    return { ok: false, ...counts, reason: reason.kind, message, blocking: idsOf(blocking) };
  }
  // Each rule of the reason is one rule of the exchange: the same two members, the same way.
  const ruleOf = (pair: { a: string; b: string; oneWay?: boolean }) =>
    between.find(
      (one) =>
        one.oneWay === (pair.oneWay ?? false) &&
        ((one.a === pair.a && one.b === pair.b) ||
          (!one.oneWay && one.a === pair.b && one.b === pair.a)),
    );
  const texts = reason.pairs.map((pair) =>
    pair.oneWay
      ? `${name(pair.a)} can't draw ${name(pair.b)}`
      : `${name(pair.a)} and ${name(pair.b)}`,
  );
  const blocking = reason.pairs.flatMap((pair) => ruleOf(pair) ?? []);
  const message = `The rules make a draw impossible. Remove at least one of these rules: ${texts.join(", ")}.`;
  return { ok: false, ...counts, reason: reason.kind, message, blocking: idsOf(blocking) };
}

const idsOf = (rules: readonly Rule[]) => rules.map((rule) => rule.id);
