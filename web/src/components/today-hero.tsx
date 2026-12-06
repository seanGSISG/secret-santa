import type { Exchange, Member, MyAssignment, UpdateGiftStatusBody } from "@secret-santa/shared";
import { cn } from "cn";
import { Check, CircleCheck, Pointer, Wallet } from "lucide-react";
import { useRef } from "react";
import { Avatar, isAvatarColor } from "@/components/avatar";
import { GiftBox, type GiftBoxState } from "@/components/gift-box";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import {
  formatBudget,
  formatDrawMoment,
  formatPartyShort,
  formatWaitingInvitees,
} from "@/lib/format";
import { useFitName } from "@/lib/motion";
import { useUpdateGiftStatus } from "@/lib/queries";

const GIFT_STEPS = [
  ["idea", "Idea"],
  ["bought", "Bought"],
  ["wrapped", "Wrapped"],
] as const;

const NEXT_LABEL: Record<Exclude<MyAssignment["giftStatus"], "wrapped">, string> = {
  idea: "Mark as bought",
  bought: "Mark as wrapped",
};

const NEXT_STATUS: Record<
  Exclude<MyAssignment["giftStatus"], "wrapped">,
  UpdateGiftStatusBody["status"]
> = {
  idea: "bought",
  bought: "wrapped",
};

const MAX_STACK_AVATARS = 8;

/**
 * The Winter Scene hero card of Today after the draw: the night backdrop, the gift box, the gold
 * Fraunces name, the budget chip, and the gift-status row.
 *
 * When `hidden` is true (the blurred return), the box stays shut, the name blurs, and the action
 * swaps to "Tap to show" (whose hit area covers the whole card). The next-step button advances the
 * gift status through `PUT /api/exchanges/:id/my-assignment/gift-status`.
 *
 * @example
 * <PersonHero
 *   exchange={detail.exchange}
 *   assignment={assignment}
 *   boxState={isHidden ? "shut" : "open"}
 *   hidden={isHidden}
 *   onShow={showPerson}
 * />
 */
export function PersonHero({
  exchange,
  assignment,
  boxState,
  hidden = false,
  onShow,
}: {
  exchange: Exchange;
  assignment: MyAssignment;
  boxState: GiftBoxState;
  hidden?: boolean;
  onShow?: () => void;
}) {
  const { recipient, giftStatus } = assignment;
  const nameRef = useRef<HTMLHeadingElement>(null);
  useFitName(nameRef, recipient.displayName, 30);
  const updateStatus = useUpdateGiftStatus(exchange.id);
  const statusError =
    updateStatus.error instanceof ApiError
      ? updateStatus.error.message
      : updateStatus.error !== null
        ? "Could not update gift status. Try again."
        : undefined;

  const partyShort = formatPartyShort(exchange.partyAt);
  const budgetLabel = `${formatBudget(exchange.budgetMinor, exchange.currency)} budget`;

  return (
    <section className={cn("hero", hidden && "is-hidden cursor-pointer")} aria-label="Your person">
      <div className="hero-art">
        <GiftBox
          state={boxState}
          name={recipient.displayName}
          color={recipient.avatarColor}
          scaleClass="[--gs:.7] lg:[--gs:.86]"
        />
      </div>
      <div className="hero-text">
        <p className="hero-label">
          {hidden ? "Your person is hidden" : "You’re the Secret Santa for"}
        </p>
        <h2 ref={nameRef} className="name max-w-full whitespace-nowrap">
          {hidden ? (
            <>
              <span aria-hidden="true">{recipient.displayName}</span>
              <span className="sr-only">Hidden</span>
            </>
          ) : (
            recipient.displayName
          )}
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/10 px-2.5 text-xs font-medium whitespace-nowrap text-scene-ink-2 shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.18)]">
            <Wallet className="size-3.5" aria-hidden="true" />
            {budgetLabel}
          </span>
        </div>
      </div>
      <div className="hero-foot">
        <GiftStatusRow
          status={giftStatus}
          partyShort={partyShort}
          hidden={hidden}
          pending={updateStatus.isPending}
          errorMessage={statusError}
          onShow={onShow}
          onAdvance={(status) =>
            updateStatus.mutate({ status, recipientMemberId: recipient.memberId })
          }
        />
      </div>
    </section>
  );
}

/**
 * The gift-status row inside the hero card: mint pills for finished steps, an outlined pill for
 * the current step, and either "Tap to show" (when blurred), the next-step button, or the ready
 * note. A 409 or network error shows beneath the row.
 */
