import type { Idea } from "@secret-santa/shared";
import { createFileRoute } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  CloudOff,
  Ellipsis,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { type DragEvent, useState } from "react";
import { IdeaDialog, RemoveIdeaDialog } from "@/components/idea-dialog";
import { PageHeader } from "@/components/page-header";
import { StateBlock } from "@/components/state-block";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  HintsCard,
  IdeaRow,
  NoExchangeState,
  useDesktopDrag,
  WishlistSkeletonPanel,
} from "@/components/wishlist-shared";
import { t } from "@/i18n";
import { ApiError } from "@/lib/api";
import { useSession } from "@/lib/queries";
import {
  useActiveExchanges,
  useMyIdeas,
  useRankIdeas,
  useUpdateIdea,
} from "@/lib/wishlist-queries";

/**
 * `/wishlist`: the signed-in participant's wishlist. Lists ideas by rank with bought status (no
 * Santa name), desktop drag-and-drop and row-menu ranking, top pick toggle, add/edit link or text
 * ideas, and remove confirmation.
 */
export const Route = createFileRoute("/_app/wishlist")({
  component: MyWishlistPage,
});

function MyWishlistPage() {
  const session = useSession();
  const exchanges = useActiveExchanges();
  const current = exchanges.data?.exchanges[0];
  const exchangeId = current?.id;
  const myIdeas = useMyIdeas(exchangeId);

  // Only a first load that failed replaces the screen: a failed background refetch keeps the
  // cached list and an open dialog mounted, and the list shows a notice with a retry.
  const hasError = exchanges.isLoadingError || (exchangeId !== undefined && myIdeas.isLoadingError);
  if (hasError) {
    return (
      <>
        <PageHeader title={t.shell.myWishlist} phone />
        <div className="grid min-h-[20rem] flex-1 place-items-center lg:min-h-[30rem]">
          <StateBlock
            page
            icon={CloudOff}
            title={t.wishlist.loadFailed}
            text={t.root.loadFailedText}
            actions={
              <Button
                type="button"
                onClick={() => {
                  if (exchanges.isError) void exchanges.refetch();
                  if (myIdeas.isError) void myIdeas.refetch();
                }}
              >
                <RefreshCw data-icon="inline-start" aria-hidden="true" />
                {t.common.tryAgain}
              </Button>
            }
          />
        </div>
      </>
    );
  }

  const loading = exchanges.isPending || (exchangeId !== undefined && myIdeas.isPending);
  if (loading) {
    return (
      <>
        <PageHeader title={t.shell.myWishlist} phone />
        <div role="status" aria-label={t.wishlist.loading}>
          <span className="sr-only">{t.panels.loading}</span>
          <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4">
            <WishlistSkeletonPanel rows={4} />
            <div className="hidden lg:block">
              <WishlistSkeletonPanel rows={1} />
            </div>
          </div>
        </div>
      </>
    );
  }

  if (exchangeId === undefined || !myIdeas.data) {
    return (
      <>
        <PageHeader title={t.shell.myWishlist} phone />
        <NoExchangeState invitations={exchanges.data?.invitations ?? []} />
      </>
    );
  }

  const profile = session.data && session.data.user !== null ? session.data.profile : null;

  return (
    <WishlistLoaded
      exchangeId={exchangeId}
      ideas={myIdeas.data.ideas}
      boughtCount={myIdeas.data.boughtCount}
      closed={current?.status === "ended"}
      refreshFailed={myIdeas.isRefetchError}
      onRetryRefresh={() => void myIdeas.refetch()}
      hints={profile?.hints ?? []}
      pleaseNo={profile?.pleaseNo ?? ""}
    />
  );
}

/**
 * Loaded wishlist screen with full list, row actions, desktop drag ranking, and dialogs. After the
 * end of the exchange (`closed`) the list is read-only: no new idea, no change, no new order.
 */
