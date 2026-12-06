import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

/*
 * The button of the approved mocks: a control of 38 px on a desktop and 44 px on a phone
 * (tap target), weight 600, a card-like inset ring, the gold gradient on the primary variant,
 * and the coral fill on destructive confirmations. The heights and the padding live in the
 * sizes, the colours in the variants. The variants that paint a background image also clear
 * it when disabled, so the disabled surface of the base shows.
 */
const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-semibold whitespace-nowrap transition-all outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:border-transparent disabled:bg-surface disabled:text-ink-2 disabled:shadow-[inset_0_0_0_1px_var(--color-line)] aria-invalid:border-destructive aria-invalid:outline-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "text-primary-foreground bg-[linear-gradient(180deg,color-mix(in_srgb,var(--color-primary)_78%,#fff),var(--color-primary))] shadow-[inset_0_1px_0_rgb(255_255_255_/_45%),0_10px_22px_-12px_color-mix(in_srgb,var(--color-primary)_90%,transparent)] hover:bg-[linear-gradient(180deg,color-mix(in_srgb,var(--color-primary)_84%,#fff),color-mix(in_srgb,var(--color-primary)_90%,#fff))] disabled:bg-none disabled:text-ink-2 disabled:bg-surface disabled:shadow-[inset_0_0_0_1px_var(--color-line)]",
        secondary:
          "bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-line-strong),inset_0_1px_0_rgb(255_255_255_/_5%)] hover:bg-surface-3",
        ghost: "text-ink-2 hover:bg-surface-2 hover:text-ink",
        destructive:
          "text-destructive bg-destructive/12 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-destructive)_36%,transparent)] hover:bg-destructive/20",
        // The filled coral of destructive confirmations: "Remove idea", later "Draw again".
        "destructive-fill":
          "text-on-primary bg-destructive shadow-[inset_0_1px_0_rgb(255_255_255_/_38%)] hover:bg-[color-mix(in_srgb,var(--color-destructive)_84%,#fff)] disabled:bg-none disabled:text-ink-2 disabled:bg-surface disabled:shadow-[inset_0_0_0_1px_var(--color-line)]",
        link: "text-primary underline-offset-4 hover:underline",
        // The glass of the Winter Scene: a secondary action on the night of the hero.
        glass:
          "text-scene-ink bg-white/10 shadow-[inset_0_0_0_1px_rgb(255_255_255_/_0.24),inset_0_1px_0_rgb(255_255_255_/_0.12)] hover:bg-white/17",
      },
      size: {
        default: "h-9.5 gap-1.5 px-3.5 max-lg:h-11",
        lg: "h-11 gap-1.5 px-5 text-base max-lg:h-[3.125rem]",
        sm: "h-8.5 gap-1.5 px-2.5 max-lg:h-11",
        icon: "size-9.5 max-lg:size-11",
        "icon-sm": "size-8.5 max-lg:size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
