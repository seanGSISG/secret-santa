import type { DrawPair, Member } from "@secret-santa/shared";
import { cn } from "cn";
import { ArrowRight, Eye, Pin, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { apiMessage, type MailResult, MemberAvatar } from "@/components/organize-shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { memberLabel, previewRows } from "@/lib/organize-format";
import { useOrganizeBusy, usePreviewDraw, useRunDraw } from "@/lib/organize-queries";

/**
 * The preview of the draw, before the first draw: one random valid draw, listed by recipient.
 * The organizer pins the pairs to keep; "Draw N again" asks for a new draw of the N others, and
 * "Use this draw" saves exactly the pairs on the screen and sends the mails. Until then nothing
 * is saved or sent. The Santa of the organizer stays covered until they tap the row: the tap
 * shows what the browser already holds, and a new draw covers the row again.
 * `first` is the first preview; `youId` is the member id of the organizer. `onDone` gets the
 * toast text and the mail result of the saved draw; `onClose` leaves the preview.
 *
 * @example
 * <DrawPreview exchangeId={id} members={members} youId={youId} first={pairs} onClose={close} onDone={done} />
 */
export function DrawPreview({
  exchangeId,
  members,
  youId,
  first,
  onClose,
  onDone,
}: {
  exchangeId: string;
  members: readonly Member[];
  youId: string;
  first: readonly DrawPair[];
  onClose: () => void;
  onDone: (message: string, result: MailResult) => void;
}) {
  const again = usePreviewDraw(exchangeId);
  const run = useRunDraw(exchangeId);
  const locked = useOrganizeBusy(exchangeId);
  const [draft, setDraft] = useState({ number: 1, pairs: first });
  // The recipients whose pair the next draw keeps.
  const [pinned, setPinned] = useState<readonly string[]>([]);
  const [shown, setShown] = useState(false);

  const rows = previewRows(draft.pairs, members, youId);
  const pins = draft.pairs.filter((pair) => pinned.includes(pair.recipient));
  const free = draft.pairs.length - pins.length;
  // "Use this draw" saves what the screen shows: every pair has its row.
  const complete = rows.length === draft.pairs.length;
  /** A preview that no longer fits the people: the next try draws everyone again. */
  const unpinWhenStale = (error: unknown) => {
    if (error instanceof ApiError && error.stalePreview) setPinned([]);
  };
  const failed = run.isError ? run.error : again.isError ? again.error : null;

  const drawAgain = () => {
    run.reset();
    void again.mutateAsync({ pins }).then((answer) => {
      setDraft({ number: draft.number + 1, pairs: answer.pairs });
      setShown(false);
    }, unpinWhenStale);
  };
  const use = () => {
    again.reset();
    // `mutateAsync`: the page gets the toast also when a step switch unmounted the preview.
    void run
      .mutateAsync({ first: true, pairs: [...draft.pairs] })
      .then(
        (answer) => onDone("The draw is done", { saved: "draw", failed: answer.mailsFailed }),
        unpinWhenStale,
      );
  };

  return (
    <Card>
      <CardContent>
        <div className="flex items-start gap-2">
          <h2 className="flex-1 text-xl leading-[1.15] font-semibold tracking-[-0.015em] text-ink">
            Draw {draft.number}
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-mt-1.5 -mr-1.5"
            aria-label="Close the preview"
            disabled={run.isPending}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <p className="mt-1.5 text-base text-ink-2">
          Pin the pairs you like. Draw again changes only the others. Nothing is sent until you use
          a draw.
        </p>

        {failed && (
          <Alert variant="destructive" className="mt-3.5">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">
              {run.isError ? "The draw was not saved" : "No new draw"}
            </AlertTitle>
            <AlertDescription className="text-base text-ink-2">
              {apiMessage(failed)}
            </AlertDescription>
          </Alert>
        )}

        {!complete && (
          <Alert className="mt-3.5">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">The people changed</AlertTitle>
            <AlertDescription className="text-base text-ink-2">
              This preview no longer fits the people of the exchange. Draw again to see everyone.
            </AlertDescription>
          </Alert>
        )}

        <ul aria-label="Pairs" className="mt-3 flex flex-col">
          {rows.map(({ santa, recipient, own }) => {
            const isPinned = pinned.includes(recipient.id);
            // The row of the organizer says "You": the covered Santa needs the room of the name.
            const who = own ? "You" : memberLabel(recipient);
            return (
              <li
                key={recipient.id}
                className="flex min-h-12 items-center gap-2 border-t border-line py-1 text-base text-ink first:border-t-0"
              >
                {own && !shown ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="flex-none px-2.5 text-sm text-ink-2 lg:flex-1 lg:justify-start"
                    onClick={() => setShown(true)}
                  >
                    <Eye data-icon="inline-start" aria-hidden="true" />
                    Your Santa · tap to show
                  </Button>
                ) : (
                  <>
                    <MemberAvatar member={santa} className="size-7 text-xs" />
                    <span className="min-w-0 flex-1 truncate">{memberLabel(santa)}</span>
                  </>
                )}
                <ArrowRight
                  className="size-4 flex-none text-primary"
                  role="img"
                  aria-label="gives to"
                />
                <MemberAvatar member={recipient} className="size-7 text-xs" />
                <span className="min-w-0 flex-1 truncate">{who}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={own ? "Keep your Santa" : `Keep the Santa of ${who}`}
                  aria-pressed={isPinned}
                  disabled={locked}
                  className={cn(isPinned ? "bg-primary/14 text-primary" : "text-ink-3")}
                  onClick={() =>
                    setPinned(
                      isPinned
                        ? pinned.filter((id) => id !== recipient.id)
                        : [...pinned, recipient.id],
                    )
                  }
                >
                  <Pin aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>

        <div className="mt-3.5 grid grid-cols-2 gap-2">
          <Button
            type="button"
            size="lg"
            variant="secondary"
            disabled={locked || free === 0}
            onClick={drawAgain}
          >
            {again.isPending && <span className="spinner" aria-hidden="true" />}
            Draw {free} again
          </Button>
          <Button type="button" size="lg" disabled={locked || !complete} onClick={use}>
            {run.isPending && <span className="spinner" aria-hidden="true" />}
            Use this draw
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
