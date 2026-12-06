import {
  CreateIdeaBody,
  LinkPreviewBody,
  RankIdeasBody,
  UpdateIdeaBody,
} from "@secret-santa/shared";
import { and, asc, eq, or, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { type Context, Hono } from "hono";
import type { Auth } from "../auth/auth";
import { type Db, rowsOf } from "../db/client";
import { exchanges, ideas, memberships } from "../db/schema";
import {
  endIfDue,
  hasProfile,
  type MembershipRow,
  memberAccess,
  NOT_SIGNED_IN,
  UUID,
} from "../http/access";
import { jsonBody } from "../http/json-body";
import { currentUser } from "../http/session";
import { createUserLimiter } from "../http/user-limit";
import { fetchLinkPreview, type LinkPreviewDeps } from "../link-preview/fetch-preview";

/** One row of the ideas table. */
type IdeaRow = typeof ideas.$inferSelect;

/** At most this many new ideas, and this many reads of a link, per person per minute. */
const LIMIT_PER_MINUTE = 30;

const NOT_ACCEPTED = "Accept your invite to the exchange first.";
const NO_IDEA = "There is no idea at this address.";
const RANK_CONFLICT = "Another change hit the same rank. Try again.";
const BAD_RANK_LIST = "Send every one of your ideas, each once, in the new order.";
const TOO_MANY = "That is a lot in one minute. Wait a moment and try again.";
const ENDED = "This exchange ended.";
const UNIQUE_VIOLATION = "23505";
const NOT_NULL_VIOLATION = "23502";

/**
 * The routes of the wishlist ideas. Only the owner changes or removes an idea, and the only
 * route that reads ideas is `mine`: a person never sees the ideas of another person. The
 * Santa's view and the mark "bought" are ticket 09; this part writes the column on create
 * only. After the end of the exchange the wishlist stays readable, and every write answers 409.
 */
export function ideaRoutes(deps: {
  db: Db;
  auth: Auth;
  /** The clock of the limits. The real one is the default; a test passes a fake one. */
  now?: () => number;
  /** The parts of the fetch of a link that a test replaces. */
  linkPreview?: LinkPreviewDeps;
}) {
  const app = new Hono();
  const ideaLimit = createUserLimiter(LIMIT_PER_MINUTE, 60_000, deps.now);
  const linkLimit = createUserLimiter(LIMIT_PER_MINUTE, 60_000, deps.now);

  app.post("/link-preview", jsonBody(LinkPreviewBody), async (c) => {
    const user = await currentUser(deps.auth, c.req.raw.headers);
    if (!user) return c.json({ message: NOT_SIGNED_IN }, 401);
    const limit = linkLimit.check(user.id);
    if (!limit.allowed) {
      return c.json({ message: TOO_MANY }, 429, { "Retry-After": String(limit.retryAfterSeconds) });
    }
    return c.json(await fetchLinkPreview(c.req.valid("json").url, deps.linkPreview));
  });

  app.post("/exchanges/:id/ideas", jsonBody(CreateIdeaBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (!(await mayUseIdeas(deps.db, access.membership))) {
      return c.json({ message: NOT_ACCEPTED }, 403);
    }
    if (access.exchange.status === "ended") return c.json({ message: ENDED }, 409);
    const limit = ideaLimit.check(access.membership.userId ?? "");
    if (!limit.allowed) {
      return c.json({ message: TOO_MANY }, 429, { "Retry-After": String(limit.retryAfterSeconds) });
    }

    const body = c.req.valid("json");
    // The new idea takes the last rank: the greatest rank of the person, plus one. Two
    // saves in the same moment can pick the same rank; the unique constraint of the table
    // refuses the second, and the answer is 409.
    const [row] = await deps.db
      .select({ greatest: sql<number>`coalesce(max(${ideas.rank}), 0)` })
      .from(ideas)
      .where(eq(ideas.ownerMemberId, access.membership.id));
    try {
      const [idea] = await deps.db
        .insert(ideas)
        .values({
          id: crypto.randomUUID(),
          // The id of the exchange only while it is open: after an end that came after the read,
          // the value is null, and the not-null rule of the column refuses the row (409 below).
          exchangeId: sql`(select ${exchanges.id} from ${exchanges} where ${exchanges.id} = ${access.exchange.id} and ${exchanges.status} <> 'ended')`,
          ownerMemberId: access.membership.id,
          kind: body.kind,
          url: body.url ?? null,
          title: body.title,
          imageUrl: body.imageUrl ?? null,
          priceText: body.priceText ?? null,
          note: body.note ?? "",
          rank: (row?.greatest ?? 0) + 1,
          createdAt: new Date(),
        })
        .returning();
      if (!idea) throw new Error("The insert of the idea answered no row.");
      return c.json({ idea: ideaView(idea) }, 201);
    } catch (error) {
      if (hasCode(error, UNIQUE_VIOLATION)) return c.json({ message: RANK_CONFLICT }, 409);
      if (hasCode(error, NOT_NULL_VIOLATION)) return c.json({ message: ENDED }, 409);
      throw error;
    }
  });

  app.get("/exchanges/:id/ideas/mine", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (!(await mayUseIdeas(deps.db, access.membership))) {
      return c.json({ message: NOT_ACCEPTED }, 403);
    }
    const rows = await ideasOf(deps.db, access.membership.id);
    return c.json({
      ideas: rows.map(ideaView),
      boughtCount: rows.filter((row) => row.boughtAt !== null).length,
    });
  });

  app.put("/exchanges/:id/ideas/rank", jsonBody(RankIdeasBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (!(await mayUseIdeas(deps.db, access.membership))) {
      return c.json({ message: NOT_ACCEPTED }, 403);
    }
    if (access.exchange.status === "ended") return c.json({ message: ENDED }, 409);

    // The list must name each idea of the person exactly once: an idea of another person,
    // a missing idea, or a repeated id makes it invalid.
    const ids = c.req.valid("json").ids;
    const rows = await deps.db
      .select({ id: ideas.id })
      .from(ideas)
      .where(eq(ideas.ownerMemberId, access.membership.id));
    const owned = rows.map((one) => one.id).sort();
    const unique = [...new Set(ids)].sort();
    const same =
      unique.length === ids.length &&
      unique.length === owned.length &&
      unique.every((id, index) => id === owned[index]);
    if (!same) return c.json({ message: BAD_RANK_LIST }, 400);

    // One statement sets every rank. The pairs go in as a VALUES list with uuid and int
    // casts: a raw statement binds its parameters without types, and the first row of a
    // VALUES list cannot type a bare parameter on its own.
    const pairs = sql.join(
      ids.map((id, index) => sql`(${id}::uuid, ${index + 1}::int)`),
      sql`, `,
    );
    const result = await deps.db.execute(sql`
      update ideas as idea
      set rank = position.rank
      from (values ${pairs}) as position(id, rank)
      where idea.id = position.id and idea.owner_member_id = ${access.membership.id}
        and ${stillOpen(sql`idea.exchange_id`)}
      returning idea.id
    `);
    if (rowsOf(result).length === 0 && (await hasEnded(deps.db, access.exchange.id))) {
      return c.json({ message: ENDED }, 409);
    }
    const ranked = await ideasOf(deps.db, access.membership.id);
    return c.json({ ideas: ranked.map(ideaView) });
  });

  app.patch("/ideas/:id", jsonBody(UpdateIdeaBody), async (c) => {
    const access = await ideaAccess(deps, c);
    if (access instanceof Response) return access;
    const body = c.req.valid("json");
    // The kind never changes. A text idea has no link and no picture, so a body with a URL
    // or a picture is a client mistake and answers 400 here (the URL would also hit the
    // database check as a 500). `imageUrl: null` on a text idea changes nothing and passes.
    if (access.idea.kind === "text" && body.url !== undefined) {
      return c.json({ message: "A text idea has no link." }, 400);
    }
    if (access.idea.kind === "text" && typeof body.imageUrl === "string") {
      return c.json({ message: "A text idea has no picture." }, 400);
    }

    // One statement changes the idea and keeps the top pick unique: the rows that match are
    // the idea itself and, when this one becomes the top pick, the old top pick of the
    // person. A field that the body names changes on the idea only; a field that it does
    // not name, and every field of the other row, keep their value. `null` is a value here:
    // `imageUrl: null` clears the picture.
    const becomesTop = body.topPick ?? access.idea.topPick;
    const onIdea = (column: AnyPgColumn, value: string | null | undefined) =>
      value === undefined
        ? sql`${column}`
        : sql`case when ${ideas.id} = ${access.idea.id} then ${value} else ${column} end`;
    const updated = await deps.db
      .update(ideas)
      .set({
        title: onIdea(ideas.title, body.title),
        url: onIdea(ideas.url, body.url),
        imageUrl: onIdea(ideas.imageUrl, body.imageUrl),
        priceText: onIdea(ideas.priceText, body.priceText),
        note: onIdea(ideas.note, body.note),
        topPick: sql`(${ideas.id} = ${access.idea.id} and ${becomesTop})`,
      })
      .where(
        and(
          eq(ideas.ownerMemberId, access.membership.id),
          or(eq(ideas.id, access.idea.id), and(sql`${becomesTop}`, eq(ideas.topPick, true))),
          stillOpen(ideas.exchangeId),
        ),
      )
      .returning();
    const idea = updated.find((one) => one.id === access.idea.id);
    if (!idea) return noIdeaOrEnded(deps.db, c, access.idea.exchangeId);
    return c.json({ idea: ideaView(idea) });
  });

  app.delete("/ideas/:id", async (c) => {
    const access = await ideaAccess(deps, c);
    if (access instanceof Response) return access;
    const removed = await deps.db
      .delete(ideas)
      .where(
        and(
          eq(ideas.id, access.idea.id),
          eq(ideas.ownerMemberId, access.membership.id),
          stillOpen(ideas.exchangeId),
        ),
      )
      .returning({ id: ideas.id });
    if (!removed[0]) return noIdeaOrEnded(deps.db, c, access.idea.exchangeId);
    return c.json({ ok: true });
  });

  return app;
}

