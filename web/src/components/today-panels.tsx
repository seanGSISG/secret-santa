import type { Idea } from "@secret-santa/shared";
import { Link } from "@tanstack/react-router";
import { ArrowRight, EyeOff, Heart, List, Plus } from "lucide-react";
import { StateBlock } from "@/components/state-block";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { t } from "@/i18n";
import { daysUntil, formatPartyDateTime } from "@/lib/format";

/** One bar row of the group progress card. */
export type ProgressRow = {
  label: string;
  count: number;
  total: number;
};

/**
 * The own-wishlist panel on Today, wired to `GET /api/exchanges/:id/ideas/mine`. Shows the
 * `"X of Y bought"` pill and compact rows when ideas exist, or the empty prompt with a link to
 * `/wishlist` when the list is empty. Without `canAdd` (after the end of the exchange) it offers
 * no new idea.
 *
 * @example
 * <MyWishlistPanel ideas={myIdeas.ideas} boughtCount={myIdeas.boughtCount} />
 */
export function MyWishlistPanel({
  ideas,
  boughtCount,
  canAdd = true,
}: {
  ideas: readonly Idea[];
  boughtCount: number;
  canAdd?: boolean;
}) {
  const empty = ideas.length === 0;
  return (
    <Card>
      <CardContent>
        <div className="mb-2.5 flex min-h-6 flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.005em] whitespace-nowrap text-ink">
            {t.shell.myWishlist}
          </h2>
          {!empty && (
            <>
              <span className="inline-flex h-[22px] items-center rounded-full bg-surface-3 px-2 text-xs font-semibold whitespace-nowrap text-ink-2 tabular-nums shadow-[inset_0_0_0_1px_var(--color-line-strong)]">
                {t.panels.boughtOf(boughtCount, ideas.length)}
              </span>
              {canAdd && (
                <Link
                  to="/wishlist"
                  className="ml-auto inline-flex items-center justify-end gap-1 rounded-sm text-sm font-semibold whitespace-nowrap text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-lg:-my-2.5 max-lg:min-h-11 max-lg:min-w-11"
                >
                  {t.panels.addIdea}
                  <ArrowRight className="size-3" aria-hidden="true" />
                </Link>
              )}
            </>
          )}
        </div>

        {empty ? (
          <StateBlock
            icon={List}
            title={t.panels.noIdeas}
            text={t.panels.santaChooses}
            actions={
              canAdd && (
                <Button render={<Link to="/wishlist" />} nativeButton={false}>
                  <Plus data-icon="inline-start" aria-hidden="true" />
                  {t.panels.addFirst}
                </Button>
              )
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
                    {t.gift.bought}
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
 *
 * @example
 * <CountdownPanel title="Time to the party" targetAt={exchange.partyAt} />
 */
export function CountdownPanel({ title, targetAt }: { title: string; targetAt: string }) {
  const days = daysUntil(targetAt);
  const when = formatPartyDateTime(targetAt);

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
              {t.drawNight.day(days)}
            </span>
          </p>
          {when !== "" && (
            <p className="mb-1.5 ml-3 text-sm text-ink-2 lg:mt-1 lg:mb-0 lg:ml-0">{when}</p>
          )}
        </div>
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
          <h2 className="text-lg font-semibold tracking-[-0.005em] text-ink">
            {t.panels.groupProgress}
          </h2>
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
                  aria-label={t.panels.countOf(row.label, row.count, row.total)}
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
              {t.panels.edit}
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          )}
        </div>

        {!hasAny ? (
          <p className="text-base text-ink-2">{t.panels.noHints}</p>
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
                <span>{t.panels.pleaseNo(cleanNo)}</span>
              </li>
            )}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * The static loading skeleton of Today, matching the layout of the real page without shimmer
 * animations (per the approved mock kit).
 */
export function TodaySkeleton() {
  return (
    <div role="status" aria-label={t.panels.loadingToday}>
      <span className="sr-only">{t.panels.loading}</span>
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
