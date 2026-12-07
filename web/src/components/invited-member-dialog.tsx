import type { Member } from "@secret-santa/shared";
import { Check, CloudOff, Send } from "lucide-react";
import { type FormEvent, useState } from "react";
import { type AvatarChoice, AvatarPicker, isAvatarColor } from "@/components/avatar";
import { apiMessage, OrganizeDialog, SAVED_BUTTON } from "@/components/organize-shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t } from "@/i18n";
import { useNameInvitedMember, useOrganizeBusy, useResendInvite } from "@/lib/organize-queries";

/**
 * The sheet of one invited person: the organizer gives them the name and the avatar (a colour,
 * and a character when the deployment serves them) that the draw uses until the person joins,
 * and can send the invite again. "Save" closes the sheet.
 *
 * @example
 * <InvitedMemberDialog exchangeId={exchange.id} member={member} onClose={() => setEditing(null)} />
 */
export function InvitedMemberDialog({
  exchangeId,
  member,
  onClose,
}: {
  exchangeId: string;
  member: Member;
  onClose: () => void;
}) {
  const save = useNameInvitedMember(exchangeId);
  const resend = useResendInvite(exchangeId);
  const locked = useOrganizeBusy(exchangeId);
  const [name, setName] = useState(member.displayName ?? "");
  const [avatar, setAvatar] = useState<AvatarChoice>({
    color: member.avatarColor && isAvatarColor(member.avatarColor) ? member.avatarColor : "sky",
    character: member.avatarCharacter ?? null,
  });

  const displayName = name.trim();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (displayName === "" || locked) return;
    // `mutateAsync`: the promise settles also when the page replaced this sheet meanwhile.
    void save
      .mutateAsync({
        memberId: member.id,
        displayName,
        avatarColor: avatar.color,
        avatarCharacter: avatar.character,
      })
      .then(onClose, () => undefined);
  };
  const failed = save.isError ? save.error : resend.isError ? resend.error : null;

  return (
    <OrganizeDialog
      open
      title={displayName || t.common.invitedPerson}
      text={`${member.email ?? ""} · ${t.organizeFormat.invited}`}
      busy={save.isPending}
      onClose={onClose}
    >
      {failed && (
        <Alert variant="destructive">
          <CloudOff aria-hidden="true" />
          <AlertTitle className="text-base font-semibold">
            {save.isError ? t.invited.nameNotSaved : t.invited.inviteNotSent}
          </AlertTitle>
          <AlertDescription className="text-base text-ink-2">{apiMessage(failed)}</AlertDescription>
        </Alert>
      )}
      <form id="invited-member" className="grid gap-3.5" noValidate onSubmit={submit}>
        <div className="grid gap-1.5">
          <Label htmlFor="invited-name" className="text-sm font-medium text-ink-2">
            {t.invited.displayName}
          </Label>
          <Input
            id="invited-name"
            value={name}
            placeholder={t.invited.namePlaceholder}
            maxLength={40}
            autoComplete="off"
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="grid gap-2.5">
          <span className="text-sm font-medium text-ink-2">{t.invited.avatar}</span>
          <AvatarPicker name={displayName} {...avatar} onChange={setAvatar} />
        </div>
      </form>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={locked}
          className={resend.isSuccess ? SAVED_BUTTON : undefined}
          onClick={() => resend.mutate(member.id)}
        >
          {resend.isPending ? (
            <span className="spinner" aria-hidden="true" />
          ) : resend.isSuccess ? (
            <Check data-icon="inline-start" aria-hidden="true" />
          ) : (
            <Send data-icon="inline-start" aria-hidden="true" />
          )}
          {resend.isSuccess ? t.invited.sent : t.invited.resend}
        </Button>
        <Button type="submit" form="invited-member" disabled={displayName === "" || locked}>
          {save.isPending && <span className="spinner" aria-hidden="true" />}
          {t.common.save}
        </Button>
      </div>
    </OrganizeDialog>
  );
}
