import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import { Check, Clock, Gift, PackageOpen, Send, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { GiftBox } from "@/components/gift-box";
import { PanelHead } from "@/components/organize-shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { intlLocale, t } from "@/i18n";
import { countdownParts, formatDrawWhen, formatWaitingCount } from "@/lib/draw-night";
import { useResendInvites } from "@/lib/organize-queries";

/** Above this many people the tally shows the count without the row of boxes. */
const MAX_TALLY_BOXES = 12;

/** The time now in milliseconds, read again every `stepMs`. */
export function useNow(stepMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), stepMs);
    return () => window.clearInterval(timer);
  }, [stepMs]);
  return now;
}

/** The shut box of the hero before the box is open. */
function ShutBox() {
  return (
    <div className="hero-art">
      <GiftBox
        state="shut"
        name=""
        color="amber"
        character={null}
        scaleClass="[--gs:.7] lg:[--gs:.86]"
      />
    </div>
  );
}

/**
 * The hero of Today before a scheduled draw (Draw Night): the shared countdown to the draw
 * time, the moment, and what the draw waits for as a count without names. The organizer also
 * gets "Resend invites" (to every person who has not accepted) and "Change the time".
 *
 * @example
 * <CountdownHero drawAt={exchange.drawAt} invited={2} accepted={4} />
 */
export function CountdownHero({
  drawAt,
  invited,
  accepted,
  organizer,
}: {
  drawAt: string;
  invited: number;
  accepted: number;
  organizer?: { exchangeId: string; waitingIds: readonly string[] };
}) {
  const now = useNow(1000);
  const parts = countdownParts(Date.parse(drawAt) - now);

  return (
    <section className="hero" aria-label={t.drawNight.label}>
      <ShutBox />
      <div className="hero-text">
        <p className="hero-label">{t.drawHero.opensIn}</p>
        <div className="cd" role="timer">
          {parts.map((part) => (
            <span key={part.unit} className="cd-part">
              <span className="cd-n">{part.value}</span>
              <span className="cd-u">{part.unit}</span>
            </span>
          ))}
        </div>
        <p className="hero-sub">
          {formatDrawWhen(drawAt, new Date(now))}. {formatWaitingCount(invited, accepted)}
        </p>
      </div>
      {organizer && <OrganizerActions {...organizer} />}
    </section>
  );
}

/** "Resend invites" and "Change the time" on the countdown hero of the organizer. */
function OrganizerActions({
  exchangeId,
  waitingIds,
}: {
  exchangeId: string;
  waitingIds: readonly string[];
}) {
  const resend = useResendInvites(exchangeId);
  return (
    <div className="hero-foot">
      {waitingIds.length > 0 && (
        <Button
          type="button"
          variant="glass"
          disabled={resend.isPending || resend.isSuccess}
          onClick={() => resend.mutate(waitingIds)}
        >
          {resend.isPending ? (
            <span className="spinner" aria-hidden="true" />
          ) : resend.isSuccess ? (
            <Check data-icon="inline-start" aria-hidden="true" />
          ) : (
            <Send data-icon="inline-start" aria-hidden="true" />
          )}
          {resend.isSuccess ? t.drawHero.invitesSent : t.drawHero.resendInvites}
        </Button>
      )}
      <Button
        variant="glass"
        render={<Link to="/organize" search={{ step: "draw" }} />}
        nativeButton={false}
      >
        <Clock data-icon="inline-start" aria-hidden="true" />
        {t.drawHero.changeTime}
      </Button>
      {resend.isError && (
        <p role="alert" className="w-full text-sm font-medium text-scene-ink-2">
          {t.drawHero.invitesFailed}
        </p>
      )}
    </div>
  );
}

/**
 * The hero of Today when the draw time passed and the app could not draw: too few people, an
 * invited person without a name, or rules that leave no draw. It names nobody; the organizer
 * opens the Draw step, which says what to change.
 */
export function LateHero({ isOrganizer }: { isOrganizer: boolean }) {
  return (
    <section className="hero" aria-label={t.drawNight.label}>
      <ShutBox />
      <div className="hero-text">
        <p className="hero-label">{t.drawNight.label}</p>
        <h2 className="hero-title">{t.drawHero.didNotRun}</h2>
        <p className="hero-sub">{t.drawHero.didNotRunText}</p>
      </div>
      {isOrganizer && (
        <div className="hero-foot">
          <Button render={<Link to="/organize" search={{ step: "draw" }} />} nativeButton={false}>
            {t.drawHero.openDraw}
          </Button>
        </div>
      )}
    </section>
  );
}

/**
 * The hero of Today after the scheduled draw while the box is shut: "Your match is ready", the
 * button that starts the reveal, and the tally of the group.
 */
export function ReadyHero({
  label,
  tally,
  onOpen,
}: {
  label: string;
  tally: TallyCounts;
  onOpen: () => void;
}) {
  return (
    <section className="hero" aria-label={t.drawNight.label}>
      <ShutBox />
      <div className="hero-text">
        <p className="hero-label">{label}</p>
        <h2 className="hero-title">{t.drawHero.ready}</h2>
        <p className="hero-sub">{t.drawHero.openAlone}</p>
      </div>
      <div className="hero-foot">
        <Button type="button" onClick={onOpen}>
          <Gift data-icon="inline-start" aria-hidden="true" />
          {t.drawHero.openBox}
        </Button>
        <Tally {...tally} />
      </div>
    </section>
  );
}

/**
 * The counts of the tally: `opened` of `total` people of the draw opened their match.
 * `staleSince` is the time of the last count when the reads fail.
 */
export type TallyCounts = { opened: number; total: number; staleSince?: number };

/**
 * The tally of Draw Night: one box per person of the draw, with no name and no order, and the
 * count in words. It never shows who opened, only how many.
 */
function Tally({ opened, total, staleSince, panel = false }: TallyCounts & { panel?: boolean }) {
  const done = total > 0 && opened >= total;
  const boxes = total <= MAX_TALLY_BOXES ? Array.from({ length: total }, (_, index) => index) : [];
  return (
    <div className={cn("tally", panel && "is-panel", done && "is-done")}>
      {boxes.length > 0 && (
        <div className="tally-row" aria-hidden="true">
          {boxes.map((index) => (
            <span key={index} className={cn("tally-box", index < opened && "is-open")}>
              {index < opened ? <PackageOpen className="size-4" /> : <Gift className="size-4" />}
            </span>
          ))}
        </div>
      )}
      <p className="tally-text" aria-live="polite">
        {opened === 0
          ? t.drawHero.nobodyOpened
          : done
            ? t.drawHero.everyoneOpened(<b>{opened}</b>, <b>{total}</b>)
            : t.drawHero.someOpened(opened, <b>{opened}</b>, <b>{total}</b>)}
      </p>
      {staleSince !== undefined && (
        <p className="tally-note">
          <WifiOff className="size-3.5" aria-hidden="true" />
          {t.drawHero.notUpdating(clockOf(staleSince))}
        </p>
      )}
    </div>
  );
}

const clockOf = (time: number) =>
  new Intl.DateTimeFormat(intlLocale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(time);

/** The "Draw Night" card of the rail after the box is open: the tally on a card. */
export function TallyPanel(tally: TallyCounts) {
  return (
    <Card>
      <CardContent>
        <PanelHead title={t.drawNight.label} />
        <Tally {...tally} panel />
      </CardContent>
    </Card>
  );
}
