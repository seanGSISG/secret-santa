import { cn } from "cn";
import type { ReactNode } from "react";

/**
 * The header of a page: the page title on the left, actions on the right. On a desktop it is
 * 58 px tall. On a phone it shows only with `phone`; a phone page without it renders its own
 * header when it needs one.
 *
 * @example
 * <PageHeader title="My wishlist" actions={<Button>Add idea</Button>} phone />
 */
export function PageHeader({
  title,
  actions,
  phone = false,
}: {
  title: string;
  actions?: ReactNode;
  phone?: boolean;
}) {
  return (
    <header
      className={cn(
        "min-h-[3.625rem] flex-none items-center gap-3",
        phone ? "flex max-lg:min-h-11 max-lg:pb-3" : "hidden lg:flex",
      )}
    >
      <h1 className="text-lg font-semibold tracking-[-0.005em] whitespace-nowrap">{title}</h1>
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </header>
  );
}
