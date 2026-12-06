import type {
  DrawCheck,
  Exchange,
  ExchangeProgress,
  Exclusion,
  Member,
  PairMember,
} from "@secret-santa/shared";
import { cn } from "cn";
import { ArrowRight, CloudOff, Eye, Hand, Mail, TriangleAlert, Users } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import {
  apiMessage,
  BlockingPairsAlert,
  MemberAvatar,
  OrganizeDialog,
  type OrganizeStep,
  PanelHead,
} from "@/components/organize-shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { drawAgainText, formatWaitingHeadline, memberLabel } from "@/lib/organize-format";
import {
  useAssignments,
  useDrawing,
  useOrganizeBusy,
  useRemoveExclusion,
  useRunDraw,
} from "@/lib/organize-queries";

/** The time a person holds the control before the assignments show. */
const HOLD_MS = 1400;

const ALERT_TITLE = "text-base font-semibold";
const ALERT_TEXT = "text-base text-ink-2";

/**
 * The Draw step. Before the draw it shows "Draw names", the people who stay out because they
 * have not accepted, or the reason why no draw is possible. After the draw it shows how many
 * people opened their match, "View all assignments" and "Draw again" with a confirmation.
 * `progress` gives the counts; `onViewAssignments` opens the hold-to-view screen.
 */
