import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Context } from "hono";
import { Hono } from "hono";
import type { Auth } from "../auth/auth";
import { type Db, rowsOf } from "../db/client";
import { assignments, exchanges, memberships, profiles } from "../db/schema";
import { addMember, removeMember } from "../draw/repair";
import type { Env } from "../env";
import {
  type ExchangeRow,
  type MembershipRow,
  memberAccess,
  memberOf,
  partyStarted,
  readExclusions,
} from "../http/access";
import { afterResponse } from "../http/after-response";
import { errorsOf, storedLocale } from "../i18n";
import { renderMatchChangedMail, renderMatchReadyMail } from "../mail/match-ready-mail";
import type { MailTransport } from "../mail/transport";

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
 * new member gives to the old person of that Santa. The answer says that the change is saved
 * and whether the mail to the new member failed, and nothing that depends on the pairs: not
 * how many Santas changed, and nothing about their mails, which go after the answer
 * (`notifyMatchChanged`). The removal after the draw is `removeAfterDraw`, behind the existing
 * delete route.
 */
export function afterDrawRoutes(deps: Deps) {
  const app = new Hono();

  app.post("/exchanges/:id/members/:memberId/add-to-draw", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.membership.role !== "organizer") {
      return c.json({ message: errorsOf(c).organizerOnly }, 403);
    }
    const { exchange } = access;
    if (exchange.status === "ended") return c.json({ message: errorsOf(c).ended }, 409);
    const drawId = exchange.currentDrawId;
    if (exchange.status !== "drawn" || drawId === null) {
      return c.json({ message: errorsOf(c).noDraw }, 409);
    }
    // Once the party has started no pair moves, as no draw runs (`partyStarted`).
    if (partyStarted(exchange.partyAt)) return c.json({ message: errorsOf(c).partyStarted }, 409);
    const member = await memberOf(deps.db, exchange.id, c.req.param("memberId"));
    if (!member) return c.json({ message: errorsOf(c).noExchange }, 404);
    if (member.acceptedAt === null) return c.json({ message: errorsOf(c).personNotAccepted }, 409);

    const drawn = await readDrawn(deps.db, drawId);
    if (drawn.has(member.id)) return c.json({ message: errorsOf(c).inDrawAlready }, 409);
    const result = addMember(drawn, await readExclusions(deps.db, exchange.id), member.id);
    if (!result.ok) return c.json({ message: errorsOf(c).noPlace, needsNewDraw: true }, 409);

    const pairs = pairsOf(result.assignment, [...result.changed, member.id]);
    const change = {
      exchangeId: exchange.id,
      drawId,
      revision: exchange.drawRevision,
      out: result.changed,
      pairs,
    };
    if (!(await saveChange(deps.db, change))) return refused(deps.db, c, change);

    // The new member reads the mail of a first match. A mail that fails does not undo the change.
    notifyMatchChanged(deps, exchange.id, result.changed);
    let mailFailed = false;
    try {
      // In the language of the new member, not in the one of the organizer.
      const [profile] = member.userId
        ? await deps.db
            .select({ locale: profiles.locale })
            .from(profiles)
            .where(eq(profiles.userId, member.userId))
        : [];
      const ready = renderMatchReadyMail({
        appUrl: deps.settings.appUrl,
        locale: storedLocale(profile?.locale),
      });
      await deps.mail.send({ to: member.email, ...ready });
    } catch {
      mailFailed = true;
    }
    logChange(exchange.id, "added", mailFailed);
    return c.json({ ok: true, mailFailed });
  });

  return app;
}

