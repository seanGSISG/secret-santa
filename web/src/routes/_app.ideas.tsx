import type { Exchange, MyAssignment, Recipient, SantaIdea } from "@secret-santa/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Check,
  CloudOff,
  ExternalLink,
  Gift,
  RefreshCw,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import { PageHeader } from "@/components/page-header";
import { PersonGiftCard } from "@/components/person-gift-card";
import { StateBlock } from "@/components/state-block";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  HintsCard,
  IdeaRow,
  isHttpsUrl,
  NoExchangeState,
  WishlistSkeletonPanel,
} from "@/components/wishlist-shared";
import { ApiError } from "@/lib/api";
import {
  useActiveExchanges,
  usePersonIdeas,
  useSetIdeaBought,
  useWishlistExchangeDetail,
  useWishlistMyAssignment,
} from "@/lib/wishlist-queries";

/**
 * `/ideas`: the Santa's Gift ideas screen. Shows the recipient's person/gift card, ranked wishlist
 * ideas (top pick first) with prominent notes, external shop links, per-idea bought toggles, and
 * hints. Before the draw (`person/ideas` 409), shows a calm pre-draw state linking back to Today.
 */
export const Route = createFileRoute("/_app/ideas")({
  component: GiftIdeasPage,
});

function GiftIdeasPage() {
  const exchanges = useActiveExchanges();
  const exchangeId = exchanges.data?.exchanges[0]?.id;
  const personIdeas = usePersonIdeas(exchangeId);
  const detail = useWishlistExchangeDetail(exchangeId);
  const myAssignment = useWishlistMyAssignment(exchangeId);

  const beforeDraw =
    personIdeas.isError &&
    personIdeas.error instanceof ApiError &&
    personIdeas.error.status === 409;

  if (beforeDraw) {
    const message =
      personIdeas.error.message !== ""
        ? personIdeas.error.message
        : "The draw has not happened yet.";
    return (
      <>
        <PageHeader title="Gift ideas" phone />
        <div className="grid min-h-[20rem] flex-1 place-items-center lg:min-h-[30rem]">
          <StateBlock
            page
            icon={Gift}
            title={message}
            text="When the draw is made, your person’s ideas and hints appear here."
            actions={
              <Link to="/" className={buttonVariants()}>
                <ArrowLeft data-icon="inline-start" aria-hidden="true" />
                Back to Today
              </Link>
            }
          />
        </div>
      </>
    );
  }

  const hasError =
    exchanges.isError ||
    (exchangeId !== undefined && (personIdeas.isError || detail.isError || myAssignment.isError));

  if (hasError) {
    return (
      <>
        <PageHeader title="Gift ideas" phone />
        <div className="grid min-h-[20rem] flex-1 place-items-center lg:min-h-[30rem]">
          <StateBlock
            page
            icon={CloudOff}
            title="Gift ideas did not load."
            text="Check your connection and try again."
            actions={
              <Button
                type="button"
                onClick={() => {
                  if (exchanges.isError) void exchanges.refetch();
                  if (personIdeas.isError) void personIdeas.refetch();
                  if (detail.isError) void detail.refetch();
                  if (myAssignment.isError) void myAssignment.refetch();
                }}
              >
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
      (personIdeas.isPending || detail.isPending || myAssignment.isPending));

  if (loading) {
    return (
      <>
        <PageHeader title="Gift ideas" phone />
        <div role="status" aria-label="Loading gift ideas">
          <span className="sr-only">Loading</span>
          <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4">
            <div className="lg:col-start-2 lg:row-start-1">
              <WishlistSkeletonPanel rows={3} />
            </div>
            <div className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
              <WishlistSkeletonPanel rows={4} />
            </div>
            <div className="hidden lg:col-start-2 lg:row-start-2 lg:block">
              <WishlistSkeletonPanel rows={2} />
            </div>
          </div>
        </div>
      </>
    );
  }

  if (exchangeId === undefined || !personIdeas.data) {
    return (
      <>
        <PageHeader title="Gift ideas" phone />
        <NoExchangeState invitations={exchanges.data?.invitations ?? []} />
      </>
    );
  }

  const giftStatus: MyAssignment["giftStatus"] =
    myAssignment.data?.assignment?.giftStatus ?? "idea";

  return (
    <GiftIdeasLoaded
      exchangeId={exchangeId}
      person={personIdeas.data.person}
      ideas={personIdeas.data.ideas}
      exchange={detail.data?.exchange}
      giftStatus={giftStatus}
    />
  );
}

/** Loaded Santa view: person/gift card, ranked ideas list, and hints. */
function GiftIdeasLoaded({
  exchangeId,
  person,
  ideas,
  exchange,
  giftStatus,
}: {
  exchangeId: string;
  person: Recipient;
  ideas: readonly SantaIdea[];
  exchange: Exchange | undefined;
  giftStatus: MyAssignment["giftStatus"];
}) {
  const [boughtError, setBoughtError] = useState<string | null>(null);
  // One bought toggle at a time: every toggle waits while one request is pending, so no two
  // requests race on a row and the error callback of each request runs.
  const [pendingIdeaId, setPendingIdeaId] = useState<string | null>(null);
  const setIdeaBought = useSetIdeaBought(exchangeId);

  const toggleBought = (ideaId: string, bought: boolean) => {
    setBoughtError(null);
    setPendingIdeaId(ideaId);
    setIdeaBought.mutate(
      { ideaId, bought, recipientMemberId: person.memberId },
      {
        onError: (error) => {
          setBoughtError(
            error instanceof ApiError && error.message !== ""
              ? error.message
              : "Could not update that idea. Try again.",
          );
        },
        onSettled: () => {
          setPendingIdeaId(null);
        },
      },
    );
  };

  return (
    <>
      <PageHeader title="Gift ideas" phone />

      {/* Phone order: Person card -> Ideas -> Hints. Desktop: Ideas (left) | Person + Hints (right). */}
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-4 lg:gap-y-3.5">
        <div className="min-w-0 lg:col-start-2 lg:row-start-1">
          <PersonGiftCard
            exchangeId={exchangeId}
            person={person}
            exchange={exchange}
            ideaCount={ideas.length}
            giftStatus={giftStatus}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-3 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:gap-3.5">
          {boughtError && (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">Idea did not update</AlertTitle>
              <AlertDescription className="text-base">{boughtError}</AlertDescription>
            </Alert>
          )}

          {ideas.length === 0 ? (
            <Card aria-label={`Ideas for ${person.displayName}`}>
              <CardContent>
                <StateBlock
                  icon={Sparkles}
                  title="No ideas yet"
                  text={`${person.displayName} has not added any ideas. You have their hints.`}
                />
              </CardContent>
            </Card>
          ) : (
            <Card aria-label={`Ideas for ${person.displayName}`}>
              <CardContent>
                <ol className="flex flex-col">
                  {ideas.map((idea, index) => {
                    const busy = pendingIdeaId === idea.id;
                    const shopUrl =
                      idea.kind === "link" && idea.url !== null && isHttpsUrl(idea.url)
                        ? idea.url
                        : null;
                    return (
                      <IdeaRow
                        key={idea.id}
                        idea={idea}
                        rank={index + 1}
                        side={
                          <>
                            {shopUrl !== null && (
                              <a
                                href={shopUrl}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Open the shop for ${idea.title}`}
                                className="grid size-8.5 shrink-0 place-items-center rounded-md bg-surface-2 text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line)] transition-colors outline-none hover:bg-surface-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-lg:size-11"
                              >
                                <ExternalLink className="size-4" aria-hidden="true" />
                              </a>
                            )}
                            {idea.bought ? (
                              <button
                                type="button"
                                disabled={pendingIdeaId !== null}
                                aria-label={`Unmark ${idea.title} as bought`}
                                title={
                                  idea.boughtBefore
                                    ? "Bought before your match changed — click to unmark"
                                    : "Marked as bought — click to unmark"
                                }
                                onClick={() => toggleBought(idea.id, false)}
                                className="group/bought inline-flex min-h-8.5 items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60 max-lg:min-h-11 max-lg:min-w-11"
                              >
                                <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-ok/14 px-2 text-xs font-semibold whitespace-nowrap text-ok transition-colors group-hover/bought:bg-ok/22">
                                  <Check className="size-3 shrink-0" aria-hidden="true" />
                                  {idea.boughtBefore
                                    ? "Bought before your match changed"
                                    : "Bought"}
                                </span>
                              </button>
                            ) : (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                disabled={pendingIdeaId !== null}
                                onClick={() => toggleBought(idea.id, true)}
                              >
                                {busy && <span className="spinner" aria-hidden="true" />}
                                Mark as bought
                              </Button>
                            )}
                          </>
                        }
                      />
                    );
                  })}
                </ol>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="min-w-0 self-start lg:col-start-2 lg:row-start-2">
          <HintsCard
            title={`Hints from ${person.displayName}`}
            hints={person.hints}
            pleaseNo={person.pleaseNo}
          />
        </div>
      </div>
    </>
  );
}