export function DrawPanel({
  exchange,
  members,
  exclusions,
  drawCheck,
  progress,
  onToast,
  onSelectStep,
  onViewAssignments,
}: {
  exchange: Exchange;
  members: readonly Member[];
  exclusions: readonly Exclusion[];
  drawCheck: DrawCheck | undefined;
  progress: ExchangeProgress | undefined;
  onToast: (message: string) => void;
  onSelectStep: (step: OrganizeStep) => void;
  onViewAssignments: () => void;
}) {
  const run = useRunDraw(exchange.id);
  const removeExclusion = useRemoveExclusion(exchange.id);
  // Both come from the mutation cache, so they hold after a step change during a request.
  const locked = useOrganizeBusy(exchange.id);
  const drawing = useDrawing(exchange.id);
  const [confirming, setConfirming] = useState(false);
  // The API asked for the confirmation (409 with `needsConfirmation`): the next request has it.
  const [mustConfirm, setMustConfirm] = useState(false);
  const [mailsFailed, setMailsFailed] = useState(0);

  if (exchange.status === "setup") {
    if (drawCheck && !drawCheck.ok) {
      return (
        <Card>
          <CardContent>
            <BlockingPairsAlert
              drawCheck={drawCheck}
              exclusions={exclusions}
              members={members}
              removing={removeExclusion.isPending}
              locked={locked}
              onRemoveExclusion={(id) => removeExclusion.mutate(id)}
              onGoToExclusions={() => onSelectStep("exclude")}
              onGoToPeople={() => onSelectStep("people")}
            />
            {removeExclusion.isError && (
              <Alert variant="destructive" className="mt-3.5">
                <CloudOff aria-hidden="true" />
                <AlertTitle className={ALERT_TITLE}>The pair was not removed</AlertTitle>
                <AlertDescription className={ALERT_TEXT}>
                  {apiMessage(removeExclusion.error)}
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      );
    }

    const waiting = members.filter((member) => !member.accepted).map(memberLabel);
    return (
      <Card>
        <CardContent>
          <h2 className="text-xl leading-[1.15] font-semibold tracking-[-0.015em] text-ink">
            Draw names
          </h2>
          <p className="mt-1.5 text-base text-ink-2">
            Each person gets one other person to buy for. Nobody draws themselves or an exclusion.
          </p>

          {run.isError && (
            <Alert variant="destructive" className="mt-3.5">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle className={ALERT_TITLE}>The draw did not finish</AlertTitle>
              <AlertDescription className={ALERT_TEXT}>
                {run.error instanceof ApiError
                  ? run.error.message
                  : "Nothing was saved. Try again."}
              </AlertDescription>
            </Alert>
          )}

          {waiting.length > 0 && (
            <Alert variant="accent" className="mt-3.5">
              <Users aria-hidden="true" />
              <AlertTitle className={cn(ALERT_TITLE, "break-words")}>
                {formatWaitingHeadline(waiting)}
              </AlertTitle>
              <AlertDescription className={ALERT_TEXT}>
                {waiting.length === 1
                  ? "This person stays out of this draw. You can add them after it."
                  : "They stay out of this draw. You can add them after it."}
              </AlertDescription>
            </Alert>
          )}

          <div className="mt-[18px] flex flex-wrap gap-2">
            <Button
              type="button"
              size="lg"
              disabled={locked}
              className="max-lg:flex-auto"
              onClick={() =>
                run.mutate(
                  {},
                  {
                    onSuccess: (answer) => {
                      setMailsFailed(answer.mailsFailed);
                      onToast("The draw is done");
                    },
                  },
                )
              }
            >
              {drawing && <span className="spinner" aria-hidden="true" />}
              {drawing ? "Drawing…" : "Draw names"}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  const opened = progress?.opened ?? 0;
  const closeConfirm = () => {
    setConfirming(false);
    setMustConfirm(false);
    run.reset();
  };
  const drawAgain = () => {
    run.mutate(opened > 0 || mustConfirm ? { confirm: true } : {}, {
      onSuccess: (answer) => {
        setConfirming(false);
        setMustConfirm(false);
        setMailsFailed(answer.mailsFailed);
        onToast("The new draw is done");
      },
      onError: (error) => {
        if (error instanceof ApiError && error.needsConfirmation) setMustConfirm(true);
      },
    });
  };

  return (
    <Card>
      <CardContent>
        <PanelHead
          title={exchange.status === "ended" ? "The exchange ended" : "The draw is done"}
        />
        {progress && (
          <p className="text-lg text-ink-2">
            <b className="font-semibold text-ink tabular-nums">{progress.opened}</b> of{" "}
            <b className="font-semibold text-ink tabular-nums">{progress.members}</b> opened their
            match.
          </p>
        )}

        {mailsFailed > 0 && (
          <Alert className="mt-3.5">
            <Mail aria-hidden="true" />
            <AlertTitle className={ALERT_TITLE}>
              {mailsFailed === 1 ? "1 email did not send" : `${mailsFailed} emails did not send`}
            </AlertTitle>
            <AlertDescription className={ALERT_TEXT}>
              The draw is saved. Tell everyone that their match is ready.
            </AlertDescription>
          </Alert>
        )}

        <div className="mt-[18px] flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            className="max-lg:flex-auto"
            onClick={onViewAssignments}
          >
            <Eye data-icon="inline-start" aria-hidden="true" />
            View all assignments
          </Button>
          {exchange.status === "drawn" && (
            <Button
              type="button"
              variant="secondary"
              disabled={locked}
              className="max-lg:flex-auto"
              onClick={() => setConfirming(true)}
            >
              Draw again
            </Button>
          )}
        </div>
      </CardContent>

      <OrganizeDialog
        open={confirming}
        title="Draw again?"
        text={drawAgainText(opened, progress?.members ?? 0)}
        busy={run.isPending}
        onClose={closeConfirm}
        actions={
          <>
            <Button type="button" variant="ghost" disabled={run.isPending} onClick={closeConfirm}>
              Keep this draw
            </Button>
            <Button type="button" variant="destructive-fill" disabled={locked} onClick={drawAgain}>
              {run.isPending && <span className="spinner" aria-hidden="true" />}
              Draw again
            </Button>
          </>
        }
      >
        {run.isError && (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle className={ALERT_TITLE}>
              {mustConfirm ? "Someone opened their match" : "The draw did not finish"}
            </AlertTitle>
            <AlertDescription className={ALERT_TEXT}>
              {mustConfirm ? "Press Draw again to confirm the new draw." : apiMessage(run.error)}
            </AlertDescription>
          </Alert>
        )}
      </OrganizeDialog>
    </Card>
  );
}

/**
 * Follows a press and hold on one button. The ring of the button fills in `HOLD_MS` through
 * the CSS property `--p`; `shown` is true from the full ring until the release. A person who
 * asked for reduced motion gets `shown` at the press. The hold also ends when the window loses
 * the focus or the tab goes to the background.
 */
function useHold() {
  const button = useRef<HTMLButtonElement>(null);
  const frame = useRef(0);
  const [live, setLive] = useState(false);
  const [shown, setShown] = useState(false);

  const release = useCallback(() => {
    cancelAnimationFrame(frame.current);
    button.current?.style.setProperty("--p", "0");
    setLive(false);
    setShown(false);
  }, []);

  const press = () => {
    if (live) return;
    setLive(true);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      button.current?.style.setProperty("--p", "1");
      setShown(true);
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / HOLD_MS);
      button.current?.style.setProperty("--p", progress.toFixed(3));
      if (progress >= 1) setShown(true);
      else frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", release);
    return () => {
      window.removeEventListener("blur", release);
      document.removeEventListener("visibilitychange", release);
      cancelAnimationFrame(frame.current);
    };
  }, [release]);

  return { button, live, shown, press, release };
}

const ASSIGN_ROW =
  "grid grid-cols-[minmax(0,1fr)_1rem_minmax(0,1fr)] items-center gap-2.5 text-base font-semibold text-ink";

/**
 * The hold-to-view content: the only place of the app that shows every pair. The pairs are
 * read when this screen opens, but no name is in the page until the person holds the button
 * for 1.4 s, and the names leave the page at the release. The list keeps its height, so the
 * screen does not jump. It sits in a dialog on a desktop and on its own page on a phone.
 */
export function AllAssignments({
  exchangeId,
  members,
}: {
  exchangeId: string;
  members: readonly Member[];
}) {
  const assignments = useAssignments(exchangeId, true);
  const hold = useHold();
  const memberById = new Map(members.map((member) => [member.id, member]));
  const pairs = [...(assignments.data?.assignments ?? [])].sort((a, b) =>
    a.santa.displayName.localeCompare(b.santa.displayName),
  );
  const ready = assignments.isSuccess && pairs.length > 0;

  const person = (who: PairMember) => {
    const member = memberById.get(who.memberId);
    return member ? (
      <MemberAvatar member={member} />
    ) : (
      <Avatar name={who.displayName} color="sky" />
    );
  };

  return (
    <>
      <Alert variant="accent">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle className={ALERT_TITLE}>
          This shows every match, and who buys for you.
        </AlertTitle>
        <AlertDescription className={ALERT_TEXT}>Keep the screen to yourself.</AlertDescription>
      </Alert>

      {assignments.isError ? (
        <Alert variant="destructive">
          <CloudOff aria-hidden="true" />
          <AlertTitle className={ALERT_TITLE}>The assignments did not load</AlertTitle>
          <AlertDescription className={ALERT_TEXT}>
            {apiMessage(assignments.error)}
          </AlertDescription>
          <div className="col-start-2 mt-2.5">
            <Button type="button" variant="secondary" onClick={() => void assignments.refetch()}>
              Try again
            </Button>
          </div>
        </Alert>
      ) : (
        <>
          <div className="flex items-center gap-4 max-lg:gap-3.5">
            <button
              ref={hold.button}
              type="button"
              disabled={!ready}
              aria-label="Hold to show every assignment"
              aria-pressed={hold.shown}
              className={cn(
                "hold-button cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50",
                hold.live && "is-live",
                hold.shown && "is-on",
              )}
              onPointerDown={(event) => {
                // No text selection and no drag while the person holds; the focus stays here.
                event.preventDefault();
                event.currentTarget.focus();
                hold.press();
              }}
              onPointerUp={hold.release}
              onPointerCancel={hold.release}
              onPointerLeave={hold.release}
              onKeyDown={(event) => {
                if (event.key !== " " && event.key !== "Enter") return;
                event.preventDefault();
                if (!event.repeat) hold.press();
              }}
              onKeyUp={hold.release}
              onBlur={hold.release}
              onContextMenu={(event) => event.preventDefault()}
            >
              <span className="hold-ring" aria-hidden="true" />
              <span className="hold-core">
                <Hand className="size-5" aria-hidden="true" />
              </span>
            </button>
            <div aria-live="polite">
              <p className="text-lg font-semibold text-ink">
                {hold.shown ? "Showing every match" : "Hold to show"}
              </p>
              <p className="text-sm text-ink-2">
                {assignments.isPending
                  ? "Loading the assignments…"
                  : hold.shown
                    ? "Release to hide the list."
                    : "Keep the button pressed until the ring is full."}
              </p>
            </div>
          </div>

          <div>
            <div className={cn(ASSIGN_ROW, "min-h-9 text-xs font-medium text-ink-2")}>
              <span>Santa</span>
              <span />
              <span className="text-right">Buys for</span>
            </div>
            {hold.shown ? (
              <ul>
                {pairs.map((pair) => (
                  <li
                    key={pair.santa.memberId}
                    className={cn(ASSIGN_ROW, "h-14 border-t border-line")}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      {person(pair.santa)}
                      <span className="truncate">{pair.santa.displayName}</span>
                    </span>
                    <ArrowRight className="size-3.5 text-ink-2" aria-label="buys for" />
                    <span className="flex min-w-0 items-center justify-end gap-2.5">
                      <span className="truncate">{pair.recipient.displayName}</span>
                      {person(pair.recipient)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div aria-hidden="true" style={{ height: `${Math.max(pairs.length, 2) * 3.5}rem` }} />
            )}
          </div>
        </>
      )}
    </>
  );
}
