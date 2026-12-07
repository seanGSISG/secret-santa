import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { House, List, Mail, Settings, ShoppingBag, Sparkles } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import { AccountMenu } from "@/components/account-menu";
import { Brand } from "@/components/brand";
import { UnreadBadge } from "@/components/elf-mail";
import { t } from "@/i18n";
import { useElfMail } from "@/lib/elf-mail-queries";
import { exchangesQueryOptions, useExchanges, useOrganizes } from "@/lib/queries";

const MAIL_ITEM = { to: "/mail", icon: Mail, label: t.shell.elfMail, exact: false } as const;
const REVEAL_ITEM = {
  to: "/reveal",
  icon: Sparkles,
  label: t.shell.theReveal,
  exact: false,
} as const;

/**
 * The Console shell. On a desktop (1024 px and up): the sidebar with the brand, the four main
 * items, the Organize item when the person organizes an exchange, and the account row. Below
 * that: the phone top bar with the avatar button and the four-tab bottom bar. Elf Mail carries
 * the count of unread notes; after the end of the exchange, The Reveal takes its place. The pages
 * fill the main area through `children`. A pushed phone page (the profile) passes `phoneTabs` as
 * false and shows its own back header.
 *
 * @example
 * <AppShell><TodayPage /></AppShell>
 */
export function AppShell({
  children,
  phoneTabs = true,
  phoneHeader = true,
}: {
  children: ReactNode;
  phoneTabs?: boolean;
  phoneHeader?: boolean;
}) {
  const exchanges = useExchanges();
  const current = exchanges.data?.exchanges[0];
  const unread = useUnreadNotes(current?.status === "drawn" ? current.id : undefined);
  const navItems = [
    { to: "/", icon: House, label: t.shell.today, exact: true },
    { to: "/ideas", icon: ShoppingBag, label: t.shell.giftIdeas, exact: false },
    { to: "/wishlist", icon: List, label: t.shell.myWishlist, exact: false },
    current?.status === "ended" ? REVEAL_ITEM : MAIL_ITEM,
  ] as const;
  return (
    <div className="app-shell flex min-h-dvh flex-col bg-page text-ink lg:grid lg:grid-cols-[14.25rem_minmax(0,1fr)]">
      {phoneHeader && (
        <header className="flex min-h-14 flex-none items-center justify-end px-3.5 lg:hidden">
          <AccountMenu placement="bar" />
        </header>
      )}

      <aside className="hidden min-h-dvh flex-col gap-1.5 border-r border-line bg-panel p-3 lg:flex lg:sticky lg:top-0">
        <div className="px-2 pt-0.5 pb-3.5">
          <Brand />
        </div>
        <nav aria-label={t.shell.mainNav} className="flex flex-col gap-0.5">
          {navItems.map((item) => (
            <SideLink key={item.to} {...item} badge={item.to === "/mail" ? unread : 0} />
          ))}
        </nav>
        <SidebarFoot />
      </aside>

      <main className="flex min-w-0 flex-1 flex-col px-3.5 pb-4 lg:px-6 lg:pb-6">{children}</main>

      {phoneTabs && (
        <nav
          aria-label={t.shell.mainNav}
          className="sticky bottom-0 z-10 grid grid-cols-4 flex-none bg-panel px-2 pt-1.5 pb-[max(1.875rem,env(safe-area-inset-bottom))] shadow-[0_-1px_0_var(--color-line)] lg:hidden"
        >
          {navItems.map((item) => (
            <TabLink key={item.to} {...item} badge={item.to === "/mail" ? unread : 0} />
          ))}
        </nav>
      )}
    </div>
  );
}

/** The bottom of the sidebar: the Organize item (organizers only) and the account row. */
function SidebarFoot() {
  const organizes = useOrganizes();
  return (
    <div className="mt-auto flex flex-col gap-2 border-t border-line pt-2">
      {organizes && (
        <SideLink to="/organize" icon={Settings} label={t.shell.organize} exact={false} badge={0} />
      )}
      <AccountMenu placement="sidebar" />
    </div>
  );
}

/** One item of the sidebar. */
function SideLink({
  to,
  icon: Icon,
  label,
  exact,
  badge,
}: {
  to: "/" | "/ideas" | "/wishlist" | "/mail" | "/reveal" | "/organize";
  icon: LucideIcon;
  label: string;
  exact: boolean;
  badge: number;
}) {
  return (
    <Link
      to={to}
      activeOptions={{ exact }}
      className="group flex min-h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-ink-2 outline-none transition-colors duration-(--duration-fast) hover:bg-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:bg-surface-2 active:text-ink active:shadow-[inset_0_0_0_1px_var(--color-line-strong)] data-[status=active]:bg-surface-2 data-[status=active]:text-ink data-[status=active]:shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
    >
      <Icon
        className="size-4 text-ink-3 group-data-[status=active]:text-primary"
        aria-hidden="true"
      />
      <span>{label}</span>
      <UnreadBadge count={badge} className="ml-auto" />
    </Link>
  );
}

/** One tab of the phone bottom bar (52 px tall, one thumb-tap away). */
function TabLink({
  to,
  icon: Icon,
  label,
  exact,
  badge,
}: {
  to: "/" | "/ideas" | "/wishlist" | "/mail" | "/reveal" | "/organize";
  icon: LucideIcon;
  label: string;
  exact: boolean;
  badge: number;
}) {
  return (
    <Link
      to={to}
      activeOptions={{ exact }}
      className="group grid min-h-13 place-items-center gap-0.75 rounded-sm text-xs font-medium text-ink-2 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring hover:text-ink data-[status=active]:font-semibold data-[status=active]:text-ink"
    >
      <span className="relative">
        <Icon className="size-[22px] group-data-[status=active]:text-primary" aria-hidden="true" />
        <UnreadBadge count={badge} className="absolute -top-2 -right-3" />
      </span>
      <span>{label}</span>
    </Link>
  );
}

/**
 * The count of unread Elf Mail notes in the drawn exchange `exchangeId`, for the badge of the
 * nav. It reads again every minute while the tab is visible; the Elf Mail screen reads every 10 s.
 * When Elf Mail answers closed (the organizer ended the exchange, or it ended on its own), every
 * read of the exchanges runs again, so an open tab shows the end: The Reveal takes the place of
 * Elf Mail, and Today leads to it.
 */
function useUnreadNotes(exchangeId: string | undefined): number {
  const mail = useElfMail(exchangeId, 60_000);
  const queryClient = useQueryClient();
  const closed = mail.data?.open === false;
  useEffect(() => {
    if (closed) void queryClient.invalidateQueries({ queryKey: exchangesQueryOptions.queryKey });
  }, [closed, queryClient]);
  return (mail.data?.santa.unread ?? 0) + (mail.data?.person.unread ?? 0);
}
