import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { CircleAlert, Clock, CloudOff, Hourglass, Mail, MailX, Send } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { AuthCard, AuthPanel, AuthText, AuthTitle } from "@/components/auth-panel";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api";
import { useInvitePreview } from "@/lib/organize-queries";
import { sessionQueryOptions, useSignInLink } from "@/lib/queries";

/** A first check before the request: the shape of an address, not its truth. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * `/sign-in`: the signed-out screens. The states of the approved mocks: the email form,
 * "Check your inbox" (with a resend that counts down the `Retry-After` of a 429 answer), the
 * page for an old or wrong link (`?link=invalid`, where the API sends the person), and "Too
 * many attempts" when the API pauses the links for one address.
 */
export const Route = createFileRoute("/sign-in")({
  validateSearch: (input: Record<string, unknown>): { next?: string; link?: "invalid" } => ({
    next:
      typeof input.next === "string" &&
      input.next.startsWith("/") &&
      !input.next.startsWith("//") &&
      !input.next.includes("\\")
        ? input.next
        : undefined,
    link: input.link === "invalid" ? "invalid" : undefined,
  }),
  beforeLoad: async ({ context, search }) => {
    // A person who is signed in never sees the sign-in screens.
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions);
    if (session.user) {
      throw redirect({ href: search.next ?? "/", replace: true });
    }
  },
  component: SignInPage,
});

/** The screen the person is on: the form, the sent card, the limit card, or the broken link. */
type Mode = "form" | "sent" | "limit" | "invalid";

function SignInPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const link = useSignInLink();
  const inviteToken = inviteTokenOf(search.next);
  const invite = useInvitePreview(inviteToken);

  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<Mode>(search.link === "invalid" ? "invalid" : "form");
  const [fieldError, setFieldError] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [cooldown, setCooldown] = useState<number | null>(null);
  const [retryAt, setRetryAt] = useState<Date | null>(null);

  // One tick each second while a resend is paused.
  useEffect(() => {
    if (cooldown === null || cooldown <= 0) {
      setCooldown(null);
      return;
    }
    const timer = setTimeout(
      () => setCooldown((seconds) => (seconds === null ? null : seconds - 1)),
      1000,
    );
    return () => clearTimeout(timer);
  }, [cooldown]);

  /** Sends one request for a link and sorts the answer into the states of the screen. */
  const requestLink = (address: string) => {
    setFailed(false);
    setFieldError(undefined);
    link.mutate(
      { email: address, next: search.next },
      {
        onSuccess: () => {
          setEmail(address);
          setMode("sent");
          setCooldown(null);
          if (search.link === "invalid") {
            // The broken link served its purpose; take it out of the address.
            void navigate({ to: "/sign-in", search: { next: search.next }, replace: true });
          }
        },
        onError: (error) => {
          if (error instanceof ApiError && error.status === 400) {
            setFieldError(error.message);
          } else if (error instanceof ApiError && error.status === 429) {
            const seconds = error.retryAfterSeconds ?? 60;
            if (mode === "sent") {
              setCooldown(seconds);
            } else {
              setRetryAt(new Date(Date.now() + seconds * 1000));
              setMode("limit");
            }
          } else {
            setFailed(true);
          }
        },
      },
    );
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const address = email.trim();
    if (!EMAIL_PATTERN.test(address)) {
      setFieldError("Enter an email address like you@example.com.");
      return;
    }
    requestLink(address);
  };

  /** Back to the email form from any other card. */
  const backToForm = () => {
    setMode("form");
    setFailed(false);
    setFieldError(undefined);
    setCooldown(null);
  };

  const retryTime =
    retryAt === null
      ? null
      : new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(retryAt);

  if (mode === "limit") {
    return (
      <AuthPanel>
        <AuthCard label="Too many attempts">
          <AuthIcon icon={Hourglass} />
          <AuthTitle>Too many attempts</AuthTitle>
          <AuthText>
            We paused sign-in links for <Emphasis>{email}</Emphasis>.
          </AuthText>
          <p className="mt-3.5 text-base text-ink-2">
            Try again after <Emphasis>{retryTime}</Emphasis>.
          </p>
          <p className="mt-4 text-center text-sm text-ink-2">
            <LinkTextButton onClick={backToForm}>Use another email address</LinkTextButton>
          </p>
        </AuthCard>
      </AuthPanel>
    );
  }

  if (mode === "sent") {
    return (
      <AuthPanel>
        <AuthCard label="Check your inbox">
          <AuthIcon icon={Mail} />
          <AuthTitle>Check your inbox</AuthTitle>
          <AuthText>
            We sent a sign-in link to <Emphasis>{email}</Emphasis>. It works once and expires after
            15 minutes.
          </AuthText>
          {failed && <SendFailed />}
          <div className="mt-4.5 flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={cooldown !== null || link.isPending}
              onClick={() => requestLink(email)}
            >
              {link.isPending ? <Spinner /> : <ClockOrSend paused={cooldown !== null} />}
              {cooldown !== null
                ? `Resend in ${cooldown} s`
                : link.isPending
                  ? "Sending…"
                  : "Resend email"}
            </Button>
          </div>
          <p className="mt-4 text-center text-sm text-ink-2">
            Wrong address?
            <LinkTextButton onClick={backToForm} className="ml-1">
              Use another email
            </LinkTextButton>
          </p>
        </AuthCard>
      </AuthPanel>
    );
  }

  if (mode === "invalid") {
    return (
      <AuthPanel>
        <AuthCard label="Old or wrong link">
          <AuthIcon icon={MailX} danger />
          <AuthTitle>This link does not work</AuthTitle>
          <AuthText>The link may be old or incomplete.</AuthText>
          {failed && <SendFailed />}
          <form className={failed ? "mt-3.5 grid gap-3.5" : "mt-5 grid gap-3.5"} onSubmit={submit}>
            <EmailField
              id="lk-email"
              value={email}
              error={fieldError}
              disabled={link.isPending}
              onChange={setEmail}
            />
            <Button type="submit" size="lg" className="w-full" disabled={link.isPending}>
              {link.isPending && <Spinner />}
              {link.isPending ? "Sending…" : "Send a new link"}
            </Button>
          </form>
        </AuthCard>
      </AuthPanel>
    );
  }

  return (
    <AuthPanel>
      <AuthCard label="Sign in">
        <AuthTitle>
          {invite.data
            ? `You’re invited to ${invite.data.exchangeName}`
            : inviteToken
              ? "Sign in to accept your invite"
              : "Sign in"}
        </AuthTitle>
        {invite.data && (
          <AuthText>{invite.data.organizerName} invited you. Sign in to accept.</AuthText>
        )}
        {failed && <SendFailed />}
        <form className={failed ? "mt-3.5 grid gap-3.5" : "mt-5 grid gap-3.5"} onSubmit={submit}>
          <EmailField
            id="si-email"
            value={email}
            error={fieldError}
            disabled={link.isPending}
            onChange={setEmail}
          />
          <Button type="submit" size="lg" className="w-full" disabled={link.isPending}>
            {link.isPending && <Spinner />}
            {link.isPending ? "Sending…" : failed ? "Try again" : "Send sign-in link"}
          </Button>
        </form>
      </AuthCard>
    </AuthPanel>
  );
}

