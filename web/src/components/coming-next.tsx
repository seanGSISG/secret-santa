import type { LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StateBlock } from "@/components/state-block";
import { t } from "@/i18n";

/**
 * The placeholder of a screen that a later ticket builds (Gift ideas, My wishlist, Organize).
 * It keeps the navigation honest without copying the mock before its data exists.
 */
export function ComingNext({ title, icon }: { title: string; icon: LucideIcon }) {
  return (
    <>
      <PageHeader title={title} />
      <StateBlock icon={icon} text={t.comingNext} />
    </>
  );
}
