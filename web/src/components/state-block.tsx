import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * A state block: one icon on a tile, one short title, one line of text, and optional actions,
 * centred. `page` raises the title to the size of a page title. `titleAs="h1"` makes the title the
 * `h1` of a screen that has no page header (the not-found and error screens). `ok` paints the
 * icon green, for a state where everything is done.
 *
 * @example
 * <StateBlock icon={List} title="No ideas yet" text="Your Santa chooses from this list." />
 */
export function StateBlock({
  icon: Icon,
  title,
  text,
  actions,
  page = false,
  titleAs: Title = "h2",
  ok = false,
}: {
  icon: LucideIcon;
  title?: string;
  text?: string;
  actions?: ReactNode;
  page?: boolean;
  titleAs?: "h1" | "h2";
  ok?: boolean;
}) {
  return (
    <div className="grid w-full justify-items-center gap-1.5 px-5 py-11 text-center">
      <span
        className={cn(
          "mb-2 grid size-14 place-items-center rounded-2xl bg-surface shadow-[inset_0_0_0_1px_var(--color-line)]",
          ok ? "text-ok" : "text-ink-2",
        )}
      >
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      {title && (
        <Title
          className={cn(
            "text-lg font-semibold text-ink",
            page && "text-xl leading-[1.15] tracking-[-0.015em]",
          )}
        >
          {title}
        </Title>
      )}
      {text && <p className="max-w-[42ch] text-base text-ink-2">{text}</p>}
      {actions && <div className="mt-3 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}
