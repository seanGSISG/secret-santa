import type {
  ExchangeDetail,
  ExchangeList,
  ExchangeProgress,
  Idea,
  Recipient,
} from "@secret-santa/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CloudOff, Gift, Mail, RefreshCw } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  CountdownHero,
  LateHero,
  ReadyHero,
  type TallyCounts,
  TallyPanel,
} from "@/components/draw-night";
import { PageHeader } from "@/components/page-header";
import { RevealScreen } from "@/components/reveal-screen";
import { StateBlock } from "@/components/state-block";
import { RevealGate } from "@/components/the-reveal";
import { BeforeDrawHero, NoMatchHero, PersonHero } from "@/components/today-hero";
import {
  CountdownPanel,
  GroupProgressPanel,
  HintsPanel,
  MyWishlistPanel,
  type ProgressRow,
  TodaySkeleton,
} from "@/components/today-panels";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { drawNightLabel, POLL_MS } from "@/lib/draw-night";
import { useReducedMotion } from "@/lib/motion";
import {
  useDrawTimeReads,
  useExchangeDetail,
  useExchangeProgress,
  useExchanges,
  useMyAssignment,
  useMyIdeas,
  useRevealAssignment,
  useSession,
} from "@/lib/queries";

/** How long the box open flight runs before settling to its steady open state. */
const REOPEN_MS = 1700;

/**
 * `/`, the Today page. Covers every state of an exchange: loading, error, empty (no exchange yet),
 * before the draw, the first-time suspense reveal takeover, after the reveal, the blurred return,
 * a member without a match after the draw, and the end, which leads to The Reveal. With a draw
 * time (Draw Night) it shows the countdown, the draw that did not run, and after the draw "Your
 * match is ready" with the tally; the box opens when the person chooses. The screens of Draw Night
 * read again every 10 s while they are visible.
 */
export const Route = createFileRoute("/_app/")({
  component: TodayPage,
});