export function GiftStatusRow({
  status,
  partyShort,
  hidden = false,
  pending = false,
  errorMessage,
  onShow,
  onAdvance,
}: {
  status: MyAssignment["giftStatus"];
  partyShort: string;
  hidden?: boolean;
  pending?: boolean;
  errorMessage?: string;
  onShow?: () => void;
  onAdvance?: (status: UpdateGiftStatusBody["status"]) => void;
}) {
  const currentIndex = GIFT_STEPS.findIndex(([key]) => key === status);
  const at = currentIndex === -1 ? 0 : currentIndex;

  return (
    <>
      <ol className="steps" aria-label="Gift status">
        {GIFT_STEPS.slice(0, at + 1).map(([key, label], index) => {
          const done = index < at;
          return (
            <li key={key} className={done ? "step is-done" : "step is-next"}>
              {done && <Check className="size-3" aria-hidden="true" />}
              {label}
            </li>
          );
        })}
      </ol>
      {hidden ? (
        <button
          type="button"
          onClick={onShow}
          className="inline-flex h-9.5 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-white/10 px-3.5 text-sm font-semibold whitespace-nowrap text-scene-ink shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.24),inset_0_1px_0_rgb(255_255_255_/_0.12)] outline-none select-none after:absolute after:inset-0 after:z-[2] after:content-[''] hover:bg-white/17 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-lg:h-11"
        >
          <Pointer className="size-3.5" aria-hidden="true" />
          <span>Tap to show</span>
        </button>
      ) : status === "wrapped" ? (
        <span className="hero-done">
          <CircleCheck className="size-3.5" aria-hidden="true" />
          {partyShort !== "" ? `You’re ready for ${partyShort}` : "You’re ready for the party"}
        </span>
      ) : (
        <Button type="button" disabled={pending} onClick={() => onAdvance?.(NEXT_STATUS[status])}>
          {NEXT_LABEL[status]}
        </Button>
      )}
      {!hidden && errorMessage && (
        <p role="alert" className="w-full text-sm font-medium text-destructive">
          {errorMessage}
        </p>
      )}
    </>
  );
}

/**
 * The Winter Scene hero card before the draw: shut box, what the draw waits for, and the desktop
 * avatar stack (dimmed avatars show invitees who have not accepted yet, visible to the organizer).
 *
 * @example
 * <BeforeDrawHero exchange={detail.exchange} members={detail.members} isOrganizer={isOrganizer} />
 */
export function BeforeDrawHero({
  exchange,
  members,
  isOrganizer,
}: {
  exchange: Exchange;
  members: readonly Member[];
  isOrganizer: boolean;
}) {
  const scheduled =
    exchange.drawAt !== undefined &&
    exchange.drawAt !== null &&
    Date.parse(exchange.drawAt) > Date.now()
      ? formatDrawMoment(exchange.drawAt)
      : "";
  const waitingLine = beforeDrawMessage(members, isOrganizer);
  const sub = scheduled !== "" ? `The draw opens ${scheduled}. ${waitingLine}` : waitingLine;
  const shownMembers = members.slice(0, MAX_STACK_AVATARS);
  const overflow = members.length - shownMembers.length;

  return (
    <section className="hero" aria-label="Before the draw">
      <div className="hero-art">
        <GiftBox state="shut" name="" color="amber" scaleClass="[--gs:.7] lg:[--gs:.86]" />
      </div>
      <div className="hero-text">
        <p className="hero-label">Your match</p>
        <h2 className="hero-title">Not drawn yet</h2>
        <p className="hero-sub">{sub}</p>
      </div>
      {shownMembers.length > 0 && (
        <div className="hidden flex-none items-center gap-2 pb-[3px] lg:flex" aria-hidden="true">
          <span className="inline-flex flex-none">
            {shownMembers.map((member) => (
              <SceneMemberAvatar key={member.id} member={member} />
            ))}
          </span>
          {overflow > 0 && (
            <span className="text-xs font-semibold text-scene-ink-2 tabular-nums">+{overflow}</span>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * The hero card for a signed-in member with no assignment after the draw (for example, someone
 * who joined after the draw ran, or an ended exchange with no match).
 */
export function NoMatchHero({ status }: { status: Exchange["status"] }) {
  const ended = status === "ended";
  return (
    <section className="hero" aria-label="Your match">
      <div className="hero-art">
        <GiftBox state="shut" name="" color="amber" scaleClass="[--gs:.7] lg:[--gs:.86]" />
      </div>
      <div className="hero-text">
        <p className="hero-label">Your match</p>
        <h2 className="hero-title">{ended ? "This exchange ended" : "You are not in this draw"}</h2>
        <p className="hero-sub">
          {ended
            ? "This exchange is over."
            : "The draw happened before you joined. Ask the organizer to add you."}
        </p>
      </div>
    </section>
  );
}

/** Renders one solid 30 px avatar in the before-the-draw stack; unaccepted invitees are dimmed. */
function SceneMemberAvatar({ member }: { member: Member }) {
  const label = member.displayName ?? member.email ?? "?";
  const color =
    member.avatarColor && isAvatarColor(member.avatarColor) ? member.avatarColor : "sky";
  return (
    <Avatar
      name={label}
      color={color}
      className={cn("avatar-solid scene-av -ml-2 first:ml-0", !member.accepted && "is-off")}
    />
  );
}

/** Builds the honest waiting message before the draw based on role and acceptance status. */
function beforeDrawMessage(members: readonly Member[], isOrganizer: boolean): string {
  if (!isOrganizer) {
    return "The draw happens when everyone is in.";
  }
  const pending = members
    .filter((member) => !member.accepted)
    .map((member) => member.displayName ?? member.email ?? "One person");
  if (pending.length > 0) {
    return formatWaitingInvitees(pending);
  }
  if (members.length < 3) {
    return "Invite at least 3 people before the draw.";
  }
  return "Everyone is in. Ready for the draw.";
}
