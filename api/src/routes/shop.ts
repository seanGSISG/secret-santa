import {
  characterOf,
  IdeaBoughtQuery,
  type SantaIdea,
  UpdateGiftStatusBody,
} from "@secret-santa/shared";
import { ArkErrors } from "arktype";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { type Context, Hono } from "hono";
import type { Auth } from "../auth/auth";
import type { Db } from "../db/client";
import { assignments, exchanges, ideas, memberships, profiles } from "../db/schema";
import { endIfDue, memberAccess, NO_NAME, NOT_SIGNED_IN, shownAs, UUID } from "../http/access";
import { jsonBody } from "../http/json-body";
import { currentUser } from "../http/session";

/** One row of the ideas table. */
type IdeaRow = typeof ideas.$inferSelect;

const NO_DRAW = "The draw has not happened yet.";
const ENDED = "This exchange ended.";
const CHANGED = "The exchange changed. Ask for the page again.";
const NO_IDEA = "There is no idea at this address.";
const FORWARD_ONLY = "The gift status only moves forward.";
const MATCH_CHANGED = "Your match changed. Ask for the page again.";

/**
 * The shopping routes of a Santa (ticket 09, part 1): reading the ideas of their person in the
 * current draw, marking or unmarking an idea as bought, and moving their own gift status forward
 * (`idea` -> `bought` -> `wrapped`). No answer reveals a Santa's identity to an owner, and no
 * route exposes any assignment other than the signed-in Santa's own recipient. The two
 * writes can carry the member id of the person that the screen shows: when the person of the
 * Santa changed since (ticket 10, or a new draw), the write answers 409 and changes nothing,
 * so a screen that is still open never writes onto the new assignment. After the end of the
 * exchange the bought marks and the gift status freeze: the writes answer 409.
 */
