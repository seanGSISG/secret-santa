import { Dialog } from "@base-ui/react/dialog";
import { Check, X } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/components/avatar";
import { Choice, type MailMember } from "@/components/elf-mail";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

/** A member that the person may guess. */
export type GuessCandidate = MailMember & { memberId: string };

/**
 * The guess of the person for one clue: "Who is your Secret Santa?" with every other member of
 * the exchange. One guess per clue, final; nobody judges it before The Reveal. `clue` is the
 * clue that the dialog is open for, or null when it is closed.
 *
 * @example
 * <GuessDialog clue={{ id, number: 2 }} candidates={members} saving={false} error={null} onClose={close} onSave={save} />
 */
export function GuessDialog({
  clue,
  candidates,
  saving,
  error,
  onClose,
  onSave,
}: {
  clue: { id: string; number: number } | null;
  candidates: readonly GuessCandidate[];
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (memberId: string) => void;
}) {
  return (
    <Dialog.Root
      open={clue !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-[rgb(5_8_7_/_74%)]" />
        <Dialog.Viewport className="fixed inset-0 z-50 grid place-items-center p-4 max-lg:place-items-start max-lg:pt-[10dvh]">
          <Dialog.Popup className="relative w-full max-w-[480px] rounded-2xl bg-surface-2 p-5.5 text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong),0_40px_80px_-24px_rgb(0_0_0_/_95%)] outline-none">
            {clue && (
              <GuessForm
                key={clue.id}
                number={clue.number}
                candidates={candidates}
                saving={saving}
                error={error}
                onSave={onSave}
              />
            )}
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function GuessForm({
  number,
  candidates,
  saving,
  error,
  onSave,
}: {
  number: number;
  candidates: readonly GuessCandidate[];
  saving: boolean;
  error: string | null;
  onSave: (memberId: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <>
      <Dialog.Close
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t.common.close}
            className="absolute top-3 right-3"
          />
        }
      >
        <X aria-hidden="true" />
      </Dialog.Close>
      <Dialog.Title className="pr-10 text-xl leading-[1.15] font-semibold tracking-[-0.015em] text-ink">
        {t.guess.title}
      </Dialog.Title>
      <Dialog.Description className="mt-1.5 text-base text-ink-2">
        {t.guess.text(number)}
      </Dialog.Description>
      <div
        role="radiogroup"
        aria-label={t.theReveal.yourGuess}
        className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-2 max-lg:grid-cols-2"
      >
        {candidates.map((member) => (
          <Choice
            key={member.memberId}
            group="elf-guess"
            checked={picked === member.memberId}
            onChange={() => setPicked(member.memberId)}
            className="flex min-h-13 min-w-0 items-center gap-2.5 rounded-lg bg-surface px-3 py-2 text-base font-semibold text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)] has-checked:bg-[color-mix(in_srgb,var(--color-primary)_10%,var(--color-surface))] has-checked:shadow-[inset_0_0_0_2px_var(--color-primary)]"
          >
            <Avatar
              name={member.displayName}
              color={member.avatarColor}
              character={member.avatarCharacter}
            />
            <span className="truncate">{member.displayName}</span>
            {picked === member.memberId && (
              <Check className="ml-auto size-4 flex-none text-primary" aria-hidden="true" />
            )}
          </Choice>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-destructive">
          {error}
        </p>
      )}
      <div className="mt-5 flex justify-end gap-2 max-lg:flex-col-reverse">
        <Dialog.Close render={<Button type="button" variant="ghost" />}>
          {t.common.cancel}
        </Dialog.Close>
        <Button
          type="button"
          disabled={picked === null || saving}
          onClick={() => {
            if (picked !== null) onSave(picked);
          }}
          className="max-lg:h-[3.125rem] max-lg:text-base"
        >
          {t.guess.save}
        </Button>
      </div>
    </>
  );
}
