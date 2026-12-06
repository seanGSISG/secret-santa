import {
  ExchangeDetail,
  ExchangeList,
  ExchangeProgress,
  GiftStatusAnswer,
  MyAssignmentAnswer,
  MyIdeasAnswer,
  type ProfileBody,
  Session,
  type SignInLinkRequest,
  type UpdateGiftStatusBody,
} from "@secret-santa/shared";
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { type } from "arktype";
import { ApiError, get, send } from "./api";

/** The answer `{ ok: true }` of the routes that change something. */
const Ok = type({ ok: "boolean" });

/** The answer of `POST /api/exchanges/:id/my-assignment/reveal`. */
export const RevealAnswer = type({ revealedAt: "string" });
export type RevealAnswer = typeof RevealAnswer.infer;

/**
 * The session of this browser. It reads `GET /api/me`. The route guards call
 * `queryClient.ensureQueryData(sessionQueryOptions)` before they decide, so every screen has
 * the answer before it renders.
 */
export const sessionQueryOptions = queryOptions({
  queryKey: ["session"],
  queryFn: () => get("/me", Session),
});

/** The person who is signed in, for a screen that reads the session while it renders. */
export const useSession = () => useQuery(sessionQueryOptions);

/** The exchanges of the signed-in person and their open invitations (`GET /api/exchanges`). */
export const exchangesQueryOptions = queryOptions({
  queryKey: ["exchanges"],
  queryFn: () => get("/exchanges", ExchangeList),
  refetchOnWindowFocus: false,
  staleTime: 60_000,
});

/** Reads the exchanges and open invitations of the signed-in person. */
export const useExchanges = () => useQuery(exchangesQueryOptions);

/** True when the person organizes at least one exchange. The Organize item needs it. */
export function useOrganizes(): boolean {
  const exchanges = useQuery(exchangesQueryOptions);
  return exchanges.data?.exchanges.some((exchange) => exchange.role === "organizer") ?? false;
}

/** The detail of one exchange (`GET /api/exchanges/:id`). */
export const exchangeDetailQueryOptions = (exchangeId: string) =>
  queryOptions({
    queryKey: ["exchanges", exchangeId, "detail"],
    queryFn: () => get(`/exchanges/${exchangeId}`, ExchangeDetail),
  });

/** Reads the detail of one exchange when an id is known. */
export function useExchangeDetail(exchangeId: string | undefined) {
  return useQuery({
    ...exchangeDetailQueryOptions(exchangeId ?? ""),
    enabled: exchangeId !== undefined,
  });
}

/** The assignment of the signed-in Santa (`GET /api/exchanges/:id/my-assignment`). */
export const myAssignmentQueryOptions = (exchangeId: string) =>
  queryOptions({
    queryKey: ["exchanges", exchangeId, "my-assignment"],
    queryFn: () => get(`/exchanges/${exchangeId}/my-assignment`, MyAssignmentAnswer),
    refetchOnWindowFocus: false,
  });

/** Reads the current draw assignment of the signed-in Santa. */
export function useMyAssignment(exchangeId: string | undefined) {
  return useQuery({
    ...myAssignmentQueryOptions(exchangeId ?? ""),
    enabled: exchangeId !== undefined,
  });
}

/** The group progress counts of one exchange (`GET /api/exchanges/:id/progress`). */
export const exchangeProgressQueryOptions = (exchangeId: string) =>
  queryOptions({
    queryKey: ["exchanges", exchangeId, "progress"],
    queryFn: () => get(`/exchanges/${exchangeId}/progress`, ExchangeProgress),
  });

/** Reads the group progress counts of one exchange when an id is known. */
export function useExchangeProgress(exchangeId: string | undefined) {
  return useQuery({
    ...exchangeProgressQueryOptions(exchangeId ?? ""),
    enabled: exchangeId !== undefined,
  });
}

/** The wishlist ideas of the signed-in person (`GET /api/exchanges/:id/ideas/mine`). */
export const myIdeasQueryOptions = (exchangeId: string) =>
  queryOptions({
    queryKey: ["exchanges", exchangeId, "ideas", "mine"],
    queryFn: () => get(`/exchanges/${exchangeId}/ideas/mine`, MyIdeasAnswer),
  });

/** Reads the signed-in person's own wishlist ideas for one exchange. */
export function useMyIdeas(exchangeId: string | undefined) {
  return useQuery({
    ...myIdeasQueryOptions(exchangeId ?? ""),
    enabled: exchangeId !== undefined,
  });
}

/**
 * Records that the signed-in Santa opened the box (`POST /api/exchanges/:id/my-assignment/reveal`).
 * Call it once after the open step. On success it writes `revealedAt` into the assignment cache
 * and refreshes the group progress counts. On failure it logs the error so the session continues
 * and the next load replays the reveal.
 */
export function useRevealAssignment(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      send("POST", `/exchanges/${exchangeId}/my-assignment/reveal`, undefined, RevealAnswer),
    onSuccess: (answer) => {
      queryClient.setQueryData<MyAssignmentAnswer>(
        myAssignmentQueryOptions(exchangeId).queryKey,
        (current) =>
          current?.assignment
            ? {
                assignment: {
                  ...current.assignment,
                  revealedAt: answer.revealedAt,
                },
              }
            : current,
      );
      void queryClient.invalidateQueries({
        queryKey: exchangeProgressQueryOptions(exchangeId).queryKey,
      });
    },
    onError: (error) => {
      console.error(error);
    },
  });
}

/**
 * Moves the signed-in Santa's gift status forward (`PUT /api/exchanges/:id/my-assignment/gift-status`).
 * On success it writes `giftStatus` into the assignment cache and refreshes the group progress counts.
 * The body names the person that the screen shows (`recipientMemberId`). A 409 answer throws
 * `ApiError` with the message of the API, and the hook refetches the assignment: the Santa may
 * have another person now.
 */
export function useUpdateGiftStatus(exchangeId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateGiftStatusBody & { recipientMemberId: string }) =>
      send("PUT", `/exchanges/${exchangeId}/my-assignment/gift-status`, body, GiftStatusAnswer),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        void queryClient.invalidateQueries({
          queryKey: myAssignmentQueryOptions(exchangeId).queryKey,
        });
      }
    },
    onSuccess: (answer) => {
      queryClient.setQueryData<MyAssignmentAnswer>(
        myAssignmentQueryOptions(exchangeId).queryKey,
        (current) =>
          current?.assignment
            ? {
                assignment: {
                  ...current.assignment,
                  giftStatus: answer.giftStatus,
                },
              }
            : current,
      );
      void queryClient.invalidateQueries({
        queryKey: exchangeProgressQueryOptions(exchangeId).queryKey,
      });
    },
  });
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
      queryClient.setQueryData<Session>(sessionQueryOptions.queryKey, (session) =>
        session && session.user !== null ? { ...session, profile: body } : session,
      );
    },
  });
}