function WishlistLoaded({
  exchangeId,
  ideas,
  boughtCount,
  closed,
  refreshFailed,
  onRetryRefresh,
  hints,
  pleaseNo,
}: {
  exchangeId: string;
  ideas: readonly Idea[];
  boughtCount: number;
  closed: boolean;
  refreshFailed: boolean;
  onRetryRefresh: () => void;
  hints: readonly string[];
  pleaseNo: string;
}) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogSession, setDialogSession] = useState(0);
  const [editingIdea, setEditingIdea] = useState<Idea | null>(null);
  const [removingIdea, setRemovingIdea] = useState<Idea | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const rankIdeas = useRankIdeas(exchangeId);
  const updateIdea = useUpdateIdea(exchangeId);

  const openAdd = () => {
    setEditingIdea(null);
    setDialogSession((count) => count + 1);
    setDialogOpen(true);
  };

  const openEdit = (idea: Idea) => {
    setEditingIdea(idea);
    setDialogSession((count) => count + 1);
    setDialogOpen(true);
  };

  const closeDialog = () => {
    setDialogOpen(false);
    setEditingIdea(null);
  };

  const reorder = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
    if (fromIndex >= ideas.length || toIndex >= ideas.length) return;
    const ids = ideas.map((item) => item.id);
    const [moved] = ids.splice(fromIndex, 1);
    if (moved === undefined) return;
    ids.splice(toIndex, 0, moved);
    setActionError(null);
    rankIdeas.mutate(
      { ids },
      {
        onError: (error) => {
          setActionError(
            error instanceof ApiError && error.message !== ""
              ? error.message
              : t.wishlist.orderFailed,
          );
        },
      },
    );
  };

  const toggleTopPick = (idea: Idea) => {
    setActionError(null);
    updateIdea.mutate(
      { id: idea.id, body: { topPick: !idea.topPick } },
      {
        onError: (error) => {
          setActionError(
            error instanceof ApiError && error.message !== ""
              ? error.message
              : t.wishlist.topPickFailed,
          );
        },
      },
    );
  };

  const desktopDrag = useDesktopDrag();
  const canDrag = !closed && ideas.length > 1 && !rankIdeas.isPending && desktopDrag;

  // The handlers check canDrag too: a thumbnail is natively draggable and its drag events bubble
  // to the row even when the row itself is not draggable.
  const handleDragStart = (ideaId: string) => (event: DragEvent<HTMLLIElement>) => {
    if (!canDrag) {
      event.preventDefault();
      return;
    }
    setDraggingId(ideaId);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", ideaId);
  };

  const handleDragOver = (ideaId: string) => (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragOverId !== ideaId) {
      setDragOverId(ideaId);
    }
  };

  const handleDrop = (targetId: string) => (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    const sourceId = draggingId ?? event.dataTransfer.getData("text/plain");
    setDraggingId(null);
    setDragOverId(null);
    if (!canDrag || !sourceId || sourceId === targetId) return;
    const fromIndex = ideas.findIndex((item) => item.id === sourceId);
    const toIndex = ideas.findIndex((item) => item.id === targetId);
    reorder(fromIndex, toIndex);
  };

  const handleDragEnd = () => {
    setDraggingId(null);
    setDragOverId(null);
  };

  const addButton = closed ? undefined : (
    <Button type="button" onClick={openAdd}>
      <Plus data-icon="inline-start" aria-hidden="true" />
      {t.panels.addIdea}
    </Button>
  );

  return (
    <>
      <PageHeader title={t.shell.myWishlist} actions={addButton} phone />

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4">
        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          {refreshFailed && (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">{t.wishlist.outOfDate}</AlertTitle>
              <AlertDescription className="text-base">{t.wishlist.outOfDateText}</AlertDescription>
              <div className="col-start-2 mt-2">
                <Button type="button" variant="secondary" size="sm" onClick={onRetryRefresh}>
                  <RefreshCw data-icon="inline-start" aria-hidden="true" />
                  {t.common.tryAgain}
                </Button>
              </div>
            </Alert>
          )}

          {actionError && (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">{t.wishlist.changeFailed}</AlertTitle>
              <AlertDescription className="text-base">{actionError}</AlertDescription>
            </Alert>
          )}

          {ideas.length === 0 ? (
            <Card role="region" aria-label={t.shell.myWishlist}>
              <CardContent>
                <StateBlock
                  icon={List}
                  title={t.panels.noIdeas}
                  text={t.panels.santaChooses}
                  actions={
                    !closed && (
                      <Button type="button" onClick={openAdd}>
                        <Plus data-icon="inline-start" aria-hidden="true" />
                        {t.panels.addFirst}
                      </Button>
                    )
                  }
                />
              </CardContent>
            </Card>
          ) : (
            <Card role="region" aria-label={t.shell.myWishlist}>
              <CardContent>
                <div className="mb-2.5 flex min-h-6 flex-wrap items-center gap-2">
                  <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-surface-3 px-2 text-xs font-semibold whitespace-nowrap text-ink-2 tabular-nums shadow-[inset_0_0_0_1px_var(--color-line-strong)]">
                    {t.panels.boughtOf(boughtCount, ideas.length)}
                  </span>
                </div>

                <ol className="flex flex-col">
                  {ideas.map((idea, index) => (
                    <IdeaRow
                      key={idea.id}
                      idea={idea}
                      rank={index + 1}
                      draggable={canDrag}
                      isDragging={draggingId === idea.id}
                      isDragOver={dragOverId === idea.id && draggingId !== idea.id}
                      onDragStart={handleDragStart(idea.id)}
                      onDragOver={handleDragOver(idea.id)}
                      onDrop={handleDrop(idea.id)}
                      onDragEnd={handleDragEnd}
                      side={
                        idea.bought ? (
                          <span className="inline-flex h-[22px] items-center gap-1 rounded-full bg-ok/14 px-2 text-xs font-semibold whitespace-nowrap text-ok">
                            {t.gift.bought}
                          </span>
                        ) : undefined
                      }
                      more={
                        !closed && (
                          <IdeaRowMenu
                            idea={idea}
                            canMoveUp={index > 0 && !rankIdeas.isPending}
                            canMoveDown={index < ideas.length - 1 && !rankIdeas.isPending}
                            busyTopPick={updateIdea.isPending}
                            onEdit={() => openEdit(idea)}
                            onMoveUp={() => reorder(index, index - 1)}
                            onMoveDown={() => reorder(index, index + 1)}
                            onToggleTopPick={() => toggleTopPick(idea)}
                            onRemove={() => setRemovingIdea(idea)}
                          />
                        )
                      }
                    />
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-3 lg:gap-3.5">
          <HintsCard
            title={t.today.yourHints}
            hints={hints}
            pleaseNo={pleaseNo}
            editTo="/profile"
          />
        </div>
      </div>

      <IdeaDialog
        exchangeId={exchangeId}
        open={dialogOpen}
        idea={editingIdea}
        sessionKey={dialogSession}
        onClose={closeDialog}
      />

      <RemoveIdeaDialog
        exchangeId={exchangeId}
        idea={removingIdea}
        onClose={() => setRemovingIdea(null)}
      />
    </>
  );
}

/** Overflow menu for one wishlist row: edit, move up/down, top pick, and remove. */
function IdeaRowMenu({
  idea,
  canMoveUp,
  canMoveDown,
  busyTopPick,
  onEdit,
  onMoveUp,
  onMoveDown,
  onToggleTopPick,
  onRemove,
}: {
  idea: Idea;
  canMoveUp: boolean;
  canMoveDown: boolean;
  busyTopPick: boolean;
  onEdit: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onToggleTopPick: () => void;
  onRemove: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t.wishlist.actionsFor(idea.title)}
          />
        }
      >
        <Ellipsis aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="bottom" sideOffset={6} className="w-52">
        <DropdownMenuItem onClick={onEdit}>
          <Pencil aria-hidden="true" />
          {t.wishlist.editIdea}
        </DropdownMenuItem>
        {canMoveUp && (
          <DropdownMenuItem onClick={onMoveUp}>
            <ArrowUp aria-hidden="true" />
            {t.wishlist.moveUp}
          </DropdownMenuItem>
        )}
        {canMoveDown && (
          <DropdownMenuItem onClick={onMoveDown}>
            <ArrowDown aria-hidden="true" />
            {t.wishlist.moveDown}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={busyTopPick} onClick={onToggleTopPick}>
          <Star aria-hidden="true" />
          {idea.topPick ? t.wishlist.clearTopPick : t.wishlist.makeTopPick}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onRemove}>
          <Trash2 aria-hidden="true" />
          {t.common.remove}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
