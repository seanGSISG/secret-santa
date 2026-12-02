import { Gift } from "lucide-react";

/** The brand: the gold tile and the wordmark, in the sidebar and on the signed-out pages. */
export function Brand() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="brand-mark">
        <Gift className="size-[17px]" aria-hidden="true" />
      </span>
      <span className="text-lg font-semibold tracking-[-0.01em]">Secret Santa</span>
    </div>
  );
}
