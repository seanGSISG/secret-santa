import {
  characterOf,
  GuessBody,
  NoteToPersonBody,
  NoteToSantaBody,
  type PersonThreadNote,
  ReadThreadBody,
  type RevealMember,
  type RevealThread,
  type SantaThreadNote,
  type TheReveal,
} from "@secret-santa/shared";
import { and, asc, eq, isNull, lte, or, type SQL, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import type { Auth } from "../auth/auth";
import { type Db, rowsOf } from "../db/client";
import { assignments, exchanges, memberships, notes, profiles } from "../db/schema";
import type { Env } from "../env";
import {
  type ExchangeRow,
  type MembershipRow,
  memberAccess,
  memberOf,
  NO_NAME,
  readMembers,
  shownAs,
} from "../http/access";
import { afterResponse } from "../http/after-response";
import { jsonBody } from "../http/json-body";
import { createUserLimiter } from "../http/user-limit";
import { renderNoteMail } from "../mail/note-mail";
import type { MailTransport } from "../mail/transport";

/** At most this many notes per person per minute. */
const LIMIT_PER_MINUTE = 30;

const NO_DRAW = "The draw has not happened yet.";
const CLOSED = "Elf Mail closed when the exchange ended.";
/**
 * The one answer to a write for a thread that is not the writer's current one. Elf Mail starts
 * fresh for everyone after any change of the draw, so it names no change of a pair.
 */
const STARTED_FRESH = "Elf Mail started fresh. Ask for the page again.";
const GUESSED = "You already guessed for this clue.";
const NOT_A_MEMBER = "Choose a person of this exchange other than you.";
const TOO_MANY = "That is a lot in one minute. Wait a moment and try again.";
const NOT_YET = "The Reveal opens when the exchange ends.";
const NOT_IN_DRAW = "You were not in the draw, so The Reveal has nothing for you.";

type Deps = { db: Db; auth: Auth; mail: MailTransport; settings: Env; now?: () => number };
type NoteRow = typeof notes.$inferSelect;

/** One pair of the current draw: the Santa, the person they buy for, and the reveal. */
type Pair = { drawId: string; santa: string; person: string; revealedAt: Date | null };

/**
 * The routes of Elf Mail (ticket 12). Each member of the draw has two threads: `santa`, with
 * their Secret Santa, and `person`, with the person they buy for. Every route finds the
 * threads from the signed-in member and the current draw, so nobody names a thread of
 * somebody else. An answer about the `santa` thread holds no id, name, or colour of the
 * Santa, and the Santa reads that their person guessed, never whom.
 *
 * A new draw and every change after the draw empty all threads of the exchange at once (a
 * trigger of the database, see `exchanges.mailRestartedAt`), so a thread never tells whose
 * Santa changed; `restarted` asks the screen to say so to everyone until they saw it.
 *
 * A new note mails the other side when they had no unread note in the thread before, with a
 * mail that names nobody. The mail goes after the answer, so the time of the answer is the
 * same with and without a mail and tells the writer nothing about what the other side read.
 *
 * The end of the exchange closes Elf Mail and opens The Reveal (ticket 14,
 * `GET /api/exchanges/:id/the-reveal`): the two threads of the member, with their Santa and
 * their person by name, and each guess judged. Before the end it answers 404 for every role,
 * and after it no member reads a thread or a Santa other than their own.
 */
export function elfMailRoutes(deps: Deps) {
  const app = new Hono();
  const noteLimit = createUserLimiter(LIMIT_PER_MINUTE, 60_000, deps.now);

  app.get("/exchanges/:id/mail", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    const pairs = await readPairs(deps.db, access.exchange, access.membership.id);
    if (!pairs) return c.json({ message: NO_DRAW }, 409);

    const [person] = await deps.db
      .select(shownAs(profiles, memberships))
      .from(memberships)
      .leftJoin(profiles, eq(profiles.userId, memberships.userId))
      .where(eq(memberships.id, pairs.mine.person));
    const rows = await deps.db
      .select()
      .from(notes)
      .where(or(inThread(pairs.mine), inThread(pairs.toMe)))
      .orderBy(asc(notes.createdAt), asc(notes.id));
    const santa = santaThreadNotes(rows.filter((row) => row.santaMemberId === pairs.toMe.santa));
    const mine = personThreadNotes(rows.filter((row) => row.santaMemberId === pairs.mine.santa));

    return c.json({
      open: access.exchange.status === "drawn",
      restarted: restartNotSeen(access.exchange, access.membership),
      santa: { notes: santa, unread: santa.filter((note) => note.unread).length },
      person: {
        person: {
          memberId: pairs.mine.person,
          displayName: person?.displayName ?? NO_NAME,
          avatarColor: person?.avatarColor ?? "amber",
          avatarCharacter: characterOf(person?.avatarCharacter),
        },
        revealed: pairs.mine.revealedAt !== null,
        notes: mine,
        unread: mine.filter((note) => note.unread).length,
      },
    });
  });

  app.post("/exchanges/:id/mail/to-person", jsonBody(NoteToPersonBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    const stop = closedAnswer(c, access.exchange);
    if (stop) return stop;
    const limit = noteLimit.check(access.membership.id);
    if (!limit.allowed) {
      return c.json({ message: TOO_MANY }, 429, { "Retry-After": String(limit.retryAfterSeconds) });
    }
    const body = c.req.valid("json");
    const pairs = await readPairs(deps.db, access.exchange, access.membership.id);
    if (!pairs) return c.json({ message: NO_DRAW }, 409);
    if (pairs.mine.person !== body.personMemberId) {
      return c.json({ message: STARTED_FRESH }, 409);
    }

    const before = await readThread(deps.db, pairs.mine);
    const note = { fromSanta: true, kind: body.kind, text: body.text };
    const saved = await saveNote(deps.db, access.exchange, pairs.mine, note);
    if (!saved) return c.json({ message: STARTED_FRESH }, 409);
    if (!before.some((row) => row.fromSanta && row.readAt === null)) {
      notify(deps, pairs.mine.person, "santa");
    }
    const clues = before.filter((row) => row.kind === "clue").length;
    const answer: PersonThreadNote = {
      id: saved.id,
      mine: true,
      text: body.text,
      sentAt: saved.sentAt,
      unread: false,
      clue: body.kind === "clue" ? { number: clues + 1, guessed: false } : null,
    };
    return c.json({ note: answer }, 201);
  });

  app.post("/exchanges/:id/mail/to-santa", jsonBody(NoteToSantaBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    const stop = closedAnswer(c, access.exchange);
    if (stop) return stop;
    const limit = noteLimit.check(access.membership.id);
    if (!limit.allowed) {
      return c.json({ message: TOO_MANY }, 429, { "Retry-After": String(limit.retryAfterSeconds) });
    }
    const body = c.req.valid("json");
    const pairs = await readPairs(deps.db, access.exchange, access.membership.id);
    if (!pairs) return c.json({ message: NO_DRAW }, 409);

    // The answer names a note of the Santa that the screen shows. It is in the current thread
    // only when the Santa wrote first and nothing restarted Elf Mail since.
    const before = await readThread(deps.db, pairs.toMe);
    if (!before.some((row) => row.fromSanta && row.id === body.replyTo)) {
      return c.json({ message: STARTED_FRESH }, 409);
    }
    const saved = await saveNote(deps.db, access.exchange, pairs.toMe, {
      fromSanta: false,
      kind: "note",
      text: body.text,
    });
    if (!saved) return c.json({ message: STARTED_FRESH }, 409);
    if (!before.some((row) => !row.fromSanta && row.readAt === null)) {
      notify(deps, pairs.toMe.santa, "person");
    }
    const answer: SantaThreadNote = {
      id: saved.id,
      mine: true,
      text: body.text,
      sentAt: saved.sentAt,
      unread: false,
      clue: null,
    };
    return c.json({ note: answer }, 201);
  });

  app.post("/exchanges/:id/mail/read", jsonBody(ReadThreadBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    const pairs = await readPairs(deps.db, access.exchange, access.membership.id);
    if (!pairs) return c.json({ message: NO_DRAW }, 409);

    // The notes of the other side, up to `upTo`, the newest note that the screen showed: a note
    // that came later stays unread. A note of another thread marks nothing.
    const { thread, upTo } = c.req.valid("json");
    const pair = thread === "santa" ? pairs.toMe : pairs.mine;
    const [shown] = await deps.db
      .select({ at: notes.createdAt })
      .from(notes)
      .where(and(inThread(pair), eq(notes.id, upTo)));
    if (shown) {
      await deps.db
        .update(notes)
        .set({ readAt: new Date() })
        .where(
          and(
            inThread(pair),
            eq(notes.fromSanta, thread === "santa"),
            isNull(notes.readAt),
            lte(notes.createdAt, shown.at),
          ),
        );
    }
    return c.json({ ok: true });
  });

  // The member saw the notice that Elf Mail started fresh.
  app.post("/exchanges/:id/mail/seen", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    await deps.db
      .update(memberships)
      .set({ mailSeenAt: sql`now()` })
      .where(eq(memberships.id, access.membership.id));
    return c.json({ ok: true });
  });

  app.post("/exchanges/:id/mail/guesses", jsonBody(GuessBody), async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    const stop = closedAnswer(c, access.exchange);
    if (stop) return stop;
    const body = c.req.valid("json");
    const pairs = await readPairs(deps.db, access.exchange, access.membership.id);
    if (!pairs) return c.json({ message: NO_DRAW }, 409);
    const guessed = await memberOf(deps.db, access.exchange.id, body.memberId);
    if (!guessed || guessed.acceptedAt === null || guessed.id === access.membership.id) {
      return c.json({ message: NOT_A_MEMBER }, 400);
    }

    // One guess per clue: the update finds only a clue of the person's own thread that has no
    // guess yet, while the exchange is open. Like `saveNote`, it holds the row of the exchange
    // (`for share`), so an end waits for it or comes first.
    const clue = and(inThread(pairs.toMe), eq(notes.id, body.clueId), eq(notes.kind, "clue"));
    const open = sql`exists (
      select 1 from exchanges e
      where e.id = ${access.exchange.id}::uuid and e.status = 'drawn'
      for share
    )`;
    const [saved] = await deps.db
      .update(notes)
      .set({ guessMemberId: guessed.id })
      .where(and(clue, isNull(notes.guessMemberId), open))
      .returning({ id: notes.id });
    if (saved) return c.json({ ok: true });
    const [now] = await deps.db
      .select({ status: exchanges.status })
      .from(exchanges)
      .where(eq(exchanges.id, access.exchange.id));
    if (now?.status === "ended") return c.json({ message: CLOSED }, 409);
    const [exists] = await deps.db.select({ id: notes.id }).from(notes).where(clue);
    return c.json({ message: exists ? GUESSED : STARTED_FRESH }, 409);
  });

  app.get("/exchanges/:id/the-reveal", async (c) => {
    const access = await memberAccess(deps, c);
    if (access instanceof Response) return access;
    if (access.exchange.status !== "ended") return c.json({ message: NOT_YET }, 404);
    const pairs = await readPairs(deps.db, access.exchange, access.membership.id);
    if (!pairs) return c.json({ message: NOT_IN_DRAW }, 409);

    const rows = await deps.db
      .select()
      .from(notes)
      .where(or(inThread(pairs.mine), inThread(pairs.toMe)))
      .orderBy(asc(notes.createdAt), asc(notes.id));
    const members = new Map<string, RevealMember>(
      (await readMembers(deps.db, access.exchange.id)).map((row) => [
        row.id,
        {
          memberId: row.id,
          displayName: row.displayName ?? NO_NAME,
          avatarColor: row.avatarColor ?? "amber",
          avatarCharacter: characterOf(row.avatarCharacter),
        },
      ]),
    );
    return c.json({
      endedAt: access.exchange.endedAt?.toISOString() ?? null,
      santa: revealThread(pairs.toMe, false, rows, members),
      person: revealThread(pairs.mine, true, rows, members),
    } satisfies TheReveal);
  });

  return app;
}