export function shopRoutes(deps: { db: Db; auth: Auth }) {
  const app = new Hono();

  app.get("/exchanges/:id/person/ideas", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    const drawId = access.exchange.currentDrawId;
    if (drawId === null) return c.json({ message: NO_DRAW }, 409);

    const recipient = alias(memberships, "recipient");
    const recipientProfile = alias(profiles, "recipient_profile");
    const [person] = await deps.db
      .select({
        memberId: recipient.id,
        ...shownAs(recipientProfile, recipient),
        hints: recipientProfile.hints,
        pleaseNo: recipientProfile.pleaseNo,
        matchedAt: assignments.createdAt,
      })
      .from(assignments)
      .innerJoin(recipient, eq(recipient.id, assignments.recipientMemberId))
      .leftJoin(recipientProfile, eq(recipientProfile.userId, recipient.userId))
      .where(
        and(eq(assignments.drawId, drawId), eq(assignments.santaMemberId, access.membership.id)),
      );
    if (!person) return c.json({ message: NO_DRAW }, 409);

    // Top pick comes first, then the remaining ideas in ascending rank order.
    const rows = await deps.db
      .select()
      .from(ideas)
      .where(
        and(eq(ideas.exchangeId, access.exchange.id), eq(ideas.ownerMemberId, person.memberId)),
      )
      .orderBy(desc(ideas.topPick), asc(ideas.rank));

    return c.json({
      person: {
        memberId: person.memberId,
        displayName: person.displayName ?? NO_NAME,
        avatarColor: person.avatarColor ?? "amber",
        avatarCharacter: characterOf(person.avatarCharacter),
        hints: person.hints ?? [],
        pleaseNo: person.pleaseNo ?? "",
      },
      ideas: rows.map((row) => ideaView(row, person.matchedAt)),
    });
  });

  app.post("/ideas/:id/bought", async (c) => {
    const user = await currentUser(deps.auth, c.req.raw.headers);
    if (!user) return c.json({ message: NOT_SIGNED_IN }, 401);
    const id = c.req.param("id");
    if (id === undefined || !UUID.test(id)) return c.json({ message: NO_IDEA }, 404);
    const query = IdeaBoughtQuery(c.req.query());
    if (query instanceof ArkErrors) return c.json({ message: query.summary }, 400);

    if (await endedFor(deps.db, user.id, id)) return c.json({ message: ENDED }, 409);

    // One statement marks the idea only when the caller is the Santa of the idea's owner in the
    // exchange's current draw. `coalesce` keeps an existing timestamp unchanged (idempotent).
    // The clock of the database sets it, as it sets the start of an assignment: the two compare
    // for `boughtBefore`.
    const [updated] = await deps.db
      .update(ideas)
      .set({ boughtAt: sql`coalesce(${ideas.boughtAt}, now())` })
      .where(and(eq(ideas.id, id), isSantaOfOwner(user.id), isIdeaOf(query.recipient)))
      .returning({ boughtAt: ideas.boughtAt });
    if (!updated) return noIdeaOrMatchChanged(deps.db, c, user.id, query.recipient);
    return c.json({ ok: true, bought: updated.boughtAt !== null });
  });

  app.delete("/ideas/:id/bought", async (c) => {
    const user = await currentUser(deps.auth, c.req.raw.headers);
    if (!user) return c.json({ message: NOT_SIGNED_IN }, 401);
    const id = c.req.param("id");
    if (id === undefined || !UUID.test(id)) return c.json({ message: NO_IDEA }, 404);
    const query = IdeaBoughtQuery(c.req.query());
    if (query instanceof ArkErrors) return c.json({ message: query.summary }, 400);

    if (await endedFor(deps.db, user.id, id)) return c.json({ message: ENDED }, 409);

    const [updated] = await deps.db
      .update(ideas)
      .set({ boughtAt: null })
      .where(and(eq(ideas.id, id), isSantaOfOwner(user.id), isIdeaOf(query.recipient)))
      .returning({ boughtAt: ideas.boughtAt });
    if (!updated) return noIdeaOrMatchChanged(deps.db, c, user.id, query.recipient);
    return c.json({ ok: true, bought: updated.boughtAt !== null });
  });

  app.put("/exchanges/:id/my-assignment/gift-status", jsonBody(UpdateGiftStatusBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.exchange.status === "ended") return c.json({ message: ENDED }, 409);
    const drawId = access.exchange.currentDrawId;
    if (drawId === null) return c.json({ message: NO_DRAW }, 409);

    const next = c.req.valid("json").status;
    const shown = c.req.valid("json").recipientMemberId;
    // One statement moves the status forward or keeps the same status. A move from `wrapped`
    // back to `bought` matches no row and leaves the database untouched. So does a request
    // from a screen that shows another person than the Santa has now.
    const allowedFrom =
      next === "bought"
        ? inArray(assignments.giftStatus, ["idea", "bought"])
        : inArray(assignments.giftStatus, ["idea", "bought", "wrapped"]);
    const [updated] = await deps.db
      .update(assignments)
      .set({ giftStatus: next })
      .where(
        and(
          eq(assignments.drawId, drawId),
          sql`${assignments.drawId} = (select current_draw_id from exchanges where id = ${access.exchange.id}::uuid and status <> 'ended')`,
          eq(assignments.santaMemberId, access.membership.id),
          shown === undefined ? undefined : eq(assignments.recipientMemberId, shown),
          allowedFrom,
        ),
      )
      .returning({ giftStatus: assignments.giftStatus });
    if (updated) return c.json({ giftStatus: updated.giftStatus });

    const [state] = await deps.db
      .select({ status: exchanges.status, currentDrawId: exchanges.currentDrawId })
      .from(exchanges)
      .where(eq(exchanges.id, access.exchange.id));
    if (!state || state.status === "ended" || state.currentDrawId !== drawId) {
      return c.json({ message: CHANGED }, 409);
    }

    const [existing] = await deps.db
      .select({ recipientMemberId: assignments.recipientMemberId })
      .from(assignments)
      .where(
        and(eq(assignments.drawId, drawId), eq(assignments.santaMemberId, access.membership.id)),
      );
    if (!existing) return c.json({ message: NO_DRAW }, 409);
    if (shown !== undefined && existing.recipientMemberId !== shown) {
      return c.json({ message: MATCH_CHANGED }, 409);
    }
    return c.json({ message: FORWARD_ONLY }, 409);
  });

  return app;
}

