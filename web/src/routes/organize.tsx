import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ShieldOff } from "lucide-react";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { AppShell } from "@/components/app-shell";
import { AllAssignments, DrawPanel } from "@/components/organize-draw";
import { ExclusionsPanel } from "@/components/organize-exclusions";
import { InviteLinkPanel, InvitePanel, PeoplePanel } from "@/components/organize-people";
import { RulesPanel } from "@/components/organize-rules";
import {
  AtTheDrawPanel,
  CreateExchangeCard,
  MailNotice,
  type MailResult,
  OrganizeDialog,
  OrganizeError,
  OrganizeSkeleton,
  type OrganizeStep,
  OrganizeStepSwitch,
  ToastBanner,
} from "@/components/organize-shared";
import { PageHeader } from "@/components/page-header";
import { StateBlock } from "@/components/state-block";
import { Button } from "@/components/ui/button";
import {
  sessionQueryOptions,
  useExchangeDetail,
  useExchangeProgress,
  useExchanges,
  useSession,
} from "@/lib/queries";

const VALID_STEPS: readonly OrganizeStep[] = ["people", "rules", "exclude", "draw"];

/** Narrows a URL query parameter to one of the four Organize steps. */
function isOrganizeStep(value: unknown): value is OrganizeStep {
  return typeof value === "string" && VALID_STEPS.some((step) => step === value);
}

/** The search of `/organize`: the open step, and `view` for the hold-to-view screen. */
type OrganizeSearch = { step?: OrganizeStep; view?: "assignments" };

const DESKTOP = "(min-width: 1024px)";

/** Tells whether the window is as wide as the `lg` breakpoint, where the desktop layout starts. */
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(DESKTOP);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(DESKTOP).matches,
  );
}

/**
 * `/organize`: the organizer's setup and draw area.
 * Renders inside the desktop sidebar shell with a two-column layout (main step + right rail) and
 * as a pushed page on a phone with a back arrow and four-step switch (no bottom tabs).
 * `?view=assignments` opens the hold-to-view screen: a dialog on a desktop, a page on a phone.
 * A participant who navigates here sees the honest "You do not organize this exchange." state;
 * a signed-in person with no exchange yet can create one here.
 */