/**
 * One thread of the member at The Reveal, with the member on the other side by name. `asSanta`
 * says that the member is the Santa of `pair`. Each guess is judged: right when it named the
 * Santa of the pair. A guess of a member who left names nobody, and it is wrong: the Santa of a
 * thread never left, because a change of the draw empties every thread.
 */
function revealThread(
  pair: Pair,
  asSanta: boolean,
  rows: readonly NoteRow[],
  members: ReadonlyMap<string, RevealMember>,
): RevealThread {
  const other = asSanta ? pair.person : pair.santa;
  let clues = 0;
  const notes = rows
    .filter((row) => row.santaMemberId === pair.santa)
    .map((row) => {
      if (row.kind === "clue") clues += 1;
      const guessed = row.guessMemberId;
      const guess =
        guessed === null
          ? null
          : { member: members.get(guessed) ?? null, right: guessed === pair.santa };
      return {
        id: row.id,
        mine: row.fromSanta === asSanta,
        text: row.body,
        sentAt: row.createdAt.toISOString(),
        clue: row.kind === "clue" ? { number: clues, guess } : null,
      };
    });
  const member = members.get(other) ?? {
    memberId: other,
    displayName: NO_NAME,
    avatarColor: "amber",
    avatarCharacter: null,
  };
  return { member, notes };
}

