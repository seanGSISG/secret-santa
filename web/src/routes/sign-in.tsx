import { createFileRoute } from "@tanstack/react-router";
import { Mail } from "lucide-react";
import { StateBlock } from "@/components/state-block";

/**
 * `/sign-in`: the signed-out screens. `next` is the page the person wanted (a path inside the
 * app only, like the schema of the API), and `link=invalid` is what the API sets when a sign-in
 * link is old or wrong. Part 2 of ticket 03 builds the screens.
 */
export const Route = createFileRoute("/sign-in")({
  validateSearch: (input: Record<string, unknown>): { next?: string; link?: "invalid" } => ({
    next:
      typeof input.next === "string" &&
      input.next.startsWith("/") &&
      !input.next.startsWith("//") &&
      !input.next.includes("\\")
        ? input.next
        : undefined,
    link: input.link === "invalid" ? "invalid" : undefined,
  }),
  component: () => (
    <div className="grid min-h-dvh place-items-center px-6">
      <StateBlock icon={Mail} text="The sign-in screens come next." />
    </div>
  ),
});
