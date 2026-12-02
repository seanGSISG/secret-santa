import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "cn";
import type * as React from "react";

/*
 * The field of the approved mocks: 40 px high on a desktop, 46 px on a phone, the panel colour
 * inside an inset ring (not a border), and the gold focus ring with its 3 px tint. The font is
 * 16 px below 1024 px, so that iOS does not zoom on focus.
 */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-10 w-full min-w-0 rounded-lg border-0 bg-panel px-3 text-base text-ink shadow-[inset_0_0_0_1px_var(--color-input)] transition-shadow outline-none placeholder:text-ink-3 hover:shadow-[inset_0_0_0_1px_rgb(255_255_255_/_20%)] focus-visible:shadow-[inset_0_0_0_1px_var(--color-ring),inset_0_0_0_3px_color-mix(in_srgb,var(--color-ring)_22%,transparent)] disabled:cursor-not-allowed disabled:text-ink-2 aria-invalid:shadow-[inset_0_0_0_1px_var(--color-destructive)] max-lg:h-[2.875rem] max-lg:text-[16px]",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
