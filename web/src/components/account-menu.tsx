import { useNavigate } from "@tanstack/react-router";
import { Ellipsis, LogOut, Settings, User } from "lucide-react";
import { Avatar, AvatarUnknown, isAvatarColor } from "@/components/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { t } from "@/i18n";
import { useOrganizes, useSession, useSignOut } from "@/lib/queries";

/**
 * The account menu of the person who is signed in: their name and email, Profile, Organize (on
 * the phone bar when the person organizes an exchange), and Sign out. `placement` is "sidebar"
 * (the row at the bottom of the sidebar) or "bar" (the round avatar button of the phone top bar).
 */
export function AccountMenu({ placement }: { placement: "sidebar" | "bar" }) {
  const session = useSession();
  const organizes = useOrganizes();
  const signOut = useSignOut();
  const navigate = useNavigate();
  // The session answer is a union; only the signed-in side has a profile.
  const data = session.data;
  const user = data && data.user !== null ? data.user : undefined;
  const profile = data && data.user !== null ? data.profile : undefined;

  /** The avatar, at the size the placement needs (the phone bar shows 34 px). */
  const avatar = (className?: string) =>
    profile && isAvatarColor(profile.avatarColor) ? (
      <Avatar
        name={profile.displayName}
        color={profile.avatarColor}
        character={profile.avatarCharacter}
        className={className}
      />
    ) : (
      <AvatarUnknown className={className} />
    );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={
          placement === "sidebar"
            ? "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.75 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring hover:bg-surface"
            : "grid size-11 place-items-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        }
        // The visible name must be part of the accessible name (WCAG 2.5.3), so the sidebar names
        // the menu with hidden text and only the avatar of the phone gets a label.
        aria-label={
          placement === "sidebar"
            ? undefined
            : profile
              ? t.account.menuOf(profile.displayName)
              : t.account.menu
        }
      >
        {placement === "sidebar" ? (
          <>
            {avatar()}
            <span className="flex min-w-0 flex-1 flex-col leading-[1.25]">
              <span className="truncate text-sm font-semibold text-ink">
                <span className="sr-only">{t.account.menuOf("")}</span>
                {profile?.displayName ?? "…"}
              </span>
            </span>
            <Ellipsis className="size-3.5 text-ink-3" aria-hidden="true" />
          </>
        ) : (
          avatar("size-[34px]")
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={placement === "sidebar" ? "start" : "end"}
        side={placement === "sidebar" ? "top" : "bottom"}
        sideOffset={8}
      >
        <div className="flex min-w-0 items-center gap-2.5 px-2 pt-2 pb-2.5">
          {avatar()}
          <span className="flex min-w-0 flex-col leading-[1.25]">
            <span className="truncate text-sm font-semibold text-ink">
              {profile?.displayName ?? "…"}
            </span>
            <span className="truncate text-xs text-ink-2">{user?.email ?? "…"}</span>
          </span>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            void navigate({ to: "/profile" });
          }}
        >
          <User aria-hidden="true" />
          {t.account.profile}
        </DropdownMenuItem>
        {placement === "bar" && organizes && (
          <DropdownMenuItem
            onClick={() => {
              void navigate({ to: "/organize" });
            }}
          >
            <Settings aria-hidden="true" />
            {t.shell.organize}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            signOut.mutate();
          }}
        >
          <LogOut aria-hidden="true" />
          {t.account.signOut}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
