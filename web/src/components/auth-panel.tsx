import { cn } from "cn";
import type { ReactNode } from "react";
import { Brand } from "@/components/brand";

/**
 * The frame of every signed-out page: the brand at the top left, one centred column, no app
 * shell, dark only. `wide` is the 560 px column of the first-profile card.
 *
 * @example
 * <AuthPanel><AuthCard label="Sign in">…</AuthCard></AuthPanel>
 */
export function AuthPanel({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="relative grid min-h-dvh place-items-center px-6 pt-22 pb-12 max-[520px]:px-4 max-[520px]:pt-20 max-[520px]:pb-8">
      <div className="absolute left-6 top-6 max-[520px]:left-4 max-[520px]:top-5">
        <Brand />
      </div>
      <div className={cn("flex w-full max-w-[27.5rem] flex-col gap-4", wide && "max-w-[35rem]")}>
        {children}
      </div>
    </div>
  );
}

/**
 * The card of a signed-out page. On a phone it lies flat on the page (no box), as in the
 * approved mocks, so the fields fill the width.
 */
export function AuthCard({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section
      aria-label={label}
      className="w-full rounded-2xl bg-surface p-6 shadow-[inset_0_0_0_1px_var(--color-line),inset_0_1px_0_rgb(255_255_255_/_4%),0_30px_60px_-36px_rgb(0_0_0_/_90%)] max-lg:bg-transparent max-lg:p-0 max-lg:shadow-none"
    >
      {children}
    </section>
  );
}

/** The title of a signed-out card: 25 px, weight 600. */
export function AuthTitle({ children }: { children: ReactNode }) {
  return (
    <h1 className="text-2xl leading-[1.1] font-semibold tracking-[-0.015em] text-ink">
      {children}
    </h1>
  );
}

/** The body text of a signed-out card. */
export function AuthText({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-base leading-normal text-ink-2">{children}</p>;
}
