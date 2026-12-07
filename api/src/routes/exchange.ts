import { createHash } from "node:crypto";
import {
  AcceptInviteBody,
  CreateExchangeBody,
  characterOf,
  ExclusionBody,
  InvitedMemberBody,
  InviteMembersBody,
  type InvitePreview,
  ResendInviteBody,
  UpdateExchangeBody,
} from "@secret-santa/shared";
import { and, eq, exists, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import { mayCreateExchange } from "../auth/invite-only";
import type { Db } from "../db/client";
import {
  assignments,
  draws,
  exchanges,
  exclusions,
  ideas,
  memberships,
  profiles,
} from "../db/schema";
import type { Env } from "../env";
import type { ExchangeRow } from "../http/access";
import {
  drawCheckOf,
  endIfDue,
  hasProfile,
  memberAccess,
  memberOf,
  NO_EXCHANGE,
  NOT_SIGNED_IN,
  partyStarted,
  readExclusions,
  readMembers,
  UUID,
} from "../http/access";
import { jsonBody } from "../http/json-body";
import { currentUser } from "../http/session";
import { renderInviteMail } from "../mail/invite-mail";
import type { MailTransport } from "../mail/transport";
import { removeAfterDraw } from "./after-draw";
import { drawIfDue } from "./draw";

/** At most this many members in one exchange. */
const MEMBER_LIMIT = 100;
/** An invite token lives this many days. */
const INVITE_DAYS = 30;

const FILL_PROFILE = "Fill your profile first.";
const ORGANIZER_ONLY = "Only the organizer can do that.";
const DRAWN_ALREADY = "The draw was made already. Nothing can change until the party.";
const ENDED = "This exchange ended.";
const NO_DRAW = "The draw has not happened yet.";
const OLD_INVITE = "This invite is old or wrong. Ask for a new one.";
const WRONG_ADDRESS = "This invite is for another address. Ask the organizer for a new invite.";
const CHANGED = "The exchange changed. Ask for the page again.";
const DRAW_IN_PAST = "Choose a draw time in the future.";
const PARTY_IN_PAST = "Choose a party date in the future.";
const DRAW_AFTER_PARTY = "Choose a draw time before the party.";
const NAMED_ORGANIZERS_ONLY =
  "On this site only the named organizers can create an exchange. Ask your organizer for an invite link.";
const NAMED_ORGANIZERS_INVITE = "On this site only the named organizers can send invites.";
const COVERED_BY_PAIR = "These two never draw each other already. That rule covers this one.";
const ONE_WAY_EXISTS =
  'A one-way rule between these two exists. Remove it first, then add "Never each other".';
const JOINED_ALREADY = "This person joined. Only they can change their name and avatar.";

/**
 * The routes of an exchange: create it, read it, change it, invite people, name an invited
 * person, set the rules of the draw (the pairs who must not draw each other, and the one-way
 * rules for the Santas of last year), accept an invite, and end it. A person who is not a member
 * gets 404, so that the answer reveals nothing. In the invite-only mode only an address of
 * `ORGANIZER_EMAILS` may create an exchange or send an invite mail. After the draw the name,
 * the budget, the dates, and the exclusions stay as they are; the organizer can still invite
 * a person and remove a person (ticket 10), until the exchange ends.
 * `POST /api/exchanges/:id/end` is the end by the organizer (ticket 11): the status becomes
 * `ended`, which opens The Reveal. Without it, the exchange ends on its own 24 hours after the
 * party (`endIfDue`), on the first read of a member.
 */
export function exchangeRoutes(deps: { db: Db; auth: Auth; mail: MailTransport; settings: Env }) {
  const app = new Hono();

  app.post("/exchanges", jsonBody(CreateExchangeBody), async (c) => {
    const user = await currentUser(deps.auth, c.req.raw.headers);
    if (!user) return c.json({ message: NOT_SIGNED_IN }, 401);
    if (!mayCreateExchange(deps.settings.organizerEmails, user.email)) {
      return c.json({ message: NAMED_ORGANIZERS_ONLY }, 403);
    }
    if (!(await hasProfile(deps.db, user.id))) return c.json({ message: FILL_PROFILE }, 403);
    const body = c.req.valid("json");
    const now = new Date();
    const exchangeId = crypto.randomUUID();
    const partyAt = new Date(body.partyAt);
    // A party that has started already could never draw (`partyStarted`).
    if (partyStarted(partyAt, now.getTime())) return c.json({ message: PARTY_IN_PAST }, 400);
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
          endedAt: null,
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

    const rows = await deps.db
      .select({
        id: exchanges.id,
        name: exchanges.name,
        role: memberships.role,
        status: exchanges.status,
        partyAt: exchanges.partyAt,
        endedAt: exchanges.endedAt,
      })
      .from(memberships)
      .innerJoin(exchanges, eq(memberships.exchangeId, exchanges.id))
      .where(and(eq(memberships.userId, user.id), isNotNull(memberships.acceptedAt)));
    const mine = await Promise.all(rows.map((row) => endIfDue(deps.db, row)));

    const organizer = alias(memberships, "organizer_membership");
    const invitations = await deps.db
      .select({
        exchangeId: exchanges.id,
        name: exchanges.name,
        organizerName: profiles.displayName,
        displayName: memberships.displayName,
        avatarColor: memberships.avatarColor,
        avatarCharacter: memberships.avatarCharacter,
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
      invitations: invitations.map((row) => ({
        ...row,
        avatarCharacter: characterOf(row.avatarCharacter),
      })),
    });
  });

  app.get("/exchanges/:id", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    const exchange = await drawIfDue(deps, access.exchange);

    const rows = await readMembers(deps.db, exchange.id);
    const answer = {
      exchange: exchangeView(exchange),
      you: {
        memberId: access.membership.id,
        role: access.membership.role,
        accepted: access.membership.acceptedAt !== null,
      },
    };

    if (access.membership.role !== "organizer") {
      // A participant sees the accepted members only: no addresses, no exclusions. An invited
      // person of the draw shows to their Santa alone, as the person of that Santa.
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
            avatarCharacter: characterOf(row.avatarCharacter),
            hints: row.hints,
            pleaseNo: row.pleaseNo,
          })),
      });
    }

    const pairs = await readExclusions(deps.db, exchange.id);
    const statuses = await readStatuses(deps.db, exchange);
    return c.json({
      ...answer,
      members: rows.map((row) => ({
        id: row.id,
        accepted: row.acceptedAt !== null,
        inDraw: statuses.inDraw.has(row.id),
        invitedAt: row.invitedAt.toISOString(),
        wishlistStarted: statuses.wishlistStarted.has(row.id),
        opened: statuses.opened.has(row.id),
        email: row.email,
        displayName: row.displayName,
        avatarColor: row.avatarColor,
        avatarCharacter: characterOf(row.avatarCharacter),
        hints: row.hints,
        pleaseNo: row.pleaseNo,
      })),
      exclusions: pairs,
      drawCheck: drawCheckOf(rows, pairs),
      drawMailsFailed: await mailsFailedOf(deps.db, exchange.currentDrawId),
    });
  });

  app.patch("/exchanges/:id", jsonBody(UpdateExchangeBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    // A draw time that passed draws first: then the exchange is drawn, and nothing changes.
    const exchange = await drawIfDue(deps, access.exchange);
    if (exchange.status !== "setup") return c.json({ message: DRAWN_ALREADY }, 409);

    const body = c.req.valid("json");
    const set: Partial<typeof exchanges.$inferInsert> = {};
    if (body.name !== undefined) set.name = body.name;
    if (body.budgetMinor !== undefined) set.budgetMinor = body.budgetMinor;
    if (body.currency !== undefined) set.currency = body.currency;
    if (body.partyAt !== undefined) set.partyAt = new Date(body.partyAt);
    if (body.drawAt !== undefined) set.drawAt = body.drawAt === null ? null : new Date(body.drawAt);
    // A new party date and a new draw time lie ahead, and the draw comes before the party.
    if (set.partyAt && partyStarted(set.partyAt)) {
      return c.json({ message: PARTY_IN_PAST }, 400);
    }
    if (set.drawAt && set.drawAt.getTime() <= Date.now()) {
      return c.json({ message: DRAW_IN_PAST }, 400);
    }
    const drawAt = set.drawAt === undefined ? exchange.drawAt : set.drawAt;
    const partyAt = set.partyAt ?? exchange.partyAt;
    if (drawAt && drawAt.getTime() >= partyAt.getTime()) {
      return c.json({ message: DRAW_AFTER_PARTY }, 400);
    }

    // Only an exchange in setup changes: a draw of another read in the meantime wins.
    const [updated] = await deps.db
      .update(exchanges)
      .set(set)
      .where(and(eq(exchanges.id, exchange.id), eq(exchanges.status, "setup")))
      .returning();
    if (!updated) return c.json({ message: DRAWN_ALREADY }, 409);
    return c.json({ exchange: exchangeView(updated) });
  });

  app.post("/exchanges/:id/invites", jsonBody(InviteMembersBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    // An organizer from before the invite-only mode keeps the exchange, but mails nobody.
    if (!mayCreateExchange(deps.settings.organizerEmails, access.membership.email)) {
      return c.json({ message: NAMED_ORGANIZERS_INVITE }, 403);
    }
    // An invite after the draw is for a person who joins late: they accept, and the
    // organizer adds them to the draw.
    if (access.exchange.status === "ended") return c.json({ message: ENDED }, 409);

    const body = c.req.valid("json");
    const emails = [...new Set(body.emails)];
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
            appUrl: deps.settings.appUrl,
            exchange: access.exchange,
            organizerName,
            url: inviteUrl(deps.settings.appUrl, invite.token),
            timeZone: body.timeZone,
          }),
        });
      }
    }

    return c.json({
      invited: fresh.map((email) => ({ email })),
      alreadyMembers: alreadyMembers.map((email) => ({ email })),
    });
  });

  app.post("/exchanges/:id/members/:memberId/invite", jsonBody(ResendInviteBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    // An organizer from before the invite-only mode keeps the exchange, but mails nobody.
    if (!mayCreateExchange(deps.settings.organizerEmails, access.membership.email)) {
      return c.json({ message: NAMED_ORGANIZERS_INVITE }, 403);
    }
    if (access.exchange.status === "ended") return c.json({ message: ENDED }, 409);
    const member = await memberOf(deps.db, access.exchange.id, c.req.param("memberId"));
    if (!member) return c.json({ message: NO_EXCHANGE }, 404);
    if (member.acceptedAt !== null) {
      return c.json({ message: "This person accepted already." }, 409);
    }

    const invite = newInvite();
    await sendInvite(deps, access.exchange, member.email, invite, c.req.valid("json").timeZone);
    return c.json({ ok: true });
  });

  app.patch("/exchanges/:id/members/:memberId", jsonBody(InvitedMemberBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    if (access.exchange.status === "ended") return c.json({ message: ENDED }, 409);
    const member = await memberOf(deps.db, access.exchange.id, c.req.param("memberId"));
    if (!member) return c.json({ message: NO_EXCHANGE }, 404);

    // Only an invited person: the profile of a person who joined is theirs. The condition is in
    // the statement too, so an accept that came after the read keeps the profile in charge.
    const body = c.req.valid("json");
    const updated =
      member.acceptedAt === null
        ? await deps.db
            .update(memberships)
            // Undefined (a body without the field) leaves the character as it is.
            .set({
              displayName: body.displayName,
              avatarColor: body.avatarColor,
              avatarCharacter: body.avatarCharacter,
            })
            .where(and(eq(memberships.id, member.id), isNull(memberships.acceptedAt)))
            .returning({ id: memberships.id })
        : [];
    if (!updated[0]) return c.json({ message: JOINED_ALREADY }, 409);
    return c.json({ ok: true });
  });

  app.post("/exchanges/:id/members/:memberId/invite-link", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    if (access.exchange.status === "ended") return c.json({ message: ENDED }, 409);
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
    if (access.exchange.status === "ended") return c.json({ message: ENDED }, 409);
    const member = await memberOf(deps.db, access.exchange.id, c.req.param("memberId"));
    if (!member) return c.json({ message: NO_EXCHANGE }, 404);
    if (member.role === "organizer") {
      return c.json({ message: "An exchange needs its organizer. Nobody can remove them." }, 409);
    }
    // After the draw the removal also repairs the draw, without a new draw.
    if (access.exchange.status === "drawn") {
      return removeAfterDraw(deps, c, access.exchange, member);
    }

    // The exclusions that name the member go with it: both references cascade. A draw that
    // came first leaves the exchange out of setup, and then nothing is removed.
    const removed = await deps.db
      .delete(memberships)
      .where(
        and(
          eq(memberships.id, member.id),
          eq(memberships.exchangeId, access.exchange.id),
          inSetup(deps.db, access.exchange.id),
        ),
      )
      .returning({ id: memberships.id });
    if (!removed[0]) return c.json({ message: CHANGED }, 409);
    return c.json({ ok: true, mailFailed: false });
  });

  app.post("/exchanges/:id/exclusions", jsonBody(ExclusionBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    if (access.exchange.status !== "setup") return c.json({ message: DRAWN_ALREADY }, 409);

    const { a, b, oneWay = false } = c.req.valid("json");
    const memberRows = await deps.db
      .select({ id: memberships.id })
      .from(memberships)
      .where(eq(memberships.exchangeId, access.exchange.id));
    const known = new Set(memberRows.map((row) => row.id));
    if (!known.has(a) || !known.has(b)) {
      return c.json({ message: "One of these people is not a member of the exchange." }, 400);
    }

    // The rules between the two, in any direction. The same rule again answers the rule that
    // exists. A rule of the other kind is a conflict: a two-way pair covers a one-way rule, and
    // a two-way pair on top of a one-way rule would leave two rules for one wish.
    const betweenTwo = and(
      eq(exclusions.exchangeId, access.exchange.id),
      or(
        and(eq(exclusions.memberAId, a), eq(exclusions.memberBId, b)),
        and(eq(exclusions.memberAId, b), eq(exclusions.memberBId, a)),
      ),
    );
    const same = (row: typeof exclusions.$inferSelect) =>
      row.oneWay === oneWay && (!oneWay || row.memberAId === a);
    /** The answer that the rules between the two decide: the same rule, or a conflict. */
    const decided = async () => {
      const rows = await deps.db.select().from(exclusions).where(betweenTwo);
      const existing = rows.find(same);
      if (existing) return c.json({ exclusion: exclusionView(existing) });
      if (rows.some((row) => row.oneWay !== oneWay)) {
        return c.json({ message: oneWay ? COVERED_BY_PAIR : ONE_WAY_EXISTS }, 409);
      }
      return undefined;
    };
    const early = await decided();
    if (early) return early;

    // A two-way pair is unordered: the smaller id comes first, as the table checks. In a one-way
    // rule the Santa comes first. The row comes from the exchange row while it is in setup, so a
    // draw that came first stops the insert.
    const [memberAId, memberBId] = oneWay || a < b ? [a, b] : [b, a];
    const inserted = await deps.db
      .insert(exclusions)
      .select(
        deps.db
          .select({
            id: sql<string>`${crypto.randomUUID()}::uuid`.as("id"),
            exchangeId: exchanges.id,
            memberAId: sql<string>`${memberAId}::uuid`.as("member_a_id"),
            memberBId: sql<string>`${memberBId}::uuid`.as("member_b_id"),
            oneWay: sql<boolean>`${oneWay}::boolean`.as("one_way"),
          })
          .from(exchanges)
          .where(and(eq(exchanges.id, access.exchange.id), eq(exchanges.status, "setup")))
          .for("share"),
      )
      .onConflictDoNothing({
        target: [exclusions.exchangeId, exclusions.memberAId, exclusions.memberBId],
      })
      .returning();
    if (inserted[0]) return c.json({ exclusion: exclusionView(inserted[0]) }, 201);
    // Nothing went in: another request added a rule between the two meanwhile, or a draw came
    // first.
    return (await decided()) ?? c.json({ message: DRAWN_ALREADY }, 409);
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
      .where(
        and(
          eq(exclusions.id, exclusionId),
          eq(exclusions.exchangeId, access.exchange.id),
          inSetup(deps.db, access.exchange.id),
        ),
      )
      .returning({ id: exclusions.id });
    if (removed[0]) return c.json({ ok: true });
    const [now] = await deps.db
      .select({ status: exchanges.status })
      .from(exchanges)
      .where(eq(exchanges.id, access.exchange.id));
    if (now?.status !== "setup") return c.json({ message: DRAWN_ALREADY }, 409);
    return c.json({ message: NO_EXCHANGE }, 404);
  });

  app.post("/exchanges/:id/end", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }

    // One statement ends the exchange, and only a drawn one. Nothing takes the end back.
    const [ended] = await deps.db
      .update(exchanges)
      .set({ status: "ended", endedAt: new Date() })
      .where(and(eq(exchanges.id, access.exchange.id), eq(exchanges.status, "drawn")))
      .returning();
    if (ended) return c.json({ exchange: exchangeView(ended) });

    const [now] = await deps.db
      .select()
      .from(exchanges)
      .where(eq(exchanges.id, access.exchange.id));
    if (!now) return c.json({ message: NO_EXCHANGE }, 404);
    // A second request (a double tap, or a new try after a lost answer) finds the end done.
    if (now.status === "ended") return c.json({ exchange: exchangeView(now) });
    return c.json({ message: NO_DRAW }, 409);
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

  // No session: the sign-in step of an invite link names the exchange and who invites. The
  // invite mail says the same, so the holder of an open token learns nothing new.
  app.post("/invites/preview", jsonBody(AcceptInviteBody), async (c) => {
    const [invite] = await deps.db
      .select({
        exchangeName: exchanges.name,
        organizerId: exchanges.organizerId,
        acceptedAt: memberships.acceptedAt,
        expiresAt: memberships.inviteExpiresAt,
      })
      .from(memberships)
      .innerJoin(exchanges, eq(exchanges.id, memberships.exchangeId))
      .where(eq(memberships.inviteTokenHash, sha256Hex(c.req.valid("json").token)));
    if (
      !invite ||
      invite.acceptedAt !== null ||
      invite.expiresAt === null ||
      invite.expiresAt.getTime() <= Date.now()
    ) {
      return c.json({ message: OLD_INVITE }, 404);
    }
    const organizerName = await organizerNameOf(deps.db, invite.organizerId);
    return c.json({ exchangeName: invite.exchangeName, organizerName } satisfies InvitePreview);
  });

  app.post("/invites/accept", jsonBody(AcceptInviteBody), async (c) => {
    const user = await currentUser(deps.auth, c.req.raw.headers);
    if (!user) return c.json({ message: NOT_SIGNED_IN }, 401);
    if (!(await hasProfile(deps.db, user.id))) return c.json({ message: FILL_PROFILE }, 403);

    const token = c.req.valid("json").token;
    const [found] = await deps.db
      .select({ invite: memberships, exchange: exchanges })
      .from(memberships)
      .innerJoin(exchanges, eq(exchanges.id, memberships.exchangeId))
      .where(eq(memberships.inviteTokenHash, sha256Hex(token)));
    if (!found) return c.json({ message: OLD_INVITE }, 404);
    const { invite } = found;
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
    // Nobody joins an ended exchange. Only the invited person reads this answer.
    const exchange = await endIfDue(deps.db, found.exchange);
    if (exchange.status === "ended") return c.json({ message: ENDED }, 409);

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

/**
 * The condition of a write before the draw: the exchange is still in setup. It locks the row of
 * the exchange until the write ends, so a draw (which updates that row) comes before the check
 * or after the write, never between them.
 */
function inSetup(db: Db, exchangeId: string) {
  return exists(
    db
      .select({ id: exchanges.id })
      .from(exchanges)
      .where(and(eq(exchanges.id, exchangeId), eq(exchanges.status, "setup")))
      .for("share"),
  );
}

/** The failed mails of a scheduled draw, for the organizer: 0 for no draw and a draw by hand. */
async function mailsFailedOf(db: Db, drawId: string | null): Promise<number> {
  if (drawId === null) return 0;
  const [row] = await db
    .select({ mailsFailed: draws.mailsFailed })
    .from(draws)
    .where(eq(draws.id, drawId));
  return row?.mailsFailed ?? 0;
}

/** The display name of the organizer, for the mails that name them. */
async function organizerNameOf(db: Db, organizerId: string): Promise<string> {
  const [row] = await db
    .select({ displayName: profiles.displayName })
    .from(profiles)
    .where(eq(profiles.userId, organizerId));
  return row?.displayName ?? "The organizer";
}

/** One rule of the draw as a client reads it. */
function exclusionView(row: typeof exclusions.$inferSelect) {
  return { id: row.id, a: row.memberAId, b: row.memberBId, oneWay: row.oneWay };
}

/** One exchange as a client reads it: every moment becomes an ISO string. */
function exchangeView(row: {
  id: string;
  name: string;
  budgetMinor: number;
  currency: string;
  partyAt: Date;
  drawAt: Date | null;
  endedAt: Date | null;
  status: ExchangeRow["status"];
}) {
  return {
    id: row.id,
    name: row.name,
    budgetMinor: row.budgetMinor,
    currency: row.currency,
    partyAt: row.partyAt.toISOString(),
    drawAt: row.drawAt?.toISOString() ?? null,
    endedAt: row.endedAt?.toISOString() ?? null,
    status: row.status,
  };
}

/**
 * The statuses of the members that the organizer may know: who has a match in the current
 * draw (`inDraw`), who opened a box of it (`opened`), and who has an idea (`wishlistStarted`).
 * Each set holds member ids. The read of the assignments takes the Santa only, never the
 * person they buy for. `opened` also reads `openedAt`, which keeps the reveal when a change
 * after the draw gives the Santa a new person: `revealedAt` alone starts again then, and
 * would name that Santa.
 */
async function readStatuses(db: Db, exchange: ExchangeRow) {
  const santas =
    exchange.currentDrawId === null
      ? []
      : await db
          .select({
            id: assignments.santaMemberId,
            revealedAt: assignments.revealedAt,
            openedAt: assignments.openedAt,
          })
          .from(assignments)
          .where(eq(assignments.drawId, exchange.currentDrawId));
  const owners = await db
    .selectDistinct({ id: ideas.ownerMemberId })
    .from(ideas)
    .where(eq(ideas.exchangeId, exchange.id));
  return {
    inDraw: new Set(santas.map((santa) => santa.id)),
    opened: new Set(
      santas
        .filter((santa) => santa.revealedAt !== null || santa.openedAt !== null)
        .map((santa) => santa.id),
    ),
    wishlistStarted: new Set(owners.map((owner) => owner.id)),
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

/**
 * Replaces the invite of a member and sends the mail with the new link. `timeZone` is the zone
 * of the organizer, for the party time in the mail.
 */
async function sendInvite(
  deps: { db: Db; mail: MailTransport; settings: Env },
  exchange: ExchangeRow,
  email: string,
  invite: { token: string; hash: string; expiresAt: Date },
  timeZone: string | undefined,
) {
  await deps.db
    .update(memberships)
    .set({ inviteTokenHash: invite.hash, inviteExpiresAt: invite.expiresAt })
    .where(and(eq(memberships.email, email), eq(memberships.exchangeId, exchange.id)));
  const organizerName = await organizerNameOf(deps.db, exchange.organizerId);
  await deps.mail.send({
    to: email,
    ...renderInviteMail({
      appUrl: deps.settings.appUrl,
      exchange,
      organizerName,
      url: inviteUrl(deps.settings.appUrl, invite.token),
      timeZone,
    }),
  });
}
