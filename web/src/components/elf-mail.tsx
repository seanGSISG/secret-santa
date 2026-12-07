import type { CharacterAvatar, Idea } from "@secret-santa/shared";
import { cn } from "cn";
import { Check, CircleAlert, Gift, Send, Sparkles } from "lucide-react";
import { type FormEvent, Fragment, type ReactNode, useState } from "react";
import { Avatar, type AvatarColor, isAvatarColor } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import type { ThreadKey } from "@/lib/elf-mail-queries";
import { formatNoteDay } from "@/lib/format";

/** A member as Elf Mail shows them: a name, an avatar colour, and a character avatar or none. */
export type MailMember = {
  displayName: string;
  avatarColor: AvatarColor;
  avatarCharacter: CharacterAvatar | null;
};

/** The colour of an avatar from the API, with the default of a person without a profile. */
export const avatarColorOf = (value: string | null | undefined): AvatarColor =>
  value && isAvatarColor(value) ? value : "amber";

/**
 * The avatar of "Your Secret Santa": a question mark with no hue and no initial, so it
 * identifies no one.
 */
export function SantaAvatar({ className }: { className?: string }) {
  return (
    <span className={cn("avatar elf-santa", className)} aria-hidden="true">
      ?
    </span>
  );
}

/** The gold count of unread notes, on the nav item, the tab, and the thread switch. */
export function UnreadBadge({ count, className }: { count: number; className?: string }) {
  if (count === 0) return null;
  return (
    <span
      className={cn(
        "inline-grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-xs font-bold text-on-primary tabular-nums",
        className,
      )}
    >
      {count}
      <span className="sr-only"> {t.elfMail.newSr}</span>
    </span>
  );
}

/**
 * The switch between the two threads of a person: "Your Secret Santa" and their person, each
 * with its count of unread notes. Before the Santa opens the box, the person has no name.
 *
 * @example
 * <ThreadSwitch active="santa" onChange={setThread} person={mom} revealed unread={{ santa: 1, person: 0 }} />
 */
export function ThreadSwitch({
  active,
  onChange,
  person,
  revealed,
  unread,
}: {
  active: ThreadKey;
  onChange: (thread: ThreadKey) => void;
  person: MailMember;
  revealed: boolean;
  unread: Record<ThreadKey, number>;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={t.theReveal.thread}
      className="grid flex-none grid-cols-2 gap-0.5 rounded-xl bg-panel p-1 shadow-[inset_0_0_0_1px_var(--color-line)]"
    >
      <SwitchItem
        checked={active === "santa"}
        onClick={() => onChange("santa")}
        avatar={<SantaAvatar className="size-[30px]" />}
        name={t.theReveal.yourSanta}
        caption={t.elfMail.buysForYou}
        unread={unread.santa}
      />
      <SwitchItem
        checked={active === "person"}
        onClick={() => onChange("person")}
        avatar={
          revealed ? (
            <Avatar
              name={person.displayName}
              color={person.avatarColor}
              character={person.avatarCharacter}
              className="size-[30px]"
            />
          ) : (
            <span
              className="avatar size-[30px] bg-surface text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
              aria-hidden="true"
            >
              <Gift className="size-3.5" />
            </span>
          )
        }
        name={revealed ? person.displayName : t.hero.yourPerson}
        caption={revealed ? t.hero.yourPerson : t.elfMail.boxNotOpened}
        unread={revealed ? unread.person : 0}
      />
    </div>
  );
}

/** One item of a thread switch: an avatar, a name, a caption, and the unread count. */
export function SwitchItem({
  checked,
  onClick,
  avatar,
  name,
  caption,
  unread,
}: {
  checked: boolean;
  onClick: () => void;
  avatar: ReactNode;
  name: string;
  caption: string;
  unread: number;
}) {
  return (
    <Choice
      group="elf-thread"
      checked={checked}
      onChange={onClick}
      className="flex min-h-12 min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-surface has-checked:bg-surface-2 has-checked:shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
    >
      {avatar}
      <span className="flex min-w-0 flex-1 flex-col leading-tight">
        <span className="truncate text-sm font-semibold text-ink">{name}</span>
        <span className="truncate text-xs text-ink-2">{caption}</span>
      </span>
      <UnreadBadge count={unread} />
    </Choice>
  );
}

/**
 * One choice of a radio group, drawn as a tile: a radio input that only a screen reader sees,
 * in a label that carries the look. `group` is the name of the group.
 *
 * @example
 * <Choice group="kind" checked={kind === "note"} onChange={() => setKind("note")}>Note</Choice>
 */
export function Choice({
  group,
  checked,
  onChange,
  className,
  children,
}: {
  group: string;
  checked: boolean;
  onChange: () => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <label
      className={cn(
        "cursor-pointer select-none has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring",
        className,
      )}
    >
      <input type="radio" name={group} className="sr-only" checked={checked} onChange={onChange} />
      {children}
    </label>
  );
}

/** The two kinds of note that a Santa sends. */
const NOTE_KINDS: readonly ("note" | "clue")[] = ["note", "clue"];

