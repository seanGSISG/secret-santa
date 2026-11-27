import { createFileRoute } from "@tanstack/react-router";
import { StatusPage } from "@/components/status-page";

export const Route = createFileRoute("/")({
  component: StatusPage,
});