/** The answer that stops a write before the draw and after the end of the exchange. */
function closedAnswer(c: Context, exchange: ExchangeRow): Response | undefined {
  if (exchange.status === "ended") return c.json({ message: CLOSED }, 409);
  if (exchange.status !== "drawn") return c.json({ message: NO_DRAW }, 409);
  return undefined;
}

/** Says whether Elf Mail started fresh since the member last saw the notice of it. */
function restartNotSeen(exchange: ExchangeRow, membership: MembershipRow): boolean {
  const restarted = exchange.mailRestartedAt;
  if (restarted === null) return false;
  return membership.mailSeenAt === null || membership.mailSeenAt < restarted;
}

/**
 * The two pairs of the member in the current draw: `mine`, where they are the Santa, and
 * `toMe`, where they are the person. A member of the draw is always both. Undefined before
 * the draw and for a member who is not in it.
 */
async function readPairs(
  db: Db,
  exchange: ExchangeRow,
  memberId: string,
): Promise<{ mine: Pair; toMe: Pair } | undefined> {
  const drawId = exchange.currentDrawId;
  if (drawId === null) return undefined;
  const rows = await db
    .select({
      santa: assignments.santaMemberId,
      person: assignments.recipientMemberId,
      revealedAt: assignments.revealedAt,
    })
    .from(assignments)
    .where(
      and(
        eq(assignments.drawId, drawId),
        or(eq(assignments.santaMemberId, memberId), eq(assignments.recipientMemberId, memberId)),
      ),
    );
  const mine = rows.find((row) => row.santa === memberId);
  const toMe = rows.find((row) => row.person === memberId);
  if (!mine || !toMe) return undefined;
  return { mine: { drawId, ...mine }, toMe: { drawId, ...toMe } };
}

