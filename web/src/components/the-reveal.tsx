import type { RevealMember, RevealNote, RevealThread } from "@secret-santa/shared";
import { cn } from "cn";
import { Check, type LucideIcon, Mail, Sparkles, X } from "lucide-react";
import { type ReactNode, useRef } from "react";
import { Avatar } from "@/components/avatar";
import { avatarColorOf, GuessChip, NoteList, SwitchItem } from "@/components/elf-mail";
import { GiftBox, type GiftBoxState } from "@/components/gift-box";
import { PanelHead } from "@/components/organize-shared";
import { StateBlock } from "@/components/state-block";
import { Card, CardContent } from "@/components/ui/card";
import type { ThreadKey } from "@/lib/elf-mail-queries";
import { formatPartyShort } from "@/lib/format";
import { useFitName } from "@/lib/motion";

/*
 * The Reveal (ticket 14, variant A of the v2.1 mocks): after the end of the exchange, each person
 * sees who their Secret Santa was, the clues with their guesses judged, and both Elf Mail threads
 * with names. The page waits behind one tap, so a name never shows to a room by accident.
 */

const BOX_SCALE = "[--gs:.7] lg:[--gs:.86]";

/**
 * The shut box with the question "Who was your Secret Santa?". As the gate of The Reveal
 * (`gate`) it stands in the middle, and `action` opens the page. On Today it is the card that
 * leads there, with `label` over the question.
 *
 * @example
 * <RevealGate gate action={<Button onClick={open}>Open</Button>} />
 */
export function RevealGate({
  gate = false,
  label,
  action,
}: {
  gate?: boolean;
  label?: string;
  action: ReactNode;
}) {
  return (
    <section className={cn("hero", gate && "is-gate")} aria-label="The Reveal">
      <div className="hero-art">
        <GiftBox state="shut" name="" color="amber" character={null} scaleClass={BOX_SCALE} />
      </div>
      <div className="hero-text">
        {label && <p className="hero-label">{label}</p>}
        <h2 className="hero-title">Who was your Secret Santa?</h2>
      </div>
      <div className="hero-foot">{action}</div>
    </section>
  );
}

/**
 * The switch between the two threads at The Reveal: the Secret Santa and the person, both by name.
 *
 * @example
 * <RevealSwitch active="santa" onChange={setThread} santa={reveal.santa.member} person={reveal.person.member} />
 */
export function RevealSwitch({
  active,
  onChange,
  santa,
  person,
}: {
  active: ThreadKey;
  onChange: (thread: ThreadKey) => void;
  santa: RevealMember;
  person: RevealMember;
}) {
  const item = (key: ThreadKey, member: RevealMember, caption: string) => (
    <SwitchItem
      checked={active === key}
      onClick={() => onChange(key)}
      avatar={
        <Avatar
          name={member.displayName}
          color={avatarColorOf(member.avatarColor)}
          character={member.avatarCharacter}
          className="size-[30px]"
        />
      }
      name={member.displayName}
      caption={caption}
      unread={0}
    />
  );
  return (
    <div
      role="radiogroup"
      aria-label="Thread"
      className="grid flex-none grid-cols-2 gap-0.5 rounded-xl bg-panel p-1 shadow-[inset_0_0_0_1px_var(--color-line)]"
    >
      {item("santa", santa, "Your Secret Santa")}
      {item("person", person, "Your person")}
    </div>
  );
}

/**
 * The night card of one thread: the open box with the member, who they were, and the counts of
 * clues and notes. `asSanta` says that the reader was the Santa of the thread.
 */
export function RevealHero({
  thread,
  asSanta,
  boxState,
}: {
  thread: RevealThread;
  asSanta: boolean;
  boxState: GiftBoxState;
}) {
  const { member } = thread;
  const nameRef = useRef<HTMLHeadingElement>(null);
  useFitName(nameRef, member.displayName, 30);
  const clues = thread.notes.filter((note) => note.clue !== null).length;
  const notes = thread.notes.length - clues;
  return (
    <section className="hero" aria-label={asSanta ? "Your person" : "Your Secret Santa"}>
      <div className="hero-art">
        <GiftBox
          state={boxState}
          name={member.displayName}
          color={member.avatarColor}
          character={member.avatarCharacter}
          scaleClass={BOX_SCALE}
        />
      </div>
      <div className="hero-text">
        <p className="hero-label">
          {asSanta ? "You were the Secret Santa for" : "Your Secret Santa was"}
        </p>
        <h2 ref={nameRef} className="name max-w-full whitespace-nowrap">
          {member.displayName}
        </h2>
        {(clues > 0 || notes > 0) && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {clues > 0 && <GlassChip icon={Sparkles} text={countOf(clues, "clue")} />}
            {notes > 0 && <GlassChip icon={Mail} text={countOf(notes, "note")} />}
          </div>
        )}
      </div>
    </section>
  );
}

