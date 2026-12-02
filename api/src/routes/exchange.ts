import { createHash } from "node:crypto";
import {
  AcceptInviteBody,
  CreateExchangeBody,
  ExclusionBody,
  InviteMembersBody,
  UpdateExchangeBody,
} from "@secret-santa/shared";
import { and, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { type Context, Hono } from "hono";
import type { Auth } from "../auth/auth";
import type { Db } from "../db/client";
import { exchanges, exclusions, memberships, profiles } from "../db/schema";
import { canDraw } from "../draw/assignment";
import type { Env } from "../env";
import { jsonBody } from "../http/json-body";
import { currentUser } from "../http/session";
import { renderInviteMail } from "../mail/invite-mail";
import type { MailTransport } from "../mail/transport";

/** At most this many members in one exchange. */
const MEMBER_LIMIT = 100;
/** An invite token lives this many days. */
const INVITE_DAYS = 30;

const NOT_SIGNED_IN = "Ask for a sign-in link first.";
const FILL_PROFILE = "Fill your profile first.";
const NO_EXCHANGE = "There is no exchange at this address.";
const ORGANIZER_ONLY = "Only the organizer can do that.";
const DRAWN_ALREADY = "The draw was made already. Nothing can change until the party.";
const OLD_INVITE = "This invite is old or wrong. Ask for a new one.";
const WRONG_ADDRESS = "This invite is for another address. Ask the organizer for a new invite.";

/** A uuid in the canonical lower-case form: a path part that is not one names nothing. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type ExchangeRow = typeof exchanges.$inferSelect;
type MembershipRow = typeof memberships.$inferSelect;

/**
 * The routes of an exchange: create it, read it, change it, invite people, mark the pairs
 * who must not draw each other, and accept an invite. A person who is not a member gets
 * 404, so that the answer reveals nothing.
 */
export function exchangeRoutes(deps: { db: Db; auth: Auth; mail: MailTransport; settings: Env }) {
  const app = new Hono();

  app.post("/exchanges", jsonBody(CreateExchangeBody), async (c) => {
    const user = await currentUser(deps.auth, c.req.raw.headers);
    if (!user) return c.json({ message: NOT_SIGNED_IN }, 401);
    if (!(await hasProfile(deps.db, user.id))) return c.json({ message: FILL_PROFILE }, 403);
    const body = c.req.valid("json");
    const now = new Date();
    const exchangeId = crypto.randomUUID();
    const partyAt = new Date(body.partyAt);
    // One statement writes the exchange and the accepted membership of the organizer. The
    // timestamps go in as ISO text with a cast: a raw statement binds its parameters without
    // types, and the TCP driver cannot serialize a Date in that mode (PGlite can).
    await deps.db.execute(sql`
      with created as (
        insert into exchanges (id, name, budget_minor, currency, party_at, organizer_id)
        values (${exchangeId}, ${body.name}, ${body.budgetMinor}, ${body.currency}, ${partyAt.toISOString()}::timestamptz, ${user.id})
        returning id
      )
      insert into memberships (id, exchange_id, email, user_id, role, accepted_at, created_at)
      select ${crypto.randomUUID()}::uuid, created.id, ${user.email.toLowerCase()}::text,
        ${user.id}::text, ${"organizer"}::membership_role,
        ${now.toISOString()}::timestamptz, ${now.toISOString()}::timestamptz
      from created
      returning id
    `);
    return c.json(
      {
        exchange: exchangeView({
          id: exchangeId,
          name: body.name,
          budgetMinor: body.budgetMinor,
          currency: body.currency,
          partyAt,
          drawAt: null,
          status: "setup",
        }),
      },
      201,
    );
  });

  app.get("/exchanges", async (c) => {
    const user = await currentUser(deps.auth, c.req.raw.headers);
    if (!user) return c.json({ message: NOT_SIGNED_IN }, 401);
    const email = user.email.toLowerCase();

    const mine = await deps.db
      .select({
        id: exchanges.id,
        name: exchanges.name,
        role: memberships.role,
        status: exchanges.status,
        partyAt: exchanges.partyAt,
      })
      .from(memberships)
      .innerJoin(exchanges, eq(memberships.exchangeId, exchanges.id))
      .where(and(eq(memberships.userId, user.id), isNotNull(memberships.acceptedAt)));

    const organizer = alias(memberships, "organizer_membership");
    const invitations = await deps.db
      .select({
        exchangeId: exchanges.id,
        name: exchanges.name,
        organizerName: profiles.displayName,
      })
      .from(memberships)
      .innerJoin(exchanges, eq(memberships.exchangeId, exchanges.id))
      .innerJoin(
        organizer,
        and(eq(organizer.exchangeId, exchanges.id), eq(organizer.role, "organizer")),
      )
      .innerJoin(profiles, eq(profiles.userId, organizer.userId))
      // An invitation shows only while its token lives: expired invites answer nothing.
      .where(
        and(
          eq(memberships.email, email),
          isNull(memberships.acceptedAt),
          gt(memberships.inviteExpiresAt, new Date()),
        ),
      );

    return c.json({
      exchanges: mine.map((row) => ({
        id: row.id,
        name: row.name,
        role: row.role,
        status: row.status,
        partyAt: row.partyAt.toISOString(),
      })),
      invitations,
    });
  });

  app.get("/exchanges/:id", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;

    const rows = await readMembers(deps.db, access.exchange.id);
    const answer = {
      exchange: exchangeView(access.exchange),
      you: {
        role: access.membership.role,
        accepted: access.membership.acceptedAt !== null,
      },
    };

    if (access.membership.role !== "organizer") {
      // A participant sees the accepted members only: no addresses, no exclusions.
      return c.json({
        ...answer,
        members: rows
          .filter((row) => row.acceptedAt !== null)
          .map((row) => ({
            id: row.id,
            accepted: true,
            email: null,
            displayName: row.displayName,
            avatarColor: row.avatarColor,
            hints: row.hints,
            pleaseNo: row.pleaseNo,
          })),
      });
    }

    const pairs = await readExclusions(deps.db, access.exchange.id);
    return c.json({
      ...answer,
      members: rows.map((row) => ({
        id: row.id,
        accepted: row.acceptedAt !== null,
        email: row.email,
        displayName: row.displayName,
        avatarColor: row.avatarColor,
        hints: row.hints,
        pleaseNo: row.pleaseNo,
      })),
      exclusions: pairs,
      drawCheck: drawCheckOf(rows, pairs),
    });
  });

  app.patch("/exchanges/:id", jsonBody(UpdateExchangeBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    if (access.exchange.status !== "setup") return c.json({ message: DRAWN_ALREADY }, 409);

    const body = c.req.valid("json");
    const set: Partial<typeof exchanges.$inferInsert> = {};
    if (body.name !== undefined) set.name = body.name;
    if (body.budgetMinor !== undefined) set.budgetMinor = body.budgetMinor;
    if (body.currency !== undefined) set.currency = body.currency;
    if (body.partyAt !== undefined) set.partyAt = new Date(body.partyAt);
    if (body.drawAt !== undefined) set.drawAt = body.drawAt === null ? null : new Date(body.drawAt);

    const [updated] = await deps.db
      .update(exchanges)
      .set(set)
      .where(eq(exchanges.id, access.exchange.id))
      .returning();
    if (!updated) return c.json({ message: NO_EXCHANGE }, 404);
    return c.json({ exchange: exchangeView(updated) });
  });

  app.post("/exchanges/:id/invites", jsonBody(InviteMembersBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    if (access.exchange.status !== "setup") return c.json({ message: DRAWN_ALREADY }, 409);

    const emails = [...new Set(c.req.valid("json").emails)];
    const current = await deps.db
      .select({ email: memberships.email })
      .from(memberships)
      .where(eq(memberships.exchangeId, access.exchange.id));
    const known = new Set(current.map((row) => row.email));
    const alreadyMembers = emails.filter((email) => known.has(email));
    const fresh = emails.filter((email) => !known.has(email));
    if (current.length + fresh.length > MEMBER_LIMIT) {
      return c.json({ message: `An exchange has at most ${MEMBER_LIMIT} members.` }, 409);
    }

    if (fresh.length > 0) {
      const organizerName = await organizerNameOf(deps.db, access.exchange.organizerId);
      const now = new Date();
      const invites = fresh.map((email) => ({ email, ...newInvite() }));
      // One statement writes every new membership, each with its invite.
      await deps.db.insert(memberships).values(
        invites.map((invite) => ({
          id: crypto.randomUUID(),
          exchangeId: access.exchange.id,
          email: invite.email,
          userId: null,
          role: "participant" as const,
          acceptedAt: null,
          inviteTokenHash: invite.hash,
          inviteExpiresAt: invite.expiresAt,
          createdAt: now,
        })),
      );
      for (const invite of invites) {
        await deps.mail.send({
          to: invite.email,
          ...renderInviteMail({
            exchangeName: access.exchange.name,
            organizerName,
            url: inviteUrl(deps.settings.appUrl, invite.token),
          }),
        });
      }
    }

    return c.json({
      invited: fresh.map((email) => ({ email })),
      alreadyMembers: alreadyMembers.map((email) => ({ email })),
    });
  });

  app.post("/exchanges/:id/members/:memberId/invite", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    const member = await memberOf(deps.db, access.exchange.id, c.req.param("memberId"));
    if (!member) return c.json({ message: NO_EXCHANGE }, 404);
    if (member.acceptedAt !== null) {
      return c.json({ message: "This person accepted already." }, 409);
    }

    const invite = newInvite();
    await sendInvite(deps, access.exchange, member.email, invite);
    return c.json({ ok: true });
  });

  app.post("/exchanges/:id/members/:memberId/invite-link", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    const member = await memberOf(deps.db, access.exchange.id, c.req.param("memberId"));
    if (!member) return c.json({ message: NO_EXCHANGE }, 404);
    if (member.acceptedAt !== null) {
      return c.json({ message: "This person accepted already." }, 409);
    }

    const invite = newInvite();
    await deps.db
      .update(memberships)
      .set({ inviteTokenHash: invite.hash, inviteExpiresAt: invite.expiresAt })
      .where(eq(memberships.id, member.id));
    // The raw token is in this answer once. Only the hash is kept.
    return c.json({ url: inviteUrl(deps.settings.appUrl, invite.token) });
  });

  app.delete("/exchanges/:id/members/:memberId", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    if (access.exchange.status !== "setup") return c.json({ message: DRAWN_ALREADY }, 409);
    const member = await memberOf(deps.db, access.exchange.id, c.req.param("memberId"));
    if (!member) return c.json({ message: NO_EXCHANGE }, 404);
    if (member.role === "organizer") {
      return c.json({ message: "An exchange needs its organizer. Nobody can remove them." }, 409);
    }

    // The exclusions that name the member go with it: both references cascade.
    const removed = await deps.db
      .delete(memberships)
      .where(and(eq(memberships.id, member.id), eq(memberships.exchangeId, access.exchange.id)))
      .returning({ id: memberships.id });
    if (!removed[0]) return c.json({ message: NO_EXCHANGE }, 404);
    return c.json({ ok: true });
  });

  app.post("/exchanges/:id/exclusions", jsonBody(ExclusionBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    if (access.exchange.status !== "setup") return c.json({ message: DRAWN_ALREADY }, 409);

    const { a, b } = c.req.valid("json");
    const memberRows = await deps.db
      .select({ id: memberships.id })
      .from(memberships)
      .where(eq(memberships.exchangeId, access.exchange.id));
    const known = new Set(memberRows.map((row) => row.id));
    if (!known.has(a) || !known.has(b)) {
      return c.json({ message: "One of these people is not a member of the exchange." }, 400);
    }

    // The pair is unordered: the smaller id comes first, as the table checks.
    const [memberAId, memberBId] = a < b ? [a, b] : [b, a];
    const inserted = await deps.db
      .insert(exclusions)
      .values({
        id: crypto.randomUUID(),
        exchangeId: access.exchange.id,
        memberAId,
        memberBId,
      })
      .onConflictDoNothing({
        target: [exclusions.exchangeId, exclusions.memberAId, exclusions.memberBId],
      })
      .returning();
    if (inserted[0]) {
      return c.json(
        { exclusion: { id: inserted[0].id, a: inserted[0].memberAId, b: inserted[0].memberBId } },
        201,
      );
    }
    const [existing] = await deps.db
      .select()
      .from(exclusions)
      .where(
        and(
          eq(exclusions.exchangeId, access.exchange.id),
          eq(exclusions.memberAId, memberAId),
          eq(exclusions.memberBId, memberBId),
        ),
      );
    if (!existing) return c.json({ message: NO_EXCHANGE }, 404);
    return c.json({ exclusion: { id: existing.id, a: existing.memberAId, b: existing.memberBId } });
  });

  app.delete("/exchanges/:id/exclusions/:exclusionId", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    if (access.exchange.status !== "setup") return c.json({ message: DRAWN_ALREADY }, 409);

    const exclusionId = c.req.param("exclusionId");
    if (exclusionId === undefined || !UUID.test(exclusionId)) {
      return c.json({ message: NO_EXCHANGE }, 404);
    }
    const removed = await deps.db
      .delete(exclusions)
      .where(and(eq(exclusions.id, exclusionId), eq(exclusions.exchangeId, access.exchange.id)))
      .returning({ id: exclusions.id });
    if (!removed[0]) return c.json({ message: NO_EXCHANGE }, 404);
    return c.json({ ok: true });
  });

  app.get("/exchanges/:id/draw-check", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }

    const rows = await readMembers(deps.db, access.exchange.id);
    const pairs = await readExclusions(deps.db, access.exchange.id);
    return c.json(drawCheckOf(rows, pairs));
  });

  app.post("/invites/accept", jsonBody(AcceptInviteBody), async (c) => {
    const user = await currentUser(deps.auth, c.req.raw.headers);
    if (!user) return c.json({ message: NOT_SIGNED_IN }, 401);
    if (!(await hasProfile(deps.db, user.id))) return c.json({ message: FILL_PROFILE }, 403);

    const token = c.req.valid("json").token;
    const [invite] = await deps.db
      .select()
      .from(memberships)
      .where(eq(memberships.inviteTokenHash, sha256Hex(token)));
    if (!invite) return c.json({ message: OLD_INVITE }, 404);
    if (invite.inviteExpiresAt !== null && invite.inviteExpiresAt.getTime() <= Date.now()) {
      return c.json({ message: OLD_INVITE }, 404);
    }
    if (invite.acceptedAt !== null) {
      // The person who accepted may ask again; nobody else learns anything.
      if (invite.userId === user.id) return c.json({ exchangeId: invite.exchangeId });
      return c.json({ message: OLD_INVITE }, 404);
    }
    if (invite.email !== user.email.toLowerCase()) {
      return c.json({ message: WRONG_ADDRESS }, 403);
    }

    const now = new Date();
    // One statement with the conditions in WHERE: only the invite that was read — unused,
    // unexpired, and with the same token still in place — changes. A resend that replaced the
    // token between the read and this write makes the statement match nothing.
    const updated = await deps.db
      .update(memberships)
      .set({ acceptedAt: now, userId: user.id })
      .where(
        and(
          eq(memberships.id, invite.id),
          eq(memberships.inviteTokenHash, sha256Hex(token)),
          isNull(memberships.acceptedAt),
          gt(memberships.inviteExpiresAt, now),
        ),
      )
      .returning({ exchangeId: memberships.exchangeId });
    if (!updated[0]) return c.json({ message: OLD_INVITE }, 404);
    return c.json({ exchangeId: updated[0].exchangeId });
  });

  return app;
}

