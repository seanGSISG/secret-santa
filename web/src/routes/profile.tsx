import type { CharacterAvatar, ExchangeList, Profile, ProfileBody } from "@secret-santa/shared";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CircleCheck, CloudOff, LogOut } from "lucide-react";
import { type ReactNode, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { AuthCard, AuthPanel, AuthTitle } from "@/components/auth-panel";
import { isAvatarColor } from "@/components/avatar";
import { AvatarField } from "@/components/avatar-field";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t } from "@/i18n";
import { ApiError } from "@/lib/api";
import {
  exchangesQueryOptions,
  sessionQueryOptions,
  useExchanges,
  useSaveProfile,
  useSession,
  useSignOut,
} from "@/lib/queries";

const HINT_PLACEHOLDERS = t.profile.hintPlaceholders;
const FACT_PLACEHOLDERS = t.profile.factPlaceholders;
/** What the form holds: the three hint fields and the three fact fields keep their places. */
type ProfileFormState = {
  displayName: string;
  avatarColor: ProfileBody["avatarColor"];
  avatarCharacter: CharacterAvatar | null;
  hints: ThreeFields;
  pleaseNo: string;
  funFacts: ThreeFields;
};

type ThreeFields = [string, string, string];

const EMPTY_FORM: ProfileFormState = {
  displayName: "",
  avatarColor: "violet",
  avatarCharacter: null,
  hints: ["", "", ""],
  pleaseNo: "",
  funFacts: ["", "", ""],
};

/**
 * `/profile`: two faces of one form. A person who is signed in without a profile sees the
 * first-run card ("Set up your profile") on the signed-out frame; a person with a profile sees
 * the edit page inside the shell. Save goes to `PUT /api/me/profile`; a 400 answer shows the
 * message of the API.
 */
export const Route = createFileRoute("/profile")({
  validateSearch: (input: Record<string, unknown>): { next?: string } => ({
    next:
      typeof input.next === "string" &&
      input.next.startsWith("/") &&
      !input.next.startsWith("//") &&
      !input.next.includes("\\") &&
      // A browser removes tabs and line ends from a URL, so `/\t/host` would read as `//host`.
      !/\s/.test(input.next)
        ? input.next
        : undefined,
  }),
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.ensureQueryData(sessionQueryOptions);
    if (!session.user) {
      throw redirect({ to: "/sign-in", search: { next: "/profile" } });
    }
    // The first profile starts with what the organizer gave the invited person, so the invites
    // are read before the form shows. Without them the form starts empty.
    if (!session.profile) {
      await context.queryClient.ensureQueryData(exchangesQueryOptions).catch(() => undefined);
    }
  },
  component: ProfilePage,
});

function ProfilePage() {
  const search = Route.useSearch();
  const session = useSession();
  const data = session.data;
  const user = data && data.user !== null ? data.user : null;
  const profile = data && data.user !== null ? data.profile : null;

  return profile && user ? (
    <ProfileEditScreen profile={profile} email={user.email} />
  ) : (
    <FirstProfileScreen next={search.next} />
  );
}

/**
 * The first-run screen: the greeting of the mock, the same fields as the edit page. The form
 * starts with the name, the avatar colour and the character avatar that the organizer gave the
 * invited person, and the person can change them.
 */
