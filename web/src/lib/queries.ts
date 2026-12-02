import { Health, Profile, type ProfileBody, type SignInLinkRequest } from "@secret-santa/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { type } from "arktype";
import { get, send } from "./api";

/**
 * The answer of `GET /api/me` while `shared/` carries a schema bug (reported): its `Session`
 * union does not accept `profile: null` on the signed-in side, but the API answers `profile:
 * null` until the person fills the form — the comment of the shared schema says so itself.
 * This local schema mirrors the real answer; when `shared/src/session.ts` allows the null
 * profile, delete it and use `Session` again.
 */
const SessionAnswer = type({
  user: type({ id: "string", email: "string" }).or("null"),
  // Optional, because the signed-out answer has no profile key at all.
  "profile?": Profile.or("null"),
});

/** The answer `{ ok: true }` of the routes that change something. */
const Ok = type({ ok: "boolean" });

/**
 * The session of this browser. It reads `GET /api/me`. The route guards call
 * `queryClient.ensureQueryData(sessionQueryOptions)` before they decide, so every screen has
 * the answer before it renders.
 */
export const sessionQueryOptions = queryOptions({
  queryKey: ["session"],
  queryFn: () => get("/me", SessionAnswer),
});

/** The person who is signed in, for a screen that reads the session while it renders. */
export const useSession = () => useQuery(sessionQueryOptions);

const healthQueryOptions = queryOptions({
  queryKey: ["health"],
  queryFn: () => get("/health", Health),
});

/** Whether the API and its database answer. It reads `GET /api/health`. */
export const useHealth = () => useQuery(healthQueryOptions);

/*
 * One exchange of `GET /api/exchanges`. Ticket 05 owns the shared schema; this local one reads
 * only the field the shell needs (the role of the person in the exchange).
 */
const ExchangeList = type({ exchanges: type({ role: "string" }).array() });

const exchangesQueryOptions = queryOptions({
  queryKey: ["exchanges"],
  queryFn: () => get("/exchanges", ExchangeList),
  // The route does not exist yet: one try, no retry, no refetch on focus.
  retry: false,
  refetchOnWindowFocus: false,
  staleTime: 60_000,
});

/** True when the person organizes at least one exchange. The Organize item needs it. */
export function useOrganizes(): boolean {
  const exchanges = useQuery(exchangesQueryOptions);
  return exchanges.data?.exchanges.some((exchange) => exchange.role === "organizer") ?? false;
}

/**
 * Signs the person out (`POST /api/auth/sign-out`), clears the query cache, and goes to the
 * sign-in page. A later guard then protects the app pages again.
 */
export function useSignOut() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: () => send("POST", "/auth/sign-out", undefined, Ok),
    onSuccess: async () => {
      queryClient.clear();
      await router.navigate({ to: "/sign-in" });
    },
  });
}

/**
 * Asks the API for a sign-in link (`POST /api/auth/link`). The answer is the same for a known
 * and an unknown address. A 429 answer throws `ApiError` with the seconds of `Retry-After`.
 */
export function useSignInLink() {
  return useMutation({
    mutationFn: (body: SignInLinkRequest) => send("POST", "/auth/link", body, Ok),
  });
}

/**
 * Saves the profile (`PUT /api/me/profile`) and writes the saved values into the session cache,
 * so the avatar and the name of the shell change with one save. A 400 answer throws `ApiError`
 * with the message of the API.
 */
export function useSaveProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ProfileBody) => send("PUT", "/me/profile", body, Ok),
    onSuccess: (_answer, body) => {
      queryClient.setQueryData<typeof SessionAnswer.infer>(
        sessionQueryOptions.queryKey,
        (session) => (session && session.user !== null ? { ...session, profile: body } : session),
      );
    },
  });
}
