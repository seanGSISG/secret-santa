import { and, eq, inArray, sql } from "drizzle-orm";
import type { Context } from "hono";
import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import type { Db } from "../db/client";
import { assignments, memberships } from "../db/schema";
import { addMember, removeMember } from "../draw/repair";
import type { Env } from "../env";
import {
  type ExchangeRow,
  type MembershipRow,
  memberAccess,
  memberOf,
  NO_EXCHANGE,
  readExclusions,
} from "../http/access";
import { renderMatchChangedMail, renderMatchReadyMail } from "../mail/match-ready-mail";
import type { MailTransport } from "../mail/transport";

const ORGANIZER_ONLY = "Only the organizer can do that.";
const ENDED = "This exchange ended.";
const NO_DRAW = "The draw has not happened yet.";
const CHANGED = "The exchange changed. Ask for the page again.";
const NOT_ACCEPTED = "This person has not accepted the invite yet.";
const IN_DRAW_ALREADY = "This person is in the draw already.";
const TOO_FEW = "A draw needs at least two people. Add another person before you remove this one.";
const NO_PLACE = "The exclusions leave no place for this person. Draw again for everyone.";
const NO_WAY_TO_CLOSE =
  "The exclusions leave no way to close the gap that this person leaves. Draw again for everyone.";

type Deps = { db: Db; auth: Auth; mail: MailTransport; settings: Env };

/** One pair to save: the Santa and the person they give to now. */
type Pair = readonly [santa: string, person: string];

/**
 * One change of the current draw. `out` names the Santas whose pairs go, `pairs` are the
 * pairs that come, and `removed` is the member who leaves the exchange (remove only).
 */
type Change = {
  exchangeId: string;
  drawId: string;
  revision: number;
  out: readonly string[];
  pairs: readonly Pair[];
  removed?: string;
};

/**
 * The route of a person who joins after the draw (ticket 10). The organizer puts an accepted
 * member who is not in the draw into one chain: one Santa gives to the new member, and the
 * new member gives to the old person of that Santa. The answer carries counts only, never a
 * pair. The removal after the draw is `removeAfterDraw`, behind the existing delete route.
 */
export function afterDrawRoutes(deps: Deps) {
  const app = new Hono();

  app.post("/exchanges/:id/members/:memberId/add-to-draw", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: ORGANIZER_ONLY }, 403);
    }
    const { exchange } = access;
    if (exchange.status === "ended") return c.json({ message: ENDED }, 409);
    const drawId = exchange.currentDrawId;
    if (exchange.status !== "drawn" || drawId === null) {
      return c.json({ message: NO_DRAW }, 409);
    }
    const member = await memberOf(deps.db, exchange.id, c.req.param("memberId"));
    if (!member) return c.json({ message: NO_EXCHANGE }, 404);
    if (member.acceptedAt === null) return c.json({ message: NOT_ACCEPTED }, 409);

    const drawn = await readDrawn(deps.db, drawId);
    if (drawn.has(member.id)) return c.json({ message: IN_DRAW_ALREADY }, 409);
    const result = addMember(drawn, await readExclusions(deps.db, exchange.id), member.id);
    if (!result.ok) return c.json({ message: NO_PLACE, needsNewDraw: true }, 409);

    const pairs = pairsOf(result.assignment, [...result.changed, member.id]);
    const change = {
      exchangeId: exchange.id,
      drawId,
      revision: exchange.drawRevision,
      out: result.changed,
      pairs,
    };
    await saveChange(deps.db, change);
    if (!(await wasSaved(deps.db, change))) return c.json({ message: CHANGED }, 409);

    // The new member reads the mail of a first match. A mail that fails does not undo the change.
    let mailsFailed = await sendMatchChanged(deps, result.changed);
    try {
      const ready = renderMatchReadyMail({ url: `${deps.settings.appUrl}/` });
      await deps.mail.send({ to: member.email, ...ready });
    } catch {
      mailsFailed += 1;
    }
    logChange(exchange.id, "added", result.changed.length, mailsFailed);
    return c.json({ ok: true, changed: result.changed.length, mailsFailed });
  });

  return app;
}

/**
 * Removes one member of a drawn exchange, for the delete route of the members. A member of
 * the draw leaves a gap: their Santa gives to their person, or the two move into another
 * chain. A member who is not in the draw (invited, or accepted after the draw) only leaves.
 * The answer carries counts only, never a pair.
 *
 * @example
 * if (access.exchange.status === "drawn") return removeAfterDraw(deps, c, access.exchange, member);
 */
export async function removeAfterDraw(
  deps: Deps,
  c: Context,
  exchange: ExchangeRow,
  member: MembershipRow,
): Promise<Response> {
  const drawId = exchange.currentDrawId;
  if (drawId === null) return c.json({ message: NO_DRAW }, 409);

  const drawn = await readDrawn(deps.db, drawId);
  let changed: readonly string[] = [];
  let pairs: readonly Pair[] = [];
  if (drawn.has(member.id)) {
    const exclusions = await readExclusions(deps.db, exchange.id);
    const result = removeMember(drawn, exclusions, member.id);
    if (!result.ok) {
      return result.reason.kind === "too-few"
        ? c.json({ message: TOO_FEW }, 409)
        : c.json({ message: NO_WAY_TO_CLOSE, needsNewDraw: true }, 409);
    }
    changed = result.changed;
    pairs = pairsOf(result.assignment, changed);
  }
  const change = {
    exchangeId: exchange.id,
    drawId,
    revision: exchange.drawRevision,
    out: pairs.length > 0 ? [...changed, member.id] : [],
    pairs,
    removed: member.id,
  };
  await saveChange(deps.db, change);
  if (!(await wasSaved(deps.db, change))) return c.json({ message: CHANGED }, 409);

  const mailsFailed = await sendMatchChanged(deps, changed);
  logChange(exchange.id, "removed", changed.length, mailsFailed);
  return c.json({ ok: true, changed: changed.length, mailsFailed });
}

