import { Analytics } from "@vercel/analytics/react";
import { pathOnly } from "@/lib/page-analytics";

/**
 * Vercel Web Analytics, only in a build that asks for it (`VITE_VERCEL_ANALYTICS=1`, set by the
 * deploy job of the CI): a home install has no `/_vercel/insights` route. Each page view keeps
 * its path only (`pathOnly`).
 *
 * @example
 * <PageAnalytics />
 */
export function PageAnalytics() {
  if (import.meta.env.VITE_VERCEL_ANALYTICS !== "1") return null;
  return <Analytics beforeSend={pathOnly} />;
}
