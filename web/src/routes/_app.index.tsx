import type { Recipient } from "@secret-santa/shared";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { RevealScreen } from "@/components/reveal-screen";
import { StatusPage } from "@/components/status-page";
import {
  useExchangeDetail,
  useExchanges,
  useMyAssignment,
  useRevealAssignment,
} from "@/lib/queries";

/** `/`, the Today page. Shows the suspense reveal takeover before the first open. */
export const Route = createFileRoute("/_app/")({
  component: TodayRoute,
});

function TodayRoute() {
  const exchanges = useExchanges();
  const exchangeId = exchanges.data?.exchanges[0]?.id;
  const detail = useExchangeDetail(exchangeId);
  const myAssignment = useMyAssignment(exchangeId);
  const [revealState, setRevealState] = useState<"idle" | "active" | "done">("idle");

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
  }

  return <StatusPage />;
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