function TodayPage() {
  const session = useSession();
  const exchanges = useExchanges();
  const exchangeId = exchanges.data?.exchanges[0]?.id;
  // The polls of Draw Night stop in a hidden tab. The exchange: until the draw (a new time, a
  // cancel, the draw itself). The counts: until the draw, then while the tally can still grow.
  const detail = useExchangeDetail(exchangeId, (query) =>
    waitsForDraw(drawNightOf(query.state.data?.exchange, query.state.dataUpdatedAt))
      ? POLL_MS
      : false,
  );
  const night = drawNightOf(detail.data?.exchange, detail.dataUpdatedAt);
  const myAssignment = useMyAssignment(exchangeId);
  const progress = useExchangeProgress(exchangeId, (query) => {
    const counts = query.state.data;
    const growing = night === "drawn" && counts !== undefined && counts.opened < counts.inDraw;
    return waitsForDraw(night) || growing ? POLL_MS : false;
  });
  const myIdeas = useMyIdeas(exchangeId);
  const reducedMotion = useReducedMotion();
  const drawReads = useDrawTimeReads(exchangeId, detail.data?.exchange);
  // A match while the exchange still reads as setup: the draw came after that read (the read of
  // the match drew, or answered first). Today waits for the exchange before it shows the match.
  const staleExchange =
    myAssignment.data?.assignment != null && detail.data?.exchange.status === "setup";
  const refetchDetail = detail.refetch;
  useEffect(() => {
    if (staleExchange) void refetchDetail();
  }, [staleExchange, refetchDetail]);

  // "opening": the person pressed "Open your box" of Draw Night, and the reveal takes over.
  const [revealState, setRevealState] = useState<"idle" | "opening" | "active" | "done">("idle");
  const [reopening, setReopening] = useState(false);
  const reopenTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      window.clearTimeout(reopenTimerRef.current);
    };
  }, []);

  const showPerson = () => {
    setRevealState("done");
    if (!reducedMotion) {
      setReopening(true);
      window.clearTimeout(reopenTimerRef.current);
      reopenTimerRef.current = window.setTimeout(() => setReopening(false), REOPEN_MS);
    }
  };

  const retryAll = () => {
    if (exchanges.isError) void exchanges.refetch();
    if (detail.isError) void detail.refetch();
    if (myAssignment.isError) void myAssignment.refetch();
    if (progress.isError) void progress.refetch();
    if (myIdeas.isError) void myIdeas.refetch();
  };

  // A failed poll of the exchange keeps the page with the last answer. A failed read of the
  // match does not: after a draw the old answer would say "not in this draw".
  const primaryError =
    exchanges.isError ||
    (exchangeId !== undefined &&
      ((detail.isError && !detail.data) ||
        myAssignment.isError ||
        (progress.isError && !progress.data) ||
        (myIdeas.isError && !myIdeas.data)));

  if (primaryError) {
    return (
      <>
        <PageHeader title={t.shell.today} />
        <h1 className="sr-only lg:hidden">{t.shell.today}</h1>
        <div className="grid min-h-[30rem] flex-1 place-items-center lg:min-h-[32.5rem]">
          <StateBlock
            page
            icon={CloudOff}
            title={t.today.loadFailed}
            text={t.root.loadFailedText}
            actions={
              <Button type="button" onClick={retryAll}>
                <RefreshCw data-icon="inline-start" aria-hidden="true" />
                {t.common.tryAgain}
              </Button>
            }
          />
        </div>
      </>
    );
  }

  const loading =
    exchanges.isPending ||
    (exchangeId !== undefined &&
      (detail.isPending || myAssignment.isPending || progress.isPending || myIdeas.isPending));

  if (loading) {
    return (
      <>
        <PageHeader title={t.shell.today} />
        <h1 className="sr-only lg:hidden">{t.shell.today}</h1>
        <TodaySkeleton />
      </>
    );
  }

  if (exchangeId === undefined || !detail.data || !myAssignment.data) {
    return (
      <>
        <PageHeader title={t.shell.today} />
        <h1 className="sr-only lg:hidden">{t.shell.today}</h1>
        <NoExchangeState
          invitations={exchanges.data?.invitations ?? []}
          canCreateExchange={
            session.data !== undefined &&
            session.data.user !== null &&
            session.data.canCreateExchange
          }
        />
      </>
    );
  }

  const profile = session.data && session.data.user !== null ? session.data.profile : null;
  const ownHints = profile?.hints ?? [];
  const ownPleaseNo = profile?.pleaseNo ?? "";
  const ideas = myIdeas.data?.ideas ?? [];
  const boughtCount = myIdeas.data?.boughtCount ?? 0;
  const assignment = myAssignment.data.assignment;
  const exchange = detail.data.exchange;
  // The tally of Draw Night: the people of the draw who opened their match, counts only.
  const tally: TallyCounts | undefined =
    night === "drawn" && progress.data
      ? {
          opened: progress.data.opened,
          total: progress.data.inDraw,
          staleSince: progress.isError ? progress.dataUpdatedAt : undefined,
        }
      : undefined;
  const page = {
    detail: detail.data,
    progress: progress.data,
    ideas,
    boughtCount,
    ownHints,
    ownPleaseNo,
  };

  if (exchange.status === "ended") {
    const hero =
      assignment !== null ? (
        <RevealGate
          label={t.today.revealOpen}
          action={
            <Button render={<Link to="/reveal" />} nativeButton={false}>
              <Gift data-icon="inline-start" aria-hidden="true" />
              {t.today.seeReveal}
            </Button>
          }
        />
      ) : (
        <NoMatchHero status="ended" />
      );
    return <TodayLayout {...page} hero={hero} />;
  }

  if (assignment !== null && !staleExchange) {
    const shut = revealState === "idle" && assignment.revealedAt === null;
    // Draw Night waits for "Open your box"; a draw by hand opens the reveal at once.
    if (revealState === "opening" || revealState === "active" || (shut && tally === undefined)) {
      return (
        <RevealTakeover
          exchangeId={exchangeId}
          partyAt={exchange.partyAt}
          recipient={assignment.recipient}
          onOpened={() => setRevealState("active")}
          onDismiss={() => setRevealState("done")}
        />
      );
    }
    if (shut && tally !== undefined) {
      return (
        <TodayLayout
          {...page}
          tally={tally}
          hero={
            <ReadyHero
              label={drawNightLabel(exchange.drawAt ?? "")}
              tally={tally}
              onOpen={() => setRevealState("opening")}
            />
          }
        />
      );
    }

    const isHidden = revealState !== "done";
    const boxState = isHidden ? "shut" : reopening ? "opening" : "open";
    return (
      <TodayLayout
        {...page}
        tally={tally}
        tallyInRail
        hero={
          <PersonHero
            exchange={exchange}
            assignment={assignment}
            boxState={boxState}
            hidden={isHidden}
            onShow={showPerson}
          />
        }
        recipientHints={
          isHidden ? undefined : (
            <HintsPanel
              title={t.today.hintsOf(assignment.recipient.displayName)}
              hints={assignment.recipient.hints}
              pleaseNo={assignment.recipient.pleaseNo}
            />
          )
        }
      />
    );
  }

  const isOrganizer = detail.data.you.role === "organizer";
  const drawAt = exchange.drawAt ?? null;
  let hero: ReactNode;
  // While the match of a new draw is on the way, the hero stays as it was before the draw.
  const counting = night === "countdown" || night === "drawing" || drawReads || staleExchange;
  if (drawAt !== null && counting) {
    hero = (
      <CountdownHero
        drawAt={drawAt}
        invited={progress.data?.invited ?? 0}
        accepted={progress.data?.members ?? 0}
        organizer={
          isOrganizer
            ? {
                exchangeId,
                waitingIds: detail.data.members
                  .filter((member) => !member.accepted)
                  .map((member) => member.id),
              }
            : undefined
        }
      />
    );
  } else if (night === "late") {
    hero = <LateHero isOrganizer={isOrganizer} />;
  } else if (exchange.status === "setup" || drawReads) {
    hero = <BeforeDrawHero members={detail.data.members} isOrganizer={isOrganizer} />;
  } else {
    hero = <NoMatchHero status={exchange.status} />;
  }
  return <TodayLayout {...page} hero={hero} />;
}

