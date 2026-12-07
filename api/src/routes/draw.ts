import { characterOf, DrawBody, type DrawPair, DrawPreviewBody } from "@secret-santa/shared";
import { and, eq, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import { type Db, rowsOf } from "../db/client";
import { assignments, draws, exchanges, memberships, profiles } from "../db/schema";
import { type DrawResult, draw, type Pin, secureRandom } from "../draw/assignment";
import type { Env } from "../env";
import {
  drawCheckOf,
  type ExchangeRow,
  memberAccess,
  memberOf,
  NO_EXCHANGE,
  NO_NAME,
  partyStarted,
  readExclusions,
  readMembers,
  shownAs,
  unnamedOf,
} from "../http/access";
import { afterResponse, failureOf } from "../http/after-response";
import { jsonBody } from "../http/json-body";
import { renderMatchReadyMail } from "../mail/match-ready-mail";
import type { MailTransport } from "../mail/transport";

const ORGANIZER_ONLY = "Only the organizer can do that.";
const ENDED = "This exchange ended.";
const CONFIRM_NEW_DRAW = "A Santa opened their match. Confirm that you want a new draw.";
const CONFIRM_AFTER_CHANGE =
  "A person was removed or added after the draw. Confirm that you want a new draw.";
const CHANGED = "The exchange changed. Ask for the page again.";
const KEEP_ORGANIZER = "An exchange needs its organizer. Nobody can remove them.";
const PARTY_STARTED = "The party has started.";
const TOO_FEW_DRAWS = "The rules leave too few valid draws. Remove an exclusion.";
const STALE_PREVIEW =
  "The people or the rules changed since this preview. Draw again to see a new one.";

/**
 * The routes of the draw. Before the first draw the organizer looks at previews: random valid
 * draws that nothing saves, each of which keeps the pairs that the organizer pinned. The
 * organizer draws (the pairs of a preview, or at random; with a confirmation after a reveal)
 * and reads all the assignments behind the hold-to-view control; a member reads their own
 * assignment only. No answer here names the person another Santa buys for, except the two
 * routes of the organizer: the preview and the hold-to-view list. The draw takes every member, joined or invited: an invited person
 * has the name that the organizer gave them, and reads their match when they join. A draw can
 * also take one member out of the exchange (`without`):
 * the way out when the removal of a member after the draw has no repair (ticket 10). The
 * scheduled draw of Draw Night (`drawIfDue`) runs on the reads of the members (ticket 13).
 */
export function drawRoutes(deps: { db: Db; auth: Auth; mail: MailTransport; settings: Env }) {
  const app = new Hono();

  app.post("/exchanges/:id/draw", jsonBody(DrawBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    // Once the party has started nothing draws, not even a confirmed new draw: the exchange
    // ends on its own soon after, and The Reveal would open right after the draw.
    if (partyStarted(access.exchange.partyAt)) return c.json({ message: PARTY_STARTED }, 409);
    const confirm = c.req.valid("json").confirm === true;
    // A first draw on a page from before a draw (Draw Night drew on a read) changes nothing.
    const first = c.req.valid("json").first === true;
    if (first && access.exchange.currentDrawId !== null) {
      return c.json({ message: CHANGED }, 409);
    }
    // The member who leaves with this draw, if the body names one.
    const withoutId = c.req.valid("json").without;
    if (withoutId !== undefined) {
      const leaving = await memberOf(deps.db, access.exchange.id, withoutId);
      if (!leaving) return c.json({ message: NO_EXCHANGE }, 404);
      if (leaving.role === "organizer") return c.json({ message: KEEP_ORGANIZER }, 409);
    }

    const everyone = await readMembers(deps.db, access.exchange.id);
    const rows = everyone.filter((row) => row.id !== withoutId);
    const pairs = await readExclusions(deps.db, access.exchange.id);
    // The pairs of a preview are for the first draw only: a draw after it is random, so that
    // the organizer reads the pairs of a saved draw behind hold-to-view alone.
    const chosen = c.req.valid("json").pairs;
    // They are the pairs of everyone, so they come with no member who leaves (`without`).
    if (
      chosen !== undefined &&
      (access.exchange.currentDrawId !== null || withoutId !== undefined)
    ) {
      return c.json({ message: CHANGED }, 409);
    }
    const check = drawCheckOf(rows, pairs);
    if (!check.ok) {
      // With pairs, the preview that showed them is old: the people or the rules changed.
      const old = chosen === undefined ? {} : { stalePreview: true };
      return c.json({ message: check.message, ...old }, 409);
    }
    // The pairs are a draw only while they give every member of now one person within the
    // rules of now: a person added or removed, or a rule that they break, makes them old.
    const pins = chosen === undefined ? [] : pinsOf(rows, chosen);
    if (pins === undefined || (chosen !== undefined && pins.length !== rows.length)) {
      return c.json({ message: STALE_PREVIEW, stalePreview: true }, 409);
    }
    const result = drawOf(rows, pairs, pins);
    if (!result.ok) {
      if (chosen !== undefined) return c.json({ message: STALE_PREVIEW, stalePreview: true }, 409);
      // `canDraw` said yes, so only the limit of the sampler can fail here.
      return c.json({ message: TOO_FEW_DRAWS }, 409);
    }

    // The guard of the gate: the exchange did not end; the exchange is as this route read it
    // (the same current draw and the same draw revision, so no other draw and no person removed
    // or added made the members that were read old); and a reveal of the current draw needs the
    // confirmation, and so does a current draw that changed after it was made (a revision above
    // 0: the pair of a Santa who opened the box may be a new row, with no reveal). A draw by hand
    // ends Draw Night: it removes the draw time. The member who leaves takes their ideas, their
    // exclusions, and their old assignments with them.
    const previous = access.exchange.currentDrawId;
    const revision = access.exchange.drawRevision;
    const drawId = crypto.randomUUID();
    const saved = await saveDraw(deps.db, {
      exchangeId: access.exchange.id,
      drawId,
      assignment: result.assignment,
      drawAt: sql`null`,
      guard: sql`status <> 'ended'
        and (${!first} or current_draw_id is null)
        and current_draw_id is not distinct from ${previous}::uuid
        and draw_revision = ${revision}
        and (
          ${confirm}
          or current_draw_id is null
          or (
            draw_revision = 0
            and not exists (
              select 1 from assignments a
              where a.draw_id = exchanges.current_draw_id and a.revealed_at is not null
            )
          )
        )`,
      also:
        withoutId === undefined
          ? sql``
          : sql`, left_member as (
              delete from memberships m using gate
              where m.id = ${withoutId} and m.exchange_id = gate.id
              returning m.id
            )`,
    });
    // Without the row of the gate, one read finds the message that fits.
    if (!saved) {
      const [now] = await deps.db
        .select({
          status: exchanges.status,
          currentDrawId: exchanges.currentDrawId,
          drawRevision: exchanges.drawRevision,
          started: sql<boolean>`${exchanges.partyAt} <= now()`,
        })
        .from(exchanges)
        .where(eq(exchanges.id, access.exchange.id));
      if (!now || now.status === "ended") return c.json({ message: ENDED }, 409);
      if (now.started) return c.json({ message: PARTY_STARTED }, 409);
      if (now.currentDrawId !== previous || now.drawRevision !== revision) {
        return c.json({ message: CHANGED }, 409);
      }
      const message = revision > 0 ? CONFIRM_AFTER_CHANGE : CONFIRM_NEW_DRAW;
      return c.json({ message, needsConfirmation: true }, 409);
    }

    const mailsFailed = await sendMatchReady(deps, rows);
    // No pair and no name in the log: the exchange id and the counts only.
    const summary = `draw completed for exchange ${access.exchange.id} with ${rows.length} members`;
    console.log(mailsFailed > 0 ? `${summary}; ${mailsFailed} mails failed` : summary);
    return c.json({ ok: true, members: rows.length, mailsFailed });
  });

  app.post("/exchanges/:id/draw/preview", jsonBody(DrawPreviewBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    // A preview is for the first draw only. It changes nothing, so it does not run a Draw
    // Night whose time passed either: the reads of the members do that (`drawIfDue`).
    const { exchange } = access;
    if (exchange.status !== "setup") return c.json({ message: CHANGED }, 409);
    if (partyStarted(exchange.partyAt)) return c.json({ message: PARTY_STARTED }, 409);

    const rows = await readMembers(deps.db, exchange.id);
    const rules = await readExclusions(deps.db, exchange.id);
    const check = drawCheckOf(rows, rules);
    if (!check.ok) return c.json({ message: check.message }, 409);
    const pins = pinsOf(rows, c.req.valid("json").pins ?? []);
    if (pins === undefined) return c.json({ message: STALE_PREVIEW, stalePreview: true }, 409);

    // One random draw that keeps the pins. Nothing is saved, mailed, or logged: the pairs are
    // in this answer only, and only the organizer reads it.
    const result = drawOf(rows, rules, pins);
    if (result.ok) {
      return c.json({
        pairs: [...result.assignment].map(([santa, recipient]) => ({ santa, recipient })),
      });
    }
    if (result.reason.kind !== "pins") return c.json({ message: TOO_FEW_DRAWS }, 409);
    const nameOf = new Map(rows.map((row) => [row.id, row.displayName ?? row.email]));
    const blocking = result.reason.pins
      .map((pin) => `${nameOf.get(pin.santa)} gives to ${nameOf.get(pin.recipient)}`)
      .join(", ");
    return c.json({ message: `No draw keeps these pinned pairs: ${blocking}. Unpin one.` }, 409);
  });

  app.get("/exchanges/:id/assignments", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }

    const [current] = await deps.db
      .select({ id: draws.id, createdAt: draws.createdAt })
      .from(exchanges)
      .innerJoin(draws, eq(exchanges.currentDrawId, draws.id))
      .where(eq(exchanges.id, access.exchange.id));
    if (!current) return c.json({ draw: null, assignments: [] });

    // The one route that names the person another Santa buys for: the hold-to-view
    // control of the organizer. A member of the draw has a name (`shownAs`), so the name
    // falls back to the address only for safety.
    const santa = alias(memberships, "santa");
    const recipient = alias(memberships, "recipient");
    const santaProfile = alias(profiles, "santa_profile");
    const recipientProfile = alias(profiles, "recipient_profile");
    const rows = await deps.db
      .select({
        santaId: santa.id,
        santaName: shownAs(santaProfile, santa).displayName,
        santaEmail: santa.email,
        recipientId: recipient.id,
        recipientName: shownAs(recipientProfile, recipient).displayName,
        recipientEmail: recipient.email,
        revealedAt: assignments.revealedAt,
        giftStatus: assignments.giftStatus,
      })
      .from(assignments)
      .innerJoin(santa, eq(santa.id, assignments.santaMemberId))
      .innerJoin(recipient, eq(recipient.id, assignments.recipientMemberId))
      .leftJoin(santaProfile, eq(santaProfile.userId, santa.userId))
      .leftJoin(recipientProfile, eq(recipientProfile.userId, recipient.userId))
      .where(eq(assignments.drawId, current.id));

    return c.json({
      draw: { id: current.id, createdAt: current.createdAt.toISOString() },
      assignments: rows.map((row) => ({
        santa: { memberId: row.santaId, displayName: row.santaName ?? row.santaEmail },
        recipient: {
          memberId: row.recipientId,
          displayName: row.recipientName ?? row.recipientEmail,
        },
        revealedAt: row.revealedAt?.toISOString() ?? null,
        giftStatus: row.giftStatus,
      })),
    });
  });

  app.get("/exchanges/:id/my-assignment", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    // The statement below reads the current draw from the exchange row itself.
    await drawIfDue(deps, access.exchange);

    // The person of this Santa and nobody else's. The name is in the answer before the
    // reveal is recorded: the client needs it for the reveal and hides it until the box
    // is open. A person who has not joined yet has the name that the organizer gave them,
    // and no hints.
    const recipient = alias(memberships, "recipient");
    const recipientProfile = alias(profiles, "recipient_profile");
    const [row] = await deps.db
      .select({
        revealedAt: assignments.revealedAt,
        giftStatus: assignments.giftStatus,
        memberId: recipient.id,
        ...shownAs(recipientProfile, recipient),
        hints: recipientProfile.hints,
        pleaseNo: recipientProfile.pleaseNo,
      })
      .from(exchanges)
      .innerJoin(
        assignments,
        and(
          eq(assignments.drawId, exchanges.currentDrawId),
          eq(assignments.santaMemberId, access.membership.id),
        ),
      )
      .innerJoin(recipient, eq(recipient.id, assignments.recipientMemberId))
      .leftJoin(recipientProfile, eq(recipientProfile.userId, recipient.userId))
      .where(eq(exchanges.id, access.exchange.id));
    if (!row) return c.json({ assignment: null });

    return c.json({
      assignment: {
        recipient: {
          memberId: row.memberId,
          displayName: row.displayName ?? NO_NAME,
          avatarColor: row.avatarColor ?? "amber",
          avatarCharacter: characterOf(row.avatarCharacter),
          hints: row.hints ?? [],
          pleaseNo: row.pleaseNo ?? "",
        },
        revealedAt: row.revealedAt?.toISOString() ?? null,
        giftStatus: row.giftStatus,
      },
    });
  });

  return app;
}

