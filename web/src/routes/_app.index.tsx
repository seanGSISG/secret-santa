import { createFileRoute } from "@tanstack/react-router";
import { StatusPage } from "@/components/status-page";

/** `/`, the Today page. The walking-skeleton page stands in until ticket 08 builds Today. */
export const Route = createFileRoute("/_app/")({
  component: StatusPage,
});
