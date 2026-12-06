import type { Exchange, ExchangeProgress, Member } from "@secret-santa/shared";
import { cn } from "cn";
import {
  Check,
  CircleCheck,
  CloudOff,
  Eye,
  PartyPopper,
  Send,
  Sparkles,
  Users,
} from "lucide-react";
import { useState } from "react";
import {
  apiMessage,
  MemberAvatar,
  OrganizeDialog,
  type OrganizeStep,
  PanelHead,
  SAVED_BUTTON,
  SkeletonCard,
} from "@/components/organize-shared";
import { StateBlock } from "@/components/state-block";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatPartyShort } from "@/lib/format";
import { type DashboardStat, dashboardStats, memberLabel, nudgesOf } from "@/lib/organize-format";
import { useEndExchange, useOrganizeBusy, useResendInvite } from "@/lib/organize-queries";

const STATS = "grid grid-cols-2 gap-2.5 lg:grid-cols-5 lg:gap-3";
const COLUMNS =
  "grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4";
const PANEL_TEXT = "text-base text-ink-2";
const PANEL_ACTIONS = "mt-3.5 flex flex-wrap gap-2";

/**
 * Whether the dashboard offers "End the exchange". The end opens The Reveal, and that screen
 * comes with its own ticket (14, issue #18). Until it exists an end would only lock the
 * exchange, and nothing takes an end back. So the panel stays hidden: the change that adds
 * The Reveal sets this to true, or removes it. The route of the end works already.
 */
const REVEAL_EXISTS: boolean = false;

/**
 * The organizer dashboard, the first screen of Organize: five counts, the people who still
 * need a nudge, and the controls of the current state. Before the draw that is the way to the
 * draw; after it, the hold-to-view list and, when The Reveal exists (`REVEAL_EXISTS`), the end
 * of the exchange. An ended exchange shows the counts and the hold-to-view list only. No part of it shows a pair, and a gift shows as
 * a count, never next to a name. `progress` gives the gift counts after the draw; the
 * dashboard does not wait for it, and without it the two gift tiles show a dash.
 * `onOpenStep` opens one step of Settings; `onViewAssignments` opens the hold-to-view screen.
 */
