import type {
  DrawBody,
  DrawCheck,
  DrawPair,
  Exchange,
  ExchangeProgress,
  Exclusion,
  Member,
  PairMember,
} from "@secret-santa/shared";
import { cn } from "cn";
import {
  ArrowRight,
  Clock,
  CloudOff,
  Eye,
  Hand,
  Mail,
  MoonStar,
  TriangleAlert,
  Users,
} from "lucide-react";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/avatar";
import { useNow } from "@/components/draw-night";
import { DrawPreview } from "@/components/draw-preview";
import {
  apiMessage,
  BlockingPairsAlert,
  FieldErrorMessage,
  type MailResult,
  MemberAvatar,
  OrganizeDialog,
  type OrganizeStep,
  PanelHead,
  SegmentedSwitch,
} from "@/components/organize-shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t } from "@/i18n";
import { ApiError } from "@/lib/api";
import { defaultDrawFields, formatTimeLeft, validateDrawTime } from "@/lib/draw-night";
import { formatClock, formatDrawMoment } from "@/lib/format";
import {
  drawAgainText,
  formatWaitingHeadline,
  memberLabel,
  splitIsoToLocalDateTime,
} from "@/lib/organize-format";
import {
  useAssignments,
  useOrganizeBusy,
  usePreviewDraw,
  useRemoveExclusion,
  useRunDraw,
  useUpdateExchange,
} from "@/lib/organize-queries";
import { useDrawTimeReads } from "@/lib/queries";

/** The time a person holds the control before the assignments show. */
const HOLD_MS = 1400;

const ALERT_TITLE = "text-base font-semibold";
const ALERT_TEXT = "text-base text-ink-2";

/**
 * The Draw step. "Draw names" and "Draw now" save nothing: they open the preview of the draw
 * (`DrawPreview`), where the organizer pins pairs, draws again, and uses a draw.
 * Before the draw the step switches between "Draw now" (the people who are in the draw
 * but have not joined yet, or the reason why no draw is possible, and "Draw names") and "Draw
 * Night" (the form of the draw time). With a draw time it shows Draw Night: the time, "Change the
 * time", "Draw now", and "Cancel Draw Night", or that the app could not draw at the time. After
 * the draw it shows how many people opened their match, the mails of Draw Night that did not send
 * (`mailsFailed`), "View all assignments" and "Draw again" with a confirmation. `progress` gives
 * the counts; `onViewAssignments` opens the hold-to-view screen. `onDone` gets the toast text and
 * the mail result of a finished draw.
 */
