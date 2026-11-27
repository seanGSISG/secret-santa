import { Link } from "@tanstack/react-router";
import { Activity, CircleUserRound, Gift } from "lucide-react";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useSession } from "@/lib/queries";

const navItem =
  "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium whitespace-nowrap text-ink-2 transition-colors duration-(--duration-fast) hover:bg-surface hover:text-ink";

/**
 * The Console layout: a sidebar and the main area. Below 60 rem, the sidebar is a bar at the top.
 * The screens of the later tickets add their links to the navigation.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const session = useSession();

  return (
    <div className="flex min-h-dvh flex-col bg-page text-ink min-[60rem]:flex-row">
      <aside className="flex flex-col gap-1.5 border-b border-line bg-panel p-3 min-[60rem]:w-sidebar min-[60rem]:shrink-0 min-[60rem]:border-r min-[60rem]:border-b-0">
        <div className="flex items-center gap-2.5 px-2 pb-3.5 pt-0.5">
          <span className="grid size-7.5 place-items-center rounded-md bg-primary text-on-primary">
            <Gift className="size-[17px]" aria-hidden="true" />
          </span>
          <span className="text-lg font-semibold tracking-[-0.01em]">Secret Santa</span>
        </div>

        <nav aria-label="Main" className="flex flex-col gap-0.5">
          <Link
            to="/"
            className={`${navItem} group`}
            activeProps={{
              className: "bg-surface-2 text-ink shadow-[inset_0_0_0_1px_var(--color-line-strong)]",
            }}
          >
            <Activity
              className="size-4 text-ink-3 group-data-[status=active]:text-primary"
              aria-hidden="true"
            />
            Status
          </Link>
        </nav>

        <div className="mt-auto border-t border-line pt-2 max-[60rem]:hidden">
          <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
            <CircleUserRound className="size-8 text-ink-3" aria-hidden="true" />
            <div className="min-w-0 leading-[1.25]">
              {session.isPending ? (
                <Skeleton className="h-4 w-20" />
              ) : (
                <div className="text-sm font-semibold">
                  {session.data?.user ? "Signed in" : "Not signed in"}
                </div>
              )}
            </div>
          </div>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-3.5 pb-4 min-[60rem]:px-gutter min-[60rem]:pb-5.5">
        {children}
      </main>
    </div>
  );
}
