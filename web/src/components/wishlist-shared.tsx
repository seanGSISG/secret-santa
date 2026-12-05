import type { ExchangeList, Idea } from "@secret-santa/shared";
import { Link } from "@tanstack/react-router";
import { cn } from "cn";
import {
  ArrowRight,
  EyeOff,
  Gift,
  GripVertical,
  Heart,
  ImageOff,
  Link2,
  Mail,
  Sparkles,
  Star,
} from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useState } from "react";
import { StateBlock } from "@/components/state-block";
import { Card, CardContent } from "@/components/ui/card";

const DESKTOP_BREAKPOINT_QUERY = "(min-width: 1024px)";

/**
 * Reports whether the viewport is desktop width (`1024px` and up). Phones disable HTML
 * drag-and-drop and rank through the row menu instead.
 */
export function useDesktopDrag(): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(DESKTOP_BREAKPOINT_QUERY).matches : false,
  );

  useEffect(() => {
    const media = window.matchMedia(DESKTOP_BREAKPOINT_QUERY);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return matches;
}

/**
 * Checks whether a string is a valid plain `https:` URL accepted by the API schemas
 * (`https://`, non-empty host, no credentials, no backslashes, no control characters).
 */
export function isHttpsUrl(value: string): boolean {
  if (value.length === 0 || value.length > 2000 || value.includes("\\")) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return false;
  }
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "https:" &&
      parsed.hostname.length > 0 &&
      parsed.username === "" &&
      parsed.password === ""
    );
  } catch {
    return false;
  }
}

/**
 * Product thumbnail for an idea row or link preview box. Renders the shop image when available
 * and falls back to a calm icon tile if there is no image or the image fails to load.
 *
 * @example
 * <IdeaThumbnail imageUrl={idea.imageUrl} kind={idea.kind} />
 */
export function IdeaThumbnail({
  imageUrl,
  kind,
  size = "row",
  fallback = "kind",
}: {
  imageUrl: string | null;
  kind: "link" | "text";
  size?: "row" | "preview";
  fallback?: "kind" | "image-off";
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const boxClass = size === "preview" ? "size-14 max-lg:size-12" : "size-12";
  const canShowImage = imageUrl !== null && isHttpsUrl(imageUrl) && failedUrl !== imageUrl;

  if (canShowImage) {
    return (
      <span
        className={cn(
          "block shrink-0 overflow-hidden rounded-lg bg-surface-2 shadow-[inset_0_0_0_1px_rgb(255_255_255_/_10%)]",
          boxClass,
        )}
      >
        <img
          src={imageUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="size-full object-cover"
          onError={() => setFailedUrl(imageUrl)}
        />
      </span>
    );
  }

  const FallbackIcon = fallback === "image-off" ? ImageOff : kind === "link" ? Link2 : Sparkles;

  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-2 shadow-[inset_0_0_0_1px_var(--color-line)]",
        boxClass,
      )}
      aria-hidden="true"
    >
      <FallbackIcon className="size-4" />
    </span>
  );
}

/**
 * One idea row shared by My wishlist and the Santa's Gift ideas screen. On desktop it shows
 * rank (swapping to a drag grip on pointer hover when rankable), thumbnail, title/top-pick/price,
 * wrapping note, side actions, and optional overflow menu. On phone it hides the rank column,
 * places actions below the text block, and avoids text truncation.
 *
 * @example
 * <IdeaRow idea={idea} rank={1} draggable side={<BoughtPill />} more={<RowMenu />} />
 */
