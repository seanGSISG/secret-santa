import { Link } from "@tanstack/react-router";
import { Compass, House } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { AuthCard, AuthPanel, AuthText, AuthTitle } from "@/components/auth-panel";
import { StateBlock } from "@/components/state-block";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/queries";

/** The not-found block, centred in the main area of the shell. */
export function NotFoundBlock() {
  return (
    <div className="grid min-h-[32.5rem] flex-1 place-items-center py-6">
      <StateBlock
        page
        titleAs="h1"
        icon={Compass}
        title="Page not found"
        text="The link may be old or wrong."
        actions={
          <Button render={<Link to="/" />}>
            <House data-icon="inline-start" aria-hidden="true" />
            Go to Today
          </Button>
        }
      />
    </div>
  );
}

/**
 * The not-found page of the app. A person who is signed in sees it inside the shell; a person
 * who is not signed in sees the brand and a way in.
 */
export function NotFoundPage() {
  const session = useSession();

  if (session.data?.user) {
    return (
      <AppShell>
        <NotFoundBlock />
      </AppShell>
    );
  }
  return (
    <AuthPanel>
      <AuthCard label="Page not found">
        <AuthTitle>Page not found</AuthTitle>
        <AuthText>The link may be old or wrong.</AuthText>
        <div className="mt-4.5 flex flex-wrap items-center gap-2">
          <Button size="lg" render={<Link to="/sign-in" />}>
            Sign in
          </Button>
        </div>
      </AuthCard>
    </AuthPanel>
  );
}
