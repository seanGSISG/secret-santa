import type {
  ElfMail,
  ExchangeDetail,
  PersonThread,
  SantaThread,
  SantaThreadNote,
} from "@secret-santa/shared";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { CloudOff, EyeOff, Gift, House, Lock, Mail, RefreshCw, Search } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Avatar } from "@/components/avatar";
import {
  avatarColorOf,
  CluesPanel,
  Composer,
  GuessChip,
  type MailMember,
  NoteList,
  type PendingNote,
  PersonIdeasPanel,
  SantaAvatar,
  ThreadSwitch,
} from "@/components/elf-mail";
import { type GuessCandidate, GuessDialog } from "@/components/elf-mail-guess";
import { PageHeader } from "@/components/page-header";
import { StateBlock } from "@/components/state-block";
import { HintsPanel, MyWishlistPanel } from "@/components/today-panels";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { NoExchangeState } from "@/components/wishlist-shared";
import { messagesOf, t } from "@/i18n";
import { ApiError } from "@/lib/api";
import {
  type ThreadKey,
  useElfMail,
  useGuess,
  useMarkRead,
  useSeenRestart,
  useSendToPerson,
  useSendToSanta,
} from "@/lib/elf-mail-queries";
import { useExchangeDetail, useExchanges, useMyIdeas } from "@/lib/queries";
import { usePersonIdeas } from "@/lib/wishlist-queries";

type MailSearch = { thread?: ThreadKey };

/**
 * `/mail`: Elf Mail (ticket 12, variant A of the v2.1 mocks). The switch on top picks the
 * thread with the Secret Santa or the one with the person; `?thread=` opens one of them (the
 * mails link there). The threads poll every 10 seconds while the tab is visible.
 */
export const Route = createFileRoute("/_app/mail")({
  validateSearch: (input: Record<string, unknown>): MailSearch =>
    input.thread === "santa" || input.thread === "person" ? { thread: input.thread } : {},
  component: ElfMailPage,
});

/** How often the screen reads the threads again while it is visible. */
const POLL_MS = 10_000;

function ElfMailPage() {
  const exchanges = useExchanges();
  const current = exchanges.data?.exchanges[0];
  const drawn = current !== undefined && current.status !== "setup";
  const mail = useElfMail(drawn ? current.id : undefined, POLL_MS);
  // 409: the draw is not there yet, or this person joined after it.
  const beforeDraw = mail.error instanceof ApiError && mail.error.status === 409;

  // A failed read again (a poll) keeps the screen with its draft; only a first read that
  // failed shows the error.
  if ((exchanges.isError && !exchanges.data) || (mail.isError && !mail.data && !beforeDraw)) {
    return (
      <Centered>
        <StateBlock
          page
          icon={CloudOff}
          title={t.mailPage.loadFailed}
          text={t.root.loadFailedText}
          actions={
            <Button
              type="button"
              onClick={() => {
                if (exchanges.isError) void exchanges.refetch();
                if (mail.isError) void mail.refetch();
              }}
            >
              <RefreshCw data-icon="inline-start" aria-hidden="true" />
              {t.common.tryAgain}
            </Button>
          }
        />
      </Centered>
    );
  }
  if (exchanges.isPending || (drawn && mail.isPending)) return <ElfMailSkeleton />;
  if (!current) {
    return (
      <>
        <PageHeader title={t.shell.elfMail} />
        <NoExchangeState invitations={exchanges.data.invitations} />
      </>
    );
  }
  if (!mail.data || beforeDraw) {
    return (
      <Centered>
        <StateBlock
          page
          icon={Mail}
          title={t.mailPage.opensAfterDraw}
          text={t.mailPage.opensAfterDrawText}
        />
      </Centered>
    );
  }
  return <ElfMailLoaded exchangeId={current.id} mail={mail.data} />;
}

/** A page with the header and one state block in the middle. */
function Centered({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title={t.shell.elfMail} />
      <div className="grid min-h-[20rem] flex-1 place-items-center lg:min-h-[30rem]">
        {children}
      </div>
    </>
  );
}

