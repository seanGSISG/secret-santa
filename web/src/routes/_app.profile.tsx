import { createFileRoute } from "@tanstack/react-router";
import { User } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StateBlock } from "@/components/state-block";

/** `/profile`, the profile of the person. Part 2 of ticket 03 builds the form. */
export const Route = createFileRoute("/_app/profile")({
  component: () => (
    <>
      <PageHeader title="Profile" />
      <StateBlock icon={User} text="The profile form comes next." />
    </>
  ),
});