/** The condition of the notes of the thread of one pair. */
function inThread(pair: Pair): SQL | undefined {
  return and(
    eq(notes.drawId, pair.drawId),
    eq(notes.santaMemberId, pair.santa),
    eq(notes.recipientMemberId, pair.person),
  );
}

/** The notes of one thread, oldest first. */
function readThread(db: Db, pair: Pair): Promise<NoteRow[]> {
  return db.select().from(notes).where(inThread(pair)).orderBy(asc(notes.createdAt), asc(notes.id));
}

/**
 * Saves one note in the thread of the pair, in one statement that also checks that the
 * exchange is open and still on the draw and the revision that the route read, and that the
 * pair is in it. The statement holds the row of the exchange (`for share`), so a change of the
 * draw (whose trigger empties Elf Mail) waits for it or comes first: a note never lands in a
 * thread that started fresh after the route read it, and never misses a pair that a change
 * just took away. Undefined when the check fails.
 */
async function saveNote(
  db: Db,
  exchange: ExchangeRow,
  pair: Pair,
  note: { fromSanta: boolean; kind: "note" | "clue"; text: string },
): Promise<{ id: string; sentAt: string } | undefined> {
  const id = crypto.randomUUID();
  const sentAt = new Date().toISOString();
  const result = await db.execute(sql`
    insert into notes (id, draw_id, santa_member_id, recipient_member_id, from_santa, kind, body, created_at)
    select ${id}::uuid, a.draw_id, a.santa_member_id, a.recipient_member_id, ${note.fromSanta}::boolean,
      ${note.kind}::note_kind, ${note.text}::text, ${sentAt}::timestamptz
    from exchanges e
    join assignments a on a.draw_id = e.current_draw_id
    where e.id = ${exchange.id}::uuid and e.status = 'drawn'
      and e.current_draw_id = ${pair.drawId}::uuid and e.draw_revision = ${exchange.drawRevision}
      and a.santa_member_id = ${pair.santa}::uuid and a.recipient_member_id = ${pair.person}::uuid
    for share of e
    returning id
  `);
  return rowsOf(result).length > 0 ? { id, sentAt } : undefined;
}

/**
 * Mails the member, after the answer, that a note waits for them. The mail names nobody, and
 * the log line of a failure names nobody either.
 */
function notify(deps: Deps, memberId: string, from: "santa" | "person"): void {
  afterResponse("the mail of a new note", async () => {
    const [member] = await deps.db
      .select({ email: memberships.email })
      .from(memberships)
      .where(eq(memberships.id, memberId));
    if (!member) return;
    await deps.mail.send({
      to: member.email,
      ...renderNoteMail({ appUrl: deps.settings.appUrl, from }),
    });
  });
}

/** The thread with the Secret Santa as the person reads it: no Santa, and their own guesses. */
function santaThreadNotes(rows: readonly NoteRow[]): SantaThreadNote[] {
  let clues = 0;
  return rows.map((row) => {
    if (row.kind === "clue") clues += 1;
    return {
      id: row.id,
      mine: !row.fromSanta,
      text: row.body,
      sentAt: row.createdAt.toISOString(),
      unread: row.fromSanta && row.readAt === null,
      clue: row.kind === "clue" ? { number: clues, guess: row.guessMemberId } : null,
    };
  });
}

/** The thread with the person as the Santa reads it: whether the person guessed, never whom. */
function personThreadNotes(rows: readonly NoteRow[]): PersonThreadNote[] {
  let clues = 0;
  return rows.map((row) => {
    if (row.kind === "clue") clues += 1;
    return {
      id: row.id,
      mine: row.fromSanta,
      text: row.body,
      sentAt: row.createdAt.toISOString(),
      unread: !row.fromSanta && row.readAt === null,
      clue: row.kind === "clue" ? { number: clues, guessed: row.guessMemberId !== null } : null,
    };
  });
}
