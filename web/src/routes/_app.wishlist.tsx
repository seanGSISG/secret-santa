import { createFileRoute } from "@tanstack/react-router";
import { List } from "lucide-react";
import { ComingNext } from "@/components/coming-next";

/** `/wishlist`, the wishlist of the person. Ticket 09 builds it. */
export const Route = createFileRoute("/_app/wishlist")({
  component: () => <ComingNext title="My wishlist" icon={List} />,
});
