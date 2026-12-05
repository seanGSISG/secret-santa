import type { Idea } from "@secret-santa/shared";
import { Link } from "@tanstack/react-router";
import { ArrowRight, EyeOff, Heart, List, Plus } from "lucide-react";
import { StateBlock } from "@/components/state-block";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { daysUntil, formatPartyDateTime, formatPartyShort } from "@/lib/format";

/** One bar row of the group progress card. */
export type ProgressRow = {
  label: string;
  count: number;
  total: number;
};

/**
 * The own-wishlist panel on Today, wired to `GET /api/exchanges/:id/ideas/mine`. Shows the
 * `"X of Y bought"` pill and compact rows when ideas exist, or the empty prompt with a link to
 * `/wishlist` when the list is empty.
 *
 * @example
 * <MyWishlistPanel ideas={myIdeas.ideas} boughtCount={myIdeas.boughtCount} />
 */
export function MyWishlistPanel({
  ideas,
  boughtCount,
}: {
  ideas: readonly Idea[];
  boughtCount: number;
}) {
  const empty = ideas.length === 0;
  return (
    <Card>
      <CardContent>
        <div className="mb-2.5 flex min-h-6 flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.005em] whitespace-nowrap text-ink">
            My wishlist
          </h2>
          {!empty && (
            <>
              <span className="inline-flex h-[22px] items-center rounded-full bg-surface-3 px-2 text-xs font-semibold whitespace-nowrap text-ink-2 tabular-nums shadow-[inset_0_0_0_1px_var(--color-line-strong)]">
                {boughtCount} of {ideas.length} bought
              </span>
              <Link
                to="/wishlist"
                className="ml-auto inline-flex items-center justify-end gap-1 rounded-sm text-sm font-semibold whitespace-nowrap text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-lg:-my-2.5 max-lg:min-h-11 max-lg:min-w-11"
              >
                Add idea
                <ArrowRight className="size-3" aria-hidden="true" />
              </Link>
            </>
          )}
        </div>

        {empty ? (
          <StateBlock
            icon={List}
            title="No ideas yet"
            text="Your Santa chooses from this list."
            actions={
              <Button render={<Link to="/wishlist" />} nativeButton={false}>
                <Plus data-icon="inline-start" aria-hidden="true" />
                Add your first idea
              </Button>
            }
          />
        ) : (
          <ul className="flex flex-col">
            {ideas.map((idea) => (
              <li key={idea.id} className="today-mini">
                <span className="today-mini-name">{idea.title}</span>
                {idea.note !== "" && <span className="today-mini-note">{idea.note}</span>}
                {idea.bought && (
                  <span className="today-mini-pill inline-flex h-[22px] items-center rounded-full bg-ok/14 px-2 text-xs font-semibold whitespace-nowrap text-ok">
                    Bought
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The countdown panel on Today: days remaining in Fraunces plus the formatted date and time.
 * When `progressStartAt` is earlier than `targetAt`, it also renders the gold progress bar.
 *
 * @example
 * <CountdownPanel title="Time to the party" targetAt={exchange.partyAt} />
 */
export function CountdownPanel({
  title,
  targetAt,
  progressStartAt,
}: {
  title: string;
  targetAt: string;
  progressStartAt?: string | null;
}) {
  const now = new Date();
  const days = daysUntil(targetAt, now);
  const when = formatPartyDateTime(targetAt);
  const bar = countdownProgress(progressStartAt, targetAt, now);

  return (
    <Card>
      <CardContent>
        <div className="mb-2.5 flex min-h-6 flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.005em] text-ink">{title}</h2>
        </div>

        <div className="flex flex-wrap items-end lg:block">
          <p className="mt-0.5 flex items-baseline gap-2 font-display text-5xl leading-[1.05] font-medium tracking-[-0.02em] text-ink tabular-nums">
            <span>{days}</span>
            <span className="font-sans text-base font-medium tracking-normal text-ink-2">
              {days === 1 ? "day" : "days"}
            </span>
          </p>
          {when !== "" && (
            <p
              className={
                bar
                  ? "mb-1.5 ml-3 text-sm text-ink-2 lg:mt-1 lg:mb-0 lg:ml-0 lg:hidden"
                  : "mb-1.5 ml-3 text-sm text-ink-2 lg:mt-1 lg:mb-0 lg:ml-0"
              }
            >
              {when}
            </p>
          )}
        </div>

        {bar && (
          <>
            <div
              className="mt-2.5 block h-1.5 overflow-hidden rounded-full bg-surface-3"
              role="img"
              aria-label={`${bar.from} to ${bar.to}`}
            >
              <span
                className="block h-full rounded-full bg-[linear-gradient(90deg,color-mix(in_srgb,var(--color-primary)_70%,#7a5a16),var(--color-primary))]"
                style={{ width: `${bar.pct}%` }}
              />
            </div>
            <p className="mt-1.5 flex justify-between text-xs text-ink-3 tabular-nums">
              <span>{bar.from}</span>
              <span>{bar.to}</span>
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The group progress panel on Today: one label, fraction, and progress bar per metric.
 *
 * @example
 * <GroupProgressPanel rows={[{ label: "Opened their match", count: 4, total: 6 }]} />
 */
export function GroupProgressPanel({ rows }: { rows: readonly ProgressRow[] }) {
  return (
    <Card>
      <CardContent>
        <div className="mb-2.5 flex min-h-6 flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.005em] text-ink">Group progress</h2>
        </div>

        <ul className="flex flex-col gap-[11px]">
          {rows.map((row) => {
            const pct =
              row.total > 0 ? Math.min(100, Math.round((row.count / row.total) * 100)) : 0;
            return (
              <li key={row.label}>
                <div className="mb-[5px] flex items-baseline justify-between gap-3 text-sm text-ink-2">
                  <span>{row.label}</span>
                  <b className="font-semibold text-ink tabular-nums">
                    {row.count}/{row.total}
                  </b>
                </div>
                <div
                  className="block h-[5px] overflow-hidden rounded-full bg-surface-3"
                  role="img"
                  aria-label={`${row.label}: ${row.count} of ${row.total}`}
                >
                  <span
                    className="block h-full rounded-full bg-ink-2"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * A hints card showing likes (joined with middots) and an optional "Please no" line. Used for
 * both the recipient's hints and the signed-in person's own hints (with an Edit link to `/profile`).
 *
 * @example
 * <HintsPanel title="Your hints" hints={profile.hints} pleaseNo={profile.pleaseNo} editTo="/profile" />
 */
export function HintsPanel({
  title,
  hints,
  pleaseNo,
  editTo,
}: {
  title: string;
  hints: readonly string[];
  pleaseNo: string;
  editTo?: "/profile";
}) {
  const cleanNo = pleaseNo.trim();
  const hasHints = hints.length > 0;
  const hasAny = hasHints || cleanNo !== "";

  return (
    <Card>
      <CardContent>
        <div className="mb-2.5 flex min-h-6 flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.005em] text-ink">{title}</h2>
          {editTo && (
            <Link
              to={editTo}
              className="ml-auto inline-flex items-center justify-end gap-1 rounded-sm text-sm font-semibold whitespace-nowrap text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-lg:-my-2.5 max-lg:min-h-11 max-lg:min-w-11"
            >
              Edit
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          )}
        </div>

        {!hasAny ? (
          <p className="text-base text-ink-2">No hints added yet.</p>
        ) : (
          <ul className="flex flex-col gap-2.5 text-base">
            {hasHints && (
              <li className="flex items-start gap-2 text-ink">
                <Heart className="mt-[3px] size-3.5 shrink-0 text-ink-2" aria-hidden="true" />
                <span>{hints.join(" · ")}</span>
              </li>
            )}
            {cleanNo !== "" && (
              <li className="flex items-start gap-2 text-ink-2">
                <EyeOff
                  className="mt-[3px] size-3.5 shrink-0 text-destructive"
                  aria-hidden="true"
                />
                <span>Please no: {cleanNo}</span>
              </li>
            )}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** Computes the progress bar span between `startIso` and `targetIso`, or null if not applicable. */
function countdownProgress(
  startIso: string | null | undefined,
  targetIso: string,
  now: Date,
): { pct: number; from: string; to: string } | null {
  if (!startIso) return null;
  const startMs = Date.parse(startIso);
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(startMs) || Number.isNaN(targetMs) || targetMs <= startMs) {
    return null;
  }
  const nowMs = now.getTime();
  if (nowMs < startMs) return null;
  const ratio = Math.max(0, Math.min(1, (nowMs - startMs) / (targetMs - startMs)));
  const from = formatPartyShort(startIso);
  const to = formatPartyShort(targetIso);
  if (from === "" || to === "") return null;
  return { pct: Math.round(ratio * 100), from, to };
}

/**
 * The static loading skeleton of Today, matching the layout of the real page without shimmer
 * animations (per the approved mock kit).
 */
export function TodaySkeleton() {
  return (
    <div role="status" aria-label="Loading Today">
      <span className="sr-only">Loading</span>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]">
        <div className="flex min-w-0 flex-col gap-3.5">
          <div className="h-[258px] rounded-2xl bg-surface-2 lg:h-[216px]" aria-hidden="true" />
          <SkeletonPanel rows={4} />
        </div>
        <div className="flex min-w-0 flex-col gap-3.5">
          <SkeletonPanel rows={2} />
          <SkeletonPanel rows={3} />
        </div>
      </div>
    </div>
  );
}

const SKELETON_ROWS = ["r1", "r2", "r3", "r4"] as const;

/** One static card skeleton with a title bar and `rows` body bars. */
function SkeletonPanel({ rows }: { rows: number }) {
  return (
    <Card aria-hidden="true">
      <CardContent className="flex flex-col gap-2.5">
        <div className="mb-1.5 h-[18px] w-[42%] rounded-sm bg-surface-2" />
        {SKELETON_ROWS.slice(0, rows).map((key) => (
          <div key={key} className="h-9 w-full rounded-sm bg-surface-2" />
        ))}
      </CardContent>
    </Card>
  );
}