type Deps = { db: Db; mail: MailTransport; settings: Env };

/**
 * Draw Night without a timer or a background job: the first read of a member at or after the
 * draw time of an exchange in setup makes the draw, before the route reads anything else. Call
 * it at the start of the reads of Today and Organize, and of the change of the exchange (so a
 * draw time that passed is kept), with the row that `memberAccess` read. It returns the row as
 * it is after the draw.
 *
 * The draw takes every member, joined or invited. The gate of `saveDraw` lets one of
 * two first reads at the same time save it: the other one waits for the row of the exchange and
 * then saves nothing. When no draw is possible (too few people, an invited person without a
 * name, or the exclusions), the exchange
 * stays in setup with its passed draw time, and each read tries again, until the organizer
 * changes the rules or the time, or draws by hand. The mails go out after the answer
 * (`afterResponse`), and their count of failures goes into the row of the draw, because the
 * person who reads may not be the organizer.
 */
export async function drawIfDue(deps: Deps, exchange: ExchangeRow): Promise<ExchangeRow> {
  const drawAt = exchange.drawAt;
  // Once the party has started nothing draws, and Today says that the draw did not run.
  if (
    exchange.status !== "setup" ||
    drawAt === null ||
    drawAt.getTime() > Date.now() ||
    partyStarted(exchange.partyAt)
  ) {
    return exchange;
  }
  try {
    if (!(await drawOnSchedule(deps, exchange.id, drawAt))) return exchange;
  } catch (error) {
    // The draw itself failed (a member or an exclusion changed under it): the read answers
    // without the draw, and the next read tries again. The line has codes only, no values.
    console.error(`scheduled draw failed for exchange ${exchange.id} (${failureOf(error)})`);
  }
  const [now] = await deps.db.select().from(exchanges).where(eq(exchanges.id, exchange.id));
  return now ?? exchange;
}

