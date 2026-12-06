import type { DrawCheck, Exchange, Exclusion, Member } from "@secret-santa/shared";
import { CircleAlert, CloudOff, Lock, Users, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  apiMessage,
  BlockingPairsAlert,
  PairAvatars,
  PanelHead,
  SelectField,
} from "@/components/organize-shared";
import { StateBlock } from "@/components/state-block";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { findExclusion, memberLabel, orderMembers } from "@/lib/organize-format";
import { useAddExclusion, useOrganizeBusy, useRemoveExclusion } from "@/lib/organize-queries";

/**
 * The Exclusions step: the pairs that must not draw each other, with "Add pair" and a remove
 * button on each pair. A pair has no order, so a pair that is on the list in either order
 * shows an error and sends nothing. When the pairs make every draw impossible, the panel says
 * so here, before the organizer presses "Draw names". After the draw the list is read-only.
 */
export function ExclusionsPanel({
  exchange,
  members,
  exclusions,
  drawCheck,
  organizerEmail,
  onGoToPeople,
}: {
  exchange: Exchange;
  members: readonly Member[];
  exclusions: readonly Exclusion[];
  drawCheck: DrawCheck | undefined;
  organizerEmail: string | undefined;
  onGoToPeople: () => void;
}) {
  const add = useAddExclusion(exchange.id);
  const remove = useRemoveExclusion(exchange.id);
  const locked = useOrganizeBusy(exchange.id);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [duplicate, setDuplicate] = useState<Exclusion | null>(null);

  const setup = exchange.status === "setup";
  const people = orderMembers(members, organizerEmail);
  const memberById = new Map(members.map((member) => [member.id, member]));
  const pairName = (pair: Exclusion) => {
    const a = memberById.get(pair.a);
    const b = memberById.get(pair.b);
    return a && b ? `${memberLabel(a)} and ${memberLabel(b)}` : "";
  };
  // Too few people, or an invited person without a name: the fix is on the People step.
  const impossible =
    setup &&
    drawCheck &&
    !drawCheck.ok &&
    drawCheck.reason !== "too-few" &&
    drawCheck.reason !== "unnamed";

  const choose = (set: (id: string) => void) => (id: string) => {
    set(id);
    setDuplicate(null);
    if (add.isError) add.reset();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (first === "" || second === "") return;
    const existing = findExclusion(exclusions, first, second);
    if (existing) {
      setDuplicate(existing);
      return;
    }
    add.mutate(
      { a: first, b: second },
      {
        onSuccess: () => {
          setFirst("");
          setSecond("");
        },
      },
    );
  };

  return (
    <Card>
      <CardContent>
        <PanelHead title="Must not draw each other" />

        <div className="mb-2.5 flex flex-col gap-3.5 empty:hidden">
          {!setup && (
            <Alert>
              <Lock aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">The draw is done</AlertTitle>
              <AlertDescription className="text-base text-ink-2">
                The exclusions stay as they are until the party.
              </AlertDescription>
            </Alert>
          )}

          {impossible && (
            <BlockingPairsAlert
              drawCheck={drawCheck}
              exclusions={exclusions}
              members={members}
              removing={remove.isPending}
              locked={locked}
              onRemoveExclusion={(id) => remove.mutate(id)}
              onGoToPeople={onGoToPeople}
            />
          )}

          {duplicate && (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">
                {pairName(duplicate)} are already on the list.
              </AlertTitle>
              <AlertDescription className="text-base text-ink-2">
                Choose two other people.
              </AlertDescription>
            </Alert>
          )}

          {(add.isError || remove.isError) && (
            <Alert variant="destructive">
              <CloudOff aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">
                {add.isError ? "The pair was not added" : "The pair was not removed"}
              </AlertTitle>
              <AlertDescription className="text-base text-ink-2">
                {apiMessage(add.isError ? add.error : remove.error)}
              </AlertDescription>
            </Alert>
          )}
        </div>

        {exclusions.length === 0 ? (
          <StateBlock icon={Users} title="No exclusions" text="Everyone can draw anyone." />
        ) : (
          <ul className="mt-1 flex flex-col">
            {exclusions.map((pair) => {
              const a = memberById.get(pair.a);
              const b = memberById.get(pair.b);
              if (!a || !b) return null;
              const removing = remove.isPending && remove.variables === pair.id;
              return (
                <li
                  key={pair.id}
                  className="flex min-h-14 items-center gap-2.5 border-t border-line py-2 first:border-t-0"
                >
                  <PairAvatars first={a} second={b} />
                  <span className="min-w-0 flex-1 truncate text-base font-semibold text-ink">
                    {pairName(pair)}
                  </span>
                  {setup && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={locked}
                      aria-label={`Remove the exclusion ${pairName(pair)}`}
                      onClick={() => {
                        setDuplicate(null);
                        remove.mutate(pair.id);
                      }}
                    >
                      {removing ? (
                        <span className="spinner" aria-hidden="true" />
                      ) : (
                        <X aria-hidden="true" />
                      )}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {setup && (
          <form
            className="mt-3.5 grid items-center gap-2 border-t border-line pt-3.5 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto]"
            onSubmit={submit}
          >
            <PersonSelect
              label="First person"
              value={first}
              people={people}
              not={second}
              disabled={add.isPending}
              onChange={choose(setFirst)}
            />
            <span className="text-sm text-ink-3 max-lg:text-center">and</span>
            <PersonSelect
              label="Second person"
              value={second}
              people={people}
              not={first}
              disabled={add.isPending}
              onChange={choose(setSecond)}
            />
            <Button
              type="submit"
              variant="secondary"
              disabled={first === "" || second === "" || locked}
              className="max-lg:w-full"
            >
              {add.isPending && <span className="spinner" aria-hidden="true" />}
              Add pair
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

/** One of the two selects of "Add pair". The person of the other select is not an option. */
function PersonSelect({
  label,
  value,
  people,
  not,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  people: readonly Member[];
  not: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <SelectField
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">Choose a person</option>
      {people
        .filter((member) => member.id !== not)
        .map((member) => (
          <option key={member.id} value={member.id}>
            {memberLabel(member)}
          </option>
        ))}
    </SelectField>
  );
}