/** The exchange and the membership of the person who asks, or the answer that stops them. */
async function memberAccess(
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
  return { exchange: row.exchange, membership: row.membership };
}

/** The membership of one member of one exchange, or undefined. */
async function memberOf(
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
async function hasProfile(db: Db, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return row !== undefined;
}

/** The display name of the organizer, for the mails that name them. */
async function organizerNameOf(db: Db, organizerId: string): Promise<string> {
  const [row] = await db
    .select({ displayName: profiles.displayName })
    .from(profiles)
    .where(eq(profiles.userId, organizerId));
  return row?.displayName ?? "The organizer";
}

/** Every membership of the exchange, with the profile when the person has one. */
async function readMembers(db: Db, exchangeId: string) {
  return db
    .select({
      id: memberships.id,
      email: memberships.email,
      acceptedAt: memberships.acceptedAt,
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
async function readExclusions(db: Db, exchangeId: string) {
  const rows = await db.select().from(exclusions).where(eq(exclusions.exchangeId, exchangeId));
  return rows.map((row) => ({ id: row.id, a: row.memberAId, b: row.memberBId }));
}

/**
 * The draw check for the organizer: `canDraw` on the accepted members and the exclusion
 * pairs between them, with one message that names people, never ids.
 */
function drawCheckOf(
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
  } else if (reason.kind === "no-recipient" || reason.kind === "no-santa") {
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

/** One exchange as a client reads it: every moment becomes an ISO string. */
function exchangeView(row: {
  id: string;
  name: string;
  budgetMinor: number;
  currency: string;
  partyAt: Date;
  drawAt: Date | null;
  status: ExchangeRow["status"];
}) {
  return {
    id: row.id,
    name: row.name,
    budgetMinor: row.budgetMinor,
    currency: row.currency,
    partyAt: row.partyAt.toISOString(),
    drawAt: row.drawAt?.toISOString() ?? null,
    status: row.status,
  };
}

/** One fresh invite: 32 random bytes as a base64url token, its SHA-256 hash, and its expiry. */
function newInvite() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let token = "";
  for (const byte of bytes) token += String.fromCharCode(byte);
  token = btoa(token).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return {
    token,
    hash: sha256Hex(token),
    expiresAt: new Date(Date.now() + INVITE_DAYS * 24 * 60 * 60 * 1000),
  };
}

/** The link that an invited person opens. */
function inviteUrl(appUrl: string, token: string) {
  return `${appUrl}/join?token=${token}`;
}

/** The SHA-256 of a value, in hex: what the database keeps of a token. */
function sha256Hex(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

/** Replaces the invite of a member and sends the mail with the new link. */
async function sendInvite(
  deps: { db: Db; mail: MailTransport; settings: Env },
  exchange: ExchangeRow,
  email: string,
  invite: { token: string; hash: string; expiresAt: Date },
) {
  await deps.db
    .update(memberships)
    .set({ inviteTokenHash: invite.hash, inviteExpiresAt: invite.expiresAt })
    .where(and(eq(memberships.email, email), eq(memberships.exchangeId, exchange.id)));
  const organizerName = await organizerNameOf(deps.db, exchange.organizerId);
  await deps.mail.send({
    to: email,
    ...renderInviteMail({
      exchangeName: exchange.name,
      organizerName,
      url: inviteUrl(deps.settings.appUrl, invite.token),
    }),
  });
}