export function DrawPanel({
  exchange,
  members,
  exclusions,
  drawCheck,
  progress,
  mailsFailed = 0,
  youId,
  onDone,
  onSelectStep,
  onViewAssignments,
}: {
  exchange: Exchange;
  members: readonly Member[];
  youId: string;
  exclusions: readonly Exclusion[];
  drawCheck: DrawCheck | undefined;
  progress: ExchangeProgress | undefined;
  mailsFailed?: number;
  onDone: (message: string, result: MailResult) => void;
  onSelectStep: (step: OrganizeStep) => void;
  onViewAssignments: () => void;
}) {
  const run = useRunDraw(exchange.id);
  const preview = usePreviewDraw(exchange.id);
  // The first preview of the draw. While it is there, the step shows the preview.
  const [draft, setDraft] = useState<readonly DrawPair[] | null>(null);
  const removeExclusion = useRemoveExclusion(exchange.id);
  // Both come from the mutation cache, so they hold after a step change during a request.
  const locked = useOrganizeBusy(exchange.id);
  const [confirming, setConfirming] = useState(false);
  // The API asked for the confirmation (409 with `needsConfirmation`): the next request has it.
  const [mustConfirm, setMustConfirm] = useState(false);
  // "Draw Night" of the switch: the form of the draw time instead of "Draw names".
  const [night, setNight] = useState(false);
  // At the draw time the page reads the exchange again; the API draws on that read.
  useDrawTimeReads(exchange.id, exchange);

  // `mutateAsync`, not `mutate` with callbacks: its promise settles also when a step switch
  // unmounted this panel during the draw, so the page still gets the toast and the mail notice.
  const draw = (body: DrawBody, message: string) =>
    run.mutateAsync(body).then(
      (answer) => {
        setConfirming(false);
        setMustConfirm(false);
        onDone(message, { saved: "draw", failed: answer.mailsFailed });
      },
      (error: unknown) => {
        if (error instanceof ApiError && error.needsConfirmation) setMustConfirm(true);
      },
    );

  if (exchange.status === "setup") {
    const blocked = drawCheck !== undefined && !drawCheck.ok;
    const waiting = members.filter((member) => !member.accepted);
    if (draft !== null) {
      return (
        <DrawPreview
          exchangeId={exchange.id}
          members={members}
          youId={youId}
          first={draft}
          onClose={() => setDraft(null)}
          onDone={(message, result) => {
            setDraft(null);
            onDone(message, result);
          }}
        />
      );
    }
    const drawError = preview.isError && (
      <Alert variant="destructive">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle className={ALERT_TITLE}>{t.draw.didNotStart}</AlertTitle>
        <AlertDescription className={ALERT_TEXT}>
          {preview.error instanceof ApiError ? preview.error.message : t.draw.nothingSaved}
        </AlertDescription>
      </Alert>
    );
    // Removing an exclusion of the alert below, the fix of a draw that is not possible.
    const blocking = drawCheck !== undefined && blocked && (
      <>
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
          <Alert variant="destructive">
            <CloudOff aria-hidden="true" />
            <AlertTitle className={ALERT_TITLE}>{t.exclusions.notRemoved}</AlertTitle>
            <AlertDescription className={ALERT_TEXT}>
              {apiMessage(removeExclusion.error)}
            </AlertDescription>
          </Alert>
        )}
      </>
    );
    const drawNow = (label: string) => (
      <Button
        type="button"
        size="lg"
        variant={label === t.draw.drawNames ? "default" : "secondary"}
        disabled={locked || blocked}
        className="max-lg:flex-auto"
        // Nothing is saved yet: the button opens the preview, and "Use this draw" there saves.
        onClick={() =>
          void preview.mutateAsync({}).then(
            (answer) => setDraft(answer.pairs),
            () => undefined,
          )
        }
      >
        {preview.isPending && <span className="spinner" aria-hidden="true" />}
        {preview.isPending ? t.draw.drawing : label}
      </Button>
    );

    if (exchange.drawAt) {
      return (
        <DrawNightPanel
          exchange={exchange}
          drawAt={exchange.drawAt}
          waiting={waiting.length}
          alerts={
            <>
              {drawError}
              {blocking}
            </>
          }
          drawNow={drawNow(t.draw.drawNow)}
        />
      );
    }

    return (
      <Card>
        <CardContent>
          <h2 className="text-xl leading-[1.15] font-semibold tracking-[-0.015em] text-ink">
            {t.draw.drawNames}
          </h2>
          <p className="mt-1.5 text-base text-ink-2">{t.draw.explain}</p>
          <WhenSwitch night={night} onChange={setNight} />

          {night ? (
            <DrawTimeForm exchange={exchange} />
          ) : (
            <div className="mt-3.5 flex flex-col gap-3.5">
              {drawError}
              {blocking}
              {!blocked && waiting.length > 0 && (
                <Alert variant="accent">
                  <Users aria-hidden="true" />
                  <AlertTitle className={cn(ALERT_TITLE, "break-words")}>
                    {formatWaitingHeadline(waiting.map(memberLabel))}
                  </AlertTitle>
                  <AlertDescription className={ALERT_TEXT}>
                    {waiting.length === 1 ? t.draw.waitingOne : t.draw.waitingMany}
                  </AlertDescription>
                </Alert>
              )}
              {!blocked && (
                <div className="mt-1 flex flex-wrap gap-2">{drawNow(t.draw.drawNames)}</div>
              )}
            </div>
          )}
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
  const drawAgain = () =>
    void draw(opened > 0 || mustConfirm ? { confirm: true } : {}, t.people.newDrawDone);

  return (
    <Card>
      <CardContent>
        <PanelHead title={exchange.status === "ended" ? t.dashboard.ended : t.rules.drawDone} />
        {progress && (
          <p className="text-lg text-ink-2">
            {t.draw.openedOf(
              <b className="font-semibold text-ink tabular-nums">{progress.opened}</b>,
              <b className="font-semibold text-ink tabular-nums">{progress.inDraw}</b>,
            )}
          </p>
        )}
        {mailsFailed > 0 && (
          <Alert className="mt-3.5">
            <Mail aria-hidden="true" />
            <AlertTitle className={ALERT_TITLE}>{t.organize.mailsFailed(mailsFailed)}</AlertTitle>
            <AlertDescription className={ALERT_TEXT}>{t.draw.drewOnNight}</AlertDescription>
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
            {t.dashboard.viewAll}
          </Button>
          {exchange.status === "drawn" && (
            <Button
              type="button"
              variant="secondary"
              disabled={locked}
              className="max-lg:flex-auto"
              onClick={() => setConfirming(true)}
            >
              {t.people.drawAgain}
            </Button>
          )}
        </div>
      </CardContent>

      <OrganizeDialog
        open={confirming}
        title={t.people.drawAgainTitle}
        text={drawAgainText(progress)}
        busy={run.isPending}
        onClose={closeConfirm}
        actions={
          <>
            <Button type="button" variant="ghost" disabled={run.isPending} onClick={closeConfirm}>
              {t.people.keepDraw}
            </Button>
            <Button type="button" variant="destructive-fill" disabled={locked} onClick={drawAgain}>
              {run.isPending && <span className="spinner" aria-hidden="true" />}
              {t.people.drawAgain}
            </Button>
          </>
        }
      >
        {run.isError && (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden="true" />
            <AlertTitle className={ALERT_TITLE}>
              {mustConfirm ? t.draw.someoneOpened : t.people.drawNotFinished}
            </AlertTitle>
            <AlertDescription className={ALERT_TEXT}>
              {mustConfirm ? t.draw.pressToConfirm : apiMessage(run.error)}
            </AlertDescription>
          </Alert>
        )}
      </OrganizeDialog>
    </Card>
  );
}

/** The switch of the Draw step before the draw: "Draw now" or "Draw Night" at a set time. */
function WhenSwitch({ night, onChange }: { night: boolean; onChange: (night: boolean) => void }) {
  return (
    <SegmentedSwitch
      label={t.draw.when}
      name="draw-when"
      className="mt-4 lg:inline-flex"
      value={night ? "night" : "now"}
      options={[
        { value: "now", label: t.draw.drawNow },
        {
          value: "night",
          label: (
            <>
              <MoonStar className="size-3.5" aria-hidden="true" />
              {t.drawNight.label}
            </>
          ),
        },
      ]}
      onChange={(value) => onChange(value === "night")}
    />
  );
}

/**
 * The date and the time of Draw Night, saved with `PATCH /api/exchanges/:id`. A new time starts
 * at tomorrow 19:00; a change starts at the time that is set, and `onCancel` keeps it.
 */
function DrawTimeForm({ exchange, onCancel }: { exchange: Exchange; onCancel?: () => void }) {
  const update = useUpdateExchange(exchange.id);
  const locked = useOrganizeBusy(exchange.id);
  const [fields, setFields] = useState(() =>
    exchange.drawAt ? splitIsoToLocalDateTime(exchange.drawAt) : defaultDrawFields(),
  );
  const [error, setError] = useState<string>();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = validateDrawTime(fields.date, fields.time, exchange.partyAt);
    setError(result.ok ? undefined : result.error);
    if (result.ok) update.mutate({ drawAt: result.drawAt }, { onSuccess: onCancel });
  };
  const change = (next: { date: string; time: string }) => {
    setFields(next);
    setError(undefined);
    if (update.isError) update.reset();
  };

  return (
    <form noValidate className="mt-3.5 grid gap-3" onSubmit={submit}>
      {update.isError && (
        <Alert variant="destructive">
          <CloudOff aria-hidden="true" />
          <AlertTitle className={ALERT_TITLE}>{t.draw.timeNotSaved}</AlertTitle>
          <AlertDescription className={ALERT_TEXT}>{apiMessage(update.error)}</AlertDescription>
        </Alert>
      )}
      <div className="grid grid-cols-2 items-start gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="draw-date" className="text-sm font-medium text-ink-2">
            {t.draw.date}
          </Label>
          <Input
            id="draw-date"
            type="date"
            value={fields.date}
            aria-invalid={error !== undefined}
            onChange={(event) => change({ ...fields, date: event.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="draw-time" className="text-sm font-medium text-ink-2">
            {t.draw.time}
          </Label>
          <Input
            id="draw-time"
            type="time"
            value={fields.time}
            aria-invalid={error !== undefined}
            onChange={(event) => change({ ...fields, time: event.target.value })}
          />
        </div>
      </div>
      {error && <FieldErrorMessage message={error} />}
      <p className="text-sm text-ink-2">{t.draw.countdownExplain}</p>
      <div className="mt-0.5 flex flex-wrap gap-2">
        <Button type="submit" size="lg" disabled={locked} className="max-lg:w-full">
          {update.isPending && <span className="spinner" aria-hidden="true" />}
          {update.isPending ? t.common.saving : t.draw.setTime}
        </Button>
        {onCancel && (
          <Button
            type="button"
            variant="ghost"
            size="lg"
            className="max-lg:w-full"
            onClick={onCancel}
          >
            {t.draw.keepTime}
          </Button>
        )}
      </div>
    </form>
  );
}

/**
 * The Draw step with a draw time: when the app draws, who is not in yet (a count), and "Change
 * the time", "Draw now", and "Cancel Draw Night". After the time, when the app found no draw,
 * it says so above the reason (`alerts`). `drawNow` is the button of the draw by hand.
 */
function DrawNightPanel({
  exchange,
  drawAt,
  waiting,
  alerts,
  drawNow,
}: {
  exchange: Exchange;
  drawAt: string;
  waiting: number;
  alerts: ReactNode;
  drawNow: ReactNode;
}) {
  const update = useUpdateExchange(exchange.id);
  const locked = useOrganizeBusy(exchange.id);
  const [changing, setChanging] = useState(false);
  const now = useNow(30_000);
  const left = Date.parse(drawAt) - now;
  const late = left <= 0;
  const clock = formatClock(drawAt);

  return (
    <Card>
      <CardContent>
        <PanelHead title={t.drawNight.label} pill={late ? undefined : formatTimeLeft(left)} />
        <p className="text-xl leading-[1.15] font-semibold tracking-[-0.015em] text-ink">
          {late ? t.drawHero.didNotRun : formatDrawMoment(drawAt)}
        </p>
        <p className="mt-1.5 text-base text-ink-2">
          {late ? t.draw.notPossibleAt(clock) : t.draw.drawsAtThisTime}
        </p>

        {changing ? (
          <DrawTimeForm exchange={exchange} onCancel={() => setChanging(false)} />
        ) : (
          <>
            <div className="mt-3.5 flex flex-col gap-3.5 empty:hidden">
              {!late && waiting > 0 && (
                <Alert variant="accent">
                  <Users aria-hidden="true" />
                  <AlertTitle className={ALERT_TITLE}>
                    {waiting === 1 ? t.draw.oneNotAccepted : t.draw.manyNotAccepted(waiting)}
                  </AlertTitle>
                  <AlertDescription className={ALERT_TEXT}>
                    {t.draw.allInAt(clock)}
                  </AlertDescription>
                </Alert>
              )}
              {alerts}
              {update.isError && (
                <Alert variant="destructive">
                  <CloudOff aria-hidden="true" />
                  <AlertTitle className={ALERT_TITLE}>{t.draw.notCancelled}</AlertTitle>
                  <AlertDescription className={ALERT_TEXT}>
                    {apiMessage(update.error)}
                  </AlertDescription>
                </Alert>
              )}
            </div>
            <div className="mt-[18px] flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="lg"
                disabled={locked}
                className="max-lg:flex-auto"
                onClick={() => setChanging(true)}
              >
                <Clock data-icon="inline-start" aria-hidden="true" />
                {t.drawHero.changeTime}
              </Button>
              {drawNow}
              <Button
                type="button"
                variant="ghost"
                size="lg"
                disabled={locked}
                className="max-lg:flex-auto"
                onClick={() => update.mutate({ drawAt: null })}
              >
                {t.draw.cancelNight}
              </Button>
            </div>
          </>
        )}
      </CardContent>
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
      <Avatar name={who.displayName} color="sky" character={null} />
    );
  };

  return (
    <>
      <Alert variant="accent">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle className={ALERT_TITLE}>{t.draw.ownMatchToo}</AlertTitle>
        <AlertDescription className={ALERT_TEXT}>{t.draw.keepToYourself}</AlertDescription>
      </Alert>

      {assignments.isError ? (
        <Alert variant="destructive">
          <CloudOff aria-hidden="true" />
          <AlertTitle className={ALERT_TITLE}>{t.draw.assignmentsFailed}</AlertTitle>
          <AlertDescription className={ALERT_TEXT}>
            {apiMessage(assignments.error)}
          </AlertDescription>
          <div className="col-start-2 mt-2.5">
            <Button type="button" variant="secondary" onClick={() => void assignments.refetch()}>
              {t.common.tryAgain}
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
              aria-label={t.draw.holdLabel}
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
                {hold.shown ? t.draw.showing : t.draw.holdToShow}
              </p>
              <p className="text-sm text-ink-2">
                {assignments.isPending
                  ? t.draw.loadingAssignments
                  : hold.shown
                    ? t.draw.release
                    : t.draw.keepPressed}
              </p>
            </div>
          </div>

          <div>
            <div className={cn(ASSIGN_ROW, "min-h-9 text-xs font-medium text-ink-2")}>
              <span>{t.exclusions.santa}</span>
              <span />
              <span className="text-right">{t.draw.buysFor}</span>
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
                    <ArrowRight className="size-3.5 text-ink-2" aria-label={t.draw.buysForSr} />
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