/**
 * Makes the scheduled draw of one exchange. Answers false when no draw is possible, and true
 * when this read or another one may have saved the draw.
 */
async function drawOnSchedule(deps: Deps, exchangeId: string, drawAt: Date): Promise<boolean> {
  const rows = await readMembers(deps.db, exchangeId);
  if (unnamedOf(rows).length > 0) return false;
  const result = drawOf(rows, await readExclusions(deps.db, exchangeId));
  if (!result.ok) return false;

  const drawId = crypto.randomUUID();
  const saved = await saveDraw(deps.db, {
    exchangeId,
    drawId,
    assignment: result.assignment,
    drawAt: sql`draw_at`,
    // The draw time that chose the members is still the one of the exchange. Every write of
    // `draw_at` comes from a JavaScript date, so the milliseconds compare exactly.
    guard: sql`status = 'setup' and current_draw_id is null
      and draw_at = ${drawAt.toISOString()}::timestamptz`,
  });
  if (!saved) return true;
  console.log(`scheduled draw completed for exchange ${exchangeId} with ${rows.length} members`);

  // The read answers at once; the mails go out after it, so that no person waits for them.
  // The count of the draw row is null until the last mail went out, so the organizer sees no
  // failure before it is one.
  afterResponse(`the match-ready mails of exchange ${exchangeId}`, async () => {
    const mailsFailed = await sendMatchReady(deps, rows);
    await deps.db.update(draws).set({ mailsFailed }).where(eq(draws.id, drawId));
    if (mailsFailed > 0) {
      console.log(`${mailsFailed} match-ready mails failed for exchange ${exchangeId}`);
    }
  });
  return true;
}

