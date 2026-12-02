import type { ExchangeDetail, Idea, MyAssignment, Recipient } from "@secret-santa/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { PageHeader } from "@/components/page-header";
import { RevealScreen } from "@/components/reveal-screen";
import { PersonHero } from "@/components/today-hero";
import {
  CountdownPanel,
  GroupProgressPanel,
  HintsPanel,
  MyWishlistPanel,
  type ProgressRow,
} from "@/components/today-panels";
import {
  type ExchangeProgress,
  useExchangeDetail,
  useExchangeProgress,
  useExchanges,
  useMyAssignment,
  useMyIdeas,
  useRevealAssignment,
  useSession,
} from "@/lib/queries";

/** `/`, the Today page. Shows the suspense reveal before first open, then Today after the reveal. */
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
  const [revealState, setRevealState] = useState<"idle" | "active" | "done">("idle");

  const profile = session.data && session.data.user !== null ? session.data.profile : null;

  if (exchangeId && detail.data && myAssignment.data?.assignment) {
    const assignment = myAssignment.data.assignment;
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

    return (
      <TodayAfterReveal
        detail={detail.data}
        assignment={assignment}
        progress={progress.data}
        ideas={myIdeas.data?.ideas ?? []}
        boughtCount={myIdeas.data?.boughtCount ?? 0}
        ownHints={profile?.hints ?? []}
        ownPleaseNo={profile?.pleaseNo ?? ""}
      />
    );
  }

  return (
    <>
      <PageHeader title="Today" />
      <h1 className="sr-only lg:hidden">Today</h1>
    </>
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

/** Today after the reveal: scene card, recipient hints, wishlist, countdown, progress, own hints. */
function TodayAfterReveal({
  detail,
  assignment,
  progress,
  ideas,
  boughtCount,
  ownHints,
  ownPleaseNo,
}: {
  detail: ExchangeDetail;
  assignment: MyAssignment;
  progress: ExchangeProgress | undefined;
  ideas: readonly Idea[];
  boughtCount: number;
  ownHints: readonly string[];
  ownPleaseNo: string;
}) {
  const progressRows: ProgressRow[] = progress
    ? [
        { label: "Opened their match", count: progress.opened, total: progress.members },
        { label: "Gift bought", count: progress.giftsBought, total: progress.members },
        { label: "Wrapped", count: progress.giftsWrapped, total: progress.members },
      ]
    : [];

  return (
    <>
      <PageHeader title="Today" />
      <h1 className="sr-only lg:hidden">Today</h1>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]">
        <div className="flex min-w-0 flex-col gap-3.5">
          <PersonHero exchange={detail.exchange} assignment={assignment} boxState="open" />
          <HintsPanel
            title={`${assignment.recipient.displayName}’s hints`}
            hints={assignment.recipient.hints}
            pleaseNo={assignment.recipient.pleaseNo}
          />
          <MyWishlistPanel ideas={ideas} boughtCount={boughtCount} />
        </div>

        <div className="flex min-w-0 flex-col gap-3.5">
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