/**
 * The idea and the membership of the person who asks, or the answer that stops them. The
 * read goes through the membership of the person in the exchange of the idea, so an idea of
 * another person answers 404 exactly like an idea that does not exist. The owner of an idea of
 * an ended exchange (after its end on its own, `endIfDue`) gets 409: the wishlist is closed.
 */
async function ideaAccess(
  deps: { db: Db; auth: Auth },
  c: Context,
): Promise<{ idea: IdeaRow; membership: MembershipRow } | Response> {
  const user = await currentUser(deps.auth, c.req.raw.headers);
  if (!user) return c.json({ message: NOT_SIGNED_IN }, 401);
  const id = c.req.param("id");
  if (id === undefined || !UUID.test(id)) return c.json({ message: NO_IDEA }, 404);

  const [row] = await deps.db
    .select({ idea: ideas, membership: memberships, exchange: exchanges })
    .from(ideas)
    .innerJoin(exchanges, eq(exchanges.id, ideas.exchangeId))
    .leftJoin(
      memberships,
      and(eq(memberships.exchangeId, ideas.exchangeId), eq(memberships.userId, user.id)),
    )
    .where(eq(ideas.id, id));
  if (!row?.membership) return c.json({ message: NO_IDEA }, 404);
  if (!(await mayUseIdeas(deps.db, row.membership))) return c.json({ message: NOT_ACCEPTED }, 403);
  if (row.idea.ownerMemberId !== row.membership.id) return c.json({ message: NO_IDEA }, 404);
  if ((await endIfDue(deps.db, row.exchange)).status === "ended") {
    return c.json({ message: ENDED }, 409);
  }
  return { idea: row.idea, membership: row.membership };
}

