import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ShieldOff } from "lucide-react";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/app-shell";
import {
  AtTheDrawPanel,
  CreateExchangeCard,
  OrganizeError,
  OrganizeSkeleton,
  type OrganizeStep,
  OrganizeStepSwitch,
} from "@/components/organize-shared";
import { PageHeader } from "@/components/page-header";
import { StateBlock } from "@/components/state-block";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  sessionQueryOptions,
  useExchangeDetail,
  useExchangeProgress,
  useExchanges,
} from "@/lib/queries";

const VALID_STEPS: readonly OrganizeStep[] = ["people", "rules", "exclude", "draw"];

/** Narrows a URL query parameter to one of the four Organize steps. */
function isOrganizeStep(value: unknown): value is OrganizeStep {
  return typeof value === "string" && VALID_STEPS.some((step) => step === value);
}

/**
 * `/organize`: the organizer's setup and draw area.
 * Renders inside the desktop sidebar shell with a two-column layout (main step + right rail) and
 * as a pushed page on a phone with a back arrow and four-step switch (no bottom tabs).
 * A participant who navigates here sees the honest "You do not organize this exchange." state;
 * a signed-in person with no exchange yet can create one here.
 */
export const Route = createFileRoute("/organize")({
  validateSearch: (input: Record<string, unknown>): { step?: OrganizeStep } => ({
    step: isOrganizeStep(input.step) ? input.step : undefined,
  }),
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions);
    if (!session.user) {
      throw redirect({ to: "/sign-in", search: { next: location.pathname } });
    }
    if (!session.profile) {
      throw redirect({ to: "/profile", search: { next: location.pathname } });
    }
  },
  component: OrganizePage,
});

function OrganizePage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const exchanges = useExchanges();

  const [step, setStep] = useState<OrganizeStep>(search.step ?? "people");

  useEffect(() => {
    if (search.step && search.step !== step) {
      setStep(search.step);
    }
  }, [search.step, step]);

  const selectStep = (next: OrganizeStep) => {
    setStep(next);
    void navigate({ to: "/organize", search: { step: next }, replace: true });
  };

  const organizedExchange = exchanges.data?.exchanges.find(
    (exchange) => exchange.role === "organizer",
  );
  const exchangeId = organizedExchange?.id;
  const detail = useExchangeDetail(exchangeId);
  const progress = useExchangeProgress(exchangeId);

  const retryAll = () => {
    if (exchanges.isError) void exchanges.refetch();
    if (detail.isError) void detail.refetch();
    if (progress.isError) void progress.refetch();
  };

  const header = (
    <>
      <div className="grid min-h-14 flex-none grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2 lg:hidden">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back"
          className="justify-self-start"
          onClick={() => {
            void navigate({ to: "/" });
          }}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <h1 className="truncate text-center text-lg font-semibold text-ink">Organize</h1>
      </div>
      <PageHeader title="Organize" />
    </>
  );

  if (exchanges.isError || (exchangeId !== undefined && detail.isError)) {
    return (
      <AppShell phoneTabs={false} phoneHeader={false}>
        {header}
        <OrganizeError onRetry={retryAll} />
      </AppShell>
    );
  }

  if (exchanges.isPending || (exchangeId !== undefined && detail.isPending)) {
    return (
      <AppShell phoneTabs={false} phoneHeader={false}>
        {header}
        <div className="flex min-w-0 flex-col gap-3.5">
          <OrganizeStepSwitch active={step} onSelect={selectStep} />
          <OrganizeSkeleton step={step} />
        </div>
      </AppShell>
    );
  }

  const allExchanges = exchanges.data?.exchanges ?? [];

  if (allExchanges.length === 0) {
    return (
      <AppShell phoneTabs={false} phoneHeader={false}>
        {header}
        <div className="py-2">
          <CreateExchangeCard />
        </div>
      </AppShell>
    );
  }

  if (!organizedExchange || !detail.data || detail.data.you.role !== "organizer") {
    return (
      <AppShell phoneTabs={false} phoneHeader={false}>
        {header}
        <div className="grid min-h-[26rem] flex-1 place-items-center">
          <StateBlock
            page
            icon={ShieldOff}
            title="You do not organize this exchange."
            text="Only the organizer can manage people, rules, exclusions, and the draw."
            actions={
              <Button render={<Link to="/" />} nativeButton={false}>
                Go to Today
              </Button>
            }
          />
        </div>
      </AppShell>
    );
  }

  const exchange = detail.data.exchange;
  const members = detail.data.members;
  const exclusions = detail.data.exclusions ?? [];

  const summaryPanel = (
    <AtTheDrawPanel exchange={exchange} members={members} exclusions={exclusions} />
  );

  return (
    <AppShell phoneTabs={false} phoneHeader={false}>
      {header}
      <div className="flex min-w-0 flex-col gap-3.5">
        <OrganizeStepSwitch active={step} onSelect={selectStep} />
        <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4">
          <div className="flex min-w-0 flex-col gap-3.5">
            <StepPlaceholder step={step} exchangeName={exchange.name} />
          </div>
          <div
            className={
              step === "draw"
                ? "flex min-w-0 flex-col gap-3.5"
                : "hidden min-w-0 flex-col gap-3.5 lg:flex"
            }
          >
            {summaryPanel}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

/** Temporary shell placeholder replaced in Parts 2 through 5. */
function StepPlaceholder({ step, exchangeName }: { step: OrganizeStep; exchangeName: string }) {
  return (
    <Card>
      <CardContent>
        <p className="text-base text-ink-2">
          {exchangeName}: {step}
        </p>
      </CardContent>
    </Card>
  );
}