/** True while a draw time is set and the exchange waits for its draw. */
const waitsForDraw = (night: ReturnType<typeof drawNightOf>) =>
  night === "countdown" || night === "drawing" || night === "late";

/**
 * Where an exchange stands with Draw Night. `none`: no draw time, or the exchange ended.
 * `countdown`: the draw time lies ahead. `drawing`: the time passed, and the read that makes the
 * draw is not back yet. `late`: a read after the time found no draw. `drawn`: the app drew at the
 * draw time. `fetchedAt` is the time of the answer that `exchange` comes from.
 */
function drawNightOf(
  exchange: ExchangeDetail["exchange"] | undefined,
  fetchedAt: number,
): "none" | "countdown" | "drawing" | "late" | "drawn" {
  const drawAt = exchange?.drawAt ?? null;
  if (!exchange || drawAt === null || exchange.status === "ended") return "none";
  if (exchange.status === "drawn") return "drawn";
  const time = Date.parse(drawAt);
  if (time > Date.now()) return "countdown";
  return fetchedAt < time ? "drawing" : "late";
}

/** Wires the reveal screen to `POST /api/exchanges/:id/my-assignment/reveal`. */
function RevealTakeover({
  exchangeId,
  partyAt,
  recipient,
  onOpened,
  onDismiss,
}: {
  exchangeId: string;
  partyAt: string;
  recipient: Recipient;
  onOpened: () => void;
  onDismiss: () => void;
}) {
  const reveal = useRevealAssignment(exchangeId);
  return (
    <RevealScreen
      recipient={recipient}
      partyAt={partyAt}
      onOpened={() => {
        onOpened();
        reveal.mutate();
      }}
      onDismiss={onDismiss}
    />
  );
}

/**
 * The layout of Today: the hero, the hints of the person (after the reveal), the own wishlist,
 * and the rail with the tally of Draw Night (`tallyInRail`, after the box is open), the countdown
 * to the party, the group progress, and the own hints. With a tally the progress has no row of
 * opened matches. After the end there is no countdown, and the progress counts the gifts only.
 */
