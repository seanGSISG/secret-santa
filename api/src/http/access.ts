import { END_AFTER_PARTY_MS } from "@secret-santa/shared";
import { and, eq } from "drizzle-orm";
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

/** Every membership of the exchange, with the profile when the person has one. */
export async function readMembers(db: Db, exchangeId: string) {
  return db
    .select({
      id: memberships.id,
      email: memberships.email,
      acceptedAt: memberships.acceptedAt,
      invitedAt: memberships.createdAt,
      displayName: profiles.displayName,
      avatarColor: profiles.avatarColor,
      hints: profiles.hints,
      pleaseNo: profiles.pleaseNo,
    })
    .from(memberships)
    .leftJoin(profiles, eq(profiles.userId, memberships.userId))
    .where(eq(memberships.exchangeId, exchangeId));
}

/** Every exclusion pair of the exchange. */
export async function readExclusions(db: Db, exchangeId: string) {
  const rows = await db.select().from(exclusions).where(eq(exclusions.exchangeId, exchangeId));
  return rows.map((row) => ({ id: row.id, a: row.memberAId, b: row.memberBId }));
}

/**
 * The draw check for the organizer: `canDraw` on the accepted members and the exclusion
 * pairs between them, with one message that names people, never ids.
 */
export function drawCheckOf(
  rows: { id: string; email: string; acceptedAt: Date | null; displayName: string | null }[],
  pairs: { id: string; a: string; b: string }[],
) {
  const accepted = rows.filter((row) => row.acceptedAt !== null);
  const invited = rows.length - accepted.length;
  const acceptedIds = new Set(accepted.map((row) => row.id));
  const betweenAccepted = pairs
    .filter((pair) => acceptedIds.has(pair.a) && acceptedIds.has(pair.b))
    .map((pair) => ({ a: pair.a, b: pair.b }));
  const nameOf = new Map(accepted.map((row) => [row.id, row.displayName ?? row.email]));
  const name = (id: string) => nameOf.get(id) ?? "an invited person";

  const result = canDraw([...acceptedIds], betweenAccepted);
  if (result.ok) return { ok: true, accepted: accepted.length, invited };

  const reason = result.reason;
  let message: string;
  if (reason.kind === "too-few") {
    message = "At least two people must accept before the draw.";
  } else if (reason.kind === "no-recipient") {
    const names = reason.members.map(name).join(", ");
    message = `These people have nobody to give to, because they are excluded with everyone else: ${names}.`;
  } else if (reason.kind === "exclusions") {
    const pairsText = reason.pairs.map((pair) => `${name(pair.a)} and ${name(pair.b)}`).join(", ");
    message = `The rules make a draw impossible. Remove at least one of these pairs: ${pairsText}.`;
  } else {
    message = "The rules leave too few valid draws. Remove an exclusion.";
  }
  return { ok: false, accepted: accepted.length, invited, reason: reason.kind, message };
}
