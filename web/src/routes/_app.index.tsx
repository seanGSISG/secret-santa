import type {
  ExchangeDetail,
  ExchangeList,
  ExchangeProgress,
  Idea,
  MyAssignment,
  Recipient,
} from "@secret-santa/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CloudOff, Gift, Mail, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
import { useReducedMotion } from "@/lib/motion";
import {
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
 * a member without a match after the draw, and the end, which leads to The Reveal.
 */
export const Route = createFileRoute("/_app/")({
  component: TodayPage,
});

function TodayPage() {
  const session = useSession();
  const exchanges = useExchanges();
  const exchangeId = exchanges.data?.exchanges[0]?.id;
  const detail = useExchangeDetail(exchangeId);
  const myAssignment = useMyAssignment(exchangeId);
  const progress = useExchangeProgress(exchangeId);
  const myIdeas = useMyIdeas(exchangeId);
  const reducedMotion = useReducedMotion();

  const [revealState, setRevealState] = useState<"idle" | "active" | "done">("idle");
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

  const primaryError =
    exchanges.isError ||
    (exchangeId !== undefined &&
      (detail.isError ||
        myAssignment.isError ||
        (progress.isError && !progress.data) ||
        (myIdeas.isError && !myIdeas.data)));

  if (primaryError) {
    return (
      <>
        <PageHeader title="Today" />
        <h1 className="sr-only lg:hidden">Today</h1>
        <div className="grid min-h-[30rem] flex-1 place-items-center lg:min-h-[32.5rem]">
          <StateBlock
            page
            icon={CloudOff}
            title="Today did not load."
            text="Check your connection and try again."
            actions={
              <Button type="button" onClick={retryAll}>
                <RefreshCw data-icon="inline-start" aria-hidden="true" />
                Try again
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
        <PageHeader title="Today" />
        <h1 className="sr-only lg:hidden">Today</h1>
        <TodaySkeleton />
      </>
    );
  }

  if (exchangeId === undefined || !detail.data || !myAssignment.data) {
    return (
      <>
        <PageHeader title="Today" />
        <h1 className="sr-only lg:hidden">Today</h1>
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

  if (detail.data.exchange.status === "ended") {
    return (
      <TodayAfterEnd
        inDraw={assignment !== null}
        progress={progress.data}
        ideas={ideas}
        boughtCount={boughtCount}
        ownHints={ownHints}
        ownPleaseNo={ownPleaseNo}
      />
    );
  }

  if (assignment !== null) {
    const showReveal =
      revealState === "active" || (revealState === "idle" && assignment.revealedAt === null);
    if (showReveal) {
      return (
        <RevealTakeover
          exchangeId={exchangeId}
          partyAt={detail.data.exchange.partyAt}
          recipient={assignment.recipient}
          onOpened={() => setRevealState("active")}
          onDismiss={() => setRevealState("done")}
        />
      );
    }

    const isHidden = revealState !== "done";
    return (
      <TodayAfterReveal
        detail={detail.data}
        assignment={assignment}
        progress={progress.data}
        ideas={ideas}
        boughtCount={boughtCount}
        ownHints={ownHints}
        ownPleaseNo={ownPleaseNo}
        hidden={isHidden}
        reopening={reopening}
        onShow={showPerson}
      />
    );
  }

  return (
    <TodayWithoutAssignment
      detail={detail.data}
      progress={progress.data}
      ideas={ideas}
      boughtCount={boughtCount}
      ownHints={ownHints}
      ownPleaseNo={ownPleaseNo}
    />
  );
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

/** Today after the reveal (and on blurred return): scene card, hints, wishlist, countdown, progress. */
function TodayAfterReveal({
  detail,
  assignment,
  progress,
  ideas,
  boughtCount,
  ownHints,
  ownPleaseNo,
  hidden,
  reopening,
  onShow,
}: {
  detail: ExchangeDetail;
  assignment: MyAssignment;
  progress: ExchangeProgress | undefined;
  ideas: readonly Idea[];
  boughtCount: number;
  ownHints: readonly string[];
  ownPleaseNo: string;
  hidden: boolean;
  reopening: boolean;
  onShow: () => void;
}) {
  const progressRows = afterDrawProgressRows(progress);
  const boxState = hidden ? "shut" : reopening ? "opening" : "open";

  return (
    <>
      <PageHeader title="Today" />
      <h1 className="sr-only lg:hidden">Today</h1>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4">
        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          <PersonHero
            exchange={detail.exchange}
            assignment={assignment}
            boxState={boxState}
            hidden={hidden}
            onShow={onShow}
          />
          {!hidden && (
            <HintsPanel
              title={`${assignment.recipient.displayName}’s hints`}
              hints={assignment.recipient.hints}
              pleaseNo={assignment.recipient.pleaseNo}
            />
          )}
          <MyWishlistPanel ideas={ideas} boughtCount={boughtCount} />
        </div>

        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          <CountdownPanel
            title="Time to the party"
            targetAt={detail.exchange.partyAt}
            progressStartAt={detail.exchange.drawAt}
          />
          {progressRows.length > 0 && <GroupProgressPanel rows={progressRows} />}
          <HintsPanel
            title="Your hints"
            hints={ownHints}
            pleaseNo={ownPleaseNo}
            editTo="/profile"
          />
        </div>
      </div>
    </>
  );
}

/** Today before the draw, or when the signed-in member has no assignment in the current draw. */
function TodayWithoutAssignment({
  detail,
  progress,
  ideas,
  boughtCount,
  ownHints,
  ownPleaseNo,
}: {
  detail: ExchangeDetail;
  progress: ExchangeProgress | undefined;
  ideas: readonly Idea[];
  boughtCount: number;
  ownHints: readonly string[];
  ownPleaseNo: string;
}) {
  const beforeDraw = detail.exchange.status === "setup";
  const isOrganizer = detail.you.role === "organizer";
  const drawAt = detail.exchange.drawAt;
  const countdownToDraw =
    beforeDraw && drawAt !== undefined && drawAt !== null && Date.parse(drawAt) > Date.now();

  const acceptedCount = detail.members.filter((member) => member.accepted).length;
  const progressRows: ProgressRow[] = beforeDraw
    ? [
        ...(isOrganizer && detail.members.length > 0
          ? [{ label: "Accepted", count: acceptedCount, total: detail.members.length }]
          : []),
        ...(progress && progress.members > 0
          ? [
              {
                label: "Wishlist started",
                count: progress.wishlistsStarted,
                total: progress.members,
              },
            ]
          : []),
      ]
    : afterDrawProgressRows(progress);

  return (
    <>
      <PageHeader title="Today" />
      <h1 className="sr-only lg:hidden">Today</h1>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4">
        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          {beforeDraw ? (
            <BeforeDrawHero
              exchange={detail.exchange}
              members={detail.members}
              isOrganizer={isOrganizer}
            />
          ) : (
            <NoMatchHero status={detail.exchange.status} />
          )}
          <MyWishlistPanel ideas={ideas} boughtCount={boughtCount} />
        </div>

        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          <CountdownPanel
            title={countdownToDraw ? "Time to the draw" : "Time to the party"}
            targetAt={countdownToDraw && drawAt ? drawAt : detail.exchange.partyAt}
          />
          {progressRows.length > 0 && <GroupProgressPanel rows={progressRows} />}
          <HintsPanel
            title="Your hints"
            hints={ownHints}
            pleaseNo={ownPleaseNo}
            editTo="/profile"
          />
        </div>
      </div>
    </>
  );
}

/**
 * Today after the end of the exchange: the way to The Reveal (or, for a member outside the draw,
 * the end), the own wishlist, the gift counts, and the own hints.
 */
function TodayAfterEnd({
  inDraw,
  progress,
  ideas,
  boughtCount,
  ownHints,
  ownPleaseNo,
}: {
  inDraw: boolean;
  progress: ExchangeProgress | undefined;
  ideas: readonly Idea[];
  boughtCount: number;
  ownHints: readonly string[];
  ownPleaseNo: string;
}) {
  const progressRows = giftProgressRows(progress);
  return (
    <>
      <PageHeader title="Today" />
      <h1 className="sr-only lg:hidden">Today</h1>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4">
        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          {inDraw ? (
            <RevealGate
              label="The Reveal is open"
              action={
                <Button render={<Link to="/reveal" />} nativeButton={false}>
                  <Gift data-icon="inline-start" aria-hidden="true" />
                  See The Reveal
                </Button>
              }
            />
          ) : (
            <NoMatchHero status="ended" />
          )}
          <MyWishlistPanel ideas={ideas} boughtCount={boughtCount} />
        </div>

        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          {progressRows.length > 0 && <GroupProgressPanel rows={progressRows} />}
          <HintsPanel
            title="Your hints"
            hints={ownHints}
            pleaseNo={ownPleaseNo}
            editTo="/profile"
          />
        </div>
      </div>
    </>
  );
}

/** Builds the four group-progress rows shown after the draw. */
function afterDrawProgressRows(progress: ExchangeProgress | undefined): ProgressRow[] {
  if (!progress) return [];
  return [
    { label: "Wishlist started", count: progress.wishlistsStarted, total: progress.members },
    { label: "Opened their match", count: progress.opened, total: progress.members },
    ...giftProgressRows(progress),
  ];
}

/** The two rows of the gifts: bought and wrapped. */
function giftProgressRows(progress: ExchangeProgress | undefined): ProgressRow[] {
  if (!progress) return [];
  return [
    { label: "Gift bought", count: progress.giftsBought, total: progress.members },
    { label: "Wrapped", count: progress.giftsWrapped, total: progress.members },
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
          title={`Invite to ${firstInvite.name}`}
          text={`${firstInvite.organizerName} invited you. Open the link in your email to join.`}
        />
      ) : (
        <StateBlock
          page
          icon={Gift}
          title="No exchange yet"
          text={
            canCreateExchange
              ? "Ask your organizer for an invite link, or start your own exchange."
              : "Ask your organizer for an invite link."
          }
          actions={
            canCreateExchange && (
              <Button render={<Link to="/organize" />} nativeButton={false}>
                Create an exchange
              </Button>
            )
          }
        />
      )}
    </div>
  );
}
