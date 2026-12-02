import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { NotFoundBlock } from "@/components/not-found";
import { sessionQueryOptions } from "@/lib/queries";

/**
 * The layout of every app page: the shell around the page. The guard reads the session first:
 * nobody who is signed out sees an app page, and nobody without a profile passes the profile
 * form.
 */
export const Route = createFileRoute("/_app")({
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions);
    if (!session.user) {
      throw redirect({ to: "/sign-in", search: { next: location.pathname } });
    }
    if (!session.profile && location.pathname !== "/profile") {
      throw redirect({ to: "/profile" });
    }
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
  notFoundComponent: NotFoundBlock,
});
