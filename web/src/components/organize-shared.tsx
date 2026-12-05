import type { DrawCheck, Exchange, Exclusion, Member } from "@secret-santa/shared";
import { cn } from "cn";
import {
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CloudOff,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { Avatar, isAvatarColor } from "@/components/avatar";
import { StateBlock } from "@/components/state-block";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api";
import { formatBudget } from "@/lib/format";
import {
  blockingExclusionsOf,
  CURRENCIES,
  combineLocalDateTimeToIso,
  currencySymbol,
  formatPartyCompact,
  memberLabel,
  parseBudgetMinor,
} from "@/lib/organize-format";
import { useCreateExchange } from "@/lib/organize-queries";

/** The four steps of the Organize area, matching the approved mock. */
export type OrganizeStep = "people" | "rules" | "exclude" | "draw";

const STEPS: readonly { key: OrganizeStep; label: string }[] = [
  { key: "people", label: "People" },
  { key: "rules", label: "Rules" },
  { key: "exclude", label: "Exclusions" },
  { key: "draw", label: "Draw" },
];

const MAX_STACK_AVATARS = 6;

/**
 * The four-step switch of the Organize screen (`People`, `Rules`, `Exclusions`, `Draw`).
 * Plain buttons inside a group (navigation, not a tablist) with 44 px tap height on a phone.
 */
export function OrganizeStepSwitch({
  active,
  onSelect,
}: {
  active: OrganizeStep;
  onSelect: (step: OrganizeStep) => void;
}) {
  return (
    <nav
      aria-label="Organize steps"
      className="flex gap-0.5 rounded-xl bg-panel p-1 shadow-[inset_0_0_0_1px_var(--color-line)]"
    >
      {STEPS.map((step) => {
        const isCurrent = step.key === active;
        return (
          <button
            key={step.key}
            type="button"
            aria-current={isCurrent ? "step" : undefined}
            onClick={() => onSelect(step.key)}
            className={cn(
              "inline-flex min-h-8 flex-1 cursor-pointer items-center justify-center rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-lg:min-h-11 max-lg:px-1",
              isCurrent
                ? "bg-surface-2 text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
                : "text-ink-2 hover:text-ink",
            )}
          >
            {step.label}
          </button>
        );
      })}
    </nav>
  );
}

/**
 * The "At the draw" summary card: accepted people with avatar stack, pending invitees if any,
 * exclusion pair count, budget per gift, and party date/time. Shown in the desktop rail and on
 * the Draw step on a phone.
 */
export function AtTheDrawPanel({
  exchange,
  members,
  exclusions,
}: {
  exchange: Exchange;
  members: readonly Member[];
  exclusions: readonly Exclusion[];
}) {
  const accepted = members.filter((member) => member.accepted);
  const waiting = members.filter((member) => !member.accepted);
  const peopleLabel =
    waiting.length > 0
      ? `${accepted.length} of ${members.length} accepted`
      : `${accepted.length} accepted`;
  const pairCount = exclusions.length;
  const pairLabel = pairCount === 0 ? "None" : `${pairCount} ${pairCount === 1 ? "pair" : "pairs"}`;
  const budgetLabel = `${formatBudget(exchange.budgetMinor, exchange.currency)} per gift`;
  const partyLabel = formatPartyCompact(exchange.partyAt);
  const stackMembers = accepted.slice(0, MAX_STACK_AVATARS);

  return (
    <Card>
      <CardContent>
        <div className="mb-2.5 flex min-h-6 flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.005em] text-ink">At the draw</h2>
        </div>

        <div className="flex flex-col">
          <KvRow label="People">
            <span className="flex items-center gap-2">
              {stackMembers.length > 0 && (
                <span className="inline-flex flex-none" aria-hidden="true">
                  {stackMembers.map((member) => (
                    <MemberAvatar
                      key={member.id}
                      member={member}
                      className="avatar-xs -ml-[7px] shadow-[0_0_0_2px_var(--color-surface)] first:ml-0"
                    />
                  ))}
                </span>
              )}
              <b className="font-semibold text-ink tabular-nums">{peopleLabel}</b>
            </span>
          </KvRow>

          {waiting.length > 0 && (
            <KvRow label="Not in yet">
              <b className="min-w-0 truncate text-right font-semibold text-ink">
                {waiting.map(memberLabel).join(", ")}
              </b>
            </KvRow>
          )}

          <KvRow label="Exclusions">
            <b className="font-semibold text-ink tabular-nums">{pairLabel}</b>
          </KvRow>

          <KvRow label="Budget">
            <b className="font-semibold text-ink tabular-nums">{budgetLabel}</b>
          </KvRow>

          <KvRow label="Party">
            <b className="font-semibold text-ink tabular-nums">{partyLabel}</b>
          </KvRow>
        </div>
      </CardContent>
    </Card>
  );
}

/** One key-value row inside a summary card. */
function KvRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 border-t border-line py-1.5 text-base first:border-t-0">
      <span className="shrink-0 text-ink-2">{label}</span>
      {children}
    </div>
  );
}

