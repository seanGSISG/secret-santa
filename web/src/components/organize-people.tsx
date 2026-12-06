import type { Exchange, Member } from "@secret-santa/shared";
import { Check, CloudOff, Copy, Send, Trash2, Users, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useState } from "react";
import {
  apiMessage,
  FieldErrorMessage,
  MemberAvatar,
  OrganizeDialog,
  PanelHead,
  SAVED_BUTTON,
  SelectField,
} from "@/components/organize-shared";
import { StateBlock } from "@/components/state-block";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { memberLabel, orderMembers, takeAddresses } from "@/lib/organize-format";
import {
  useCreateInviteLink,
  useInviteMembers,
  useOrganizeBusy,
  useRemoveMember,
  useResendInvite,
} from "@/lib/organize-queries";

/** The API takes 1 to 50 addresses in one request. */
const INVITE_LIMIT = 50;

/**
 * The People panel of the Organize area: every member with their state, "Resend" for a person
 * who has not accepted, and "Remove" with a confirmation. After the draw the list is read-only,
 * because the API changes no member then, and the pill counts the opened matches.
 * `organizerEmail` marks the row of the organizer; `opened` is the count of opened matches.
 */
export function PeoplePanel({
  exchange,
  members,
  organizerEmail,
  opened,
  onToast,
}: {
  exchange: Exchange;
  members: readonly Member[];
  organizerEmail: string | undefined;
  opened: { opened: number; members: number } | undefined;
  onToast: (message: string) => void;
}) {
  const resend = useResendInvite(exchange.id);
  const remove = useRemoveMember(exchange.id);
  const locked = useOrganizeBusy(exchange.id);
  const [removing, setRemoving] = useState<Member | null>(null);

  const setup = exchange.status === "setup";
  const ordered = orderMembers(members, organizerEmail);
  const acceptedCount = members.filter((member) => member.accepted).length;
  const pill = setup
    ? `${acceptedCount} of ${members.length} accepted`
    : opened && `${opened.opened} of ${opened.members} opened`;
  // The organizer is always a member. With nobody else, the panel shows the empty state.
  const empty = members.length <= 1;

  const closeRemove = () => {
    setRemoving(null);
    remove.reset();
  };

  return (
    <Card>
      <CardContent>
        <PanelHead title="People" pill={empty ? undefined : pill} />

        {resend.isError && (
          <Alert variant="destructive" className="mb-2">
            <CloudOff aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">The invite did not send</AlertTitle>
            <AlertDescription className="text-base text-ink-2">
              {apiMessage(resend.error)}
            </AlertDescription>
          </Alert>
        )}

        {empty ? (
          <StateBlock icon={Users} title="No people yet" text="Invite your family below." />
        ) : (
          <ul className="flex flex-col">
            {ordered.map((member) => {
              const who = memberLabel(member);
              const organizer = organizerEmail !== undefined && member.email === organizerEmail;
              const sending = resend.isPending && resend.variables === member.id;
              return (
                <li
                  key={member.id}
                  className="grid min-h-[60px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-t border-line py-[9px] first:border-t-0"
                >
                  <MemberAvatar member={member} />
                  <div className="flex min-w-0 flex-col gap-0.5 leading-[1.3]">
                    <p className="truncate text-base font-semibold text-ink">{who}</p>
                    <p className="truncate text-xs text-ink-2">
                      {member.accepted ? member.email : "Invited"}
                      {organizer && <span className="lg:hidden"> · Organizer</span>}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 justify-self-end max-lg:gap-1">
                    {!member.accepted && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={locked}
                        aria-label={`Resend the invite to ${who}`}
                        onClick={() =>
                          resend.mutate(member.id, {
                            onSuccess: () => onToast(`Invite sent to ${who}`),
                          })
                        }
                      >
                        {sending ? (
                          <span className="spinner" aria-hidden="true" />
                        ) : (
                          <Send data-icon="inline-start" aria-hidden="true" />
                        )}
                        Resend
                      </Button>
                    )}
                    {organizer && (
                      <span className="text-sm text-ink-2 max-lg:hidden">Organizer</span>
                    )}
                    {setup && !organizer && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${who}`}
                        onClick={() => setRemoving(member)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>

      <OrganizeDialog
        open={removing !== null}
        title={removing ? `Remove ${memberLabel(removing)}?` : ""}
        text={
          removing?.accepted
            ? "This person leaves the exchange. You can invite this address again later."
            : "The invite ends. You can invite this address again later."
        }
        busy={remove.isPending}
        onClose={closeRemove}
        actions={
          <>
            <Button type="button" variant="ghost" disabled={remove.isPending} onClick={closeRemove}>
              Keep
            </Button>
            <Button
              type="button"
              variant="destructive-fill"
              disabled={locked}
              onClick={() => {
                if (!removing) return;
                const who = memberLabel(removing);
                remove.mutate(removing.id, {
                  onSuccess: () => {
                    setRemoving(null);
                    onToast(`${who} removed`);
                  },
                });
              }}
            >
              {remove.isPending && <span className="spinner" aria-hidden="true" />}
              Remove
            </Button>
          </>
        }
      >
        {remove.isError && (
          <Alert variant="destructive">
            <CloudOff aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">The person was not removed</AlertTitle>
            <AlertDescription className="text-base text-ink-2">
              {apiMessage(remove.error)}
            </AlertDescription>
          </Alert>
        )}
      </OrganizeDialog>
    </Card>
  );
}

/**
 * The "Invite by email" panel: typed or pasted addresses become chips, and one button sends
 * them all (`POST /api/exchanges/:id/invites`). A word that is not an address stays in the
 * field with a message. A click on a chip removes its address.
 */
export function InvitePanel({
  exchangeId,
  onToast,
}: {
  exchangeId: string;
  onToast: (message: string) => void;
}) {
  const invite = useInviteMembers(exchangeId);
  const locked = useOrganizeBusy(exchangeId);
  const [addresses, setAddresses] = useState<readonly string[]>([]);
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState<readonly string[]>([]);
  const [known, setKnown] = useState<readonly string[]>([]);

  /** Moves the addresses of `raw` into the chips and gives the chips with the words that stay. */
  const take = (raw: string) => {
    const { added, rest } = takeAddresses(raw, addresses);
    const next = [...addresses, ...added];
    setAddresses(next);
    return { next, rest };
  };

  const onChange = (value: string) => {
    setWrong([]);
    // A separator ends an address. The text after the last separator is still being typed.
    const cut = Math.max(value.lastIndexOf(","), value.lastIndexOf(";"), value.search(/\s\S*$/));
    if (cut === -1) {
      setText(value);
      return;
    }
    const { rest } = take(value.slice(0, cut));
    const tail = value.slice(cut + 1);
    setText(rest.length > 0 ? `${rest.join(" ")} ${tail}` : tail);
  };

  /** Reads the whole field, then sends when every word was an address. */
  const submit = () => {
    if (locked) return;
    const { next, rest } = take(text);
    setText(rest.join(" "));
    setWrong(rest);
    if (rest.length > 0 || next.length === 0 || next.length > INVITE_LIMIT) return;
    setKnown([]);
    invite.mutate(
      { emails: [...next] },
      {
        onSuccess: (answer) => {
          // An address that the person typed while the request was on the way stays.
          setAddresses((current) => current.filter((address) => !next.includes(address)));
          setKnown(answer.alreadyMembers.map((member) => member.email));
          const count = answer.invited.length;
          if (count > 0) onToast(`${count} ${count === 1 ? "invite" : "invites"} sent`);
        },
      },
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (text.trim() === "") submit();
      else {
        const { rest } = take(text);
        setText(rest.join(" "));
        setWrong(rest);
      }
    } else if (event.key === "Backspace" && text === "" && addresses.length > 0) {
      setAddresses(addresses.slice(0, -1));
    }
  };

  const count = addresses.length;
  const canSend = (count > 0 || text.trim() !== "") && !locked;
  const fieldError =
    wrong.length > 0
      ? `${wrong.length === 1 ? "This is not an email address" : "These are not email addresses"}: ${wrong.join(", ")}`
      : count > INVITE_LIMIT
        ? `Send at most ${INVITE_LIMIT} invites at one time.`
        : null;

  return (
    <Card>
      <CardContent>
        <PanelHead title="Invite by email" />

        {invite.isError && (
          <Alert variant="destructive" className="mb-3.5">
            <CloudOff aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">The invites did not send</AlertTitle>
            <AlertDescription className="text-base text-ink-2">
              {apiMessage(invite.error)}
            </AlertDescription>
          </Alert>
        )}

        <form
          className="grid items-start gap-2 lg:grid-cols-[minmax(0,1fr)_auto]"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-1.5">
            <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg bg-panel px-2 py-1.5 shadow-[inset_0_0_0_1px_var(--color-input)] focus-within:shadow-[inset_0_0_0_1px_var(--color-ring),inset_0_0_0_3px_color-mix(in_srgb,var(--color-ring)_22%,transparent)] max-lg:min-h-[2.875rem]">
              {addresses.map((address) => (
                <button
                  key={address}
                  type="button"
                  aria-label={`Remove ${address}`}
                  onClick={() => setAddresses(addresses.filter((entry) => entry !== address))}
                  className="inline-flex h-[30px] max-w-full cursor-pointer items-center gap-0.5 rounded-full bg-surface-3 pr-1 pl-2.5 text-sm font-medium text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-lg:min-h-11"
                >
                  <span className="truncate">{address}</span>
                  <X className="size-3 shrink-0 text-ink-2" aria-hidden="true" />
                </button>
              ))}
              <input
                type="text"
                inputMode="email"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-label="Email addresses"
                aria-invalid={fieldError !== null}
                placeholder={count === 0 ? "Email addresses" : undefined}
                value={text}
                onChange={(event) => onChange(event.target.value)}
                onKeyDown={onKeyDown}
                onPaste={(event) => {
                  // A one-line field drops the line ends of pasted rows, so read the raw text.
                  // The pasted text takes the place of the selection, as a normal paste does.
                  event.preventDefault();
                  const field = event.currentTarget;
                  const start = field.selectionStart ?? text.length;
                  const end = field.selectionEnd ?? start;
                  const pasted = event.clipboardData.getData("text");
                  const { rest } = take(text.slice(0, start) + pasted + text.slice(end));
                  setText(rest.join(" "));
                  setWrong(rest);
                }}
                onBlur={() => {
                  if (text.trim() === "") return;
                  const { rest } = take(text);
                  setText(rest.join(" "));
                  setWrong(rest);
                }}
                className="h-[30px] min-w-0 flex-[1_1_150px] bg-transparent px-1 text-base text-ink outline-none placeholder:text-ink-3 max-lg:h-11 max-lg:text-[16px]"
              />
            </div>
            {fieldError && <FieldErrorMessage message={fieldError} />}
            {known.length > 0 && (
              <p className="text-sm text-ink-2">Already in the exchange: {known.join(", ")}</p>
            )}
          </div>
          <Button type="submit" disabled={!canSend} className="max-lg:w-full lg:mt-px">
            {invite.isPending ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <Send data-icon="inline-start" aria-hidden="true" />
            )}
            {count === 0 ? "Send invites" : `Send ${count} ${count === 1 ? "invite" : "invites"}`}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

/**
 * The "Invite link" panel. The API gives a personal link for one invited person
 * (`POST /api/exchanges/:id/members/:memberId/invite-link`) and shows it one time, so the
 * organizer chooses the person, and "Copy link" makes the link and puts it on the clipboard.
 * A new link replaces the earlier link of that person.
 */
export function InviteLinkPanel({
  exchangeId,
  members,
}: {
  exchangeId: string;
  members: readonly Member[];
}) {
  const link = useCreateInviteLink(exchangeId);
  const locked = useOrganizeBusy(exchangeId);
  const waiting = orderMembers(members, undefined).filter((member) => !member.accepted);
  const [chosen, setChosen] = useState("");
  const [copied, setCopied] = useState(false);

  const person = waiting.find((member) => member.id === chosen) ?? waiting[0];
  const personId = person?.id;
  const url = link.data && link.variables === personId ? link.data.url : null;

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2400);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!person) {
    return (
      <Card>
        <CardContent>
          <PanelHead title="Invite link" />
          <p className="text-sm text-ink-2">
            Each invited person gets a personal link. Invite a person by email first.
          </p>
        </CardContent>
      </Card>
    );
  }

  /** Puts a link on the clipboard. The clipboard can refuse; the link stays on the screen. */
  const write = (text: string) => {
    navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  const copy = () => {
    setCopied(false);
    // A new link ends the earlier one, so a link that is on the screen is copied again as it is.
    if (url) write(url);
    else link.mutate(person.id, { onSuccess: (answer) => write(answer.url) });
  };

  return (
    <Card>
      <CardContent>
        <PanelHead title="Invite link" />

        {link.isError && (
          <Alert variant="destructive" className="mb-3.5">
            <CloudOff aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">The link was not made</AlertTitle>
            <AlertDescription className="text-base text-ink-2">
              {apiMessage(link.error)}
            </AlertDescription>
          </Alert>
        )}

        <div className="flex items-center gap-2 max-lg:flex-col max-lg:items-stretch">
          {waiting.length > 1 ? (
            <SelectField
              className="lg:flex-1"
              aria-label="Person"
              value={person.id}
              disabled={link.isPending}
              onChange={(event) => {
                setChosen(event.target.value);
                setCopied(false);
              }}
            >
              {waiting.map((member) => (
                <option key={member.id} value={member.id}>
                  {memberLabel(member)}
                </option>
              ))}
            </SelectField>
          ) : (
            <span className="flex h-9.5 min-w-0 flex-none items-center rounded-lg bg-panel px-3 text-sm text-ink-2 shadow-[inset_0_0_0_1px_var(--color-input)] max-lg:h-11 lg:flex-1">
              <span className="truncate">{memberLabel(person)}</span>
            </span>
          )}
          <Button
            type="button"
            variant="secondary"
            disabled={locked}
            className={copied ? SAVED_BUTTON : undefined}
            onClick={copy}
          >
            {link.isPending ? (
              <span className="spinner" aria-hidden="true" />
            ) : copied ? (
              <Check data-icon="inline-start" aria-hidden="true" />
            ) : (
              <Copy data-icon="inline-start" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy link"}
          </Button>
        </div>

        {url && (
          <p className="mt-2 rounded-lg bg-panel px-3 py-2.5 font-mono text-sm break-all text-ink-2 shadow-[inset_0_0_0_1px_var(--color-input)] select-all">
            {url}
          </p>
        )}
        <p className="mt-2.5 text-sm text-ink-2">
          Only {memberLabel(person)} can use this link. A new link replaces the earlier one.
        </p>
      </CardContent>
    </Card>
  );
}
