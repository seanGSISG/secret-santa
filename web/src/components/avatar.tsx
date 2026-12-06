import type { CharacterAvatar } from "@secret-santa/shared";
import { cn } from "cn";
import { User } from "lucide-react";
import { useState } from "react";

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
 * What the circle of a person holds: the image of their character avatar, or their first
 * initial when they have none. The initial also shows when the image does not load (a
 * deployment without avatar storage answers 404). The image has no text: the name of the person
 * is next to every avatar. Every avatar of a person renders this, so the rule is in one place.
 *
 * @example
 * <span className="gb-av"><AvatarFace name="Maya" character="rudolph" /></span>
 */
export function AvatarFace({
  name,
  character,
}: {
  name: string;
  character: CharacterAvatar | null | undefined;
}) {
  // The character whose image failed. A later change to another character tries again.
  const [failed, setFailed] = useState<CharacterAvatar | null>(null);
  if (character && character !== failed) {
    return (
      <img
        className="avatar-img"
        src={`/api/avatars/${character}`}
        alt=""
        draggable={false}
        onError={() => setFailed(character)}
      />
    );
  }
  return name.trim().charAt(0).toUpperCase() || "?";
}

/**
 * The avatar of a person: their character avatar on the hue they picked, or their first initial
 * when `character` is null (`AvatarFace`). The sizes of the kit come as utility classes at the
 * call site (`avatar-lg`, `size-[34px]`, …).
 *
 * @example
 * <Avatar name={profile.displayName} color={profile.avatarColor} character={profile.avatarCharacter} />
 */
export function Avatar({
  name,
  color,
  character,
  className,
}: {
  name: string;
  color: AvatarColor;
  character: CharacterAvatar | null | undefined;
  className?: string;
}) {
  return (
    <span className={cn("avatar", hueClass[color], className)} aria-hidden="true">
      <AvatarFace name={name} character={character} />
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

const SWATCH_LABELS: Record<AvatarColor, string> = {
  amber: "Amber",
  pine: "Pine",
  rose: "Rose",
  sky: "Sky",
  violet: "Violet",
};

/**
 * The avatar picker: a preview of the avatar (`character`, or the first letter of `name`), and
 * the five colour chips. The profile and the sheet of an invited person share it, so a later
 * kind of avatar changes here only. `label` names the group for a screen reader and shows above
 * it.
 *
 * @example
 * <AvatarPicker label="Avatar colour" name={form.displayName} value={color} character={null} onChange={setColor} />
 */
export function AvatarPicker({
  label,
  name,
  value,
  character,
  onChange,
}: {
  label: string;
  name: string;
  value: AvatarColor;
  character: CharacterAvatar | null;
  onChange: (color: AvatarColor) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium text-ink-2">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={label}>
        <Avatar
          name={name}
          color={value}
          character={character}
          className="mr-1 avatar-lg max-lg:size-11 max-lg:text-lg"
        />
        {AVATAR_COLORS.map((color) => (
          <AvatarSwatch
            key={color}
            color={color}
            label={SWATCH_LABELS[color]}
            checked={value === color}
            onChange={onChange}
          />
        ))}
      </div>
    </div>
  );
}