function GlassChip({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/10 px-2.5 text-xs font-medium whitespace-nowrap text-scene-ink-2 shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.18)]">
      <Icon className="size-3.5" aria-hidden="true" />
      {text}
    </span>
  );
}

/**
 * The clues of one thread with the guess for each, judged, and the count of right guesses.
 * `title` names whose clues and guesses they are.
 */
export function RevealTrail({ title, notes }: { title: string; notes: readonly RevealNote[] }) {
  const clues = notes.flatMap((note) => (note.clue ? [{ ...note, clue: note.clue }] : []));
  const right = clues.filter((note) => note.clue.guess?.right === true).length;
  return (
    <Card>
      <CardContent>
        <PanelHead title={title} pill={`${right} of ${clues.length} right`} />
        <div className="flex flex-col">
          {clues.map((note) => {
            const guess = note.clue.guess;
            return (
              <div key={note.id} className="elf-trail-row">
                <span className="elf-trail-no">{note.clue.number}</span>
                <p className="min-w-0 text-base text-ink">{note.text}</p>
                <p className="elf-trail-guess flex min-w-0 items-center gap-2 text-sm font-semibold whitespace-nowrap text-ink">
                  {guess === null ? (
                    <span className="font-normal text-ink-2">No guess</span>
                  ) : (
                    <>
                      {guess.member ? (
                        <>
                          <Avatar
                            name={guess.member.displayName}
                            color={avatarColorOf(guess.member.avatarColor)}
                            character={guess.member.avatarCharacter}
                            className="size-6 flex-none text-xs"
                          />
                          <span className="min-w-0 truncate">{guess.member.displayName}</span>
                        </>
                      ) : (
                        <span className="font-normal text-ink-2">Someone who left</span>
                      )}
                      <Verdict right={guess.right} />
                    </>
                  )}
                </p>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

/** Right or wrong: the judgement of one guess at The Reveal. */
function Verdict({ right }: { right: boolean }) {
  const Icon = right ? Check : X;
  return (
    <span className={cn("verdict", right && "is-right")}>
      <Icon className="size-3" aria-hidden="true" />
      {right ? "Right" : "Wrong"}
    </span>
  );
}

/**
 * One whole thread at The Reveal, closed: the member by name, and every note with the guesses
 * judged. `guessLabel` starts the guess on a clue ("Your guess", "Mom guessed").
 */
export function RevealThreadCard({
  thread,
  guessLabel,
  endedAt,
}: {
  thread: RevealThread;
  guessLabel: string;
  endedAt: string | null;
}) {
  const { member } = thread;
  const color = avatarColorOf(member.avatarColor);
  const title = `Elf Mail with ${member.displayName}`;
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col overflow-hidden rounded-xl bg-card shadow-card"
    >
      <header className="flex min-h-[3.625rem] flex-none items-center gap-2.5 border-b border-line px-4 py-2.5 max-lg:px-3.5">
        <Avatar
          name={member.displayName}
          color={color}
          character={member.avatarCharacter}
          className="size-[30px]"
        />
        <div className="flex min-w-0 flex-col leading-tight">
          <h2 className="truncate text-base font-semibold text-ink">{title}</h2>
          <p className="text-xs text-ink-2">
            {endedAt ? `Closed on ${formatPartyShort(endedAt)}` : "Closed"}
          </p>
        </div>
      </header>
      <NoteList
        notes={thread.notes}
        other={
          <Avatar name={member.displayName} color={color} character={member.avatarCharacter} />
        }
        newFrom={null}
        className="is-static py-3 max-lg:px-3"
        clueFoot={(note) => {
          const guess = note.clue?.guess;
          if (!guess) return <span>No guess</span>;
          return (
            <>
              {guess.member ? (
                <GuessChip
                  label={guessLabel}
                  member={{
                    displayName: guess.member.displayName,
                    avatarColor: avatarColorOf(guess.member.avatarColor),
                    avatarCharacter: guess.member.avatarCharacter,
                  }}
                />
              ) : (
                <span className="elf-guess is-plain">{guessLabel}: someone who left</span>
              )}
              <Verdict right={guess.right} />
            </>
          );
        }}
      />
    </section>
  );
}

/** The card of a thread without a note: who kept quiet. */
export function RevealQuiet({ who }: { who: string }) {
  return (
    <Card>
      <CardContent>
        <StateBlock
          icon={Mail}
          title="No clues and no notes"
          text={`${who} kept quiet all December.`}
        />
      </CardContent>
    </Card>
  );
}

/** "1 clue", "3 notes". */
function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