function TodayLayout({
  detail,
  progress,
  ideas,
  boughtCount,
  ownHints,
  ownPleaseNo,
  hero,
  recipientHints,
  tally,
  tallyInRail = false,
}: {
  detail: ExchangeDetail;
  progress: ExchangeProgress | undefined;
  ideas: readonly Idea[];
  boughtCount: number;
  ownHints: readonly string[];
  ownPleaseNo: string;
  hero: ReactNode;
  recipientHints?: ReactNode;
  tally?: TallyCounts;
  tallyInRail?: boolean;
}) {
  const status = detail.exchange.status;
  const progressRows =
    status === "setup"
      ? beforeDrawProgressRows(progress)
      : status === "ended"
        ? giftProgressRows(progress)
        : afterDrawProgressRows(progress).filter(
            (row) => tally === undefined || row.label !== OPENED_ROW,
          );

  return (
    <>
      <PageHeader title={t.shell.today} />
      <h1 className="sr-only lg:hidden">{t.shell.today}</h1>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4">
        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          {hero}
          {recipientHints}
          <MyWishlistPanel ideas={ideas} boughtCount={boughtCount} canAdd={status !== "ended"} />
        </div>

        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          {tally && tallyInRail && <TallyPanel {...tally} />}
          {status !== "ended" && (
            <CountdownPanel title={t.today.timeToParty} targetAt={detail.exchange.partyAt} />
          )}
          {progressRows.length > 0 && <GroupProgressPanel rows={progressRows} />}
          <HintsPanel
            title={t.today.yourHints}
            hints={ownHints}
            pleaseNo={ownPleaseNo}
            editTo="/profile"
          />
        </div>
      </div>
    </>
  );
}

const OPENED_ROW = t.today.openedRow;

/** The group progress before the draw: who accepted, and whose wishlist started. Counts only. */
function beforeDrawProgressRows(progress: ExchangeProgress | undefined): ProgressRow[] {
  if (!progress || progress.members === 0) return [];
  return [
    {
      label: t.today.accepted,
      count: progress.members,
      total: progress.members + progress.invited,
    },
    { label: t.today.wishlistStarted, count: progress.wishlistsStarted, total: progress.members },
  ];
}

/** Builds the four group-progress rows shown after the draw. */
function afterDrawProgressRows(progress: ExchangeProgress | undefined): ProgressRow[] {
  if (!progress) return [];
  return [
    { label: t.today.wishlistStarted, count: progress.wishlistsStarted, total: progress.members },
    { label: OPENED_ROW, count: progress.opened, total: progress.inDraw },
    ...giftProgressRows(progress),
  ];
}

/** The two rows of the gifts of the draw: bought (wrapped ones too) and wrapped. */
function giftProgressRows(progress: ExchangeProgress | undefined): ProgressRow[] {
  if (!progress) return [];
  return [
    { label: t.today.giftBought, count: progress.giftsBought, total: progress.inDraw },
    { label: t.today.wrapped, count: progress.giftsWrapped, total: progress.inDraw },
  ];
}

/**
 * Empty state when the signed-in person is not yet a member of any exchange. The way to create an
 * exchange shows only to a person who may create one (`canCreateExchange` of `GET /api/me`).
 */
function NoExchangeState({
  invitations,
  canCreateExchange,
}: {
  invitations: ExchangeList["invitations"];
  canCreateExchange: boolean;
}) {
  const firstInvite = invitations[0];
  return (
    <div className="grid min-h-[30rem] flex-1 place-items-center lg:min-h-[32.5rem]">
      {firstInvite ? (
        <StateBlock
          page
          icon={Mail}
          title={t.today.inviteTo(firstInvite.name)}
          text={t.today.invitedYou(firstInvite.organizerName)}
        />
      ) : (
        <StateBlock
          page
          icon={Gift}
          title={t.today.noExchange}
          text={canCreateExchange ? t.today.askOrStart : t.today.askForLink}
          actions={
            canCreateExchange && (
              <Button render={<Link to="/organize" />} nativeButton={false}>
                {t.today.createExchange}
              </Button>
            )
          }
        />
      )}
    </div>
  );
}
