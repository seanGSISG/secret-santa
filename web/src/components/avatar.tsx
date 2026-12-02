import { cn } from "cn";
import { User } from "lucide-react";

/** The five avatar hues of the approved mocks. A person keeps one hue. */
export const AVATAR_COLORS = ["amber", "pine", "rose", "sky", "violet"] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

/** Tells whether a string from the API is one of the five hues. */
export function isAvatarColor(value: string): value is AvatarColor {
  return AVATAR_COLORS.some((color) => color === value);
}

/*
 * The class of each hue. Every name is a full literal, so that the Tailwind scanner sees each
 * utility once and the stylesheet holds all five.
 */
const hueClass: Record<AvatarColor, string> = {
  amber: "[--h:var(--avatar-hue-amber)]",
  pine: "[--h:var(--avatar-hue-pine)]",
  rose: "[--h:var(--avatar-hue-rose)]",
  sky: "[--h:var(--avatar-hue-sky)]",
  violet: "[--h:var(--avatar-hue-violet)]",
};

/**
 * The avatar of a person: their first initial on the hue they picked. The sizes of the kit come
 * as utility classes at the call site (`avatar-lg`, `size-[34px]`, …).
 *
 * @example
 * <Avatar name={profile.displayName} color={profile.avatarColor} />
 */
export function Avatar({
  name,
  color,
  className,
}: {
  name: string;
  color: AvatarColor;
  className?: string;
}) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <span className={cn("avatar", hueClass[color], className)} aria-hidden="true">
      {initial}
    </span>
  );
}

/** The avatar of a person with no profile yet: a person icon on the default hue. */
export function AvatarUnknown({ className }: { className?: string }) {
  return (
    <span className={cn("avatar", className)}>
      <User className="size-4" aria-hidden="true" />
    </span>
  );
}

/**
 * One colour chip of the avatar picker: a hidden radio input inside the styled label, so the
 * keyboard and screen reader come for free.
 *
 * @example
 * <AvatarSwatch color="rose" label="Rose" checked={picked === "rose"} onChange={setPicked} />
 */
export function AvatarSwatch({
  color,
  label,
  checked,
  onChange,
}: {
  color: AvatarColor;
  label: string;
  checked: boolean;
  onChange: (color: AvatarColor) => void;
}) {
  return (
    <label className={cn("swatch max-lg:size-11", hueClass[color])}>
      <input
        type="radio"
        name="avatar-color"
        className="sr-only"
        checked={checked}
        onChange={() => onChange(color)}
      />
      <span aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </label>
  );
}