/** A member may use the ideas of an exchange when they accepted the invite and have a profile. */
async function mayUseIdeas(db: Db, membership: MembershipRow): Promise<boolean> {
  return membership.acceptedAt !== null && (await hasProfile(db, membership.userId ?? ""));
}

/** The ideas of one person, by rank. */
async function ideasOf(db: Db, ownerMemberId: string) {
  return db
    .select()
    .from(ideas)
    .where(eq(ideas.ownerMemberId, ownerMemberId))
    .orderBy(asc(ideas.rank));
}

/** One idea as a client reads it. `bought` says that the Santa marked it, never who did. */
function ideaView(row: IdeaRow) {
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
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * True when the database refused the write with the error `code` (or a cause of it has it):
 * `UNIQUE_VIOLATION` is the rank that two ideas share, `NOT_NULL_VIOLATION` the end of the exchange.
 */
function hasCode(error: unknown, code: string): boolean {
  let cause: unknown = error;
  for (let depth = 0; cause !== undefined && depth < 5; depth += 1) {
    if (
      typeof cause === "object" &&
      cause !== null &&
      (cause as { code?: unknown }).code === code
    ) {
      return true;
    }
    cause = (cause as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * The condition of every write of a wishlist, inside its own statement: the exchange of the idea
 * (`exchangeId`, a column or an expression) has not ended. An end that commits between the read
 * of a route and its write then makes the write change nothing.
 */
function stillOpen(exchangeId: SQL | AnyPgColumn): SQL {
  return sql`exists (select 1 from ${exchanges} e where e.id = ${exchangeId} and e.status <> 'ended')`;
}

/** Says whether the exchange ended. */
async function hasEnded(db: Db, exchangeId: string): Promise<boolean> {
  const [row] = await db
    .select({ status: exchanges.status })
    .from(exchanges)
    .where(eq(exchanges.id, exchangeId));
  return row?.status === "ended";
}

/** The answer of an edit or a removal that changed nothing: the exchange ended, or no idea. */
async function noIdeaOrEnded(db: Db, c: Context, exchangeId: string): Promise<Response> {
  if (await hasEnded(db, exchangeId)) return c.json({ message: ENDED }, 409);
  return c.json({ message: NO_IDEA }, 404);
}
