import { Health, Session } from "@secret-santa/shared";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { get } from "./api";

const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: () => get("/me", Session),
});

const healthQuery = queryOptions({
  queryKey: ["health"],
  queryFn: () => get("/health", Health),
});

/** The person who is signed in. It reads `GET /api/me`. The sign-in ticket fills the route. */
export const useSession = () => useQuery(sessionQuery);

/** Whether the API and its database answer. It reads `GET /api/health`. */
export const useHealth = () => useQuery(healthQuery);
