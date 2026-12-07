import type { Exchange, MyAssignment, Recipient } from "@secret-santa/shared";
import { Check, CircleCheck, ShoppingBag, TriangleAlert, Wallet } from "lucide-react";
import { useState } from "react";
import { Avatar, isAvatarColor } from "@/components/avatar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { useUpdateGiftStatus } from "@/lib/wishlist-queries";

type GiftStatus = MyAssignment["giftStatus"];

const GIFT_STEPS: readonly { key: GiftStatus; label: string }[] = [
  { key: "idea", label: "Idea" },
  { key: "bought", label: "Bought" },
  { key: "wrapped", label: "Wrapped" },
];

/**
 * The Santa's person and gift status card on `/ideas`. Displays the recipient's avatar, name,
 * budget and idea count chips, current gift-status pills (`Idea`, `Bought`, `Wrapped`), the next
 * step action (`Mark as bought` -> `Mark as wrapped`), and any 409 conflict message from
 * `PUT /api/exchanges/:id/my-assignment/gift-status`.
 *
 * @example
 * <PersonGiftCard exchangeId={id} person={person} exchange={exchange} ideaCount={4} giftStatus="bought" />
 */
export function PersonGiftCard({
  exchangeId,
  person,
  exchange,
  ideaCount,
  giftStatus,
}: {
  exchangeId: string;
  person: Recipient;
  exchange: Exchange | undefined;
  ideaCount: number;
  giftStatus: GiftStatus;
}) {
  const [statusError, setStatusError] = useState<string | null>(null);
  const updateStatus = useUpdateGiftStatus(exchangeId);

  const avatarColor = isAvatarColor(person.avatarColor) ? person.avatarColor : "amber";
  const currentIndex = GIFT_STEPS.findIndex((step) => step.key === giftStatus);
  const budgetText = exchange ? formatBudget(exchange.budgetMinor, exchange.currency) : null;
  const partyShort = exchange ? formatShortDate(exchange.partyAt) : "";

  const advance = (next: "bought" | "wrapped") => {
    setStatusError(null);
    updateStatus.mutate(
      { status: next, recipientMemberId: person.memberId },
      {
        onError: (error) => {
          setStatusError(
            error instanceof ApiError && error.message !== ""
              ? error.message
              : "Could not update gift status. Try again.",
          );
        },
      },
    );
  };

  return (
    <Card role="region" aria-label="Your person">
      <CardContent>
        <div className="flex flex-wrap items-center gap-3">
          <Avatar
            name={person.displayName}
            color={avatarColor}
            character={person.avatarCharacter}
            className="avatar-lg"
          />
          <div className="min-w-0">
            <p className="text-xs font-medium whitespace-nowrap text-ink-3">Your person</p>
            <h2 className="text-xl leading-[1.15] font-semibold tracking-[-0.015em] break-words text-ink">
              {person.displayName}
            </h2>
          </div>
          <div className="flex flex-wrap gap-1.5 max-lg:basis-full lg:ml-auto">
            {budgetText !== null && (
              <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-surface px-2.5 text-xs font-medium whitespace-nowrap text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line)]">
                <Wallet className="size-3.5 shrink-0" aria-hidden="true" />
                {budgetText} budget
              </span>
            )}
            <span className="inline-flex h-7 items-center gap-1.5 rounded-full bg-surface px-2.5 text-xs font-medium whitespace-nowrap text-ink-2 tabular-nums shadow-[inset_0_0_0_1px_var(--color-line)]">
              <ShoppingBag className="size-3.5 shrink-0" aria-hidden="true" />
              {ideaCount === 1 ? "1 idea" : `${ideaCount} ideas`}
            </span>
          </div>
        </div>

        <div className="mt-3.5 flex flex-col gap-2.5">
          <ol className="flex flex-wrap items-center gap-1.5" aria-label="Gift status">
            {GIFT_STEPS.slice(0, currentIndex + 1).map((step, index) => {
              const done = index < currentIndex;
              return (
                <li
                  key={step.key}
                  className={
                    done
                      ? "inline-flex h-7 items-center gap-1.5 rounded-full bg-ok/14 pr-2.5 pl-2 text-xs font-semibold whitespace-nowrap text-ok"
                      : "inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
                  }
                >
                  {done && <Check className="size-3 shrink-0" aria-hidden="true" />}
                  {step.label}
                </li>
              );
            })}
          </ol>

          {giftStatus === "idea" && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                disabled={updateStatus.isPending}
                onClick={() => advance("bought")}
              >
                {updateStatus.isPending && <span className="spinner" aria-hidden="true" />}
                {updateStatus.isPending ? "Saving…" : "Mark as bought"}
              </Button>
            </div>
          )}

          {giftStatus === "bought" && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                disabled={updateStatus.isPending}
                onClick={() => advance("wrapped")}
              >
                {updateStatus.isPending && <span className="spinner" aria-hidden="true" />}
                {updateStatus.isPending ? "Saving…" : "Mark as wrapped"}
              </Button>
            </div>
          )}

          {giftStatus === "wrapped" && (
            <p className="inline-flex items-center gap-1.5 text-sm font-medium text-ok">
              <CircleCheck className="size-4 shrink-0" aria-hidden="true" />
              <span>
                {partyShort !== ""
                  ? `You’re ready for ${partyShort}`
                  : "You’re ready for the party"}
              </span>
            </p>
          )}

          {statusError && (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">
                Gift status did not change
              </AlertTitle>
              <AlertDescription className="text-base">{statusError}</AlertDescription>
            </Alert>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/** Formats minor currency units (`5000, "USD"` -> `"$50"`). */
function formatBudget(budgetMinor: number, currency: string): string {
  const amount = budgetMinor / 100;
  const fractionDigits = budgetMinor % 100 === 0 ? 0 : 2;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(amount);
  } catch {
    return `${amount.toFixed(fractionDigits)} ${currency}`;
  }
}

/** Formats an ISO timestamp into a short month/day string such as `Dec 25`. */
function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
}
