import type { Exchange, MyAssignment } from "@secret-santa/shared";
import { Check, CircleCheck, Wallet } from "lucide-react";
import { useRef } from "react";
import { GiftBox, type GiftBoxState } from "@/components/gift-box";
import { Button } from "@/components/ui/button";
import { formatBudget, formatPartyShort } from "@/lib/format";
import { useFitName } from "@/lib/motion";

const GIFT_STEPS = [
  ["idea", "Idea"],
  ["bought", "Bought"],
  ["wrapped", "Wrapped"],
] as const;

const NEXT_LABEL: Record<Exclude<MyAssignment["giftStatus"], "wrapped">, string> = {
  idea: "Mark as bought",
  bought: "Mark as wrapped",
};

/**
 * The Winter Scene hero card of Today after the draw: the night backdrop, the open gift box with
 * the recipient's avatar, the gold Fraunces name, the budget chip, and the gift-status row.
 *
 * The next-step button (`Mark as bought` / `Mark as wrapped`) stays disabled until ticket 09 adds
 * the status-move API route.
 *
 * @example
 * <PersonHero exchange={detail.exchange} assignment={assignment} boxState="open" />
 */
export function PersonHero({
  exchange,
  assignment,
  boxState,
}: {
  exchange: Exchange;
  assignment: MyAssignment;
  boxState: GiftBoxState;
}) {
  const { recipient, giftStatus } = assignment;
  const nameRef = useRef<HTMLHeadingElement>(null);
  useFitName(nameRef, recipient.displayName, 30);

  const partyShort = formatPartyShort(exchange.partyAt);
  const budgetLabel = `${formatBudget(exchange.budgetMinor, exchange.currency)} budget`;

  return (
    <section className="hero" aria-label="Your person">
      <div className="hero-art">
        <GiftBox
          state={boxState}
          name={recipient.displayName}
          color={recipient.avatarColor}
          scaleClass="[--gs:.86]"
        />
      </div>
      <div className="hero-text">
        <p className="hero-label">You’re the Secret Santa for</p>
        <h2 ref={nameRef} className="name max-w-full whitespace-nowrap">
          {recipient.displayName}
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/10 px-2.5 text-xs font-medium whitespace-nowrap text-scene-ink-2 shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.18)]">
            <Wallet className="size-3.5" aria-hidden="true" />
            {budgetLabel}
          </span>
        </div>
      </div>
      <div className="hero-foot">
        <GiftStatusRow status={giftStatus} partyShort={partyShort} />
      </div>
    </section>
  );
}

/**
 * The gift-status row inside the hero card: mint pills for finished steps, an outlined pill for
 * the current step, and either the next-step button (disabled until ticket 09) or the ready note.
 */
export function GiftStatusRow({
  status,
  partyShort,
}: {
  status: MyAssignment["giftStatus"];
  partyShort: string;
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
      {status === "wrapped" ? (
        <span className="hero-done">
          <CircleCheck className="size-3.5" aria-hidden="true" />
          {partyShort !== "" ? `You’re ready for ${partyShort}` : "You’re ready for the party"}
        </span>
      ) : (
        <Button type="button" disabled title="Status changes arrive in the shopping update.">
          {NEXT_LABEL[status]}
        </Button>
      )}
    </>
  );
}
