import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { CloudOff } from "lucide-react";
import { NotFoundPage } from "@/components/not-found";
import { PageAnalytics } from "@/components/page-analytics";
import { StateBlock } from "@/components/state-block";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { sessionQueryOptions } from "@/lib/queries";

/**
 * The root of the route tree. It carries the query client to the route guards (they read the
 * session before a screen renders), holds the boundaries of the whole app (not-found and the
 * error of a page that did not load), and counts the page views where analytics is on.
 */
export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: ({ context }) => context.queryClient.ensureQueryData(sessionQueryOptions),
  component: () => (
    <>
      <Outlet />
      <PageAnalytics />
    </>
  ),
  notFoundComponent: NotFoundPage,
  errorComponent: ({ error }) => <RootError error={error} />,
  pendingComponent: () => null,
});

/** The app-level error: a page that did not load, with one way out. */
function RootError({ error }: { error: unknown }) {
  // The technical message goes to the console, not to the person.
  console.error(error);
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <StateBlock
        page
        titleAs="h1"
        icon={CloudOff}
        title={t.root.loadFailedTitle}
        text={t.root.loadFailedText}
        actions={<Button onClick={() => window.location.reload()}>{t.common.tryAgain}</Button>}
      />
    </div>
  );
}