/**
 * The invite token when the person signs in on the way to `/join?token=...` of this site.
 * A `next` that does not parse has no token. (`URL.parse` would say the same without the `try`,
 * but Safari before 18 does not have it.)
 */
function inviteTokenOf(next: string | undefined): string | undefined {
  if (next === undefined) return undefined;
  const origin = window.location.origin;
  try {
    const url = new URL(next, origin);
    if (url.origin !== origin || url.pathname !== "/join") return undefined;
    return url.searchParams.get("token") || undefined;
  } catch {
    // `new URL` throws only for an address that does not parse.
    return undefined;
  }
}

/** The email field with its label and its error, shared by the form and the broken-link page. */
function EmailField({
  id,
  value,
  error,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  error?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-sm font-medium text-ink-2">
        Email
      </Label>
      <Input
        id={id}
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="you@example.com"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error !== undefined}
        disabled={disabled}
      />
      {error && <FieldError>{error}</FieldError>}
    </div>
  );
}

/** The icon tile at the top of a signed-out card (52 px, the accent or the danger colour). */
function AuthIcon({ icon: Icon, danger = false }: { icon: LucideIcon; danger?: boolean }) {
  return (
    <span
      className={
        danger
          ? "mb-4.5 grid size-13 place-items-center rounded-2xl bg-destructive/12 text-destructive"
          : "mb-4.5 grid size-13 place-items-center rounded-2xl bg-primary/12 text-primary"
      }
    >
      <Icon className="size-6" aria-hidden="true" />
    </span>
  );
}

/** Bold text inside a body line, as the mocks show an email address. */
function Emphasis({ children }: { children: ReactNode }) {
  return <b className="font-semibold text-ink">{children}</b>;
}

/** The error under a field. */
function FieldError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-center gap-1.5 text-sm font-medium text-destructive">
      <CircleAlert className="size-3.5" aria-hidden="true" />
      {children}
    </p>
  );
}

/** The alert of a mail that did not send. */
function SendFailed() {
  return (
    <div className="mt-4.5">
      <Alert variant="destructive">
        <CloudOff aria-hidden="true" />
        <AlertTitle className="text-base font-semibold">The email did not send</AlertTitle>
        <AlertDescription className="text-base">Try again in a minute.</AlertDescription>
      </Alert>
    </div>
  );
}

/** The quiet link-style button of a signed-out card ("Use another email"). */
function LinkTextButton({
  children,
  onClick,
  className,
}: {
  children: ReactNode;
  onClick: () => void;
  className?: string;
}) {
  return (
    <Button variant="link" className={className} onClick={onClick}>
      {children}
    </Button>
  );
}

/** The spinner of a button that is working. */
function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}

/** The resend icon: a clock while the resend is paused, a paper plane while it is free. */
function ClockOrSend({ paused }: { paused: boolean }) {
  return paused ? (
    <Clock data-icon="inline-start" aria-hidden="true" />
  ) : (
    <Send data-icon="inline-start" aria-hidden="true" />
  );
}