export function OrganizeDashboard({
  exchange,
  members,
  progress,
  onOpenStep,
  onViewAssignments,
}: {
  exchange: Exchange;
  members: readonly Member[];
  progress: ExchangeProgress | undefined;
  onOpenStep: (step: OrganizeStep) => void;
  onViewAssignments: () => void;
}) {
  const drawn = exchange.status !== "setup";
  const stats = dashboardStats(members, drawn, progress);
  const assignments = (
    <Card>
      <CardContent>
        <PanelHead title="All assignments" />
        <p className={PANEL_TEXT}>
          Hidden until you hold a button. The list shows your own match too.
        </p>
        <div className={PANEL_ACTIONS}>
          <Button
            type="button"
            variant="secondary"
            className="max-lg:flex-auto"
            onClick={onViewAssignments}
          >
            <Eye data-icon="inline-start" aria-hidden="true" />
            View all assignments
          </Button>
        </div>
      </CardContent>
    </Card>
  );

  if (exchange.status === "ended") {
    return (
      <div className="flex min-w-0 flex-col gap-3.5 lg:gap-4">
        {/* A note, not an alert: the banner stays for good and must not interrupt a reader. */}
        <Alert variant="ok" role="note">
          <Sparkles aria-hidden="true" />
          <AlertTitle className="text-base font-semibold">
            {exchange.endedAt
              ? `The exchange ended on ${formatPartyShort(exchange.endedAt)}`
              : "The exchange ended"}
          </AlertTitle>
          <AlertDescription className={PANEL_TEXT}>
            The Reveal is open. Each person sees their own Santa, and nobody sees another person’s
            Santa.
          </AlertDescription>
        </Alert>
        <StatTiles stats={stats} />
        {assignments}
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-3.5 lg:gap-4">
      <StatTiles stats={stats} />
      <div className={COLUMNS}>
        <NudgePanel exchange={exchange} members={members} onInvite={() => onOpenStep("people")} />
        <div className="flex min-w-0 flex-col gap-3.5">
          {drawn ? (
            <>
              {assignments}
              {REVEAL_EXISTS && (
                <EndPanel
                  exchange={exchange}
                  people={members.filter((member) => member.inDraw === true).length}
                />
              )}
            </>
          ) : (
            // The draw needs a second person: until then the nudge panel asks for an invite.
            members.length > 1 && (
              <Card>
                <CardContent>
                  <PanelHead title="The draw" />
                  <p className={PANEL_TEXT}>
                    Not drawn yet. A person who has not accepted stays out of the draw.
                  </p>
                  <div className={PANEL_ACTIONS}>
                    <Button
                      type="button"
                      className="max-lg:flex-auto"
                      onClick={() => onOpenStep("draw")}
                    >
                      Open the draw
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * The five count tiles: the number in the display serif, "of N", and a bar. A full count turns
 * green with a check. A count that waits for the draw shows a dash and "after the draw"; a
 * count that is not read shows a dash before "of N".
 */
function StatTiles({ stats }: { stats: readonly DashboardStat[] }) {
  return (
    <ul aria-label="Progress of the exchange" className={STATS}>
      {stats.map(({ label, count, total }) => {
        const open = count === null || total === null;
        const done = !open && total > 0 && count >= total;
        const percent = open || total === 0 ? 0 : Math.min(100, Math.round((count / total) * 100));
        return (
          <li
            key={label}
            className="min-w-0 rounded-xl bg-surface px-4 pt-3.5 pb-4 shadow-card max-lg:first:col-span-2"
          >
            <p className="truncate text-sm text-ink-2">{label}</p>
            <p
              className={cn(
                "mt-1.5 flex items-baseline gap-[7px] font-display text-3xl font-medium tracking-[-0.02em] tabular-nums",
                open ? "text-ink-3" : "text-ink",
              )}
            >
              {open ? "–" : count}
              <span
                className={cn(
                  "font-sans text-sm font-medium tracking-normal",
                  open ? "text-ink-3" : "text-ink-2",
                )}
              >
                {total === null ? "after the draw" : `of ${total}`}
              </span>
              {done && (
                <CircleCheck
                  className="ml-auto size-[18px] self-center text-ok"
                  aria-hidden="true"
                />
              )}
            </p>
            {/* The text above says the count; the bar only draws it. */}
            <span
              aria-hidden="true"
              className="mt-3 block h-[5px] overflow-hidden rounded-full bg-surface-3"
            >
              <span
                className={cn("block h-full rounded-full", done ? "bg-ok" : "bg-ink-2")}
                style={{ width: `${percent}%` }}
              />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * "Needs a nudge": one row for each person who has not accepted, has no wishlist, or has not
 * opened their match, with "Resend" for an invite. The button of a sent invite turns into a
 * green "Sent" until the dashboard closes; a second press sends the invite again.
 */
function NudgePanel({
  exchange,
  members,
  onInvite,
}: {
  exchange: Exchange;
  members: readonly Member[];
  onInvite: () => void;
}) {
  const resend = useResendInvite(exchange.id);
  const locked = useOrganizeBusy(exchange.id);
  const [sent, setSent] = useState<readonly string[]>([]);

  const drawn = exchange.status === "drawn";
  // The organizer is always a member. With nobody else, the only next step is an invite.
  const alone = members.length <= 1;
  const nudges = alone ? [] : nudgesOf(members, drawn);
  const pill =
    nudges.length === 0
      ? undefined
      : `${nudges.length} ${nudges.length === 1 ? "person" : "people"}`;

  return (
    <Card>
      <CardContent>
        <PanelHead title="Needs a nudge" pill={pill} />

        {resend.isError && (
          <Alert variant="destructive" className="mb-2">
            <CloudOff aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">The invite did not send</AlertTitle>
            <AlertDescription className={PANEL_TEXT}>{apiMessage(resend.error)}</AlertDescription>
          </Alert>
        )}

        {alone ? (
          <StateBlock
            icon={Users}
            title="No people yet"
            text="Invite your family to start."
            actions={
              <Button type="button" onClick={onInvite}>
                Invite people
              </Button>
            }
          />
        ) : nudges.length === 0 ? (
          <StateBlock
            ok
            icon={PartyPopper}
            title="Nobody needs a nudge"
            text={
              drawn
                ? "Everyone accepted, started a wishlist, and opened their match."
                : "Everyone accepted and started a wishlist."
            }
          />
        ) : (
          <>
            <ul className="flex flex-col">
              {nudges.map(({ member, why }) => {
                const who = memberLabel(member);
                const done = sent.includes(member.id);
                const sending = resend.isPending && resend.variables === member.id;
                return (
                  <li
                    key={member.id}
                    className="grid min-h-[60px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t border-line py-[9px] first:border-t-0"
                  >
                    <MemberAvatar member={member} />
                    <div className="flex min-w-0 flex-col gap-0.5 leading-[1.3]">
                      <p className="truncate text-base font-semibold text-ink">{who}</p>
                      <p className="truncate text-xs text-ink-2">{why}</p>
                    </div>
                    {!member.accepted && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={locked}
                        className={done ? SAVED_BUTTON : undefined}
                        aria-label={
                          done
                            ? `The invite to ${who} is sent. Send it again`
                            : `Resend the invite to ${who}`
                        }
                        onClick={() => {
                          // A new try takes the "Sent" of an earlier one back: if it fails,
                          // the row must not say that it went.
                          setSent((ids) => ids.filter((id) => id !== member.id));
                          resend.mutate(member.id, {
                            onSuccess: () => setSent((ids) => [...ids, member.id]),
                          });
                        }}
                      >
                        {sending ? (
                          <span className="spinner" aria-hidden="true" />
                        ) : done ? (
                          <Check data-icon="inline-start" aria-hidden="true" />
                        ) : (
                          <Send data-icon="inline-start" aria-hidden="true" />
                        )}
                        {done ? "Sent" : "Resend"}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
            {drawn && (
              <p className="mt-2.5 text-sm text-ink-2">
                Gifts show as counts only, so that no match leaks.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * "End the exchange" with its confirmation. The end opens The Reveal for the `people` of the
 * draw, and nothing takes it back. The panel leaves the page when the exchange has ended.
 */
function EndPanel({ exchange, people }: { exchange: Exchange; people: number }) {
  const end = useEndExchange(exchange.id);
  const locked = useOrganizeBusy(exchange.id);
  const [confirming, setConfirming] = useState(false);

  const close = () => {
    setConfirming(false);
    end.reset();
  };

  return (
    <Card>
      <CardContent>
        <PanelHead title="End the exchange" />
        <p className={PANEL_TEXT}>The Reveal then shows each person who their Santa was.</p>
        <div className={PANEL_ACTIONS}>
          <Button
            type="button"
            variant="destructive"
            disabled={locked}
            className="max-lg:flex-auto"
            onClick={() => setConfirming(true)}
          >
            End the exchange
          </Button>
        </div>
      </CardContent>

      <OrganizeDialog
        open={confirming}
        title="End the exchange?"
        text={`The Reveal opens for all ${people} people. Each person sees who their Santa was. Elf Mail closes. You cannot undo this.`}
        busy={end.isPending}
        onClose={close}
        actions={
          <>
            <Button type="button" variant="ghost" disabled={end.isPending} onClick={close}>
              Keep it open
            </Button>
            <Button
              type="button"
              variant="destructive-fill"
              disabled={locked}
              onClick={() => end.mutate()}
            >
              {end.isPending && <span className="spinner" aria-hidden="true" />}
              End the exchange
            </Button>
          </>
        }
      >
        {end.isError && (
          <Alert variant="destructive">
            <CloudOff aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">The exchange did not end</AlertTitle>
            <AlertDescription className={PANEL_TEXT}>{apiMessage(end.error)}</AlertDescription>
          </Alert>
        )}
      </OrganizeDialog>
    </Card>
  );
}

const SKELETON_TILES = ["a", "b", "c", "d", "e"] as const;

/** The static loading skeleton of the dashboard: five tiles, then the panels. */
export function DashboardSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading Organize"
      className="flex min-w-0 flex-col gap-3.5 lg:gap-4"
    >
      <span className="sr-only">Loading</span>
      <div aria-hidden="true" className={STATS}>
        {SKELETON_TILES.map((key) => (
          <span
            key={key}
            className="block h-[100px] rounded-xl bg-surface-2 max-lg:first:col-span-2 lg:h-[104px]"
          />
        ))}
      </div>
      <div className={COLUMNS}>
        <SkeletonCard rows={3} />
        <div className="hidden min-w-0 flex-col gap-3.5 lg:flex">
          <SkeletonCard rows={2} />
          <SkeletonCard rows={2} />
        </div>
      </div>
    </div>
  );
}
