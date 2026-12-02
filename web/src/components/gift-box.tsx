import { cn } from "cn";
import { type AvatarColor, isAvatarColor } from "@/components/avatar";

/** The states of the box: shut, open, or opening (the flight of the reveal). */
export type GiftBoxState = "shut" | "open" | "opening";

/**
 * The gift box of the approved reveal, drawn in CSS (`scene.css`). The wrapper keeps the scaled
 * size, so the layout flows around the art; pass the scale with a `--gs` utility
 * (`[--gs:.86]`). `state` drives the art: shut is the base, `open` shows the person and the
 * light, `opening` adds the flight of the reveal (the lid flies off, the light flashes, the
 * avatar rises) for about 1.7 s.
 *
 * @example
 * <GiftBox state="shut" scaleClass="[--gs:.86]" />
 */
export function GiftBox({
  state,
  name,
  color,
  className,
  scaleClass,
}: {
  state: GiftBoxState;
  name: string;
  color: string;
  className?: string;
  scaleClass?: string;
}) {
  const hue: AvatarColor = isAvatarColor(color) ? color : "amber";
  const hueClass = HUE_CLASS[hue];
  return (
    <div className={cn("gwrap", scaleClass)}>
      <div
        className={cn(
          "gbox",
          state !== "shut" && "is-open",
          state === "opening" && "is-opening",
          className,
        )}
        aria-hidden="true"
      >
        <span className="gb-shadow" />
        <span className="gb-glow" />
        <span className="gb-body" />
        <span className="gb-ribbon" />
        <span className="gb-lid">
          <span className="gb-lid-ribbon" />
          <span className="gb-bow">
            <span className="gb-loop gb-loop-l" />
            <span className="gb-loop gb-loop-r" />
            <span className="gb-knot" />
          </span>
        </span>
        <span className="gb-tag">?</span>
        <span className={cn("gb-av", hueClass)}>{state === "shut" ? "" : initialOf(name)}</span>
      </div>
    </div>
  );
}

/*
 * The class of each hue. Every name is a full literal, so that the Tailwind scanner sees each
 * utility once (the pattern of `avatar.tsx`).
 */
const HUE_CLASS: Record<AvatarColor, string> = {
  amber: "[--h:var(--avatar-hue-amber)]",
  pine: "[--h:var(--avatar-hue-pine)]",
  rose: "[--h:var(--avatar-hue-rose)]",
  sky: "[--h:var(--avatar-hue-sky)]",
  violet: "[--h:var(--avatar-hue-violet)]",
};

/** The first letter of the person, as the avatar of the open box shows it. */
function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "?";
}