/** Renders the avatar of an accepted member using their saved colour, falling back to sky. */
export function MemberAvatar({ member, className }: { member: Member; className?: string }) {
  const color =
    member.avatarColor && isAvatarColor(member.avatarColor) ? member.avatarColor : "sky";
  return <Avatar name={memberLabel(member)} color={color} className={className} />;
}

/** Two avatars separated by an X icon, representing one exclusion pair. */
export function PairAvatars({
  first,
  second,
  compact = false,
}: {
  first: Member;
  second: Member;
  compact?: boolean;
}) {
  const sizeClass = compact ? "size-7 text-xs" : undefined;
  return (
    <span className="flex flex-none items-center gap-1" aria-hidden="true">
      <MemberAvatar member={first} className={sizeClass} />
      <X className="size-3 text-ink-2" />
      <MemberAvatar member={second} className={sizeClass} />
    </span>
  );
}

/**
 * The impossible-draw alert from the approved mock: names the blocking pair(s) from `drawCheck`,
 * displays pill chips with avatars when pairs are matched, and offers the two ways out
 * ("Remove this exclusion" and "Invite more people").
 */
export function BlockingPairsAlert({
  drawCheck,
  exclusions,
  members,
  canEdit,
  removing,
  onRemoveExclusion,
  onGoToExclusions,
  onGoToPeople,
}: {
  drawCheck: DrawCheck;
  exclusions: readonly Exclusion[];
  members: readonly Member[];
  canEdit: boolean;
  removing?: boolean;
  onRemoveExclusion?: (exclusionId: string) => void;
  onGoToExclusions?: () => void;
  onGoToPeople: () => void;
}) {
  const blocking = blockingExclusionsOf(drawCheck, exclusions, members);
  const memberById = new Map(members.map((member) => [member.id, member]));
  const singleBlocking = blocking.length === 1 ? blocking[0] : undefined;
  const hasExclusionWayOut =
    canEdit && drawCheck.reason !== "too-few" && (blocking.length > 0 || exclusions.length > 0);

  return (
    <div className="flex flex-col gap-3.5">
      <Alert variant="destructive">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle className="text-base font-semibold">No draw is possible</AlertTitle>
        <AlertDescription className="text-base text-ink-2">
          {drawCheck.message ?? "Change the exclusions or invite more people."}
        </AlertDescription>
      </Alert>

      {blocking.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Blocking pair">
          {blocking.map((pair) => {
            const first = memberById.get(pair.a);
            const second = memberById.get(pair.b);
            if (!first || !second) return null;
            return (
              <li
                key={pair.id}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-surface-3 pr-3 pl-1.5 text-base font-semibold text-ink"
              >
                <PairAvatars first={first} second={second} compact />
                <span>
                  {memberLabel(first)} and {memberLabel(second)}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        {hasExclusionWayOut && (
          <Button
            type="button"
            disabled={removing}
            className="max-lg:flex-1"
            onClick={() => {
              if (singleBlocking && onRemoveExclusion) {
                onRemoveExclusion(singleBlocking.id);
              } else if (onGoToExclusions) {
                onGoToExclusions();
              } else if (blocking[0] && onRemoveExclusion) {
                onRemoveExclusion(blocking[0].id);
              }
            }}
          >
            {removing && <span className="spinner" aria-hidden="true" />}
            Remove this exclusion
          </Button>
        )}
        <Button
          type="button"
          variant={hasExclusionWayOut ? "secondary" : "default"}
          className="max-lg:flex-1"
          onClick={onGoToPeople}
        >
          Invite more people
        </Button>
      </div>
    </div>
  );
}

/**
 * A confirmation or content dialog on desktop (`lg` and up) and a bottom sheet on a phone
 * (below `lg`). Supports Escape to close, scrim click to close, and 44 px stacked buttons on phone.
 */
export function OrganizeDialog({
  open,
  title,
  text,
  large = false,
  onClose,
  children,
  actions,
}: {
  open: boolean;
  title: string;
  text?: string;
  large?: boolean;
  onClose: () => void;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 grid place-items-center p-6 max-lg:place-items-end max-lg:p-0">
      <button
        type="button"
        aria-label="Close dialog"
        tabIndex={-1}
        onClick={onClose}
        className="fixed inset-0 bg-[rgb(5_8_7_/_74%)]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          "relative z-10 max-h-[90dvh] w-full overflow-y-auto rounded-2xl bg-surface-2 p-5.5 shadow-[inset_0_0_0_1px_var(--color-line-strong),0_40px_80px_-24px_rgb(0_0_0_/_95%)] max-lg:rounded-b-none max-lg:px-5 max-lg:pt-5 max-lg:pb-[max(1.5rem,env(safe-area-inset-bottom))]",
          large ? "max-w-[560px]" : "max-w-[480px]",
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Close"
          className="absolute top-3 right-3"
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
        <h2 className="pr-10 text-xl leading-[1.15] font-semibold tracking-[-0.015em] text-ink">
          {title}
        </h2>
        {text && <p className="mt-2 text-base text-ink-2">{text}</p>}
        {children && <div className="mt-4 flex flex-col gap-3.5">{children}</div>}
        {actions && (
          <div className="mt-5 flex flex-wrap justify-end gap-2 max-lg:flex-col-reverse max-lg:[&>button]:w-full">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

/** Floating status toast shown briefly after an invite, resend, or redraw succeeds. */
export function ToastBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="status"
      className="fixed right-6 bottom-6 z-50 flex min-h-11 items-center gap-2.5 rounded-xl bg-surface-3 pr-4 pl-3 text-sm font-medium text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong),0_18px_36px_-12px_rgb(0_0_0_/_90%)] max-lg:right-3.5 max-lg:bottom-6 max-lg:left-3.5 max-lg:justify-center"
    >
      <CircleCheck className="size-4 shrink-0 text-ok" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

const SKEL_KEYS = ["a", "b", "c", "d", "e", "f"] as const;

/** Static loading skeleton matching the Organize step layout. */
export function OrganizeSkeleton({ step }: { step: OrganizeStep }) {
  const mainRows = step === "people" ? 5 : step === "draw" ? 2 : 4;
  return (
    <div role="status" aria-label="Loading Organize">
      <span className="sr-only">Loading</span>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]">
        <div className="flex min-w-0 flex-col gap-3.5">
          <SkeletonCard rows={mainRows} />
          {step === "people" && <SkeletonCard rows={1} />}
        </div>
        <div className="hidden min-w-0 flex-col gap-3.5 lg:flex">
          <SkeletonCard rows={step === "people" ? 1 : 4} />
          {step === "people" && <SkeletonCard rows={4} />}
        </div>
      </div>
    </div>
  );
}

function SkeletonCard({ rows }: { rows: number }) {
  return (
    <Card aria-hidden="true">
      <CardContent className="flex flex-col gap-2.5">
        <div className="mb-1.5 h-[18px] w-[42%] rounded-sm bg-surface-2" />
        {SKEL_KEYS.slice(0, rows).map((key) => (
          <div key={key} className="h-9 w-full rounded-sm bg-surface-2" />
        ))}
      </CardContent>
    </Card>
  );
}

/** Page-level error state when Organize data fails to load. */
export function OrganizeError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="grid min-h-[26rem] flex-1 place-items-center">
      <StateBlock
        page
        icon={CloudOff}
        title="Organize did not load."
        text="Check your connection and try again."
        actions={
          <Button type="button" onClick={onRetry}>
            <RefreshCw data-icon="inline-start" aria-hidden="true" />
            Try again
          </Button>
        }
      />
    </div>
  );
}

/**
 * Form shown on `/organize` when the signed-in person does not belong to any exchange yet.
 * Creates an exchange with `POST /api/exchanges` (name, budget, currency, party date and time).
 */
export function CreateExchangeCard() {
  const create = useCreateExchange();
  const [name, setName] = useState("");
  const [budget, setBudget] = useState("50");
  const [currency, setCurrency] = useState("USD");
  const [partyDate, setPartyDate] = useState("2026-12-25");
  const [partyTime, setPartyTime] = useState("17:00");
  const [errors, setErrors] = useState<{ name?: string; budget?: string; party?: string }>({});

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: { name?: string; budget?: string; party?: string } = {};
    const trimmedName = name.trim();
    if (trimmedName.length < 1 || trimmedName.length > 60) {
      nextErrors.name = "Enter an exchange name (1 to 60 characters).";
    }
    const budgetMinor = parseBudgetMinor(budget);
    if (budgetMinor === null) {
      nextErrors.budget = "Enter a budget above 0.";
    }
    const partyAt = combineLocalDateTimeToIso(partyDate, partyTime);
    if (partyAt === null) {
      nextErrors.party = "Choose a valid party date and time.";
    }
    setErrors(nextErrors);
    if (
      nextErrors.name ||
      nextErrors.budget ||
      nextErrors.party ||
      budgetMinor === null ||
      partyAt === null
    ) {
      return;
    }

    create.mutate({
      name: trimmedName,
      budgetMinor,
      currency,
      partyAt,
    });
  };

  const apiError =
    create.error instanceof ApiError
      ? create.error.message
      : create.error !== null
        ? "Could not create the exchange. Try again."
        : null;

  return (
    <div className="mx-auto w-full max-w-[560px]">
      <Card>
        <CardContent>
          <h2 className="text-xl leading-[1.15] font-semibold tracking-[-0.015em] text-ink">
            Create an exchange
          </h2>
          <p className="mt-1.5 text-base text-ink-2">
            Set the name, gift budget, and party date. You can change them before the draw.
          </p>

          {apiError && (
            <Alert variant="destructive" className="mt-4">
              <CloudOff aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">
                The exchange was not created
              </AlertTitle>
              <AlertDescription className="text-base text-ink-2">{apiError}</AlertDescription>
            </Alert>
          )}

          <form className="mt-4 grid gap-3.5" onSubmit={submit}>
            <div className="grid gap-1.5">
              <Label htmlFor="create-name" className="text-sm font-medium text-ink-2">
                Exchange name
              </Label>
              <Input
                id="create-name"
                value={name}
                placeholder="Family Exchange 2026"
                maxLength={60}
                aria-invalid={errors.name !== undefined}
                onChange={(event) => setName(event.target.value)}
              />
              {errors.name && <FieldErrorMessage message={errors.name} />}
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="create-budget" className="text-sm font-medium text-ink-2">
                  Budget per gift
                </Label>
                <span className="relative block min-w-0">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-medium text-ink-2"
                  >
                    {currencySymbol(currency)}
                  </span>
                  <Input
                    id="create-budget"
                    inputMode="decimal"
                    value={budget}
                    className="pl-9"
                    aria-invalid={errors.budget !== undefined}
                    onChange={(event) => setBudget(event.target.value)}
                  />
                </span>
                {errors.budget && <FieldErrorMessage message={errors.budget} />}
              </div>

              <div className="grid gap-1.5">
                <Label htmlFor="create-currency" className="text-sm font-medium text-ink-2">
                  Currency
                </Label>
                <span className="relative block min-w-0">
                  <select
                    id="create-currency"
                    value={currency}
                    onChange={(event) => setCurrency(event.target.value)}
                    className="h-10 w-full min-w-0 appearance-none rounded-lg border-0 bg-panel pr-9 pl-3 text-base text-ink shadow-[inset_0_0_0_1px_var(--color-input)] outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--color-ring),inset_0_0_0_3px_color-mix(in_srgb,var(--color-ring)_22%,transparent)] max-lg:h-[2.875rem] max-lg:text-[16px]"
                  >
                    {CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-ink-2"
                    aria-hidden="true"
                  />
                </span>
              </div>
            </div>

            <div className="grid gap-1.5">
              <span className="text-sm font-medium text-ink-2">Party</span>
              <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
                <Input
                  id="create-party-date"
                  type="date"
                  aria-label="Party date"
                  value={partyDate}
                  aria-invalid={errors.party !== undefined}
                  onChange={(event) => setPartyDate(event.target.value)}
                />
                <Input
                  id="create-party-time"
                  type="time"
                  aria-label="Party time"
                  value={partyTime}
                  aria-invalid={errors.party !== undefined}
                  onChange={(event) => setPartyTime(event.target.value)}
                />
              </div>
              {errors.party && <FieldErrorMessage message={errors.party} />}
            </div>

            <div className="pt-1">
              <Button type="submit" size="lg" className="w-full" disabled={create.isPending}>
                {create.isPending && <span className="spinner" aria-hidden="true" />}
                {create.isPending ? "Creating…" : "Create exchange"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

/** Inline validation error shown beneath a form field. */
export function FieldErrorMessage({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-center gap-1.5 text-sm font-medium text-destructive">
      <CircleAlert className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}
