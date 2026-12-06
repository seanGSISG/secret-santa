import type { Exchange } from "@secret-santa/shared";
import { CircleCheck, CloudOff, Lock } from "lucide-react";
import { type FormEvent, useState } from "react";
import { apiMessage, PanelHead, RulesFields, SAVED_BUTTON } from "@/components/organize-shared";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  type RulesErrors,
  type RulesInput,
  rulesInputOf,
  validateRules,
} from "@/lib/organize-format";
import { useOrganizeBusy, useUpdateExchange } from "@/lib/organize-queries";

/**
 * The Rules step: the name, the budget per gift with its currency, and the party date and time
 * of the exchange. "Save rules" checks the fields and sends them with `PATCH /api/exchanges/:id`;
 * the button reads "Saved" until a field changes again. After the draw the API changes no rule,
 * so the fields are read-only. The draw time of Draw Night is set on the Draw step.
 */
export function RulesPanel({ exchange }: { exchange: Exchange }) {
  const update = useUpdateExchange(exchange.id);
  const locked = useOrganizeBusy(exchange.id);
  const [rules, setRules] = useState<RulesInput>(() => rulesInputOf(exchange));
  const [errors, setErrors] = useState<RulesErrors>({});
  const setup = exchange.status === "setup";

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = validateRules(rules);
    setErrors(result.ok ? {} : result.errors);
    if (result.ok) update.mutate(result.body);
  };

  return (
    <Card>
      <CardContent>
        <PanelHead title="Rules" />

        {!setup && (
          <Alert className="mb-3.5">
            <Lock aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">The draw is done</AlertTitle>
            <AlertDescription className="text-base text-ink-2">
              The rules stay as they are until the party.
            </AlertDescription>
          </Alert>
        )}

        {update.isError && (
          <Alert variant="destructive" className="mb-3.5">
            <CloudOff aria-hidden="true" />
            <AlertTitle className="text-base font-semibold">The rules were not saved</AlertTitle>
            <AlertDescription className="text-base text-ink-2">
              {apiMessage(update.error)}
            </AlertDescription>
          </Alert>
        )}

        <form className="grid gap-3" noValidate onSubmit={submit}>
          <RulesFields
            idPrefix="rules"
            value={rules}
            errors={errors}
            disabled={!setup || update.isPending}
            onChange={(next) => {
              setRules(next);
              if (update.isSuccess || update.isError) update.reset();
            }}
          />
          {setup && (
            <div className="mt-0.5">
              {update.isSuccess ? (
                <Button type="submit" variant="secondary" className={SAVED_BUTTON}>
                  <CircleCheck data-icon="inline-start" aria-hidden="true" />
                  Saved
                </Button>
              ) : (
                <Button type="submit" disabled={locked} className="max-lg:w-full">
                  {update.isPending && <span className="spinner" aria-hidden="true" />}
                  {update.isPending ? "Saving…" : "Save rules"}
                </Button>
              )}
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
