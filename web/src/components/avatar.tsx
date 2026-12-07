import type { CharacterAvatar } from "@secret-santa/shared";
import { cn } from "cn";
import { User } from "lucide-react";
import { useState } from "react";
import { t } from "@/i18n";
import { useAvatars } from "@/lib/queries";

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
  amber: t.avatar.colors.amber,
  pine: t.avatar.colors.pine,
  rose: t.avatar.colors.rose,
  sky: t.avatar.colors.sky,
  violet: t.avatar.colors.violet,
};

/** One avatar as a form holds it: the hue, and the character or none. */
export type AvatarChoice = { color: AvatarColor; character: CharacterAvatar | null };

/**
 * One round tile of the character grid: a hidden radio input inside the label, like a colour
 * chip. The tile shows the avatar as it would be: `character` on `color`, or the first letter
 * of `name` for the tile of no character. `label` is the name that a screen reader says. The
 * label centres its content, so the hidden input sits in the middle of the tile, where a click
 * by role lands. The gold outline of the chosen tile turns to the ink colour while the keyboard
 * focus is on it.
 */
function CharacterTile({
  label,
  name,
  color,
  character,
  checked,
  onChange,
}: {
  label: string;
  name: string;
  color: AvatarColor;
  character: CharacterAvatar | null;
  checked: boolean;
  onChange: (character: CharacterAvatar | null) => void;
}) {
  return (
    <label className="relative inline-grid cursor-pointer place-items-center rounded-full has-checked:outline-[3px] has-checked:outline-offset-[3px] has-checked:outline-primary has-focus-visible:outline-ink">
      <input
        type="radio"
        name="avatar-character"
        aria-label={label}
        className="sr-only"
        checked={checked}
        onChange={() => onChange(character)}
      />
      <Avatar name={name} color={color} character={character} className="size-19 text-2xl" />
    </label>
  );
}

/**
 * The avatar picker: the row of the five colour chips, then the grid of the characters that the
 * deployment serves (`GET /api/avatars`), each on the chosen colour. The first tile is "No
 * character": the first letter of `name`. A deployment without avatar storage answers no
 * character, and the picker then shows the colours only. The sheet of the profile and the sheet
 * of an invited person share it.
 *
 * @example
 * <AvatarPicker name={form.displayName} color={color} character={character} onChange={setAvatar} />
 */
export function AvatarPicker({
  name,
  color,
  character,
  onChange,
}: AvatarChoice & {
  name: string;
  onChange: (choice: AvatarChoice) => void;
}) {
  const characters = useAvatars().data?.characters ?? [];
  return (
    <div className="grid gap-4.5">
      <div role="radiogroup" aria-label={t.avatar.color} className="flex justify-between">
        {AVATAR_COLORS.map((one) => (
          <AvatarSwatch
            key={one}
            color={one}
            label={SWATCH_LABELS[one]}
            checked={color === one}
            onChange={(picked) => onChange({ color: picked, character })}
          />
        ))}
      </div>
      {characters.length > 0 && (
        <div
          role="radiogroup"
          aria-label={t.avatar.character}
          className="grid grid-cols-3 justify-items-center gap-3.5"
        >
          <CharacterTile
            label={t.avatar.noCharacter}
            name={name}
            color={color}
            character={null}
            checked={character === null}
            onChange={(picked) => onChange({ color, character: picked })}
          />
          {characters.map((one) => (
            <CharacterTile
              key={one.id}
              label={t.avatar.characters[one.id] ?? one.name}
              name={name}
              color={color}
              character={one.id}
              checked={character === one.id}
              onChange={(picked) => onChange({ color, character: picked })}
            />
          ))}
        </div>
      )}
    </div>
  );
}
