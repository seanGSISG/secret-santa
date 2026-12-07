import type { TheReveal } from "@secret-santa/shared";
import { createFileRoute } from "@tanstack/react-router";
import { cn } from "cn";
import { CloudOff, Gift, RefreshCw, UserRound } from "lucide-react";
import { type ReactNode, useState } from "react";
import { NotFoundBlock } from "@/components/not-found";
import { PageHeader } from "@/components/page-header";
import { StateBlock } from "@/components/state-block";
import {
  RevealGate,
  RevealHero,
  RevealQuiet,
  RevealSwitch,
  RevealThreadCard,
  RevealTrail,
} from "@/components/the-reveal";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { ApiError } from "@/lib/api";
import { type ThreadKey, useTheReveal } from "@/lib/elf-mail-queries";
import { useExchanges } from "@/lib/queries";

/**
 * `/reveal`: The Reveal (ticket 14). It exists only after the end of the exchange; before it the
 * page is not found, and the nav shows Elf Mail. Each visit starts at the gate, so the name of
 * the Santa shows only after a tap.
 */
export const Route = createFileRoute("/_app/reveal")({
  component: RevealPage,
});

const COLUMNS = "lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]";

function RevealPage() {
  const exchanges = useExchanges();
  const current = exchanges.data?.exchanges[0];
  const ended = current?.status === "ended";
  const reveal = useTheReveal(ended ? current.id : undefined);
  // The exchange whose gate the person opened in this visit: another exchange waits for a tap.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const status = reveal.error instanceof ApiError ? reveal.error.status : null;

  if (
    (exchanges.isError && !exchanges.data) ||
    (reveal.isError && status !== 404 && status !== 409)
  ) {
    return (
      <Centered>
        <StateBlock
          page
          icon={CloudOff}
          title={t.theReveal.loadFailed}
          text={t.root.loadFailedText}
          actions={
            <Button
              type="button"
              onClick={() => {
                if (exchanges.isError) void exchanges.refetch();
                if (reveal.isError) void reveal.refetch();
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
  if (exchanges.isPending || (ended && reveal.isPending)) return <RevealSkeleton />;
  if (status === 409) {
    return (
      <Centered>
        <StateBlock
          page
          icon={UserRound}
          title={t.theReveal.notInDraw}
          text={t.theReveal.notInDrawText}
        />
      </Centered>
    );
  }
  if (!reveal.data) return <NotFoundBlock />;
  if (!current || openFor !== current.id) {
    return (
      <>
        <PageHeader title={t.shell.theReveal} />
        <RevealGate
          gate
          action={
            <Button type="button" size="lg" onClick={() => setOpenFor(current?.id ?? null)}>
              <Gift data-icon="inline-start" aria-hidden="true" />
              {t.theReveal.open}
            </Button>
          }
        />
      </>
    );
  }
  return <RevealOpen key={current.id} reveal={reveal.data} />;
}

/**
 * The Reveal after the tap: the switch, the night card of the thread, its clues, and the whole
 * thread. The box opens with its flight once, on the first card.
 */
function RevealOpen({ reveal }: { reveal: TheReveal }) {
  const [thread, setThread] = useState<ThreadKey>("santa");
  const [flight, setFlight] = useState(true);
  const asSanta = thread === "person";
  const shown = asSanta ? reveal.person : reveal.santa;
  const name = shown.member.displayName;
  const quiet = shown.notes.length === 0;
  const hasClues = shown.notes.some((note) => note.clue !== null);

  return (
    <>
      <PageHeader title={t.shell.theReveal} />
      <div className={cn("grid items-start gap-3 lg:gap-4", !quiet && COLUMNS)}>
        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          <RevealSwitch
            active={thread}
            onChange={(next) => {
              setFlight(false);
              setThread(next);
            }}
            santa={reveal.santa.member}
            person={reveal.person.member}
          />
          <RevealHero
            key={thread}
            thread={shown}
            asSanta={asSanta}
            boxState={flight ? "opening" : "open"}
          />
          {quiet ? (
            <RevealQuiet text={asSanta ? t.theReveal.youKeptQuiet : t.theReveal.keptQuiet(name)} />
          ) : (
            hasClues && (
              <RevealTrail
                title={
                  asSanta ? t.theReveal.yourCluesAndGuesses(name) : t.theReveal.cluesAndYourGuesses
                }
                notes={shown.notes}
              />
            )
          )}
        </div>
        {!quiet && (
          <RevealThreadCard
            key={thread}
            thread={shown}
            guessLabel={asSanta ? t.theReveal.guessed(name) : t.theReveal.yourGuess}
            endedAt={reveal.endedAt}
          />
        )}
      </div>
    </>
  );
}

/** A page with the header and one state block in the middle. */
function Centered({ children }: { children: ReactNode }) {
  return (
    <>
      <PageHeader title={t.shell.theReveal} />
      <div className="grid min-h-[20rem] flex-1 place-items-center lg:min-h-[30rem]">
        {children}
      </div>
    </>
  );
}

function RevealSkeleton() {
  return (
    <div role="status" aria-label={t.theReveal.loading}>
      <span className="sr-only">{t.panels.loading}</span>
      <PageHeader title={t.shell.theReveal} />
      <div className={cn("grid items-start gap-3 lg:gap-4", COLUMNS)}>
        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          <Skeleton className="h-14 rounded-xl" />
          <Skeleton className="h-52 rounded-2xl" />
          <Skeleton className="h-48 rounded-xl" />
        </div>
        <Skeleton className="hidden h-96 rounded-xl lg:block" />
      </div>
    </div>
  );
}
