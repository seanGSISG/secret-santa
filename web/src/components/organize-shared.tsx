import { Dialog } from "@base-ui/react/dialog";
import type { DrawCheck, Exchange, Exclusion, Member } from "@secret-santa/shared";
import { cn } from "cn";
import {
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CloudOff,
  Mail,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";
import { type ComponentProps, type FormEvent, type ReactNode, useState } from "react";
import { Avatar, isAvatarColor } from "@/components/avatar";
import { StateBlock } from "@/components/state-block";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api";
import { formatBudget } from "@/lib/format";
import {
  blockingExclusionsOf,
  CURRENCIES,
  currencySymbol,
  formatPartyCompact,
  memberLabel,
  memberNames,
  newRules,
  type RulesErrors,
  type RulesInput,
  ruleText,
  splitIsoToLocalDateTime,
  validateRules,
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

/** The classes of a button that shows a finished action in green ("Saved", "Copied"). */
export const SAVED_BUTTON =
  "text-ok bg-ok/14 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-ok)_36%,transparent)] hover:bg-ok/14";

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
 * The "At the draw" summary card: the people who joined with avatar stack, the invited people
 * who have not joined yet (they are in the draw too),
 * count of the rules of the draw, budget per gift, and party date/time. Shown in the desktop rail and on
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
      ? `${accepted.length} of ${members.length} joined`
      : `${accepted.length} joined`;
  const pairCount = exclusions.length;
  const pairLabel = pairCount === 0 ? "None" : `${pairCount} ${pairCount === 1 ? "rule" : "rules"}`;
  const budgetLabel = `${formatBudget(exchange.budgetMinor, exchange.currency)} per gift`;
  const partyLabel = formatPartyCompact(exchange.partyAt);
  const stackMembers = accepted.slice(0, MAX_STACK_AVATARS);

  return (
    <Card>
      <CardContent>
        <PanelHead title="At the draw" />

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
            <KvRow label="Not joined yet">
              <b className="min-w-0 truncate text-right font-semibold text-ink">
                {waiting.map(memberLabel).join(", ")}
              </b>
            </KvRow>
          )}

          {exchange.status === "setup" && exchange.drawAt && (
            <KvRow label="Draw time">
              <b className="font-semibold text-ink">{formatPartyCompact(exchange.drawAt)}</b>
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

/**
 * The avatar of a member: their character avatar or their initial on their saved colour (sky
 * when the colour is unknown).
 * An invited person shows the avatar that the organizer gave them in a dashed ring; without a
 * name yet, they get a mail icon on a neutral tile.
 */
export function MemberAvatar({ member, className }: { member: Member; className?: string }) {
  if (!member.accepted && !member.displayName) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "avatar bg-surface-3 bg-none text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line-strong)]",
          className,
        )}
      >
        <Mail className="size-3.5" />
      </span>
    );
  }
  const color =
    member.avatarColor && isAvatarColor(member.avatarColor) ? member.avatarColor : "sky";
  return (
    <Avatar
      name={memberLabel(member)}
      color={color}
      character={member.avatarCharacter}
      className={cn(!member.accepted && "avatar-pending", className)}
    />
  );
}

/**
 * The icon of the direction of a rule: a green double arrow for a pair who never draw each
 * other, a gold arrow from the Santa to the person for a one-way rule.
 */
export function RuleArrow({ oneWay }: { oneWay: boolean }) {
  return oneWay ? (
    <ArrowRight className="size-4 flex-none text-primary" aria-hidden="true" />
  ) : (
    <ArrowLeftRight className="size-4 flex-none text-ok" aria-hidden="true" />
  );
}

/** The two avatars of one rule of the draw, with the arrow of its direction between them. */
export function PairAvatars({
  first,
  second,
  oneWay,
}: {
  first: Member;
  second: Member;
  oneWay: boolean;
}) {
  return (
    <span className="flex flex-none items-center gap-1" aria-hidden="true">
      <MemberAvatar member={first} className="size-7 text-xs" />
      <RuleArrow oneWay={oneWay} />
      <MemberAvatar member={second} className="size-7 text-xs" />
    </span>
  );
}

/**
 * A switch between a few options in one row, as radio buttons: the option that is on looks
 * pressed. `label` names the group for a screen reader; `name` is the name of its radio inputs.
 *
 * @example
 * <SegmentedSwitch label="When" name="draw-when" value={when} options={options} onChange={setWhen} />
 */