function FirstProfileScreen({ next }: { next?: string }) {
  const invitations = useExchanges().data?.invitations;
  const [form, setForm] = useState<ProfileFormState>(() => firstForm(invitations));
  const [nameError, setNameError] = useState<string>();
  const save = useSaveProfile();
  const signOut = useSignOut();
  const navigate = useNavigate();

  const canSave = form.displayName.trim() !== "" && form.hints.some((hint) => hint.trim() !== "");
  const saveFailed = save.error !== null;

  const submit = () => {
    if (form.displayName.trim() === "") {
      setNameError(t.profile.enterName);
      return;
    }
    save.mutate(profileBody(form), {
      onSuccess: () => {
        if (next) {
          void navigate({ href: next, replace: true });
        } else {
          void navigate({ to: "/" });
        }
      },
    });
  };

  return (
    <AuthPanel wide>
      <AuthCard label={t.profile.setUp}>
        <AuthTitle>{t.profile.setUp}</AuthTitle>
        {saveFailed && <SaveFailedAlert error={save.error} />}
        <form
          className={saveFailed ? "mt-3.5 grid gap-3" : "mt-5 grid gap-3"}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <ProfileFields form={form} onChange={setForm} nameError={nameError} />
          <Button type="submit" size="lg" className="w-full" disabled={!canSave || save.isPending}>
            {save.isPending && <Spinner />}
            {save.isPending
              ? t.common.saving
              : saveFailed
                ? t.common.tryAgain
                : t.profile.saveAndJoin}
          </Button>
        </form>
        <p className="mt-4 text-center text-sm text-ink-2">
          {t.profile.notYou}
          <Button
            variant="link"
            className="ml-1"
            onClick={() => {
              signOut.mutate();
            }}
          >
            <LogOut data-icon="inline-start" aria-hidden="true" />
            {t.account.signOut}
          </Button>
        </p>
      </AuthCard>
    </AuthPanel>
  );
}

/** The edit page: the panels of the mock inside the shell, with the save actions of the mock. */
function ProfileEditScreen({ profile, email }: { profile: Profile; email: string }) {
  const initial = formFromProfile(profile);
  const [form, setForm] = useState<ProfileFormState>(initial);
  const [nameError, setNameError] = useState<string>();
  const [saved, setSaved] = useState(false);
  const save = useSaveProfile();
  const signOut = useSignOut();
  const navigate = useNavigate();
  const saveFailed = save.error !== null;

  const submit = () => {
    if (form.displayName.trim() === "") {
      setNameError(t.profile.enterName);
      return;
    }
    save.mutate(profileBody(form), {
      onSuccess: () => {
        setSaved(true);
        window.setTimeout(() => setSaved(false), 2500);
      },
    });
  };

  const discard = () => {
    setForm(initial);
    setNameError(undefined);
  };

  const saveButton = (
    <Button
      variant={saved ? "secondary" : "default"}
      className={
        saved
          ? "bg-ok/15 text-ok shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-ok)_36%,transparent)]"
          : undefined
      }
      disabled={save.isPending}
      onClick={submit}
    >
      {saved && <CircleCheck data-icon="inline-start" aria-hidden="true" />}
      {save.isPending
        ? t.common.saving
        : saveFailed
          ? t.common.tryAgain
          : saved
            ? t.profile.saved
            : t.profile.saveChanges}
    </Button>
  );

  return (
    <AppShell phoneTabs={false}>
      {/* The phone shows a pushed page: a back header and a save bar, no tabs. */}
      <div className="grid min-h-14 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center lg:hidden">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t.common.back}
          className="justify-self-start"
          onClick={() => {
            void navigate({ to: "/" });
          }}
        >
          <ArrowLeft aria-hidden="true" />
        </Button>
        <p className="truncate text-center text-lg font-semibold text-ink">{t.account.profile}</p>
      </div>

      <PageHeader
        title={t.account.profile}
        actions={
          <>
            <Button variant="ghost" onClick={discard}>
              {t.profile.discard}
            </Button>
            {saveButton}
          </>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]">
        <div className="grid gap-3.5">
          {saveFailed && <SaveFailedAlert error={save.error} />}
          <Panel title={t.profile.you}>
            <div className="grid gap-3">
              <FormAvatar form={form} onChange={setForm} />
              <NameField form={form} onChange={setForm} error={nameError} />
            </div>
          </Panel>
          <Panel title={t.profile.hintsPanel}>
            <div className="grid gap-3">
              <HintsField form={form} onChange={setForm} />
              <PleaseNoField form={form} onChange={setForm} />
            </div>
          </Panel>
          <Panel title={t.profile.funFacts}>
            <div className="grid gap-3">
              {FACT_PLACEHOLDERS.map((placeholder, index) => (
                <Input
                  key={placeholder}
                  id={`fact-${index}`}
                  value={form.funFacts[index]}
                  placeholder={placeholder}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      funFacts: withValue(form.funFacts, index, event.target.value),
                    })
                  }
                />
              ))}
            </div>
          </Panel>
        </div>

        <div className="grid gap-3.5">
          <Panel title={t.profile.signInPanel}>
            <div className="flex min-h-11 items-center justify-between gap-3 py-1.5">
              <span className="text-ink-2">{t.signIn.email}</span>
              <b className="min-w-0 text-right font-semibold break-all text-ink">{email}</b>
            </div>
            <div className="mt-3.5 grid gap-2">
              <Button
                variant="destructive"
                className="w-full"
                onClick={() => {
                  signOut.mutate();
                }}
              >
                <LogOut data-icon="inline-start" aria-hidden="true" />
                {t.account.signOut}
              </Button>
            </div>
          </Panel>
        </div>
      </div>

      {/* The phone save bar stays under the thumb while the page scrolls. */}
      <div className="sticky bottom-0 z-10 -mx-3.5 mt-2 grid flex-none grid-cols-[minmax(0,1fr)_auto] items-center gap-2 bg-panel px-3.5 pt-3 pb-[max(2.125rem,env(safe-area-inset-bottom))] shadow-[0_-1px_0_var(--color-line)] lg:hidden">
        {saveButton}
        <Button variant="ghost" onClick={discard}>
          {t.profile.discard}
        </Button>
      </div>
    </AppShell>
  );
}