function ElfMailLoaded({ exchangeId, mail }: { exchangeId: string; mail: ElfMail }) {
  const search = Route.useSearch();
  const navigate = useNavigate();
  // Without `?thread=`, the thread with new notes opens; the choice holds while new notes come.
  const [fallback] = useState<ThreadKey>(() =>
    mail.person.unread > 0 && mail.santa.unread === 0 ? "person" : "santa",
  );
  const thread = search.thread ?? fallback;
  const setThread = (next: ThreadKey) => {
    void navigate({ to: "/mail", search: { thread: next }, replace: true });
  };

  const detail = useExchangeDetail(exchangeId);
  const members = membersOf(detail.data);
  const person: MailMember = {
    displayName: mail.person.person.displayName,
    avatarColor: avatarColorOf(mail.person.person.avatarColor),
    avatarCharacter: mail.person.person.avatarCharacter,
  };
  const shown = thread === "santa" || mail.person.revealed ? thread : null;
  const shownThread = shown === "santa" ? mail.santa : shown === "person" ? mail.person : null;
  const newestUnread =
    shownThread && shownThread.unread > 0 ? (shownThread.notes.at(-1)?.id ?? null) : null;
  useMarkReadWhenSeen(exchangeId, shown, newestUnread);
  const restarted = useRestartNotice(exchangeId, mail.restarted);

  return (
    <div className="elf-page flex min-h-0 flex-1 flex-col">
      <PageHeader title={t.shell.elfMail} />
      <div className="grid min-h-0 flex-1 items-stretch gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]">
        <div className="flex min-h-0 flex-col gap-3.5">
          {restarted && (
            <p
              role="status"
              className="flex flex-none items-center gap-2 rounded-xl bg-panel px-3 py-2 text-sm text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line)]"
            >
              <RefreshCw className="size-3.5 flex-none text-primary" aria-hidden="true" />
              {t.mailPage.startedFresh}
            </p>
          )}
          <ThreadSwitch
            active={thread}
            onChange={setThread}
            person={person}
            revealed={mail.person.revealed}
            unread={{ santa: mail.santa.unread, person: mail.person.unread }}
          />
          {thread === "santa" ? (
            <SantaThreadView
              // A new Santa brings a new thread: the view starts again, without the old draft.
              key={`santa-${mail.santa.notes[0]?.id ?? "empty"}`}
              exchangeId={exchangeId}
              thread={mail.santa}
              open={mail.open}
              members={members}
              candidates={candidatesOf(detail.data)}
            />
          ) : mail.person.revealed ? (
            <PersonThreadView
              key={`person-${mail.person.person.memberId}`}
              exchangeId={exchangeId}
              thread={mail.person}
              person={person}
              open={mail.open}
            />
          ) : (
            <ThreadPanel label={t.hero.yourPerson}>
              <div className="grid flex-1 place-items-center">
                <StateBlock
                  icon={Gift}
                  title={t.mailPage.openBoxFirst}
                  text={t.mailPage.openBoxFirstText}
                  actions={
                    <Button render={<Link to="/" />} nativeButton={false}>
                      <House data-icon="inline-start" aria-hidden="true" />
                      {t.notFound.goToday}
                    </Button>
                  }
                />
              </div>
            </ThreadPanel>
          )}
        </div>
        <aside className="hidden min-h-0 flex-col gap-4 overflow-y-auto lg:flex">
          {shown === "person" ? (
            <PersonRail
              exchangeId={exchangeId}
              memberId={mail.person.person.memberId}
              name={person.displayName}
            />
          ) : (
            <>
              {shown === "santa" && <SantaClues thread={mail.santa} members={members} />}
              <MyWishlist exchangeId={exchangeId} canAdd={mail.open} />
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

/**
 * The card around one thread on a desktop. On a phone the thread has no card and reaches over the
 * bottom padding of the page, so its composer sits right on the tabs and nothing cuts it.
 */
function ThreadPanel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section
      aria-label={label}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-card shadow-card max-lg:-mx-3.5 max-lg:-mb-4 max-lg:rounded-none max-lg:bg-transparent max-lg:px-3.5 max-lg:shadow-none"
    >
      {children}
    </section>
  );
}

/** The thread with the Secret Santa: the person reads, answers after the first note, and guesses. */
function SantaThreadView({
  exchangeId,
  thread,
  open,
  members,
  candidates,
}: {
  exchangeId: string;
  thread: SantaThread;
  open: boolean;
  members: ReadonlyMap<string, MailMember>;
  candidates: readonly GuessCandidate[];
}) {
  const newFrom = useNewFrom(thread.notes);
  const sendToSanta = useSendToSanta(exchangeId);
  const notes = usePendingNotes((note) =>
    sendToSanta.mutateAsync({ text: note.text, replyTo: note.to }),
  );
  // An answer goes to the last note of the Santa on the screen: if the Santa changed since, the
  // API refuses it, so it never reaches the new Santa.
  const replyTo = thread.notes.findLast((note) => !note.mine)?.id ?? "";
  const [text, setText] = useState("");
  const guess = useGuess(exchangeId);
  const [guessFor, setGuessFor] = useState<{ id: string; number: number } | null>(null);

  const clueFoot = (note: SantaThreadNote) => {
    if (!note.clue) return null;
    const guessed = note.clue.guess;
    if (guessed !== null) {
      return (
        <>
          <GuessChip label={t.theReveal.yourGuess} member={members.get(guessed)} />
          <span>{t.mailPage.opensAtReveal}</span>
        </>
      );
    }
    if (!open) return null;
    const clue = { id: note.id, number: note.clue.number };
    return (
      <>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="bg-white/8 text-scene-ink shadow-[inset_0_0_0_1px_rgb(255_255_255_/_22%)] hover:bg-white/14 hover:text-scene-ink"
          disabled={candidates.length === 0}
          onClick={() => {
            guess.reset();
            setGuessFor(clue);
          }}
        >
          <Search data-icon="inline-start" aria-hidden="true" />
          {t.mailPage.guessWho}
        </Button>
        <span>{t.mailPage.oneGuessEach}</span>
      </>
    );
  };

  const empty = thread.notes.length === 0 && notes.pending.length === 0;
  return (
    <ThreadPanel label={t.theReveal.yourSanta}>
      {empty ? (
        <div className="grid flex-1 place-items-center">
          <StateBlock icon={Mail} title={t.mailPage.noNotes} text={t.mailPage.noNotesText} />
        </div>
      ) : (
        <NoteList
          notes={thread.notes}
          other={<SantaAvatar />}
          newFrom={newFrom}
          top={
            <p className="elf-sys">
              <Lock className="size-3" aria-hidden="true" />
              {t.mailPage.nameHidden}
            </p>
          }
          clueFoot={clueFoot}
          pending={notes.pending}
          onRetry={notes.retry}
        />
      )}
      {open && thread.notes.length > 0 && (
        <Composer
          text={text}
          onText={setText}
          onSend={(text, kind) => notes.send(text, kind, replyTo)}
          placeholder={t.mailPage.answerSanta}
        />
      )}
      {!open && <ClosedLine />}
      <GuessDialog
        clue={guessFor}
        candidates={candidates}
        saving={guess.isPending}
        error={guess.error ? guess.error.message : null}
        onClose={() => setGuessFor(null)}
        onSave={(memberId) => {
          if (!guessFor) return;
          guess.mutate({ clueId: guessFor.id, memberId }, { onSuccess: () => setGuessFor(null) });
        }}
      />
    </ThreadPanel>
  );
}

/** The thread with the person: the Santa asks, answers, and sends numbered clues. */
function PersonThreadView({
  exchangeId,
  thread,
  person,
  open,
}: {
  exchangeId: string;
  thread: PersonThread;
  person: MailMember;
  open: boolean;
}) {
  const newFrom = useNewFrom(thread.notes);
  const sendToPerson = useSendToPerson(exchangeId);
  const personMemberId = thread.person.memberId;
  const notes = usePendingNotes((note) =>
    sendToPerson.mutateAsync({ personMemberId: note.to, kind: note.kind, text: note.text }),
  );
  const [text, setText] = useState("");
  const name = person.displayName;
  const clues = thread.notes.filter((note) => note.clue !== null).length;
  const empty = thread.notes.length === 0 && notes.pending.length === 0;

  return (
    <ThreadPanel label={name}>
      {empty ? (
        <div className="grid flex-1 place-items-center">
          <div className="flex flex-col items-center pb-6">
            <StateBlock icon={Mail} title={t.mailPage.ask(name)} text={t.mailPage.seesFrom(name)} />
            {open && (
              <div className="-mt-6 flex flex-wrap justify-center gap-2 px-4">
                {t.mailPage.starters.map((label, index) => (
                  <Button
                    key={label}
                    type="button"
                    variant="secondary"
                    // The note itself is in the person's language: one in the language of the
                    // Santa could tell the person who their Santa is.
                    onClick={() =>
                      setText(messagesOf(thread.person.locale).mailPage.starters[index] ?? label)
                    }
                  >
                    {label}
                  </Button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <NoteList
          notes={thread.notes}
          other={
            <Avatar name={name} color={person.avatarColor} character={person.avatarCharacter} />
          }
          newFrom={newFrom}
          top={
            <p className="elf-sys">
              <EyeOff className="size-3" aria-hidden="true" />
              {t.mailPage.seesYouAs(name)}
            </p>
          }
          clueFoot={(note) =>
            note.clue?.guessed ? (
              <>
                <GuessChip label={t.mailPage.madeGuess(name)} />
                <span>{t.mailPage.seeAtReveal}</span>
              </>
            ) : (
              <span>{t.elfMail.noGuessYet}</span>
            )
          }
          pending={notes.pending}
          onRetry={notes.retry}
        />
      )}
      {open ? (
        <Composer
          text={text}
          onText={setText}
          onSend={(text, kind) => notes.send(text, kind, personMemberId)}
          placeholder={t.mailPage.writeTo(name)}
          clue={{ next: clues + 1, placeholder: t.mailPage.factAboutYou }}
        />
      ) : (
        <ClosedLine />
      )}
    </ThreadPanel>
  );
}

/** The line under a thread after the end: Elf Mail is closed, and The Reveal is open. */
function ClosedLine() {
  return (
    <p className="flex-none border-t border-line p-3 text-center text-sm text-ink-2">
      {t.mailPage.closed}{" "}
      <Link to="/reveal" className="font-semibold text-primary underline-offset-2 hover:underline">
        {t.today.seeReveal}
      </Link>
    </p>
  );
}

/** The rail of the thread with the Secret Santa: the clues and the guesses. */
function SantaClues({
  thread,
  members,
}: {
  thread: SantaThread;
  members: ReadonlyMap<string, MailMember>;
}) {
  const clues = thread.notes.flatMap((note) =>
    note.clue
      ? [
          {
            id: note.id,
            number: note.clue.number,
            text: note.text,
            guess: note.clue.guess === null ? null : (members.get(note.clue.guess) ?? null),
          },
        ]
      : [],
  );
  return clues.length > 0 ? <CluesPanel clues={clues} /> : null;
}

/** The own wishlist on the rail; `canAdd` is false after the end of the exchange. */
function MyWishlist({ exchangeId, canAdd }: { exchangeId: string; canAdd: boolean }) {
  const mine = useMyIdeas(exchangeId);
  if (!mine.data) return null;
  return (
    <MyWishlistPanel ideas={mine.data.ideas} boughtCount={mine.data.boughtCount} canAdd={canAdd} />
  );
}

/** The rail of the thread with the person: their hints and their ideas. */
function PersonRail({
  exchangeId,
  memberId,
  name,
}: {
  exchangeId: string;
  memberId: string;
  name: string;
}) {
  const ideas = usePersonIdeas(exchangeId);
  // Only the ideas of the person on the screen: after a change, one read can come first.
  if (ideas.data?.person.memberId !== memberId) return null;
  const { person } = ideas.data;
  return (
    <>
      <HintsPanel title={t.today.hintsOf(name)} hints={person.hints} pleaseNo={person.pleaseNo} />
      <PersonIdeasPanel name={name} ideas={ideas.data.ideas} />
    </>
  );
}

function ElfMailSkeleton() {
  return (
    <div
      className="elf-page flex min-h-0 flex-1 flex-col"
      role="status"
      aria-label={t.mailPage.loading}
    >
      <span className="sr-only">{t.panels.loading}</span>
      <PageHeader title={t.shell.elfMail} />
      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]">
        <div className="flex min-h-0 flex-col gap-3.5">
          <Skeleton className="h-14 rounded-xl" />
          <div className="flex flex-1 flex-col justify-end gap-2.5 py-4">
            <Skeleton className="h-10 w-[46%] rounded-2xl" />
            <Skeleton className="h-10 w-[38%] self-end rounded-2xl" />
            <Skeleton className="h-26 w-[62%] rounded-2xl" />
            <Skeleton className="h-10 w-[52%] rounded-2xl" />
          </div>
        </div>
        <div className="hidden flex-col gap-4 lg:flex">
          <Skeleton className="h-32 rounded-xl" />
          <Skeleton className="h-44 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

/** Each member of the exchange by id, with a name and an avatar, for the guesses. */
function membersOf(detail: ExchangeDetail | undefined): ReadonlyMap<string, MailMember> {
  return new Map(
    (detail?.members ?? []).map((member) => [
      member.id,
      {
        displayName: member.displayName ?? t.common.aMember,
        avatarColor: avatarColorOf(member.avatarColor),
        avatarCharacter: member.avatarCharacter ?? null,
      },
    ]),
  );
}

/** The people that the person may guess: every accepted member but themselves. */
function candidatesOf(detail: ExchangeDetail | undefined): GuessCandidate[] {
  if (!detail) return [];
  return detail.members
    .filter((member) => member.accepted && member.id !== detail.you.memberId)
    .map((member) => ({
      memberId: member.id,
      displayName: member.displayName ?? t.common.aMember,
      avatarColor: avatarColorOf(member.avatarColor),
      avatarCharacter: member.avatarCharacter ?? null,
    }));
}

/**
 * The note where the line "New" goes: the first unread note when the thread opens, or the
 * first that comes while it is open. It stays put after the notes are marked read.
 */
function useNewFrom(notes: readonly { id: string; unread: boolean }[]): string | null {
  const firstUnread = notes.find((note) => note.unread)?.id ?? null;
  const [newFrom, setNewFrom] = useState(firstUnread);
  if (newFrom === null && firstUnread !== null) setNewFrom(firstUnread);
  return newFrom;
}

/**
 * The notes of this screen that are on their way or failed. `send` shows a note at once and
 * removes it when the API saved it (the cache then holds it); a refused note stays with the
 * reason and `retry`. Each note keeps the thread it was written for (`to`), so a retry after
 * the pair changed is refused by the API instead of reaching somebody else.
 */
function usePendingNotes(save: (note: PendingNote) => Promise<unknown>) {
  const [pending, setPending] = useState<PendingNote[]>([]);
  const counter = useRef(0);
  const run = async (note: PendingNote) => {
    setPending((list) => [
      ...list.filter((one) => one.key !== note.key),
      { ...note, failed: null },
    ]);
    try {
      await save(note);
      setPending((list) => list.filter((one) => one.key !== note.key));
    } catch (error) {
      const failed =
        error instanceof ApiError && error.status < 500 ? error.message : t.mailPage.notSent;
      setPending((list) => list.map((one) => (one.key === note.key ? { ...one, failed } : one)));
    }
  };
  return {
    pending,
    send: (text: string, kind: "note" | "clue", to: string) => {
      counter.current += 1;
      void run({ key: `pending-${counter.current}`, text, kind, to, failed: null });
    },
    retry: (key: string) => {
      const note = pending.find((one) => one.key === key);
      if (note) void run(note);
    },
  };
}

/** True while the tab is visible. */
function useDocumentVisible(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      document.addEventListener("visibilitychange", onChange);
      return () => document.removeEventListener("visibilitychange", onChange);
    },
    () => document.visibilityState === "visible",
  );
}

/**
 * Marks the notes of the other side in the shown thread as read while the tab is visible, up
 * to `upTo`, the newest note on the screen (null when nothing there is unread). It tries once
 * for each newest note, so a failed request does not repeat in a loop.
 */
function useMarkReadWhenSeen(exchangeId: string, thread: ThreadKey | null, upTo: string | null) {
  const { mutate } = useMarkRead(exchangeId);
  const visible = useDocumentVisible();
  const tried = useRef("");
  useEffect(() => {
    const attempt = `${thread}:${upTo}`;
    if (thread === null || upTo === null || !visible || tried.current === attempt) return;
    tried.current = attempt;
    mutate({ thread, upTo });
  }, [thread, upTo, visible, mutate]);
}

/**
 * Whether the screen says that Elf Mail started fresh: from the first answer that says so to
 * the end of the visit. It records that the person saw the notice, so the next visit is quiet.
 */
function useRestartNotice(exchangeId: string, restarted: boolean): boolean {
  const [notice, setNotice] = useState(restarted);
  if (restarted && !notice) setNotice(true);
  const { mutate } = useSeenRestart(exchangeId);
  useEffect(() => {
    if (restarted) mutate();
  }, [restarted, mutate]);
  return notice;
}