export function SegmentedSwitch<Value extends string>({
  label,
  name,
  value,
  options,
  className,
  onChange,
}: {
  label: string;
  name: string;
  value: Value;
  options: readonly { value: Value; label: ReactNode }[];
  className?: string;
  onChange: (value: Value) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "flex gap-0.5 rounded-xl bg-panel p-1 shadow-[inset_0_0_0_1px_var(--color-line)]",
        className,
      )}
    >
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            "relative inline-flex min-h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition-colors select-none has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring max-lg:min-h-11",
            option.value === value
              ? "bg-surface-2 text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
              : "text-ink-2 hover:text-ink",
          )}
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

/**
 * The impossible-draw alert from the approved mock: the message of `drawCheck`, the blocking
 * rules as chips (`drawCheck.blocking`), and the ways out. "Remove this rule" shows
 * when exactly one rule blocks the draw; with more rules, `onGoToExclusions` (the Draw step)
 * leads to the list. "Invite more people" is always there; when an invited person has no name
 * yet (`unnamed`), the one way out is "Go to People". `removing` shows the spinner of the
 * removal; `locked` is true while any change of the exchange is on the way.
 */
export function BlockingPairsAlert({
  drawCheck,
  exclusions,
  members,
  removing = false,
  locked = false,
  onRemoveExclusion,
  onGoToExclusions,
  onGoToPeople,
}: {
  drawCheck: DrawCheck;
  exclusions: readonly Exclusion[];
  members: readonly Member[];
  removing?: boolean;
  locked?: boolean;
  onRemoveExclusion: (exclusionId: string) => void;
  onGoToExclusions?: () => void;
  onGoToPeople: () => void;
}) {
  const blocking = blockingExclusionsOf(drawCheck, exclusions);
  const memberById = new Map(members.map((member) => [member.id, member]));
  const nameOf = memberNames(members);
  const single = blocking.length === 1 ? blocking[0] : undefined;
  const unnamed = drawCheck.reason === "unnamed";
  const toExclusions =
    single === undefined && drawCheck.reason !== "too-few" && !unnamed
      ? onGoToExclusions
      : undefined;

  return (
    <div className="flex flex-col gap-3.5">
      <Alert variant="destructive">
        <TriangleAlert aria-hidden="true" />
        <AlertTitle className="text-base font-semibold">
          {unnamed ? "Everyone in the draw needs a name" : "No draw is possible"}
        </AlertTitle>
        <AlertDescription className="text-base text-ink-2">
          {drawCheck.message ?? "Change the exclusions or invite more people."}
        </AlertDescription>
      </Alert>

      {blocking.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Blocking rules">
          {blocking.map((pair) => {
            const first = memberById.get(pair.a);
            const second = memberById.get(pair.b);
            if (!first || !second) return null;
            return (
              <li
                key={pair.id}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-surface-3 py-1 pr-3 pl-1.5 text-base font-semibold text-ink"
              >
                <PairAvatars first={first} second={second} oneWay={pair.oneWay === true} />
                <span>{ruleText(pair, nameOf)}</span>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        {single && (
          <Button
            type="button"
            disabled={removing || locked}
            className="max-lg:flex-auto"
            onClick={() => onRemoveExclusion(single.id)}
          >
            {removing && <span className="spinner" aria-hidden="true" />}
            Remove this rule
          </Button>
        )}
        {toExclusions && (
          <Button type="button" className="max-lg:flex-auto" onClick={toExclusions}>
            Go to Exclusions
          </Button>
        )}
        <Button
          type="button"
          variant={single || toExclusions ? "secondary" : "default"}
          className="max-lg:flex-auto"
          onClick={onGoToPeople}
        >
          {unnamed ? "Go to People" : "Invite more people"}
        </Button>
      </div>
    </div>
  );
}

/**
 * A confirmation or content dialog on desktop (`lg` and up) and a bottom sheet on a phone
 * (below `lg`), on the modal dialog of Base UI: the focus stays inside it, the page behind it
 * is inert, and Escape, the scrim, and the close button call `onClose`. `busy` keeps the dialog
 * open while its action is on the way, so that a person cannot leave a request they started.
 *
 * @example
 * <OrganizeDialog open={open} title="Draw again?" onClose={close} actions={<Button>…</Button>} />
 */
export function OrganizeDialog({
  open,
  title,
  text,
  large = false,
  busy = false,
  onClose,
  children,
  actions,
}: {
  open: boolean;
  title: string;
  text?: string;
  large?: boolean;
  busy?: boolean;
  onClose: () => void;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-[rgb(5_8_7_/_74%)]" />
        <Dialog.Viewport className="fixed inset-0 z-40 grid place-items-center p-6 max-lg:place-items-end max-lg:p-0">
          <Dialog.Popup
            className={cn(
              "relative max-h-[90dvh] w-full overflow-y-auto rounded-2xl bg-surface-2 p-5.5 shadow-[inset_0_0_0_1px_var(--color-line-strong),0_40px_80px_-24px_rgb(0_0_0_/_95%)] outline-none max-lg:rounded-b-none max-lg:px-5 max-lg:pt-5 max-lg:pb-[max(1.5rem,env(safe-area-inset-bottom))]",
              large ? "max-w-[560px]" : "max-w-[480px]",
            )}
          >
            <Dialog.Close
              disabled={busy}
              render={
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Close"
                  className="absolute top-3 right-3"
                />
              }
            >
              <X aria-hidden="true" />
            </Dialog.Close>
            <Dialog.Title className="pr-10 text-xl leading-[1.15] font-semibold tracking-[-0.015em] text-ink">
              {title}
            </Dialog.Title>
            {text && (
              <Dialog.Description className="mt-2 text-base text-ink-2">{text}</Dialog.Description>
            )}
            {children && <div className="mt-4 flex flex-col gap-3.5">{children}</div>}
            {actions && (
              <div className="mt-5 flex flex-wrap justify-end gap-2 max-lg:flex-col-reverse max-lg:[&>button]:w-full">
                {actions}
              </div>
            )}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Floating status toast shown briefly after an invite, a resend, a draw, or a member change. It sits
 * below a dialog, so that it never covers the buttons of a bottom sheet on a phone.
 */
export function ToastBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div
      role="status"
      className="fixed right-6 bottom-6 z-30 flex min-h-11 items-center gap-2.5 rounded-xl bg-surface-3 pr-4 pl-3 text-sm font-medium text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong),0_18px_36px_-12px_rgb(0_0_0_/_90%)] max-lg:right-3.5 max-lg:bottom-6 max-lg:left-3.5 max-lg:justify-center"
    >
      <CircleCheck className="size-4 shrink-0 text-ok" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

/** The result of a finished draw or member change: what was saved, and how many mails failed. */
export type MailResult = { saved: "draw" | "change"; failed: number };

const MAIL_NOTICE_TEXT: Record<MailResult["saved"], string> = {
  draw: "The draw is saved. Tell everyone that their match is ready.",
  change: "The change is saved. Tell everyone to open the app and look at their match.",
};

/**
 * The "emails did not send" notice of a draw or a member change. The page keeps it above every
 * step until the organizer closes it, so a step switch cannot hide a failed mail.
 */
export function MailNotice({ result, onClose }: { result: MailResult; onClose: () => void }) {
  return (
    <Alert>
      <Mail aria-hidden="true" />
      <AlertTitle className="text-base font-semibold">
        {result.failed === 1 ? "1 email did not send" : `${result.failed} emails did not send`}
      </AlertTitle>
      <AlertDescription className="text-base text-ink-2">
        {MAIL_NOTICE_TEXT[result.saved]}
      </AlertDescription>
      <AlertAction>
        <Button type="button" variant="ghost" size="icon" aria-label="Close" onClick={onClose}>
          <X aria-hidden="true" />
        </Button>
      </AlertAction>
    </Alert>
  );
}

const SKEL_KEYS = ["a", "b", "c", "d", "e", "f"] as const;

/** The skeleton panels of each step: the main column, then the rail. The rows are 36 px bars. */
const SKELETON_ROWS: Record<OrganizeStep, { main: readonly number[]; rail: readonly number[] }> = {
  people: { main: [6, 1], rail: [1, 1] },
  rules: { main: [4], rail: [4] },
  exclude: { main: [3], rail: [4] },
  draw: { main: [2], rail: [4] },
};

const LOADING_LABEL: Record<OrganizeStep, string> = {
  people: "Loading people",
  rules: "Loading the rules",
  exclude: "Loading the exclusions",
  draw: "Loading the draw",
};

/**
 * Static loading skeleton of one Organize step. A phone shows the rail panels only where the
 * step shows the rail (People and Draw).
 */
export function OrganizeSkeleton({ step }: { step: OrganizeStep }) {
  const rows = SKELETON_ROWS[step];
  const railOnPhone = step === "people" || step === "draw";
  return (
    <div role="status" aria-label={LOADING_LABEL[step]}>
      <span className="sr-only">Loading</span>
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4">
        <div className="flex min-w-0 flex-col gap-3.5">
          {rows.main.map((count, index) => (
            <SkeletonCard key={SKEL_KEYS[index]} rows={count} />
          ))}
        </div>
        <div className={cn("min-w-0 flex-col gap-3.5 lg:flex", railOnPhone ? "flex" : "hidden")}>
          {rows.rail.map((count, index) => (
            <SkeletonCard key={SKEL_KEYS[index]} rows={count} />
          ))}
        </div>
      </div>
    </div>
  );
}

/** One static skeleton card: a title bar and `rows` bars of 36 px. */
export function SkeletonCard({ rows }: { rows: number }) {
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

const ERROR_TITLE: Record<OrganizeStep, string> = {
  people: "People did not load.",
  rules: "The rules did not load.",
  exclude: "The exclusions did not load.",
  draw: "The draw did not load.",
};

/** The error state of one Organize step, or of the dashboard (no `step`), with "Try again". */
export function OrganizeError({ step, onRetry }: { step?: OrganizeStep; onRetry: () => void }) {
  return (
    <div className="grid min-h-[26rem] flex-1 place-items-center">
      <StateBlock
        page
        icon={CloudOff}
        title={step ? ERROR_TITLE[step] : "Organize did not load."}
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

/** The head of a panel: its title and an optional count pill. */
export function PanelHead({ title, pill }: { title: string; pill?: string }) {
  return (
    <div className="mb-2.5 flex min-h-6 flex-wrap items-center gap-2">
      <h2 className="text-lg font-semibold tracking-[-0.005em] text-ink">{title}</h2>
      {pill && (
        <span className="inline-flex h-[22px] items-center rounded-full bg-surface-3 px-2 text-xs font-semibold whitespace-nowrap text-ink-2 tabular-nums shadow-[inset_0_0_0_1px_var(--color-line-strong)]">
          {pill}
        </span>
      )}
    </div>
  );
}

/**
 * The select of the approved mocks: the field of `Input` with a chevron. It takes the props of
 * a native `select` and its options as children.
 *
 * @example
 * <SelectField aria-label="First person" value={first} onChange={…}>…</SelectField>
 */
export function SelectField({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <span className={cn("relative block min-w-0", className)}>
      <select
        className="h-10 w-full min-w-0 appearance-none truncate rounded-lg border-0 bg-panel pr-9 pl-3 text-base text-ink shadow-[inset_0_0_0_1px_var(--color-input)] transition-shadow outline-none hover:shadow-[inset_0_0_0_1px_rgb(255_255_255_/_20%)] focus-visible:shadow-[inset_0_0_0_1px_var(--color-ring),inset_0_0_0_3px_color-mix(in_srgb,var(--color-ring)_22%,transparent)] disabled:cursor-not-allowed disabled:text-ink-2 max-lg:h-[2.875rem] max-lg:text-[16px]"
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-ink-2"
        aria-hidden="true"
      />
    </span>
  );
}

/**
 * The fields of the rules of an exchange: name, budget per gift, currency, party date and time.
 * The create form and the Rules step share them. The draw time is not here: Draw Night is v2.1.
 * `idPrefix` keeps the ids of two forms apart.
 */
export function RulesFields({
  idPrefix,
  value,
  errors,
  disabled = false,
  onChange,
}: {
  idPrefix: string;
  value: RulesInput;
  errors: RulesErrors;
  disabled?: boolean;
  onChange: (next: RulesInput) => void;
}) {
  const currencies = CURRENCIES.some((code) => code === value.currency)
    ? CURRENCIES
    : [value.currency, ...CURRENCIES];
  const labelClass = "text-sm font-medium text-ink-2";
  // The party lies ahead: the API refuses a party date in the past.
  const today = splitIsoToLocalDateTime(new Date().toISOString()).date;

  return (
    <>
      <div className="grid gap-1.5">
        <Label htmlFor={`${idPrefix}-name`} className={labelClass}>
          Exchange name
        </Label>
        <Input
          id={`${idPrefix}-name`}
          value={value.name}
          placeholder="Family Exchange 2026"
          maxLength={60}
          disabled={disabled}
          aria-invalid={errors.name !== undefined}
          onChange={(event) => onChange({ ...value, name: event.target.value })}
        />
        {errors.name && <FieldErrorMessage message={errors.name} />}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-budget`} className={labelClass}>
            Budget per gift
          </Label>
          <span className="relative block min-w-0">
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-medium text-ink-2"
            >
              {currencySymbol(value.currency)}
            </span>
            <Input
              id={`${idPrefix}-budget`}
              inputMode="decimal"
              value={value.budget}
              className="pl-10"
              disabled={disabled}
              aria-invalid={errors.budget !== undefined}
              onChange={(event) => onChange({ ...value, budget: event.target.value })}
            />
          </span>
          {errors.budget && <FieldErrorMessage message={errors.budget} />}
        </div>

        <div className="grid content-start gap-1.5">
          <Label htmlFor={`${idPrefix}-currency`} className={labelClass}>
            Currency
          </Label>
          <SelectField
            id={`${idPrefix}-currency`}
            value={value.currency}
            disabled={disabled}
            onChange={(event) => onChange({ ...value, currency: event.target.value })}
          >
            {currencies.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </SelectField>
        </div>
      </div>

      <div className="grid gap-1.5">
        <span className={labelClass}>Party</span>
        <div className="grid grid-cols-2 gap-3">
          <Input
            id={`${idPrefix}-party-date`}
            type="date"
            aria-label="Party date"
            min={today}
            value={value.partyDate}
            disabled={disabled}
            aria-invalid={errors.party !== undefined}
            onChange={(event) => onChange({ ...value, partyDate: event.target.value })}
          />
          <Input
            id={`${idPrefix}-party-time`}
            type="time"
            aria-label="Party time"
            value={value.partyTime}
            disabled={disabled}
            aria-invalid={errors.party !== undefined}
            onChange={(event) => onChange({ ...value, partyTime: event.target.value })}
          />
        </div>
        {errors.party && <FieldErrorMessage message={errors.party} />}
      </div>
    </>
  );
}

/**
 * Form shown on `/organize` when the signed-in person does not belong to any exchange yet.
 * Creates an exchange with `POST /api/exchanges` (name, budget, currency, party date and time).
 * On an invite-only site, a person who may not create one (`canCreateExchange` of `GET /api/me`)
 * sees why instead of the form. `onCreated` runs when the page has the new exchange.
 */
export function CreateExchangeCard({
  canCreateExchange,
  onCreated,
}: {
  canCreateExchange: boolean;
  onCreated: () => void;
}) {
  const create = useCreateExchange();
  const [rules, setRules] = useState<RulesInput>(() => newRules());
  const [errors, setErrors] = useState<RulesErrors>({});

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = validateRules(rules);
    setErrors(result.ok ? {} : result.errors);
    // `mutateAsync`: the page replaces this form when it has the exchange, and the promise
    // still settles then. The form shows a failure from `create.error`.
    if (result.ok) void create.mutateAsync(result.body).then(onCreated, () => undefined);
  };

  return (
    <div className="mx-auto w-full max-w-[560px]">
      <Card>
        <CardContent>
          <h2 className="text-xl leading-[1.15] font-semibold tracking-[-0.015em] text-ink">
            Create an exchange
          </h2>
          <p className="mt-1.5 text-base text-ink-2">
            {canCreateExchange
              ? "Set the name, gift budget, and party date. You can change them before the draw."
              : "On this site only the named organizers can create an exchange. Ask your organizer for an invite link."}
          </p>

          {canCreateExchange && create.isError && (
            <Alert variant="destructive" className="mt-4">
              <CloudOff aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">
                The exchange was not created
              </AlertTitle>
              <AlertDescription className="text-base text-ink-2">
                {apiMessage(create.error)}
              </AlertDescription>
            </Alert>
          )}

          {canCreateExchange && (
            <form className="mt-4 grid gap-3.5" noValidate onSubmit={submit}>
              <RulesFields idPrefix="create" value={rules} errors={errors} onChange={setRules} />
              <div className="pt-1">
                <Button type="submit" size="lg" className="w-full" disabled={create.isPending}>
                  {create.isPending && <span className="spinner" aria-hidden="true" />}
                  {create.isPending ? "Creating…" : "Create exchange"}
                </Button>
              </div>
            </form>
          )}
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

/**
 * The text of a failed change for the person: the message of the API when it gave one, else
 * one line that asks for a new try.
 */
export function apiMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : "Check your connection and try again.";
}