export function IdeaRow({
  idea,
  rank,
  draggable = false,
  isDragging = false,
  isDragOver = false,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  side,
  more,
}: {
  idea: Idea;
  rank: number;
  draggable?: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  onDragStart?: (event: DragEvent<HTMLLIElement>) => void;
  onDragOver?: (event: DragEvent<HTMLLIElement>) => void;
  onDrop?: (event: DragEvent<HTMLLIElement>) => void;
  onDragEnd?: () => void;
  side?: ReactNode;
  more?: ReactNode;
}) {
  const price = idea.priceText?.trim() ?? "";
  const note = idea.note.trim();
  const hasMore = more !== undefined && more !== null && more !== false;
  const hasSide = side !== undefined && side !== null && side !== false;

  return (
    <li
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={cn(
        "group/idea grid items-center gap-x-3 gap-y-2.5 border-t border-line py-3.5 first:border-t-0 lg:gap-y-0 lg:py-3",
        hasMore
          ? "max-lg:grid-cols-[3rem_minmax(0,1fr)_auto] lg:grid-cols-[1rem_3rem_minmax(0,1fr)_auto_auto]"
          : "max-lg:grid-cols-[3rem_minmax(0,1fr)] lg:grid-cols-[1rem_3rem_minmax(0,1fr)_auto]",
        draggable && "lg:cursor-grab lg:active:cursor-grabbing",
        isDragging && "opacity-45",
        isDragOver && "shadow-[inset_0_2px_0_var(--color-primary)]",
      )}
    >
      <span
        className="hidden place-items-center text-xs font-semibold text-ink-3 tabular-nums lg:grid"
        aria-hidden="true"
      >
        <span className={cn("col-start-1 row-start-1", draggable && "group-hover/idea:hidden")}>
          {rank}
        </span>
        {draggable && (
          <GripVertical className="col-start-1 row-start-1 hidden size-3.5 text-ink-3 group-hover/idea:inline-flex" />
        )}
      </span>

      <div className="max-lg:col-start-1 max-lg:row-start-1 max-lg:self-start">
        <IdeaThumbnail imageUrl={idea.imageUrl} kind={idea.kind} />
      </div>

      <div className="flex min-w-0 flex-col gap-0.5 max-lg:col-start-2 max-lg:row-start-1">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <p className="min-w-0 text-base leading-[1.35] font-semibold break-words text-ink">
            {idea.topPick && (
              <span className="mr-2 inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap text-primary">
                <Star className="size-3 shrink-0" aria-hidden="true" />
                Top pick
              </span>
            )}
            <span>{idea.title}</span>
          </p>
          {price !== "" && (
            <span className="max-w-[45%] shrink-0 pl-2 text-right text-base font-semibold break-words text-ink tabular-nums">
              {price}
            </span>
          )}
        </div>
        {note !== "" && <p className="text-sm leading-[1.4] break-words text-ink-2">{note}</p>}
      </div>

      {hasSide && (
        <div
          className={cn(
            "flex flex-wrap items-center gap-2 max-lg:row-start-2 max-lg:justify-start lg:justify-self-end lg:gap-1.5",
            hasMore ? "max-lg:col-span-3" : "max-lg:col-span-2",
          )}
        >
          {side}
        </div>
      )}

      {hasMore && (
        // Always the last desktop column, with or without a side element, so the menus of
        // bought and unbought rows align.
        <div className="flex items-center justify-self-end max-lg:col-start-3 max-lg:row-start-1 max-lg:self-start lg:col-start-5">
          {more}
        </div>
      )}
    </li>
  );
}

/**
 * Displays a person's hints and optional "please no" line in a card. Used for "Your hints" on
 * My wishlist (with an Edit link to `/profile`) and "Hints from {name}" on Gift ideas.
 *
 * @example
 * <HintsCard title="Your hints" hints={profile.hints} pleaseNo={profile.pleaseNo} editTo="/profile" />
 */
export function HintsCard({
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
  const cleanHints = hints.map((hint) => hint.trim()).filter((hint) => hint !== "");
  const cleanNo = pleaseNo.trim();

  return (
    <Card>
      <CardContent>
        <div className="mb-2.5 flex min-h-6 flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-[-0.005em] text-ink">{title}</h2>
          {editTo && (
            <Link
              to={editTo}
              className="ml-auto inline-flex items-center gap-1 rounded-sm text-sm font-semibold whitespace-nowrap text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-lg:-my-2.5 max-lg:min-h-11 max-lg:min-w-11 max-lg:justify-end"
            >
              Edit
              <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          )}
        </div>
        <ul className="flex flex-col gap-2.5">
          <li className="flex items-start gap-2 text-base text-ink">
            <Heart className="mt-1 size-3.5 shrink-0 text-ink-2" aria-hidden="true" />
            <span className="min-w-0 break-words">
              {cleanHints.length > 0 ? (
                cleanHints.join(" · ")
              ) : (
                <span className="text-ink-2">No hints yet.</span>
              )}
            </span>
          </li>
          {cleanNo !== "" && (
            <li className="flex items-start gap-2 text-base text-ink-2">
              <EyeOff className="mt-1 size-3.5 shrink-0 text-destructive" aria-hidden="true" />
              <span className="min-w-0 break-words">Please no: {cleanNo}</span>
            </li>
          )}
        </ul>
      </CardContent>
    </Card>
  );
}

const SKELETON_KEYS = ["sk-1", "sk-2", "sk-3", "sk-4", "sk-5", "sk-6"] as const;

/**
 * Static skeleton panel matching the approved loading states of My wishlist and Gift ideas.
 *
 * @example
 * <WishlistSkeletonPanel rows={4} />
 */
export function WishlistSkeletonPanel({ rows = 3 }: { rows?: number }) {
  return (
    <Card aria-hidden="true">
      <CardContent className="flex flex-col gap-2.5">
        <span className="mb-1.5 block h-[18px] w-[42%] rounded-sm bg-surface-2" />
        {SKELETON_KEYS.slice(0, rows).map((key) => (
          <span key={key} className="block h-9 w-full rounded-sm bg-surface-2" />
        ))}
      </CardContent>
    </Card>
  );
}

/**
 * Empty state shown when the signed-in person is not yet an accepted member of any exchange.
 *
 * @example
 * <NoExchangeState invitations={exchanges.data.invitations} />
 */
export function NoExchangeState({ invitations }: { invitations: ExchangeList["invitations"] }) {
  const firstInvite = invitations[0];
  return (
    <div className="grid min-h-[20rem] flex-1 place-items-center lg:min-h-[30rem]">
      {firstInvite ? (
        <StateBlock
          page
          icon={Mail}
          title={`Invite to ${firstInvite.name}`}
          text={`${firstInvite.organizerName} invited you. Open the link in your email to join.`}
        />
      ) : (
        <StateBlock
          page
          icon={Gift}
          title="No exchange yet"
          text="Ask your organizer for an invite link to join an exchange."
        />
      )}
    </div>
  );
}
