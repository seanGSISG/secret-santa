import { Pencil } from "lucide-react";
import { useState } from "react";
import { Avatar, type AvatarChoice, AvatarPicker } from "@/components/avatar";
import { OrganizeDialog } from "@/components/organize-shared";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

/**
 * The avatar of the profile form: the avatar as a button with a pencil badge. It opens the sheet
 * "Choose your avatar" (a dialog on a desktop) with the picker. The sheet works on a copy:
 * "Use this avatar" gives the choice to the form, and closing the sheet drops it. The form saves
 * the profile, not the sheet.
 *
 * @example
 * <AvatarField name={form.displayName} color={form.avatarColor} character={form.avatarCharacter} onChange={setAvatar} />
 */
export function AvatarField({
  name,
  color,
  character,
  onChange,
}: AvatarChoice & {
  name: string;
  onChange: (choice: AvatarChoice) => void;
}) {
  // The choice in the open sheet, or null while the sheet is closed.
  const [draft, setDraft] = useState<AvatarChoice | null>(null);
  return (
    <>
      <button
        type="button"
        aria-label={t.avatar.change}
        className="relative cursor-pointer justify-self-start rounded-full outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => setDraft({ color, character })}
      >
        <Avatar name={name} color={color} character={character} className="size-21 text-3xl" />
        <span className="absolute -right-0.5 -bottom-0.5 grid size-7 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_0_0_3px_var(--color-surface)]">
          <Pencil className="size-3.5" aria-hidden="true" />
        </span>
      </button>
      <OrganizeDialog
        open={draft !== null}
        title={t.avatar.choose}
        onClose={() => setDraft(null)}
        actions={
          <Button
            size="lg"
            onClick={() => {
              if (draft) onChange(draft);
              setDraft(null);
            }}
          >
            {t.avatar.use}
          </Button>
        }
      >
        {draft && <AvatarPicker name={name} {...draft} onChange={setDraft} />}
      </OrganizeDialog>
    </>
  );
}