/**
 * A random draw of `members`, with the rules between them, that keeps the pairs of `pins`
 * (see `pinsOf`).
 */
function drawOf(
  members: readonly { id: string }[],
  pairs: readonly { a: string; b: string }[],
  pins: readonly Pin[] = [],
): DrawResult {
  const ids = new Set(members.map((row) => row.id));
  return draw(
    [...ids],
    pairs.filter((pair) => ids.has(pair.a) && ids.has(pair.b)),
    secureRandom,
    pins,
  );
}

/**
 * The pairs of a request as pins of the draw, or undefined when they are no part of a draw of
 * `members`: a pair names a person who is no member, or two pairs name one Santa or one
 * recipient. The members changed since the preview that showed the pairs.
 */
function pinsOf(
  members: readonly { id: string }[],
  pairs: readonly DrawPair[],
): readonly Pin[] | undefined {
  const ids = new Set(members.map((row) => row.id));
  const santas = new Set(pairs.map((pair) => pair.santa));
  const recipients = new Set(pairs.map((pair) => pair.recipient));
  const known = pairs.every((pair) => ids.has(pair.santa) && ids.has(pair.recipient));
  return known && santas.size === pairs.length && recipients.size === pairs.length
    ? pairs
    : undefined;
}

/**
 * Saves a new draw in one statement, all of it or nothing, and says whether it did. `gate` is
 * the one update of the exchange row, and every other part needs its row: the new draw, its
 * assignments, and `also` (more parts, each one `, name as (...)`). The gate updates the row
 * only where `guard` holds; a statement that waited for another one checks the guard again on
 * the new row, and then every part does nothing. A new draw starts at revision 0, and `drawAt`
 * gives the draw time after it. Every new pair is a new row, so every gift status starts at
 * `idea`; `unbought` clears every bought mark of the exchange (ticket 19). Both are the same for
 * everyone, so the counts after a new draw say nothing about the old pairs. The pairs go in as
 * a VALUES list: the PGlite driver of Drizzle cannot pass an array to `unnest`. No draw saves
 * once the party has started (`partyStarted`), by the clock of the database.
 */
