import type { ReactNode } from "react";

/**
 * The header of a page in the main area on a desktop (58 px tall, the page title on the left,
 * actions on the right). A phone page renders its own header when it needs one.
 *
 * @example
 * <PageHeader title="Today" actions={<Button>Save</Button>} />
 */
export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <header className="hidden min-h-[3.625rem] flex-none items-center gap-3 lg:flex">
      <h1 className="text-lg font-semibold tracking-[-0.005em] whitespace-nowrap">{title}</h1>
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </header>
  );
}
