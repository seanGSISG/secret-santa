import type { DrawCheck, Exchange, Exclusion, Member } from "@secret-santa/shared";
import { cn } from "cn";
import { CircleAlert, CloudOff, Lock, Users, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import {
  apiMessage,
  BlockingPairsAlert,
  MemberAvatar,
  PanelHead,
  RuleArrow,
  SegmentedSwitch,
  SelectField,
} from "@/components/organize-shared";
import { StateBlock } from "@/components/state-block";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { t } from "@/i18n";
import {
  findSameRule,
  memberLabel,
  memberNames,
  orderMembers,
  ruleText,
} from "@/lib/organize-format";
import { useAddExclusion, useOrganizeBusy, useRemoveExclusion } from "@/lib/organize-queries";

/** The two kinds of a rule, as the form names them. */
type Kind = "one-way" | "both";

const KINDS: readonly { value: Kind; label: string }[] = [
  { value: "one-way", label: t.exclusions.cantDraw },
  { value: "both", label: t.exclusions.neverEachOther },
];

const FIELD = "grid gap-1.5";
const FIELD_LABEL = "text-sm font-medium text-ink-2";

/**
 * The Exclusions step: one list of the rules of the draw, each with its direction and a remove
 * button, and the form "Add a rule". A rule is "Never each other" (the two never draw each
 * other) or "Can't draw" (the Santa does not draw the person again, as last year; the person
 * may still draw the Santa). A rule that is on the list already shows an error and sends
 * nothing. When the rules make every draw impossible, the panel says so here, before the
 * organizer presses "Draw names". After the draw the list is read-only.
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
  const [santa, setSanta] = useState("");
  const [person, setPerson] = useState("");
  const [kind, setKind] = useState<Kind>("one-way");
  const [duplicate, setDuplicate] = useState<Exclusion | null>(null);

  const setup = exchange.status === "setup";
  const people = orderMembers(members, organizerEmail);
  const memberById = new Map(members.map((member) => [member.id, member]));
  const nameOf = memberNames(members);
  // Too few people, or an invited person without a name: the fix is on the People step.
  const impossible =
    setup &&
    drawCheck &&
    !drawCheck.ok &&
    drawCheck.reason !== "too-few" &&
    drawCheck.reason !== "unnamed";

  /** A change of the form takes the messages of the last try away. */
  const changed = () => {
    setDuplicate(null);
    if (add.isError) add.reset();
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (santa === "" || person === "") return;
    const oneWay = kind === "one-way";
    const existing = findSameRule(exclusions, santa, person, oneWay);
    if (existing) {
      setDuplicate(existing);
      return;
    }
    add.mutate(
      { a: santa, b: person, oneWay },
      {
        onSuccess: () => {
          setSanta("");
          setPerson("");
        },
      },
    );
  };

  return (
    <Card>
      <CardContent>
        <PanelHead title={t.exclusions.title} />

        <div className="mb-2.5 flex flex-col gap-3.5 empty:hidden">
          {!setup && (
            <Alert>
              <Lock aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">{t.rules.drawDone}</AlertTitle>
              <AlertDescription className="text-base text-ink-2">{t.rules.stay}</AlertDescription>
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
                {t.exclusions.already(ruleText(duplicate, nameOf))}
              </AlertTitle>
              <AlertDescription className="text-base text-ink-2">
                {t.exclusions.chooseOther}
              </AlertDescription>
            </Alert>
          )}

          {(add.isError || remove.isError) && (
            <Alert variant="destructive">
              <CloudOff aria-hidden="true" />
              <AlertTitle className="text-base font-semibold">
                {add.isError ? t.exclusions.notAdded : t.exclusions.notRemoved}
              </AlertTitle>
              <AlertDescription className="text-base text-ink-2">
                {apiMessage(add.isError ? add.error : remove.error)}
              </AlertDescription>
            </Alert>
          )}
        </div>

        {exclusions.length === 0 ? (
          <StateBlock icon={Users} title={t.exclusions.noRules} text={t.exclusions.anyone} />
        ) : (
          <ul className="mt-1 flex flex-col">
            {exclusions.map((rule) => {
              const a = memberById.get(rule.a);
              const b = memberById.get(rule.b);
              if (!a || !b) return null;
              const oneWay = rule.oneWay === true;
              const removing = remove.isPending && remove.variables === rule.id;
              return (
                <li
                  key={rule.id}
                  aria-label={ruleText(rule, nameOf)}
                  className="flex min-h-14 items-center gap-2 border-t border-line py-2 text-base font-semibold text-ink first:border-t-0"
                >
                  <MemberAvatar member={a} className="size-7 text-xs" />
                  <span className="min-w-0 truncate">{memberLabel(a)}</span>
                  <RuleArrow oneWay={oneWay} />
                  <MemberAvatar member={b} className="size-7 text-xs" />
                  <span className="min-w-0 flex-1 truncate">{memberLabel(b)}</span>
                  <span
                    className={cn(
                      "flex-none rounded-full px-2 py-0.5 text-xs font-medium",
                      oneWay ? "bg-primary/12 text-primary" : "bg-ok/12 text-ok",
                    )}
                  >
                    {oneWay ? t.exclusions.lastYear : t.exclusions.bothWays}
                  </span>
                  {setup && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={locked}
                      aria-label={t.exclusions.removeRule(ruleText(rule, nameOf))}
                      onClick={() => {
                        setDuplicate(null);
                        remove.mutate(rule.id);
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
            aria-label={t.exclusions.addRule}
            className="mt-3.5 grid items-end gap-3 border-t border-line pt-3.5 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]"
            onSubmit={submit}
          >
            <h3 className="text-base font-semibold text-ink lg:col-span-3">
              {t.exclusions.addRule}
            </h3>
            <div className={FIELD}>
              <Label htmlFor="rule-santa" className={FIELD_LABEL}>
                {t.exclusions.santa}
              </Label>
              <PersonSelect
                id="rule-santa"
                value={santa}
                people={people}
                not={person}
                disabled={add.isPending}
                onChange={(id) => {
                  setSanta(id);
                  changed();
                }}
              />
            </div>
            <SegmentedSwitch
              label={t.exclusions.direction}
              name="rule-direction"
              value={kind}
              options={KINDS}
              onChange={(next) => {
                setKind(next);
                changed();
              }}
            />
            <div className={FIELD}>
              <Label htmlFor="rule-person" className={FIELD_LABEL}>
                {t.people.person}
              </Label>
              <PersonSelect
                id="rule-person"
                value={person}
                people={people}
                not={santa}
                disabled={add.isPending}
                onChange={(id) => {
                  setPerson(id);
                  changed();
                }}
              />
            </div>
            <Button
              type="submit"
              disabled={santa === "" || person === "" || locked}
              className="max-lg:w-full lg:col-span-3 lg:justify-self-end"
            >
              {add.isPending && <span className="spinner" aria-hidden="true" />}
              {t.exclusions.add}
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

/** One of the two selects of "Add a rule". The person of the other select is not an option. */
function PersonSelect({
  id,
  value,
  people,
  not,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  people: readonly Member[];
  not: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <SelectField
      id={id}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{t.exclusions.choose}</option>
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
