import { createFileRoute } from "@tanstack/react-router";
import { Settings } from "lucide-react";
import { ComingNext } from "@/components/coming-next";

/** `/organize`, the Organize pages of the organizer. Ticket 05 and later build them. */
export const Route = createFileRoute("/_app/organize")({
  component: () => <ComingNext title="Organize" icon={Settings} />,
});