/**
 * Removes one member of a drawn exchange, for the delete route of the members. A member of
 * the draw leaves a gap: their Santa gives to their person, or the two move into another
 * chain. A member who is not in the draw (invited or accepted after the draw) only leaves.
 * The answer says nothing that depends on the pairs, as the answer of `add-to-draw`.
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
  if (drawId === null) return c.json({ message: errorsOf(c).noDraw }, 409);

  const drawn = await readDrawn(deps.db, drawId);
  let changed: readonly string[] = [];
  let pairs: readonly Pair[] = [];
  if (drawn.has(member.id)) {
    // A member of the draw leaves a gap that moves pairs: not once the party has started.
    if (partyStarted(exchange.partyAt)) return c.json({ message: errorsOf(c).partyStarted }, 409);
    const exclusions = await readExclusions(deps.db, exchange.id);
    const result = removeMember(drawn, exclusions, member.id);
    if (!result.ok) {
      return result.reason.kind === "too-few"
        ? c.json({ message: errorsOf(c).tooFewToRemove }, 409)
        : c.json({ message: errorsOf(c).noWayToClose, needsNewDraw: true }, 409);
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
  if (!(await saveChange(deps.db, change))) return refused(deps.db, c, change);

  notifyMatchChanged(deps, exchange.id, changed);
  logChange(exchange.id, "removed", false);
  return c.json({ ok: true, mailFailed: false });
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
 * `gate` compares the state that the route read (the current draw and its revision), locks
 * the exchange row, and raises the revision when pairs change. A change that moves pairs runs
 * only before the party starts, by the clock of the database, as a draw does (`saveDraw`): after
 * the start no pair moves and no Elf Mail thread empties. Every other part needs `gate`,
 * so a new draw or another change that came first leaves this statement without any effect.
 * A change that moves no pair (the removal of a member outside the draw) keeps the revision:
 * the trigger of Elf Mail restarts the threads of everyone only when the revision moves. `fresh` reads the count of `gone`:
 * the old pairs are out before a new pair goes in, so the rules of the table (one person
 * per Santa, one Santa per person) hold at every row. A new pair is a new row: the reveal
 * and the gift status start again for that Santa, and the trigger of the table checks the
 * exclusion pairs. Only the first reveal goes from the old row of a Santa to `opened_at` of
 * their new one: the organizer reads who opened, and a Santa who showed as "not opened"
 * again would name the pair that changed. The removed membership takes its ideas and its
 * exclusions with it.
 * Answers whether the gate let the statement run: the row of `gate` is the proof, so no
 * later read can take the change of another request for this one.
 */
async function saveChange(db: Db, change: Change): Promise<boolean> {
  const parts = [
    sql`gate as (
      update exchanges set draw_revision = ${change.pairs.length > 0 ? sql`draw_revision + 1` : sql`draw_revision`}
      where id = ${change.exchangeId} and status = 'drawn'
        and current_draw_id = ${change.drawId} and draw_revision = ${change.revision}
        ${change.pairs.length > 0 ? sql`and party_at > now()` : sql``}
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
        returning a.santa_member_id, coalesce(a.opened_at, a.revealed_at) as opened_at
      )`,
      sql`fresh as (
        insert into assignments (draw_id, santa_member_id, recipient_member_id, opened_at)
        select ${change.drawId}::uuid, pair.santa, pair.person, gone.opened_at
        from (values ${pairs}) as pair(santa, person)
        left join gone on gone.santa_member_id = pair.santa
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
  const result = await db.execute(sql`with ${sql.join(parts, sql`, `)} select id from gate`);
  return rowsOf(result).length > 0;
}

/**
 * The answer of a change that the gate of `saveChange` refused: the party has started (for a
 * change that moves pairs, by the clock of the database, as the gate reads it), or the exchange
 * changed since the route read it.
 */
async function refused(db: Db, c: Context, change: Change): Promise<Response> {
  if (change.pairs.length > 0) {
    const [row] = await db
      .select({ started: sql<boolean>`${exchanges.partyAt} <= now()` })
      .from(exchanges)
      .where(eq(exchanges.id, change.exchangeId));
    if (row?.started) return c.json({ message: errorsOf(c).partyStarted }, 409);
  }
  return c.json({ message: errorsOf(c).changed }, 409);
}

/**
 * Sends "your match changed" to each Santa whose person changed, after the answer. A Santa who
 * has not joined gets no mail: nobody checked their address, and they read their match when they
 * accept the invite. Which Santas changed depends on the pairs, so neither the time of these
 * mails nor a failure of one may reach the organizer: the answer goes out first, and a failure
 * is one log line without a count. The mail names nobody. A mail that fails does not undo the
 * change.
 */
function notifyMatchChanged(deps: Deps, exchangeId: string, santas: readonly string[]): void {
  if (santas.length === 0) return;
  afterResponse(`the match-changed mails of exchange ${exchangeId}`, async () => {
    const rows = await deps.db
      .select({ email: memberships.email, locale: profiles.locale })
      .from(memberships)
      .leftJoin(profiles, eq(profiles.userId, memberships.userId))
      .where(and(inArray(memberships.id, [...santas]), isNotNull(memberships.acceptedAt)));
    let failed = false;
    for (const row of rows) {
      try {
        await deps.mail.send({
          to: row.email,
          ...renderMatchChangedMail({
            appUrl: deps.settings.appUrl,
            locale: storedLocale(row.locale),
          }),
        });
      } catch {
        failed = true;
      }
    }
    if (failed) console.log(`a match-changed mail failed for exchange ${exchangeId}`);
  });
}

/**
 * No pair, no name, and no count of the Santas who changed in the log: that count depends on
 * the pairs. The exchange id, what happened, and whether the mail to the new member failed.
 */
function logChange(exchangeId: string, what: "added" | "removed", mailFailed: boolean) {
  const summary = `change after the draw for exchange ${exchangeId}: one member ${what}`;
  console.log(mailFailed ? `${summary}; the mail to the member failed` : summary);
}
