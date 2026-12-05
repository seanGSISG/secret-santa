import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { LogOut, MailX } from "lucide-react";
import { useEffect, useRef } from "react";
import { AuthCard, AuthPanel, AuthText, AuthTitle } from "@/components/auth-panel";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { useAcceptInvite } from "@/lib/organize-queries";
import { sessionQueryOptions, useSignOut } from "@/lib/queries";

/**
 * `/join`: accepts a personal invite link (`?token=...`).
 * Signed-out visitors go to `/sign-in?next=/join?token=...`; visitors without a profile go to
 * `/profile?next=/join?token=...`; signed-in members with a profile accept once and land on `/`.
 */
export const Route = createFileRoute("/join")({
  validateSearch: (input: Record<string, unknown>): { token?: string } => ({
    token: typeof input.token === "string" && input.token.trim() !== "" ? input.token : undefined,
  }),
  beforeLoad: async ({ context, search }) => {
    const token = search.token;
    const next = token ? `/join?token=${encodeURIComponent(token)}` : "/join";
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions);
    if (!session.user) {
      throw redirect({ to: "/sign-in", search: { next } });
    }
    if (!session.profile) {
      throw redirect({ to: "/profile", search: { next } });
    }
  },
  component: JoinPage,
});

function JoinPage() {
  const { token } = Route.useSearch();
  const navigate = useNavigate();
  const accept = useAcceptInvite();
  const signOut = useSignOut();
  const attemptedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!token || attemptedRef.current === token) return;
    attemptedRef.current = token;
    accept.mutate(
      { token },
      {
        onSuccess: () => {
          void navigate({ to: "/", replace: true });
        },
      },
    );
  }, [token, accept, navigate]);

  if (!token) {
    return (
      <AuthPanel>
        <AuthCard label="Invalid invite link">
          <span className="mb-4.5 grid size-13 place-items-center rounded-2xl bg-destructive/12 text-destructive">
            <MailX className="size-6" aria-hidden="true" />
          </span>
          <AuthTitle>This invite link is incomplete</AuthTitle>
          <AuthText>Ask the organizer for a new invite link.</AuthText>
          <div className="mt-5">
            <Button render={<Link to="/" />} nativeButton={false} className="w-full" size="lg">
              Go to Today
            </Button>
          </div>
        </AuthCard>
      </AuthPanel>
    );
  }

  if (accept.isError) {
    const message =
      accept.error instanceof ApiError
        ? accept.error.message
        : "This invite did not work. Ask the organizer for a new one.";
    const wrongAddress = accept.error instanceof ApiError && accept.error.status === 403;
    return (
      <AuthPanel>
        <AuthCard label="Invite did not work">
          <span className="mb-4.5 grid size-13 place-items-center rounded-2xl bg-destructive/12 text-destructive">
            <MailX className="size-6" aria-hidden="true" />
          </span>
          <AuthTitle>
            {wrongAddress ? "This invite is for another email" : "This invite does not work"}
          </AuthTitle>
          <AuthText>{message}</AuthText>
          <div className="mt-5 flex flex-col gap-2">
            {wrongAddress ? (
              <Button
                type="button"
                size="lg"
                className="w-full"
                onClick={() => {
                  signOut.mutate();
                }}
              >
                <LogOut data-icon="inline-start" aria-hidden="true" />
                Sign out to switch account
              </Button>
            ) : (
              <Button render={<Link to="/" />} nativeButton={false} className="w-full" size="lg">
                Go to Today
              </Button>
            )}
          </div>
        </AuthCard>
      </AuthPanel>
    );
  }

  return (
    <AuthPanel>
      <AuthCard label="Joining exchange">
        <span
          role="status"
          aria-label="Joining exchange"
          className="mb-4.5 grid size-13 place-items-center rounded-2xl bg-primary/12 text-primary"
        >
          <span className="spinner text-xl" aria-hidden="true" />
        </span>
        <AuthTitle>Joining the exchange</AuthTitle>
        <AuthText>One moment.</AuthText>
      </AuthCard>
    </AuthPanel>
  );
}
