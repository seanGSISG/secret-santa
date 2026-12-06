import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import type { Db } from "../db/client";
import { assignments, exchanges } from "../db/schema";
import { memberAccess } from "../http/access";

const NO_DRAW = "The draw has not happened yet.";
const ENDED = "This exchange ended.";
const CHANGED = "The exchange changed. Ask for the page again.";

/**
 * The routes of the reveal and of the progress of the Today page (ticket 08, part 1).
 * `POST /api/exchanges/:id/my-assignment/reveal` records that the signed-in Santa opened
 * the box, one time only; the client calls it after its open step, never when the data
 * loads. `GET /api/exchanges/:id/progress` answers counts only: no name, no id, no pair.
 */
export function revealRoutes(deps: { db: Db; auth: Auth }) {
  const app = new Hono();

  app.post("/exchanges/:id/my-assignment/reveal", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.exchange.status === "ended") return c.json({ message: ENDED }, 409);
    const drawId = access.exchange.currentDrawId;
    if (drawId === null) return c.json({ message: NO_DRAW }, 409);

    // One statement records the reveal only if the exchange is still on the same draw and not
    // ended. `coalesce` keeps the first timestamp so repeated calls are idempotent. `openedAt`
    // keeps the first reveal of this Santa in this draw, also over a change after the draw.
    const now = new Date().toISOString();
    const [updated] = await deps.db
      .update(assignments)
      .set({
        revealedAt: sql`coalesce(${assignments.revealedAt}, ${now}::timestamptz)`,
        openedAt: sql`coalesce(${assignments.openedAt}, ${now}::timestamptz)`,
      })
      .where(
        and(
          eq(assignments.drawId, drawId),
          sql`${assignments.drawId} = (select current_draw_id from exchanges where id = ${access.exchange.id}::uuid and status <> 'ended')`,
          eq(assignments.santaMemberId, access.membership.id),
        ),
      )
      .returning({ revealedAt: assignments.revealedAt });
    if (updated?.revealedAt) return c.json({ revealedAt: updated.revealedAt.toISOString() });

    const [state] = await deps.db
      .select({ status: exchanges.status, currentDrawId: exchanges.currentDrawId })
      .from(exchanges)
      .where(eq(exchanges.id, access.exchange.id));
    if (!state || state.status === "ended" || state.currentDrawId !== drawId) {
      return c.json({ message: CHANGED }, 409);
    }
    return c.json({ message: NO_DRAW }, 409);
  });

  app.get("/exchanges/:id/progress", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;

    // The counts of the whole group in one statement, over the accepted members, the
    // assignments of the current draw, and the ideas of the exchange. The subqueries correlate
    // with the exchange row of the outer select by name (the builder aliases nothing there,
    // and a column object interpolated here loses its table prefix), so the statement binds no
    // parameter at all. An exchange with no draw answers zeros for the assignment counts
    // without its own case: a comparison with the null current draw matches no row.
    const [row] = await deps.db
      .select({
        members: sql<number>`(
          select count(*) from memberships m
          where m.exchange_id = exchanges.id and m.accepted_at is not null
        )::int`,
        // `opened_at`, not `revealed_at`: a change after the draw must not move this count.
        opened: sql<number>`(
          select count(*) from assignments a
          where a.draw_id = exchanges.current_draw_id and a.opened_at is not null
        )::int`,
        giftsBought: sql<number>`(
          select count(*) from assignments a
          where a.draw_id = exchanges.current_draw_id and a.gift_status = 'bought'
        )::int`,
        giftsWrapped: sql<number>`(
          select count(*) from assignments a
          where a.draw_id = exchanges.current_draw_id and a.gift_status = 'wrapped'
        )::int`,
        wishlistsStarted: sql<number>`(
          select count(*) from memberships m
          where m.exchange_id = exchanges.id and m.accepted_at is not null
            and exists (
              select 1 from ideas i
              where i.exchange_id = exchanges.id and i.owner_member_id = m.id
            )
        )::int`,
        ideasBought: sql<number>`(
          select count(*) from ideas i
          where i.exchange_id = exchanges.id and i.bought_at is not null
        )::int`,
      })
      .from(exchanges)
      .where(eq(exchanges.id, access.exchange.id));

    // The guard read the exchange, so the row is there; the fallback only keeps the type total.
    return c.json({
      members: row?.members ?? 0,
      opened: row?.opened ?? 0,
      giftsBought: row?.giftsBought ?? 0,
      giftsWrapped: row?.giftsWrapped ?? 0,
      wishlistsStarted: row?.wishlistsStarted ?? 0,
      ideasBought: row?.ideasBought ?? 0,
    });
  });

  return app;
}