async function saveDraw(
  db: Db,
  made: {
    exchangeId: string;
    drawId: string;
    assignment: ReadonlyMap<string, string>;
    drawAt: SQL;
    guard: SQL;
    also?: SQL;
  },
): Promise<boolean> {
  const pairsValues = sql.join(
    [...made.assignment].map(([santa, recipient]) => sql`(${santa}::uuid, ${recipient}::uuid)`),
    sql`, `,
  );
  const statement = await db.execute(sql`
    with gate as (
      update exchanges
      set status = 'drawn', current_draw_id = ${made.drawId}, draw_revision = 0,
        draw_at = ${made.drawAt}
      where id = ${made.exchangeId} and (${made.guard}) and party_at > now()
      returning id
    ),
    new_draw as (
      insert into draws (id, exchange_id)
      select ${made.drawId}, gate.id from gate
      returning id
    ),
    new_assignments as (
      insert into assignments (draw_id, santa_member_id, recipient_member_id)
      select new_draw.id, pair.santa, pair.recipient
      from new_draw, (values ${pairsValues}) as pair(santa, recipient)
    ),
    unbought as (
      update ideas i set bought_at = null
      from gate
      where i.exchange_id = gate.id and i.bought_at is not null
    )
    ${made.also ?? sql``}
    select id from gate
  `);
  return rowsOf(statement).length > 0;
}

/**
 * Sends the "match is ready" mail to each member of a new draw who joined, and answers how many
 * failed. A person who has not joined gets no mail: they read their match when they accept the
 * invite. A mail that fails does not undo the draw.
 */
async function sendMatchReady(
  deps: Deps,
  members: readonly { email: string; acceptedAt: Date | null }[],
): Promise<number> {
  const ready = renderMatchReadyMail({ appUrl: deps.settings.appUrl });
  let failed = 0;
  for (const member of members) {
    if (member.acceptedAt === null) continue;
    try {
      await deps.mail.send({ to: member.email, ...ready });
    } catch {
      failed += 1;
    }
  }
  return failed;
}