/**
 * Matches only when `userId` is the Santa of `ideas.owner_member_id` in the current draw of
 * `ideas.exchange_id`, and the exchange has not ended. Anyone else — including the owner —
 * matches no row and receives 404.
 */
function isSantaOfOwner(userId: string) {
  return sql`ideas.owner_member_id in (
    select a.recipient_member_id
    from exchanges e
    inner join memberships m on m.exchange_id = e.id and m.user_id = ${userId}
    inner join assignments a on a.draw_id = e.current_draw_id and a.santa_member_id = m.id
    where e.id = ideas.exchange_id and e.status = 'drawn'
  )`;
}

/**
 * Says whether the exchange of the idea ended, after its end on its own (`endIfDue`): the bought
 * marks freeze at the end. Only the Santa of the owner of the idea in the current draw learns it;
 * for anybody else, and for an idea that does not exist, it says false, and the route answers as
 * before.
 */
async function endedFor(db: Db, userId: string, ideaId: string): Promise<boolean> {
  const [row] = await db
    .select({ exchange: exchanges })
    .from(ideas)
    .innerJoin(exchanges, eq(exchanges.id, ideas.exchangeId))
    .innerJoin(
      memberships,
      and(eq(memberships.exchangeId, exchanges.id), eq(memberships.userId, userId)),
    )
    .innerJoin(
      assignments,
      and(
        eq(assignments.drawId, exchanges.currentDrawId),
        eq(assignments.santaMemberId, memberships.id),
        eq(assignments.recipientMemberId, ideas.ownerMemberId),
      ),
    )
    .where(eq(ideas.id, ideaId));
  if (!row) return false;
  return (await endIfDue(db, row.exchange)).status === "ended";
}

/** Matches only an idea of the person that the screen shows, when the request names one. */
function isIdeaOf(recipient: string | undefined) {
  return recipient === undefined ? undefined : eq(ideas.ownerMemberId, recipient);
}

/**
 * The answer of a bought mark that changed no row. When the request names the person that
 * the screen shows and the caller is not the Santa of that person now, the match changed:
 * 409. The check reads only the assignments of the caller, so the answer says nothing about
 * the idea. Everything else is 404, as before.
 */
async function noIdeaOrMatchChanged(
  db: Db,
  c: Context,
  userId: string,
  recipient: string | undefined,
) {
  if (recipient === undefined) return c.json({ message: NO_IDEA }, 404);
  const [mine] = await db
    .select({ id: assignments.recipientMemberId })
    .from(memberships)
    .innerJoin(exchanges, eq(exchanges.id, memberships.exchangeId))
    .innerJoin(
      assignments,
      and(
        eq(assignments.drawId, exchanges.currentDrawId),
        eq(assignments.santaMemberId, memberships.id),
      ),
    )
    .where(and(eq(memberships.userId, userId), eq(assignments.recipientMemberId, recipient)));
  return mine ? c.json({ message: NO_IDEA }, 404) : c.json({ message: MATCH_CHANGED }, 409);
}

/**
 * One idea as a Santa reads it. `boughtAt` stays private to the API; only two booleans are sent:
 * `bought`, and `boughtBefore` when the mark is older than the Santa's match (`matchedAt`, the
 * start of their assignment row).
 */
function ideaView(row: IdeaRow, matchedAt: Date) {
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    url: row.url,
    imageUrl: row.imageUrl,
    priceText: row.priceText,
    note: row.note,
    rank: row.rank,
    topPick: row.topPick,
    bought: row.boughtAt !== null,
    boughtBefore: row.boughtAt !== null && row.boughtAt < matchedAt,
    createdAt: row.createdAt.toISOString(),
  } satisfies SantaIdea;
}