/**
 * The form of a first profile: empty, or with what the organizer gave the invited person. The
 * profile is the same in every exchange, so when two organizers gave the person different names,
 * colours or characters, the form starts empty and the person chooses.
 */
function firstForm(invitations: ExchangeList["invitations"] | undefined): ProfileFormState {
  const named = invitations?.filter((invitation) => invitation.displayName) ?? [];
  const [given] = named;
  const agree = named.every(
    (one) =>
      one.displayName === given?.displayName &&
      one.avatarColor === given?.avatarColor &&
      (one.avatarCharacter ?? null) === (given?.avatarCharacter ?? null),
  );
  if (!given || !agree) return EMPTY_FORM;
  const color = given.avatarColor;
  return {
    ...EMPTY_FORM,
    displayName: given.displayName ?? "",
    avatarColor: color && isAvatarColor(color) ? color : EMPTY_FORM.avatarColor,
    avatarCharacter: given.avatarCharacter ?? null,
  };
}

/** Builds the body of `PUT /api/me/profile` from the form: empty fields drop out. */
function profileBody(form: ProfileFormState): Required<ProfileBody> {
  return {
    displayName: form.displayName.trim(),
    avatarColor: form.avatarColor,
    avatarCharacter: form.avatarCharacter,
    hints: form.hints.map((hint) => hint.trim()).filter((hint) => hint !== ""),
    pleaseNo: form.pleaseNo.trim(),
    funFacts: form.funFacts.map((fact) => fact.trim()).filter((fact) => fact !== ""),
  };
}

/** Reads the form state from a saved profile. */
function formFromProfile(profile: Profile): ProfileFormState {
  return {
    displayName: profile.displayName,
    avatarColor: isAvatarColor(profile.avatarColor) ? profile.avatarColor : "violet",
    avatarCharacter: profile.avatarCharacter,
    hints: [profile.hints[0] ?? "", profile.hints[1] ?? "", profile.hints[2] ?? ""],
    pleaseNo: profile.pleaseNo,
    funFacts: [profile.funFacts[0] ?? "", profile.funFacts[1] ?? "", profile.funFacts[2] ?? ""],
  };
}

/** Replaces one of the three fixed entries of a field row. */
function withValue(values: ThreeFields, index: number, value: string): ThreeFields {
  const next = values.slice();
  next[index] = value;
  return [next[0] ?? "", next[1] ?? "", next[2] ?? ""];
}