/** The member ids of the Santas of the current draw, for the `inDraw` mark of the organizer. */
export async function readSantaIds(db: Db, drawId: string | null): Promise<ReadonlySet<string>> {
  return drawId === null ? new Set() : new Set((await readDrawn(db, drawId)).keys());
}

/** The assignment of one draw: each Santa and the person they give to. */
async function readDrawn(db: Db, drawId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ santa: assignments.santaMemberId, person: assignments.recipientMemberId })
    .from(assignments)
    .where(eq(assignments.drawId, drawId));
  return new Map(rows.map((row) => [row.santa, row.person]));
}

/** The pairs of these Santas in the new assignment. */
function pairsOf(assignment: ReadonlyMap<string, string>, santas: readonly string[]): Pair[] {
  return santas.map((santa) => {
    const person = assignment.get(santa);
    if (person === undefined) throw new Error("The repair gave a Santa no person.");
    return [santa, person];
  });
}

/**
 * Saves one change as one statement, all of it or nothing.
 *
 * `gate` compares the state that the route read (the current draw and its revision) and
 * raises the revision. Every other part needs `gate`, so a new draw or another change that
 * came first leaves this statement without any effect. `fresh` reads the count of `gone`:
 * the old pairs are out before a new pair goes in, so the rules of the table (one person
 * per Santa, one Santa per person) hold at every row. A new pair is a new row: the reveal
 * and the gift status start again for that Santa, and the trigger of the table checks the
 * exclusion pairs. The removed membership takes its ideas and its exclusions with it.
 */
async function saveChange(db: Db, change: Change): Promise<void> {
  const parts = [
    sql`gate as (
      update exchanges set draw_revision = draw_revision + 1
      where id = ${change.exchangeId} and status = 'drawn'
        and current_draw_id = ${change.drawId} and draw_revision = ${change.revision}
      returning id
    )`,
  ];
  if (change.pairs.length > 0) {
    const out = sql.join(
      change.out.map((santa) => sql`${santa}::uuid`),
      sql`, `,
    );
    const pairs = sql.join(
      change.pairs.map(([santa, person]) => sql`(${santa}::uuid, ${person}::uuid)`),
      sql`, `,
    );
    parts.push(
      sql`gone as (
        delete from assignments a using gate
        where a.draw_id = ${change.drawId} and a.santa_member_id in (${out})
        returning a.santa_member_id
      )`,
      sql`fresh as (
        insert into assignments (draw_id, santa_member_id, recipient_member_id)
        select ${change.drawId}::uuid, pair.santa, pair.person
        from (values ${pairs}) as pair(santa, person)
        where (select count(*) from gone) = ${change.out.length}
        returning santa_member_id
      )`,
    );
  }
  if (change.removed !== undefined) {
    parts.push(
      sql`removed as (
        delete from memberships m using gate
        where m.id = ${change.removed} and m.exchange_id = gate.id
        returning m.id
      )`,
    );
  }
  await db.execute(sql`with ${sql.join(parts, sql`, `)} select id from gate`);
}

/**
 * Says whether the statement of the change ran: its new pairs are the pairs of the draw,
 * and the removed member is gone. The gate lets the statement run as a whole or not at all.
 */
async function wasSaved(db: Db, change: Change): Promise<boolean> {
  if (change.removed !== undefined) {
    const stays = await memberOf(db, change.exchangeId, change.removed);
    if (stays !== undefined) return false;
  }
  if (change.pairs.length === 0) return true;
  const rows = await db
    .select({ santa: assignments.santaMemberId, person: assignments.recipientMemberId })
    .from(assignments)
    .where(
      and(
        eq(assignments.drawId, change.drawId),
        inArray(
          assignments.santaMemberId,
          change.pairs.map(([santa]) => santa),
        ),
      ),
    );
  const saved = new Map(rows.map((row) => [row.santa, row.person]));
  return change.pairs.every(([santa, person]) => saved.get(santa) === person);
}

/**
 * Sends "your match changed" to each Santa whose person changed, and counts the mails that
 * failed. The mail names nobody. A mail that fails does not undo the change.
 */
async function sendMatchChanged(deps: Deps, santas: readonly string[]): Promise<number> {
  if (santas.length === 0) return 0;
  const rows = await deps.db
    .select({ email: memberships.email })
    .from(memberships)
    .where(inArray(memberships.id, [...santas]));
  const changed = renderMatchChangedMail({ url: `${deps.settings.appUrl}/` });
  let mailsFailed = 0;
  for (const row of rows) {
    try {
      await deps.mail.send({ to: row.email, ...changed });
    } catch {
      mailsFailed += 1;
    }
  }
  return mailsFailed;
}

/** No pair and no name in the log: the exchange id and the counts only. */
function logChange(exchangeId: string, what: "added" | "removed", changed: number, failed: number) {
  const summary = `change after the draw for exchange ${exchangeId}: one member ${what}, ${changed} Santas changed`;
  console.log(failed > 0 ? `${summary}; ${failed} mails failed` : summary);
}
