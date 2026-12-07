import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/instrument-sans";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { locale, t } from "./i18n";
import { routeTree } from "./routeTree.gen";

// The page speaks the language of the app: screen readers, hyphenation, and the tab title.
document.documentElement.lang = locale;
document.title = t.common.appName;

const queryClient = new QueryClient();
// The guards of the routes read the session through this context.
const router = createRouter({ routeTree, context: { queryClient } });

// This gives the routes of `routeTree` their types in `Link` and `useNavigate`.
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("The page has no element with the id `root`.");
}

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
