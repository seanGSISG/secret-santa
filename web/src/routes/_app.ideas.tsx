import { createFileRoute } from "@tanstack/react-router";
import { ShoppingBag } from "lucide-react";
import { ComingNext } from "@/components/coming-next";

/** `/ideas`, the Gift ideas page of the Santa. Ticket 09 builds it. */
export const Route = createFileRoute("/_app/ideas")({
  component: () => <ComingNext title="Gift ideas" icon={ShoppingBag} />,
});