export const Route = createFileRoute("/organize")({
  validateSearch: (input: Record<string, unknown>): OrganizeSearch => ({
    step: isOrganizeStep(input.step) ? input.step : undefined,
    view: input.view === "assignments" ? "assignments" : undefined,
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
  const isDesktop = useIsDesktop();
  const session = useSession();
  const exchanges = useExchanges();
  const [toast, setToast] = useState<string | null>(null);
  // The failed mails of the draws and member changes so far. It outlives a step switch, and
  // only Close clears it.
  const [mail, setMail] = useState<MailResult | null>(null);

  const step = search.step ?? "people";
  const selectStep = (next: OrganizeStep) => {
    void navigate({ to: "/organize", search: { step: next }, replace: true });
  };

  useEffect(() => {
    if (toast === null) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const organizedExchange = exchanges.data?.exchanges.find(
    (exchange) => exchange.role === "organizer",
  );
  const exchangeId = organizedExchange?.id;
  const detail = useExchangeDetail(exchangeId);
  const progress = useExchangeProgress(exchangeId);
  const drawn = detail.data !== undefined && detail.data.exchange.status !== "setup";
  // The Draw step needs the count of opened matches after the draw; the other steps do not wait.
  const needsProgress = step === "draw" && drawn;

  /**
   * Shows the toast of a finished draw or member change. Its failed mails add to the notice; a
   * notice for both a draw and a change uses the text of a change, which fits both.
   */
  const done = (message: string, result: MailResult) => {
    setToast(message);
    if (result.failed === 0) return;
    setMail((shown) =>
      shown === null
        ? result
        : {
            saved: shown.saved === result.saved ? shown.saved : "change",
            failed: shown.failed + result.failed,
          },
    );
  };

  const retryAll = () => {
    if (exchanges.isError) void exchanges.refetch();
    if (detail.isError) void detail.refetch();
    if (progress.isError) void progress.refetch();
  };

  const page = (title: string, onBack: () => void, children: ReactNode) => (
    <AppShell phoneTabs={false} phoneHeader={false}>
      <div className="grid min-h-14 flex-none grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2 lg:hidden">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Back"
          className="justify-self-start"
          onClick={onBack}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <h1 className="truncate text-center text-lg font-semibold text-ink">{title}</h1>
      </div>
      <PageHeader title="Organize" />
      {children}
      <ToastBanner message={toast} />
    </AppShell>
  );
  const organize = (children: ReactNode) =>
    page("Organize", () => void navigate({ to: "/" }), children);
  const steps = (children: ReactNode) =>
    organize(
      <div className="flex min-w-0 flex-1 flex-col gap-3.5">
        <OrganizeStepSwitch active={step} onSelect={selectStep} />
        {children}
      </div>,
    );

  if (
    exchanges.isError ||
    (exchangeId !== undefined && detail.isError) ||
    (needsProgress && progress.isError)
  ) {
    return steps(<OrganizeError step={step} onRetry={retryAll} />);
  }

  if (
    exchanges.isPending ||
    (exchangeId !== undefined && detail.isPending) ||
    (needsProgress && progress.isPending)
  ) {
    return steps(<OrganizeSkeleton step={step} />);
  }

  if (exchanges.data.exchanges.length === 0) {
    return organize(
      <div className="py-2">
        <CreateExchangeCard
          canCreateExchange={
            session.data !== undefined &&
            session.data.user !== null &&
            session.data.canCreateExchange
          }
        />
      </div>,
    );
  }

  if (!organizedExchange || !detail.data || detail.data.you.role !== "organizer") {
    return organize(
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
      </div>,
    );
  }

  const exchange = detail.data.exchange;
  const members = detail.data.members;
  const exclusions = detail.data.exclusions ?? [];
  const drawCheck = detail.data.drawCheck;
  const organizerEmail = session.data?.user?.email;
  // The API counts the people who accepted. After the draw, "N of M opened" is about the people
  // of the draw, so a person who accepted late and has no match yet does not count.
  const counts =
    progress.data && drawn
      ? { ...progress.data, members: members.filter((member) => member.inDraw === true).length }
      : progress.data;

  const viewing = search.view === "assignments" && drawn;
  const closeAssignments = () => {
    void navigate({ to: "/organize", search: { step: "draw" }, replace: true });
  };
  const assignments = <AllAssignments exchangeId={exchange.id} members={members} />;

  // On a phone the hold-to-view screen is a page of its own.
  if (viewing && !isDesktop) {
    return page(
      "All assignments",
      closeAssignments,
      <div className="flex min-w-0 flex-col gap-3.5 py-1">{assignments}</div>,
    );
  }

  // The rail of a desktop. A phone shows "Invite link" on People and "At the draw" on Draw.
  const summary = <AtTheDrawPanel exchange={exchange} members={members} exclusions={exclusions} />;
  const onlyOrganizer = members.length <= 1;

  return steps(
    <>
      {mail && <MailNotice result={mail} onClose={() => setMail(null)} />}
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)] lg:gap-4">
        <div className="flex min-w-0 flex-col gap-3.5">
          {step === "people" && (
            <>
              <PeoplePanel
                exchange={exchange}
                members={members}
                organizerEmail={organizerEmail}
                opened={counts}
                onToast={setToast}
                onDone={done}
              />
              {exchange.status !== "ended" && (
                <InvitePanel exchangeId={exchange.id} onToast={setToast} />
              )}
            </>
          )}
          {step === "rules" && <RulesPanel key={exchange.id} exchange={exchange} />}
          {step === "exclude" && (
            <ExclusionsPanel
              exchange={exchange}
              members={members}
              exclusions={exclusions}
              drawCheck={drawCheck}
              organizerEmail={organizerEmail}
              onGoToPeople={() => selectStep("people")}
            />
          )}
          {step === "draw" && (
            <DrawPanel
              exchange={exchange}
              members={members}
              exclusions={exclusions}
              drawCheck={drawCheck}
              progress={counts}
              mailsFailed={detail.data.drawMailsFailed}
              onDone={done}
              onSelectStep={selectStep}
              onViewAssignments={() => {
                void navigate({ to: "/organize", search: { step: "draw", view: "assignments" } });
              }}
            />
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-3.5">
          {step === "people" && <InviteLinkPanel exchangeId={exchange.id} members={members} />}
          {!(step === "people" && onlyOrganizer) && (
            <div className={step === "draw" ? undefined : "max-lg:hidden"}>{summary}</div>
          )}
        </div>
      </div>

      <OrganizeDialog open={viewing} title="All assignments" large onClose={closeAssignments}>
        {viewing && assignments}
      </OrganizeDialog>
    </>,
  );
}