/** The panel of the edit page: a card with one heading. */
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardContent className="grid gap-2.5">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        {children}
      </CardContent>
    </Card>
  );
}

/** The fields shared by the first-run card and the edit page. */
function ProfileFields({
  form,
  onChange,
  nameError,
}: {
  form: ProfileFormState;
  onChange: (form: ProfileFormState) => void;
  nameError?: string;
}) {
  return (
    <div className="grid gap-3">
      <FormAvatar form={form} onChange={onChange} />
      <NameField form={form} onChange={onChange} error={nameError} />
      <HintsField form={form} onChange={onChange} />
      <PleaseNoField form={form} onChange={onChange} />
      <div className="grid gap-1.5">
        <span className="text-sm font-medium text-ink-2">{t.profile.funFacts}</span>
        <div className="grid gap-3">
          {FACT_PLACEHOLDERS.map((placeholder, index) => (
            <Input
              key={placeholder}
              id={`first-fact-${index}`}
              value={form.funFacts[index]}
              placeholder={placeholder}
              onChange={(event) =>
                onChange({
                  ...form,
                  funFacts: withValue(form.funFacts, index, event.target.value),
                })
              }
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function NameField({
  form,
  onChange,
  error,
}: {
  form: ProfileFormState;
  onChange: (form: ProfileFormState) => void;
  error?: string;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="pr-name" className="text-sm font-medium text-ink-2">
        {t.profile.yourName}
      </Label>
      <Input
        id="pr-name"
        value={form.displayName}
        placeholder={t.profile.yourName}
        autoComplete="name"
        aria-invalid={error !== undefined}
        onChange={(event) => onChange({ ...form, displayName: event.target.value })}
      />
      {error && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** The avatar of the form: a button that opens the sheet with the colours and the characters. */
function FormAvatar({
  form,
  onChange,
}: {
  form: ProfileFormState;
  onChange: (form: ProfileFormState) => void;
}) {
  return (
    <AvatarField
      name={form.displayName}
      color={form.avatarColor}
      character={form.avatarCharacter}
      onChange={({ color, character }) =>
        onChange({ ...form, avatarColor: color, avatarCharacter: character })
      }
    />
  );
}

function HintsField({
  form,
  onChange,
}: {
  form: ProfileFormState;
  onChange: (form: ProfileFormState) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <span className="text-sm font-medium text-ink-2">{t.profile.threeHints}</span>
      <div className="grid gap-3">
        {HINT_PLACEHOLDERS.map((placeholder, index) => (
          <Input
            key={placeholder}
            id={`hint-${index}`}
            value={form.hints[index]}
            placeholder={placeholder}
            onChange={(event) =>
              onChange({ ...form, hints: withValue(form.hints, index, event.target.value) })
            }
          />
        ))}
      </div>
    </div>
  );
}

function PleaseNoField({
  form,
  onChange,
}: {
  form: ProfileFormState;
  onChange: (form: ProfileFormState) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="pr-no" className="text-sm font-medium text-ink-2">
        {t.profile.pleaseNo}
      </Label>
      <Input
        id="pr-no"
        value={form.pleaseNo}
        placeholder={t.profile.pleaseNoPlaceholder}
        onChange={(event) => onChange({ ...form, pleaseNo: event.target.value })}
      />
    </div>
  );
}

/** The alert of a save that failed; the text is the message of the API, written for the person. */
function SaveFailedAlert({ error }: { error: unknown }) {
  const text =
    error instanceof ApiError && error.message !== "" ? error.message : t.profile.tryAgainDot;
  return (
    <Alert variant="destructive" className="mt-4.5 first:mt-0 lg:mt-0 lg:first:mt-0">
      <CloudOff aria-hidden="true" />
      <AlertTitle className="text-base font-semibold">{t.profile.notSaved}</AlertTitle>
      <AlertDescription className="text-base">{text}</AlertDescription>
    </Alert>
  );
}

function Spinner() {
  return <span className="spinner" aria-hidden="true" />;
}