/** The fields of a note that the list draws, on both threads. */
type ListNote = {
  id: string;
  mine: boolean;
  text: string;
  sentAt: string;
  clue: { number: number } | null;
};

/** A note of this screen that is on its way, or that the API refused (`failed` says why). */
export type PendingNote = {
  /** The thread the note was written for: the person's member id, or the Santa's note it answers. */
  to: string;
  key: string;
  text: string;
  kind: "note" | "clue";
  failed: string | null;
};

/**
 * The notes of one thread, oldest first: a line on top (`top`), a line for each day, the line
 * "New" before `newFrom`, then the notes that are on their way (`pending`). A note of the other
 * side shows the avatar `other`; a clue shows its number and `clueFoot`. `className` changes the
 * list, for example `is-static` for a list that does not scroll (The Reveal).
 *
 * @example
 * <NoteList notes={thread.notes} other={<SantaAvatar />} newFrom={id} top={line} clueFoot={foot} pending={[]} onRetry={retry} />
 */
export function NoteList<N extends ListNote>({
  notes,
  other,
  newFrom,
  top,
  clueFoot,
  pending = [],
  onRetry,
  className,
}: {
  notes: readonly N[];
  other: ReactNode;
  newFrom: string | null;
  top?: ReactNode;
  clueFoot: (note: N) => ReactNode;
  pending?: readonly PendingNote[];
  onRetry?: (key: string) => void;
  className?: string;
}) {
  const now = new Date();
  let lastDay = "";
  const dayLine = (iso: string) => {
    const day = formatNoteDay(iso, now);
    if (day === lastDay) return null;
    lastDay = day;
    return <p className="elf-day">{day}</p>;
  };
  const pendingDay = pending.length > 0 ? dayLine(now.toISOString()) : null;

  return (
    // Reversed, so the list opens at its last note and stays there when a note comes in.
    <div
      className={cn(
        "elf-msgs flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-4 py-4 max-lg:px-0",
        className,
      )}
    >
      <div className="flex flex-col gap-2">
        {top && <div className="flex flex-col gap-2 pt-6">{top}</div>}
        {notes.map((note) => (
          <Fragment key={note.id}>
            {dayLine(note.sentAt)}
            {note.id === newFrom && <p className="elf-new">{t.elfMail.new}</p>}
            <div className={cn("elf-msg", note.mine && "is-me", note.clue && "has-clue")}>
              {!note.mine && other}
              {note.clue ? (
                <ClueCard number={note.clue.number} text={note.text} foot={clueFoot(note)} />
              ) : (
                <p className="elf-bubble">{note.text}</p>
              )}
            </div>
          </Fragment>
        ))}
        {pendingDay}
        {pending.map((note) => (
          <div
            key={note.key}
            className={cn(
              "elf-msg is-me",
              note.kind === "clue" && "has-clue",
              note.failed === null ? "is-pending" : "is-failed",
            )}
          >
            {note.kind === "clue" ? (
              <ClueCard number={null} text={note.text} foot={null} />
            ) : (
              <p className="elf-bubble">{note.text}</p>
            )}
            {note.failed !== null && (
              <p className="elf-meta">
                <CircleAlert className="size-3" aria-hidden="true" />
                {note.failed}
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="text-ink"
                  onClick={() => onRetry?.(note.key)}
                >
                  {t.common.tryAgain}
                </Button>
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The card of a clue: the night of the Winter Scene, its number, the text, and `foot`. */
function ClueCard({
  number,
  text,
  foot,
}: {
  number: number | null;
  text: string;
  foot: ReactNode;
}) {
  return (
    <div className="elf-clue">
      <p className="elf-clue-no">
        <Sparkles className="size-3.5" aria-hidden="true" />
        {number === null ? t.elfMail.clue : t.elfMail.clueNumber(number)}
      </p>
      <p className="elf-clue-text">{text}</p>
      {foot && <div className="elf-clue-foot">{foot}</div>}
    </div>
  );
}

/** The guess of a person on a clue: the avatar and the name of the member, or a plain label. */
export function GuessChip({ label, member }: { label: string; member?: MailMember }) {
  if (!member) {
    return (
      <span className="elf-guess is-plain">
        <Check className="size-3" aria-hidden="true" />
        {label}
      </span>
    );
  }
  return (
    <span className="elf-guess">
      <Avatar
        name={member.displayName}
        color={member.avatarColor}
        character={member.avatarCharacter}
        className="avatar-solid"
      />
      {t.elfMail.guessOf(label, member.displayName)}
    </span>
  );
}

/**
 * The composer under a thread: the field and the send button. The Santa also picks a note or
 * the next clue (`clueNumber`). The text lives in the parent, so a starter can fill it.
 *
 * @example
 * <Composer text={text} onText={setText} onSend={send} placeholder="Answer your Secret Santa" />
 */
export function Composer({
  text,
  onText,
  onSend,
  placeholder,
  clue,
}: {
  text: string;
  onText: (text: string) => void;
  onSend: (text: string, kind: "note" | "clue") => void;
  placeholder: string;
  clue?: { next: number; placeholder: string };
}) {
  const [kind, setKind] = useState<"note" | "clue">("note");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (trimmed === "") return;
    onSend(trimmed, kind);
    onText("");
    setKind("note");
  };
  const label = kind === "clue" && clue ? clue.placeholder : placeholder;

  return (
    <form
      onSubmit={submit}
      className="grid flex-none gap-2 border-t border-line p-3 max-lg:-mx-3.5 max-lg:border-t-0 max-lg:bg-panel max-lg:px-3.5 max-lg:py-2.5 max-lg:shadow-[0_-1px_0_var(--color-line)]"
    >
      {clue && (
        <div
          role="radiogroup"
          aria-label={t.elfMail.kind}
          className="flex gap-0.5 justify-self-start rounded-xl bg-panel p-1 shadow-[inset_0_0_0_1px_var(--color-line)]"
        >
          {NOTE_KINDS.map((one) => (
            <Choice
              key={one}
              group="elf-kind"
              checked={kind === one}
              onChange={() => setKind(one)}
              className="inline-flex min-h-[30px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-ink-2 hover:text-ink has-checked:bg-surface-2 has-checked:text-ink has-checked:shadow-[inset_0_0_0_1px_var(--color-line-strong)] max-lg:min-h-11 max-lg:px-4"
            >
              {one === "clue" && <Sparkles className="size-3.5" aria-hidden="true" />}
              {one === "note" ? t.elfMail.note : t.elfMail.clueNumber(clue.next)}
            </Choice>
          ))}
        </div>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
        <Input
          value={text}
          onChange={(event) => onText(event.target.value)}
          placeholder={label}
          aria-label={label}
          maxLength={500}
          autoComplete="off"
        />
        <Button
          type="submit"
          size="icon"
          aria-label={t.elfMail.send}
          className="size-10 max-lg:size-[46px]"
        >
          <Send aria-hidden="true" />
        </Button>
      </div>
    </form>
  );
}

/**
 * The clues of the Secret Santa on the rail, with the guess of the person for each.
 *
 * @example
 * <CluesPanel clues={[{ id, number: 1, text, guess: dad }]} />
 */
export function CluesPanel({
  clues,
}: {
  clues: readonly { id: string; number: number; text: string; guess: MailMember | null }[];
}) {
  return (
    <Card>
      <CardContent>
        <h2 className="mb-1 text-lg font-semibold tracking-[-0.005em] text-ink">
          {t.elfMail.clues}
        </h2>
        <div className="flex flex-col">
          {clues.map((clue) => (
            <div key={clue.id} className="elf-trail-row">
              <span className="elf-trail-no">{clue.number}</span>
              <p className="min-w-0 text-base text-ink">{clue.text}</p>
              <p className="flex items-center gap-2 text-sm font-semibold whitespace-nowrap text-ink">
                {clue.guess ? (
                  <>
                    <Avatar
                      name={clue.guess.displayName}
                      color={clue.guess.avatarColor}
                      character={clue.guess.avatarCharacter}
                      className="size-6 text-xs"
                    />
                    {clue.guess.displayName}
                  </>
                ) : (
                  <span className="font-normal text-ink-2">{t.elfMail.noGuessYet}</span>
                )}
              </p>
            </div>
          ))}
        </div>
        <p className="mt-2 text-sm text-ink-2">{t.elfMail.seeAtReveal}</p>
      </CardContent>
    </Card>
  );
}

/**
 * The ideas of the person on the rail of the Santa: the bought count and the compact rows,
 * without the link to add an idea.
 *
 * @example
 * <PersonIdeasPanel name="Mom" ideas={personIdeas.ideas} />
 */
export function PersonIdeasPanel({ name, ideas }: { name: string; ideas: readonly Idea[] }) {
  const bought = ideas.filter((idea) => idea.bought).length;
  return (
    <Card>
      <CardContent>
        <div className="mb-2.5 flex min-h-6 flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.005em] text-ink">
            {t.elfMail.ideasOf(name)}
          </h2>
          {ideas.length > 0 && (
            <span className="inline-flex h-[22px] items-center rounded-full bg-surface-3 px-2 text-xs font-semibold whitespace-nowrap text-ink-2 tabular-nums shadow-[inset_0_0_0_1px_var(--color-line-strong)]">
              {t.panels.boughtOf(bought, ideas.length)}
            </span>
          )}
        </div>
        {ideas.length === 0 ? (
          <p className="text-base text-ink-2">{t.elfMail.noIdeas}</p>
        ) : (
          <ul className="flex flex-col">
            {ideas.map((idea) => (
              <li key={idea.id} className="today-mini">
                <span className="today-mini-name">{idea.title}</span>
                {idea.note !== "" && <span className="today-mini-note">{idea.note}</span>}
                {idea.bought && (
                  <span className="today-mini-pill inline-flex h-[22px] items-center rounded-full bg-ok/14 px-2 text-xs font-semibold whitespace-nowrap text-ok">
                    {t.gift.bought}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
